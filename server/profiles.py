"""档案修改审核，避免成员直接修改正式资料和人物页。"""
from write_coordination import coordinated
import hashlib
import json
import uuid
from fastapi import HTTPException
import db
import member_fields
import notify

LIMITS = {"name": 40, "alias": 40, "role": 100, "industry": 100, "company": 100,
          "bio": 2000, "contact": 300, "visibility": 10}
LISTS = {"tags", "provides", "needs", "events"}

def clean(payload: dict) -> dict:
    result = {}
    for k, v in payload.items():
        if v is None: continue
        if k in LIMITS:
            if not isinstance(v, str) or len(v) > LIMITS[k]:
                raise HTTPException(400, f"{k} 格式错误或超过 {LIMITS[k]} 字")
            result[k] = v.strip()
        elif k in LISTS:
            if not isinstance(v, list) or len(v) > 20 or any(not isinstance(x, str) or len(x) > 100 for x in v):
                raise HTTPException(400, f"{k} 最多 20 项，每项最多 100 字")
            result[k] = list(dict.fromkeys(x.strip() for x in v if x.strip()))
    if "name" in result and not result["name"]:
        raise HTTPException(400, "姓名不能为空")
    if "visibility" in result and result["visibility"] not in ("public", "private"):
        raise HTTPException(400, "档案可见性无效")
    if not result: raise HTTPException(400, "没有要更新的内容")
    return result

def fingerprint(row):
    return hashlib.sha256(json.dumps(dict(row), sort_keys=True, ensure_ascii=False).encode()).hexdigest()


@coordinated
def submit(user: dict, member_id: str, payload: dict) -> str:
    fields = clean(payload)
    rid = "p-" + uuid.uuid4().hex[:12]
    with db.connection() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT * FROM members WHERE id=?", (member_id,)).fetchone()
        if not row: raise HTTPException(400, "请先联系管理员绑定成员档案")
        existing = conn.execute("SELECT id,payload,base_updated_at FROM profile_reviews WHERE user_id=? AND status='pending'",(user['id'],)).fetchone()
        if existing and json.loads(existing['payload']) == fields and existing['base_updated_at'] == fingerprint(row):
            return existing['id']
        conn.execute("UPDATE profile_reviews SET status='superseded' WHERE user_id=? AND status='pending'", (user["id"],))
        conn.execute("INSERT INTO profile_reviews(id,user_id,member_id,payload,base_updated_at,created_at) VALUES(?,?,?,?,?,?)",
                     (rid, user["id"], member_id, json.dumps(fields, ensure_ascii=False), fingerprint(row), db.now()))
        notify.review_admins(conn, "profile_review_pending", "档案修改待审核",
                             f"{row['name']} 提交了档案修改，请查看审核详情。", "profiles", rid)
        conn.commit()
    return rid

@coordinated
def apply(member_id: str, payload: dict, expected_updated_at=None, review_id=None, reviewer=None):
    fields = clean(payload)
    with db.connection() as conn:
        conn.execute("BEGIN IMMEDIATE")
        review=None
        if review_id:
            review=conn.execute("SELECT p.* FROM profile_reviews p JOIN users u ON u.id=p.user_id AND u.member_id=p.member_id AND u.status='active' WHERE p.id=? AND p.status='pending'",(review_id,)).fetchone()
            if not review: raise HTTPException(409,'申请已处理或申请者已失效，请重新提交')
        row = conn.execute("SELECT * FROM members WHERE id=?", (member_id,)).fetchone()
        if not row: raise HTTPException(404, "成员不存在")
        if expected_updated_at is not None and fingerprint(row) != expected_updated_at:
            raise HTTPException(409, "正式档案已更新，请让成员重新提交修改")
        if "name" in fields and conn.execute("SELECT 1 FROM members WHERE name=? AND id<>?", (fields["name"], member_id)).fetchone():
            raise HTTPException(409, "姓名与其他成员重复，请先核实身份")
        edited = member_fields.merge_edited(row, member_fields.changed_fields(row, fields))
        if edited is not None: fields["user_edited"] = edited
        for k in LISTS & fields.keys(): fields[k] = db.to_json_field(fields[k])
        fields["updated_at"] = db.now()
        conn.execute("UPDATE members SET " + ",".join(k + "=?" for k in fields) + " WHERE id=?", (*fields.values(), member_id))
        if review_id:
            conn.execute("UPDATE profile_reviews SET status='approved',reviewed_at=?,reviewed_by=? WHERE id=?", (db.now(), reviewer, review_id))
            notify.event(conn,review['user_id'],'profile_review','档案修改审核结果','已通过','profile',review_id)
        conn.execute("INSERT INTO profile_sync(member_id,state,error) VALUES(?,'pending','') ON CONFLICT(member_id) DO UPDATE SET state='pending',error=''",(member_id,))
        conn.commit()
    return sync(member_id)


@coordinated
def sync(member_id):
    from routers.auth_router import _push_profile_to_vault
    try:
        result=_push_profile_to_vault(member_id)
    except Exception:
        result={'synced':False,'error':'知识库同步失败，请重试'}
    with db.connection() as conn:
        conn.execute("UPDATE profile_sync SET state=?,error=? WHERE member_id=?",('done' if result.get('synced') else 'pending','' if result.get('synced') else '同步未完成',member_id))
        conn.commit()
    return result
