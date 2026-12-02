from fastapi import APIRouter, Depends, HTTPException, Request

import auth
import config
import db
import member_fields
import member_to_vault
import sync_members

# 整个 router 登录后可访问；写操作在函数内再判「本人或管理员」
router = APIRouter(
    prefix="/api/members",
    tags=["members"],
    dependencies=[Depends(auth.require_user)],
)

# private 档案不对普通成员展示联系方式，但本人和管理员能看全
PUBLIC_FIELDS = [
    "id", "name", "alias", "role", "industry", "company", "bio",
    "tags", "provides", "needs", "events", "color", "visibility", "updated_at",
]


def _filter(row, user: dict, *, summary: bool = False) -> dict:
    d = db.row_to_dict(row)
    if not d:
        return d
    is_self = user.get("member_id") == d["id"]
    if not summary and (is_self or auth.is_admin(user)):
        return d
    result = {k: d.get(k) for k in PUBLIC_FIELDS}
    import knowledge
    def redact(value):
        if isinstance(value,str): return knowledge.redact_contacts(value)
        if isinstance(value,list): return [redact(item) for item in value]
        return value
    for key in PUBLIC_FIELDS:
        if key not in {'id','color','visibility','updated_at'}:
            result[key] = redact(result.get(key))
    return result


@router.get("")
def list_members(q: str = "", tag: str = "", user: dict = Depends(auth.require_user)):
    conn = db.get_conn()
    sql = "SELECT * FROM members"
    where, args = [], []
    if q:
        where.append("(name LIKE ? OR alias LIKE ? OR role LIKE ?)")
        args += [f"%{q}%"] * 3
    if tag:
        where.append("tags LIKE ?")
        args.append(f"%{tag}%")
    # 设为 private 的档案不出现在成员列表里，但管理员看得到
    if not auth.is_admin(user):
        where.append("(visibility IS NULL OR visibility <> 'private' OR id = ?)")
        args.append(user.get("member_id") or "")
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY name"
    rows = [_filter(r, user, summary=True) for r in conn.execute(sql, args).fetchall()]
    conn.close()
    return rows


@router.get("/{member_id}")
def get_member(member_id: str, user: dict = Depends(auth.require_user)):
    conn = db.get_conn()
    row = conn.execute("SELECT * FROM members WHERE id=?", (member_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "member not found")

    d = db.row_to_dict(row)
    is_self = user.get("member_id") == member_id
    if d.get("visibility") == "private" and not is_self and not auth.is_admin(user):
        raise HTTPException(403, "这份档案已设为私密")
    return _filter(row, user)


@router.patch("/{member_id}")
def update_member(member_id: str, payload: dict, user: dict = Depends(auth.require_user)):
    is_self = user.get("member_id") == member_id
    if not is_self and not auth.is_admin(user):
        raise HTTPException(403, "只能修改自己的档案")

    import profiles
    if not auth.is_admin(user):
        import ratelimit
        allowed, _ = ratelimit.hit(f"profile:{user['id']}", limit=10, window_seconds=3600)
        if not allowed: raise HTTPException(429, "提交太频繁，请稍后再试")
        rid = profiles.submit(user, member_id, payload)
        return get_member(member_id, user) | {"review": {"id": rid, "status": "pending"}}
    vault = profiles.apply(member_id, payload)
    return get_member(member_id, user) | {"vault": vault}


@router.post("/{member_id}/restore")
def restore_member(member_id: str, user: dict = Depends(auth.require_user)):
    """清掉本地修改，按 vault 人物页恢复同步字段。"""
    auth.require_admin(user)

    conn = db.get_conn()
    row = conn.execute("SELECT * FROM members WHERE id=?", (member_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "member not found")

    source = str(row["source_path"] or "").strip()
    if not source:
        conn.close()
        raise HTTPException(400, "这份档案没有对应的知识库人物页，无法恢复")
    target = (config.VAULT / source).resolve()
    if config.PEOPLE_DIR.resolve() not in target.parents or target.suffix != ".md":
        conn.close()
        raise HTTPException(400, "档案路径不在 wiki/02-people 下，拒绝恢复")
    if not target.exists():
        conn.close()
        raise HTTPException(404, "知识库里找不到对应的人物页")

    data = sync_members.parse_person(target)
    sets, args = [], []
    for key in member_fields.SYNC_FIELDS:
        sets.append(f"{key}=?")
        args.append(db.to_json_field(data[key]) if key in db.JSON_FIELDS else data[key])
    sets += ["source_path=?", "updated_at=?", "user_edited=?"]
    args += [data["source_path"], data["updated_at"], "[]", member_id]
    conn.execute(f"UPDATE members SET {', '.join(sets)} WHERE id=?", args)
    conn.commit()
    conn.close()
    return get_member(member_id, user)


@router.post("/{member_id}/export")
def export_card(member_id: str, request: Request, user: dict = Depends(auth.require_user)):
    import access
    access.require(user, request, "feature:card", "export")
    data = get_member(member_id, user)
    access.audit(request, user, "card_export", member_id)
    return data
