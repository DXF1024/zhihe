from write_coordination import coordinated
import html
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request

import auth
import config
import db
import notify
import access

router = APIRouter(
    prefix="/api/needs",
    tags=["needs"],
    dependencies=[Depends(auth.require_user)],
)



def _validate_need(payload):
    for k, limit in (("title", 120), ("body", 20000)):
        if k in payload and (not isinstance(payload[k], str) or len(payload[k]) > limit):
            raise HTTPException(400, f"{k} 最多 {limit} 字")
    if "title" in payload and not payload["title"].strip(): raise HTTPException(400, "标题不能为空")
    if "tags" in payload and (not isinstance(payload["tags"], list) or len(payload["tags"]) > 20 or any(not isinstance(x,str) or len(x)>40 for x in payload["tags"])):
        raise HTTPException(400, "标签格式错误")

def now_iso():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


NEED_TYPES = {"seek", "offer", "partner", "idea"}
# matched/done 由采纳、记录结果等系统动作推进，不允许用户直接写
NEED_STATUSES = {"open", "closed"}


def _need_row(need_id: str):
    conn = db.get_conn()
    row = conn.execute("SELECT * FROM needs WHERE id=?", (need_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "need not found")
    return db.row_to_dict(row)


def _owned(need_id: str, user: dict):
    """取需求并确认可操作：作者本人或管理员。"""
    need = _need_row(need_id)
    is_owner = need["author_id"] == user.get("member_id")
    if not is_owner and not auth.is_admin(user):
        raise HTTPException(403, "只能操作自己发布的需求")
    return need


def _is_manager(need: dict, user: dict) -> bool:
    return need["author_id"] == user.get("member_id") or auth.is_admin(user)


def _claims_for(conn, need_id: str, viewer: dict | None = None) -> list[dict]:
    rows = conn.execute(
        """SELECT c.*, u.username, m.name AS member_name, m.role AS member_role,
                  m.color AS member_color, m.bio AS member_bio, m.contact AS member_contact
           FROM claims c
           LEFT JOIN users u ON u.id = c.user_id
           LEFT JOIN members m ON m.id = c.member_id
           WHERE c.need_id=? ORDER BY c.created_at""",
        (need_id,),
    ).fetchall()
    is_admin = bool(viewer and auth.is_admin(viewer))
    out = []
    for r in rows:
        if (r["status"] == "review" or not r["admin_approved"]) and not is_admin: continue
        d = dict(r)
        mid = d.pop("member_id")
        contact = d.pop("member_contact") or ""
        # 登录账号/内部 user_id 不发给作者，避免用户名本身是手机号时泄露
        d.pop("username", None)
        d.pop("user_id", None)
        d["member"] = {
            "id": mid,
            "name": d.pop("member_name") or "",
            "role": d.pop("member_role") or "",
            "color": d.pop("member_color") or "",
            "bio": d.pop("member_bio") or "",
            "contact": contact if (is_admin or (d["status"] == "accepted" and d.get("contact_approved") and d.get("owner_consent") and d.get("applicant_consent"))) else "",
        } if mid else None
        out.append(d)
    return out


def _need_payload(need_id: str, user: dict) -> dict:
    conn = db.get_conn()
    row = conn.execute(
        """SELECT n.*, m.name AS author_name, m.role AS author_role, m.color AS author_color,
                     m.contact AS author_contact
           FROM needs n LEFT JOIN members m ON m.id = n.author_id WHERE n.id=?""",
        (need_id,),
    ).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "need not found")
    d = db.row_to_dict(row)
    is_manager = d["author_id"] == user.get("member_id") or auth.is_admin(user)
    author_contact = d.pop("author_contact") or ""
    d["author"] = {
        "id": d.pop("author_id"), "name": d.pop("author_name"),
        "role": d.pop("author_role"), "color": d.pop("author_color"),
    }
    d["claim_count"] = conn.execute(
        "SELECT COUNT(*) c FROM claims WHERE need_id=? AND status<>'declined'", (need_id,)
    ).fetchone()["c"]
    mine = conn.execute(
        "SELECT * FROM claims WHERE need_id=? AND user_id=?", (need_id, user["id"])
    ).fetchone()
    d["my_claim"] = mine["status"] if mine else ""
    d["my_claim_id"] = mine["id"] if mine else ""
    show_author_contact = is_manager or (mine and mine["status"] == "accepted" and mine["contact_approved"] and mine["owner_consent"] and mine["applicant_consent"])
    d["author_contact"] = author_contact if show_author_contact else ""
    d["my_contact"] = {k: mine[k] for k in ("contact_requested", "owner_consent", "applicant_consent", "contact_approved", "contact_status")} if mine else {}
    participant = is_manager or bool(mine and mine["id"] == d.get("selected_claim_id"))
    if not participant:
        d["outcome_note"] = ""
        d["outcome_type"] = ""
        d["case_path"] = ""
    d['feedback'] = [dict(r) for r in conn.execute("SELECT f.kind,f.note,f.created_at,m.name FROM cooperation_feedback f LEFT JOIN users u ON u.id=f.user_id LEFT JOIN members m ON m.id=u.member_id WHERE f.need_id=? ORDER BY f.created_at", (need_id,))] if participant else []

    # 「已介绍」是管理员在撮合看板点出来的记录：写的是 matches 表，
    # 这里一并带出来，作者才能看到「管理员已经把我介绍给了谁」。
    intro_rows = conn.execute(
        """SELECT mt.id, mt.member_id, mt.score, mt.reason, mt.note, mt.created_at,
                  m.name AS member_name, m.role AS member_role, m.color AS member_color
           FROM matches mt LEFT JOIN members m ON m.id = mt.member_id
           WHERE mt.need_id=? AND mt.status='introduced'
           ORDER BY mt.created_at DESC""",
        (need_id,),
    ).fetchall()
    d["intro_count"] = len(intro_rows)
    if is_manager:
        d["intros"] = [dict(r) for r in intro_rows]
    if is_manager:
        d["claims"] = _claims_for(conn, need_id, user)
    conn.close()
    return d


@router.get("")
def list_needs(type: str = "", status: str = "", author: str = "", user: dict = Depends(auth.require_user)):
    conn = db.get_conn()
    sql = """SELECT n.*, m.name AS author_name, m.role AS author_role, m.color AS author_color
             FROM needs n LEFT JOIN members m ON m.id = n.author_id"""
    where, args = [], []
    if type:
        where.append("n.type=?")
        args.append(type)
    if status:
        where.append("n.status=?")
        args.append(status)
    if author:
        where.append("n.author_id=?")
        args.append(author)
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY n.created_at DESC"
    rows = []
    for r in conn.execute(sql, args).fetchall():
        d = db.row_to_dict(r)
        for key in ("outcome_note", "outcome_type", "case_path"):
            d[key] = ""
        d["author"] = {"id": d.pop("author_id"), "name": d.pop("author_name"), "role": d.pop("author_role"), "color": d.pop("author_color")}
        d["claim_count"] = conn.execute(
            "SELECT COUNT(*) c FROM claims WHERE need_id=? AND status<>'declined'", (d["id"],)
        ).fetchone()["c"]
        mine = conn.execute(
            "SELECT status FROM claims WHERE need_id=? AND user_id=?", (d["id"], user["id"])
        ).fetchone()
        d["my_claim"] = mine["status"] if mine else ""
        rows.append(d)
    conn.close()
    return rows


@router.get("/claims/mine")
def my_claims(user: dict = Depends(auth.require_user)):
    """我发起过的对接申请（带需求标题/状态/作者），用来做「已采纳」提示。"""
    conn = db.get_conn()
    rows = conn.execute(
        """SELECT c.id, c.need_id, c.status, c.message, c.created_at, c.updated_at, c.seen_at,
                  n.title AS need_title, n.status AS need_status, n.author_id,
                  m.name AS author_name
           FROM claims c
           JOIN needs n ON n.id = c.need_id
           LEFT JOIN members m ON m.id = n.author_id
           WHERE c.user_id=?
           ORDER BY c.updated_at DESC""",
        (user["id"],),
    ).fetchall()
    conn.close()
    out = []
    for r in rows:
        d = dict(r)
        d["need"] = {
            "id": d.pop("need_id"), "title": d.pop("need_title"),
            "status": d.pop("need_status"),
            "author": {"id": d.pop("author_id"), "name": d.pop("author_name")},
        }
        out.append(d)
    return out


@router.patch("/claims/{claim_id}/seen")
def mark_claim_seen(claim_id: str, user: dict = Depends(auth.require_user)):
    conn = db.get_conn()
    row = conn.execute("SELECT id, user_id FROM claims WHERE id=?", (claim_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "对接申请不存在")
    if row["user_id"] != user["id"]:
        conn.close()
        raise HTTPException(403, "只能处理自己的对接申请")
    conn.execute("UPDATE claims SET seen_at=? WHERE id=?", (now_iso(), claim_id))
    conn.commit()
    conn.close()
    return {"ok": True, "claim_id": claim_id}


@router.get("/{need_id}")
def get_need(need_id: str, user: dict = Depends(auth.require_user)):
    return _need_payload(need_id, user)


@router.post("")
def create_need(payload: dict, user: dict = Depends(auth.require_user)):
    _validate_need(payload)
    title = (payload.get("title") or "").strip()
    if not title:
        raise HTTPException(400, "title required")

    # 作者一律取登录用户绑定的档案，不接受前端传 author_id——
    # 否则任何人都能以别人的名义发需求。
    author = user.get("member_id")
    if not author:
        raise HTTPException(400, "当前账号还没绑定成员档案，先去「我的档案」完善资料")

    ntype = str(payload.get("type") or "seek")
    nstatus = str(payload.get("status") or "open")
    if ntype not in NEED_TYPES:
        raise HTTPException(400, "type 只能是 seek / offer / partner / idea")
    if nstatus not in NEED_STATUSES:
        raise HTTPException(400, "status 只能是 open / closed")
    nid = "n-" + uuid.uuid4().hex[:8]
    ts = now_iso()
    conn = db.get_conn()
    conn.execute(
        "INSERT INTO needs (id,author_id,type,title,body,tags,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
        (nid, author, ntype, title, str(payload.get("body") or "")[:20_000],
         db.to_json_field(payload.get("tags", [])), nstatus, ts, ts),
    )
    conn.commit()
    conn.close()
    return _need_payload(nid, user)


@router.patch("/{need_id}")
@coordinated
def update_need(need_id: str, payload: dict, user: dict = Depends(auth.require_user)):
    existing = _owned(need_id, user)
    _validate_need(payload)
    if payload.get("status") == existing["status"]:
        payload = {k:v for k,v in payload.items() if k != "status"}

    allowed = {"type", "title", "body", "tags", "status"}
    sets, args = [], []
    for k, v in payload.items():
        if k not in allowed:
            continue
        if k == "type" and str(v) not in NEED_TYPES:
            raise HTTPException(400, "type 只能是 seek / offer / partner / idea")
        if k == "status" and str(v) not in NEED_STATUSES:
            raise HTTPException(400, "status 只能是 open / closed")
        sets.append(f"{k}=?")
        args.append(db.to_json_field(v) if k == "tags" else v)
    if not sets:
        raise HTTPException(400, "no updatable field")
    sets.append("updated_at=?")
    args.append(now_iso())
    args.append(need_id)
    conn = db.get_conn()
    conn.execute('BEGIN IMMEDIATE')
    conn.execute(f"UPDATE needs SET {', '.join(sets)} WHERE id=?", args)
    if payload.get('status')=='closed':
        conn.execute("UPDATE needs SET selected_claim_id='' WHERE id=?",(need_id,))
        conn.execute("UPDATE claims SET contact_requested=0,contact_approved=0,owner_consent=0,applicant_consent=0,contact_status='withdrawn' WHERE need_id=?",(need_id,))
    elif payload.get('status')=='open' and existing['status'] in ('closed','done'):
        conn.execute("UPDATE needs SET completed_at='',selected_claim_id='' WHERE id=?",(need_id,))
    conn.commit()
    conn.close()
    return _need_payload(need_id, user)


@router.delete("/{need_id}")
@coordinated
def delete_need(need_id: str, user: dict = Depends(auth.require_user)):
    need = _owned(need_id, user)
    if auth.is_admin(user) and need["author_id"] != user.get("member_id"):
        notify.notify_member(need["author_id"], "moderation_warning", "需求已被管理员删除", "请规范发布需求；如有疑问请联系管理员。", "needs")
    conn = db.get_conn()
    conn.execute("DELETE FROM claims WHERE need_id=?", (need_id,))
    conn.execute("DELETE FROM cooperation_feedback WHERE need_id=?", (need_id,))
    conn.execute("DELETE FROM matches WHERE need_id=?", (need_id,))
    conn.execute("DELETE FROM needs WHERE id=?", (need_id,))
    conn.commit()
    conn.close()
    return {"deleted": need_id}


# ---------------- 我来对接 ----------------

@router.post("/{need_id}/claim")
@coordinated
def claim_need(need_id: str, payload: dict, user: dict = Depends(auth.require_user)):
    need = _need_row(need_id)
    member_id = user.get("member_id")
    if not member_id:
        raise HTTPException(400, "当前账号还没绑定成员档案，先去「我的档案」完善资料")
    if need["author_id"] == member_id:
        raise HTTPException(400, "这是你自己发的需求")
    if need["status"] not in ("open", "matched") or need.get("selected_claim_id"):
        raise HTTPException(400, "这条需求已经选定合作方或已关闭，不能再对接")

    message = str(payload.get("message") or "").strip()[:300]
    conn = db.get_conn()
    mine = conn.execute(
        "SELECT * FROM claims WHERE need_id=? AND user_id=?", (need_id, user["id"])
    ).fetchone()
    if mine and mine["status"] in ('review','pending'):
        conn.close()
        return {"ok": True, "status": mine['status'], "claim_id": mine['id'], "message": "申请正在处理中，请勿重复提交"}
    if mine and mine["status"] == "accepted":
        conn.close()
        return {"ok": True, "status": "accepted", "claim_id": mine["id"], "message": "已经被采纳了"}

    ts = now_iso()
    if mine:
        conn.execute(
            "UPDATE claims SET member_id=?, message=?, status='review', review_round=review_round+1,contact_status='none',admin_approved=0,contact_requested=0,owner_consent=0,applicant_consent=0,contact_approved=0, updated_at=? WHERE id=?",
            (member_id, message, ts, mine["id"]),
        )
        cid = mine["id"]
    else:
        cid = "c-" + uuid.uuid4().hex[:8]
        conn.execute(
            """INSERT INTO claims (id,need_id,user_id,member_id,message,status,created_at,updated_at)
               VALUES (?,?,?,?,?,'review',?,?)""",
            (cid, need_id, user["id"], member_id, message, ts, ts),
        )
    notify.review_admins(conn, "claim_review", "新的对接申请待审核", f"需求：{need['title']}", "claims", cid+":"+str((mine["review_round"]+1) if mine else 1))
    conn.commit()
    conn.close()
    return {"ok": True, "status": "review", "claim_id": cid}


@router.delete("/{need_id}/claim")
@coordinated
def withdraw_claim(need_id: str, user: dict = Depends(auth.require_user)):
    conn = db.get_conn()
    mine = conn.execute(
        "SELECT * FROM claims WHERE need_id=? AND user_id=?", (need_id, user["id"])
    ).fetchone()
    if not mine:
        conn.close()
        raise HTTPException(404, "你还没有申请对接这条需求")
    if mine["status"] == "accepted":
        conn.close()
        raise HTTPException(400, "已经被采纳了，不能撤回")
    conn.execute("DELETE FROM claims WHERE id=?", (mine["id"],))
    conn.commit()
    conn.close()
    return {"ok": True}


@router.get("/{need_id}/claims")
def list_claims(need_id: str, user: dict = Depends(auth.require_user)):
    need = _need_row(need_id)
    if not _is_manager(need, user):
        raise HTTPException(403, "只有需求作者或管理员能看对接名单")
    conn = db.get_conn()
    rows = _claims_for(conn, need_id, user)
    conn.close()
    return rows


@router.patch("/{need_id}/claims/{claim_id}")
@coordinated
def decide_claim(need_id: str, claim_id: str, payload: dict, user: dict = Depends(auth.require_user)):
    need = _need_row(need_id)
    if not _is_manager(need, user):
        raise HTTPException(403, "只有需求作者或管理员能处理对接申请")

    status = str(payload.get("status") or "").strip()
    if status not in ("accepted", "declined", "pending"):
        raise HTTPException(400, "status 只能是 accepted / declined / pending")

    conn = db.get_conn()
    claim = conn.execute(
        "SELECT * FROM claims WHERE id=? AND need_id=?", (claim_id, need_id)
    ).fetchone()
    if not claim:
        conn.close()
        raise HTTPException(404, "对接申请不存在")

    if not claim["admin_approved"]:
        conn.close()
        raise HTTPException(409, "请先等待管理员批准对接申请")
    if need["status"] not in ("open", "matched"):
        conn.close()
        raise HTTPException(409, "需求已经结束")

    if need.get('selected_claim_id') == claim_id and status != 'accepted':
        conn.close()
        raise HTTPException(409, '已选定合作方不能直接拒绝；请先关闭合作需求')
    if claim["status"] == status:
        conn.close()
        return _need_payload(need_id, user)
    ts = now_iso()
    # 被采纳时把 seen_at 清空，申请人下次登录能看到「已采纳」提示
    seen_reset = "seen_at=''" if status == "accepted" else "seen_at=COALESCE(seen_at,'')"
    conn.execute(
        f"UPDATE claims SET status=?, updated_at=?, contact_status='none',contact_approved=0,contact_requested=0,owner_consent=0,applicant_consent=0, {seen_reset} WHERE id=?", (status, ts, claim_id)
    )
    if status == "accepted":
        # 允许多个候选人：作者可同时采纳多人，聊完再选定；其他人不再自动婉拒
        if need["status"] == "open":
            conn.execute("UPDATE needs SET status='matched', updated_at=? WHERE id=?", (ts, need_id))
    else:
        accepted = conn.execute(
            "SELECT COUNT(*) c FROM claims WHERE need_id=? AND status='accepted'", (need_id,)
        ).fetchone()["c"]
        if not accepted and need["status"] == "matched" and not need.get("selected_claim_id"):
            conn.execute("UPDATE needs SET status='open', updated_at=? WHERE id=?", (ts, need_id))

    conn.commit()
    conn.close()
    if status == "accepted":
        notify.push(claim["user_id"], "claim_accepted", "你的对接申请已被采纳",
                    f"「{need['title']}」的作者采纳了你，如需交换联系方式，请双方确认并申请管理员批准。",
                    f"need:{need_id}", {"need_id": need_id})
    return _need_payload(need_id, user)

# ---------------- 选定合作方 & 结果沉淀 ----------------

def _safe_case_stem(title: str) -> str:
    import re
    s = re.sub(r'[\\/:*?"<>|\r\n]+', " ", str(title or "")).strip()
    s = re.sub(r"\s+", " ", s).strip(" .")
    return s[:50] or "未命名案例"


@router.post("/{need_id}/claims/{claim_id}/review")
@coordinated
def review_claim(need_id: str, claim_id: str, payload: dict, request: Request, user: dict = Depends(auth.require_superadmin)):
    approve = payload.get("approve")
    if not isinstance(approve, bool): raise HTTPException(400, "请明确批准或拒绝")
    need = _need_row(need_id)
    if need["status"] not in ("open","matched"): raise HTTPException(409,"需求已结束，不能审核新对接")
    with db.connection() as conn:
        conn.execute("BEGIN IMMEDIATE")
        claim = conn.execute("SELECT * FROM claims WHERE id=? AND need_id=?", (claim_id, need_id)).fetchone()
        if not claim or claim["admin_approved"] or claim["status"] not in ("review", "pending", "accepted"):
            raise HTTPException(409, "申请不存在或已审核")
        next_status = ("accepted" if claim["status"] == "accepted" else "pending") if approve else "declined"
        conn.execute("UPDATE claims SET status=?,admin_approved=?,updated_at=? WHERE id=?",(next_status,int(approve),now_iso(),claim_id))
        event_key=claim_id+':review:'+str(claim['review_round'])
        if approve:
            for row in conn.execute('SELECT id FROM users WHERE member_id=?',(need['author_id'],)):
                notify.event(conn,row['id'],'claim_new','对接申请已通过初审','请在需求详情接受或拒绝对接申请。',f'need:{need_id}',event_key)
        notify.event(conn,claim['user_id'],'claim_review','对接申请审核结果','已通过，等待对方接受' if approve else '未通过，请联系管理员',f'need:{need_id}',event_key)
        conn.commit()
    access.audit(request, user, "claim_approve" if approve else "claim_reject", claim_id)
    return {"ok": True}


@router.post("/{need_id}/claims/{claim_id}/contact")
@coordinated
def consent_contact(need_id: str, claim_id: str, payload: dict, request: Request, user: dict = Depends(auth.require_user)):
    """申请及双方同意独立于第一次对接审核；拒绝立即撤销已开放联系方式。"""
    need = _need_row(need_id)
    with db.connection() as conn:
        conn.execute("BEGIN IMMEDIATE")
        c = conn.execute("SELECT * FROM claims WHERE id=? AND need_id=?", (claim_id, need_id)).fetchone()
        if not c or c["status"] != "accepted" or not c["admin_approved"]: raise HTTPException(409, "请先完成对接审批和接受")
        if user.get("member_id") == need["author_id"]: field = "owner_consent"
        elif user["id"] == c["user_id"]: field = "applicant_consent"
        else: raise HTTPException(403, "只有双方本人能同意交换联系方式")
        consent = payload.get("consent")
        if not isinstance(consent, bool): raise HTTPException(400, "请明确同意或撤回同意")
        if consent and need['status'] not in ('open','matched'):
            raise HTTPException(409,'需求已结束，不能发起或确认交换联系方式')
        restart=consent and c['contact_status'] in ('none','withdrawn','rejected')
        changed=bool(c[field]) != consent or restart
        other_field = "applicant_consent" if field == "owner_consent" else "owner_consent"
        round_no=c['contact_round'] + int(restart)
        other_consent=0 if restart else c[other_field]
        status=('pending' if changed or c['contact_status']!='approved' else 'approved') if consent else 'withdrawn'
        approved=c['contact_approved'] if not changed else 0
        conn.execute(f"UPDATE claims SET {field}=?,{other_field}=?,contact_requested=?,contact_approved=?,contact_status=?,contact_round=?,updated_at=? WHERE id=?",
                     (int(consent),other_consent,int(consent),approved,status,round_no,now_iso(),claim_id))
        if consent and changed:
            ready=bool(other_consent)
            notify.review_admins(conn,'contact_review','联系方式交换待审核' if ready else '收到联系方式交换申请',
                                f"需求：{need['title']}。"+('双方已同意，请审核。' if ready else '等待另一方确认，暂不能批准。'),
                                'claims',claim_id+':contact:'+str(round_no))
            recipients=[c['user_id']] if field=='owner_consent' else [r['id'] for r in conn.execute('SELECT id FROM users WHERE member_id=?',(need['author_id'],))]
            for uid in recipients:
                notify.event(conn,uid,'contact_request','对方申请交换联系方式','请在需求详情确认是否同意。',f'need:{need_id}',claim_id+':contact:'+str(round_no)+':'+field)
        conn.commit()
    access.audit(request, user, "contact_consent" if consent else "contact_withdraw", claim_id)
    return _need_payload(need_id, user)


@router.post("/{need_id}/claims/{claim_id}/contact-review")
@coordinated
def review_contact(need_id: str, claim_id: str, payload: dict, request: Request, user: dict = Depends(auth.require_superadmin)):
    approve = payload.get("approve")
    if not isinstance(approve, bool): raise HTTPException(400, "请明确批准或拒绝")
    with db.connection() as conn:
        conn.execute("BEGIN IMMEDIATE")
        c = conn.execute("SELECT * FROM claims WHERE id=? AND need_id=?", (claim_id, need_id)).fetchone()
        if not c: raise HTTPException(404, "申请不存在")
        need = _need_row(need_id)
        if approve and need['status'] not in ('open','matched'): raise HTTPException(409,'需求已结束，不能批准交换')
        if c['contact_status'] not in ('pending','approved','rejected'): raise HTTPException(409,'没有待处理的交换申请')
        if approve and not (c["status"] == "accepted" and c["admin_approved"] and (c["contact_requested"] or c["contact_status"]=="approved") and c["owner_consent"] and c["applicant_consent"]):
            raise HTTPException(409, "须先通过对接审核、接受，并由双方分别同意")
        # Preserve one result notification per claim, including retries and changed decisions.
        if bool(c["contact_approved"]) != approve or c["contact_status"]=="pending":
            conn.execute("UPDATE claims SET contact_approved=?,contact_status=?,contact_requested=0,updated_at=? WHERE id=?", (int(approve), "approved" if approve else "rejected", now_iso(), claim_id))
        need = _need_row(need_id)
        recipients={c['user_id']} | {r['id'] for r in conn.execute("SELECT id FROM users WHERE member_id=?",(need['author_id'],))}
        for uid in recipients:
            notify.event(conn,uid,"contact_review","联系方式交换审核结果",
                         "已批准，可在需求详情查看" if approve else "未批准",f"need:{need_id}",claim_id+":result:"+str(c["contact_round"]))
        conn.commit()
    access.audit(request, user, "contact_approve" if approve else "contact_reject", claim_id)
    return {"ok": True}


@router.post("/{need_id}/select")
@coordinated
def select_claim(need_id: str, payload: dict, user: dict = Depends(auth.require_user)):
    """作者聊完后选定一个合作方（claim_id）；其余候选人保留，可再单独婉拒。"""
    need = _owned(need_id, user)
    if need["status"] not in ("open","matched"): raise HTTPException(409,"已结束需求不能选定合作方，请明确重新开放")
    claim_id = str(payload.get("claim_id") or "").strip()
    conn = db.get_conn()
    claim = conn.execute("SELECT * FROM claims WHERE id=? AND need_id=?", (claim_id, need_id)).fetchone()
    if not claim or claim["status"] != "accepted":
        conn.close()
        raise HTTPException(400, "只能选定已经采纳的候选人")
    if need.get("selected_claim_id") == claim_id:
        conn.close()
        return _need_payload(need_id, user)
    ts = now_iso()
    conn.execute("UPDATE needs SET selected_claim_id=?, status='matched', updated_at=? WHERE id=?",
                 (claim_id, ts, need_id))
    conn.commit()
    conn.close()
    notify.push(claim["user_id"], "claim_selected", "作者选定你为合作方",
                f"「{need['title']}」的作者已经选定你，接下来可以商量合作细节。",
                f"need:{need_id}", {"need_id": need_id})
    return _need_payload(need_id, user)


@router.post("/{need_id}/outcome")
@coordinated
def record_outcome(need_id: str, payload: dict, user: dict = Depends(auth.require_user)):
    """完成可不填反馈；反馈仅参与双方与管理员可见，不自动写知识库。"""
    need = _need_row(need_id)
    manager = _is_manager(need, user)
    if need["status"]=="closed": raise HTTPException(409,"需求已关闭，请明确重新开放后再记录合作结果")
    if not manager:
        with db.connection() as conn:
            claim = conn.execute("SELECT 1 FROM claims WHERE id=? AND need_id=? AND user_id=? AND status='accepted' AND admin_approved=1", (need.get('selected_claim_id'),need_id,user['id'])).fetchone()
        if not claim: raise HTTPException(403, '只有合作参与方可以提交反馈')
    cooperation = str(payload.get("cooperation_type") or "").strip()
    description = str(payload.get("description") or "").strip()
    if len(cooperation) > 40 or len(description) > 3000: raise HTTPException(400, "反馈过长")
    with db.connection() as conn:
        if manager: conn.execute("UPDATE needs SET status='done',outcome_type=?,outcome_note=?,case_path='',completed_at=CASE WHEN completed_at='' THEN ? ELSE completed_at END,updated_at=? WHERE id=?",
                     (cooperation, description, db.now(), now_iso(), need_id))
        if cooperation or description:
            conn.execute("INSERT INTO cooperation_feedback(need_id,user_id,kind,note,created_at) VALUES(?,?,?,?,?) ON CONFLICT(need_id,user_id) DO UPDATE SET kind=excluded.kind,note=excluded.note,created_at=excluded.created_at", (need_id,user['id'],cooperation,description,db.now()))
        conn.commit()
    return _need_payload(need_id, user)


@router.post("/{need_id}/contact-feedback")
def contact_feedback(need_id: str, payload: dict, user: dict = Depends(auth.require_user)):
    """联系方式打不通：反馈给管理员，由管理员去提醒对方。"""
    need = _need_row(need_id)
    target_id = str(payload.get("target_member_id") or "").strip()
    note = str(payload.get("note") or "").strip()[:300]
    mine = user.get("member_id") or ""
    conn = db.get_conn()
    target = conn.execute("SELECT name, contact FROM members WHERE id=?", (target_id,)).fetchone()
    if not target:
        conn.close()
        raise HTTPException(404, "成员不存在")
    my_claim = conn.execute(
        "SELECT status FROM claims WHERE need_id=? AND member_id=?", (need_id, mine)
    ).fetchone()
    is_manager = _is_manager(need, user)
    is_accepted = bool(my_claim and my_claim["status"] == "accepted")
    if not (is_manager or is_accepted or auth.is_admin(user)):
        conn.close()
        raise HTTPException(403, "只有需求相关方可以反馈")
    reporter = conn.execute("SELECT name FROM members WHERE id=?", (mine,)).fetchone()
    conn.close()
    reporter_name = (reporter["name"] if reporter else "") or "一位成员"
    notify.notify_admins(
        "contact_unreachable",
        f"联系方式打不通：{target['name']}",
        f"{reporter_name} 反馈：{note or '按提供的联系方式联系不上'}（需求：{need['title']}）",
        f"member:{target_id}",
        {"need_id": need_id, "target_member_id": target_id},
    )
    return {"ok": True}
