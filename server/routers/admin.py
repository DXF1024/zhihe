"""管理端：用户账号的增删改查与状态控制。

所有端点都要求 admin 角色。禁用用户时会顺手删掉他所有会话，
保证「禁用」是立即生效的，而不是等他下次登录。

两个动作的边界（2026-10-27 明确）：
- 禁用：只停登录，成员档案和知识库页面都不动，随时可恢复；
- 删除：只删「登录账号」这一行，不碰 members 和知识库里的页面；
  且只允许删没有任何需求/对接记录的账号，有记录的必须用禁用，
  否则历史需求会失去作者。
"""

from write_coordination import coordinated
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

import auth
import db

router = APIRouter(prefix="/api/admin", tags=["admin"])

USERNAME_RE = re.compile(r"^[A-Za-z0-9_.@+-]{3,40}$")
PALETTE = ["#2E6B56", "#B4611F", "#38536E", "#7A5C8E", "#A6402F", "#3F6B4A", "#8A5A2B", "#4A6B7C"]

# need_count / claim_count 是「能不能删账号」的依据：有业务记录就只能禁用
USER_SELECT = """
SELECT u.id, u.username, u.role, u.status, u.member_id,
       u.last_login_at, u.created_at,
       m.name AS member_name, m.role AS member_role, m.bio AS member_bio,
       m.color AS member_color, m.visibility AS member_visibility,
       (SELECT COUNT(*) FROM needs n
          WHERE u.member_id <> '' AND n.author_id = u.member_id) AS need_count,
       (SELECT COUNT(*) FROM claims c WHERE c.user_id = u.id) AS claim_count
FROM users u LEFT JOIN members m ON m.id = u.member_id
"""


class CreateUserRequest(BaseModel):
    username: str = Field(max_length=40)
    password: str = Field(max_length=64)
    role: str = "member"
    member_id: str = ""      # 绑定已有档案
    name: str = ""           # 或者直接用这个名字新建档案


class UpdateUserRequest(BaseModel):
    username: str | None = None
    password: str | None = None
    role: str | None = None
    status: str | None = None
    member_id: str | None = None


def _protect_account(conn, actor, target):
    if target['role'] == auth.ROLE_SUPERADMIN:
        if target['id'] == actor['id'] or not auth.can_manage_superadmins(actor):
            conn.close()
            raise HTTPException(403, "超级管理员账号只能由站点所有者管理，且不能在这里修改自己")
    if not auth.is_superadmin(actor) and target['role'] != 'member' and target['id'] != actor['id']:
        conn.close()
        raise HTTPException(403, "没有管理此账号的权限")


def _row(row) -> dict:
    d = dict(row)
    need_count = d.get("need_count") or 0
    claim_count = d.get("claim_count") or 0
    return {
        "id": d["id"],
        "username": d["username"],
        "role": d["role"],
        "status": d["status"],
        "member_id": d["member_id"],
        "last_login_at": d["last_login_at"],
        "created_at": d["created_at"],
        "need_count": need_count,
        "claim_count": claim_count,
        # 有业务记录的账号只能禁用：删了会让历史需求/申请失去作者
        "can_delete": need_count == 0 and claim_count == 0,
        "member": {
            "name": d["member_name"] or "",
            "role": d["member_role"] or "",
            "bio": d["member_bio"] or "",
            "color": d["member_color"] or "",
            "visibility": d["member_visibility"] or "public",
        } if d["member_id"] else None,
    }


def _unique_member_id(conn, name: str) -> str:
    base = "m-" + re.sub(r"\s+", "", name)
    mid, n = base, 2
    while conn.execute("SELECT 1 FROM members WHERE id=?", (mid,)).fetchone():
        mid = f"{base}-{n}"
        n += 1
    return mid


@router.get("/users")
def list_users(
    q: str = Query("", max_length=60),
    status: str = "",
    role: str = "",
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=100),
    _: dict = Depends(auth.require_admin),
):
    where, args = [], []
    if q:
        where.append("(u.username LIKE ? OR m.name LIKE ? OR m.role LIKE ?)")
        args += [f"%{q}%"] * 3
    if status in ("active", "disabled"):
        where.append("u.status = ?")
        args.append(status)
    if role in ("superadmin", "admin", "member"):
        where.append("u.role = ?")
        args.append(role)

    clause = (" WHERE " + " AND ".join(where)) if where else ""
    conn = db.get_conn()
    total = conn.execute(
        "SELECT COUNT(*) c FROM users u LEFT JOIN members m ON m.id = u.member_id" + clause, args
    ).fetchone()["c"]
    rows = conn.execute(
        USER_SELECT + clause + " ORDER BY u.created_at DESC LIMIT ? OFFSET ?",
        (*args, size, (page - 1) * size),
    ).fetchall()
    conn.close()

    return {
        "total": total,
        "page": page,
        "size": size,
        "pages": max(1, (total + size - 1) // size),
        "items": [_row(r) for r in rows],
    }


@router.get("/stats")
def stats(_: dict = Depends(auth.require_admin)):
    conn = db.get_conn()
    one = lambda sql, a=(): conn.execute(sql, a).fetchone()["c"]
    data = {
        "users": one("SELECT COUNT(*) c FROM users"),
        "active": one("SELECT COUNT(*) c FROM users WHERE status='active'"),
        "disabled": one("SELECT COUNT(*) c FROM users WHERE status='disabled'"),
        "admins": one("SELECT COUNT(*) c FROM users WHERE role IN ('admin','superadmin')"),
        "unbound": one("SELECT COUNT(*) c FROM users WHERE member_id IS NULL OR member_id=''"),
        "members": one("SELECT COUNT(*) c FROM members"),
        "unclaimed_members": one(
            "SELECT COUNT(*) c FROM members m WHERE NOT EXISTS "
            "(SELECT 1 FROM users u WHERE u.member_id = m.id)"
        ),
        "needs": one("SELECT COUNT(*) c FROM needs"),
    }
    conn.close()
    return data


@router.get("/unbound-members")
def unbound_members(_: dict = Depends(auth.require_admin)):
    """还没被任何账号认领的档案，供「新增用户」时绑定。"""
    conn = db.get_conn()
    rows = conn.execute(
        """SELECT m.id, m.name, m.role, m.company FROM members m
           WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.member_id = m.id)
           ORDER BY m.name"""
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


@router.post("/users")
def create_user(req: CreateUserRequest, admin: dict = Depends(auth.require_admin)):
    username = req.username.strip()
    if len(username) < 3:
        raise HTTPException(400, "账号至少 3 位")
    if not USERNAME_RE.match(username):
        raise HTTPException(400, "账号只能用字母、数字和 _ . @ + -，长度 3–40 位")
    problem = auth.password_problem(req.password)
    if problem:
        raise HTTPException(400, problem)
    if req.role not in ("superadmin", "admin", "member"):
        raise HTTPException(400, "role 只能是 superadmin、admin 或 member")

    if req.role == auth.ROLE_SUPERADMIN and not auth.can_manage_superadmins(admin):
        raise HTTPException(403, "只有站点所有者可以分配超级管理员")
    if req.role == auth.ROLE_ADMIN and not auth.is_superadmin(admin):
        raise HTTPException(403, "没有创建管理员账号的权限")
    conn = db.get_conn()
    if req.role == auth.ROLE_SUPERADMIN:
        count = conn.execute("SELECT COUNT(*) c FROM users WHERE role=?", (auth.ROLE_SUPERADMIN,)).fetchone()["c"]
        if count >= auth.MAX_SUPERADMINS:
            conn.close()
            raise HTTPException(409, "超级管理员最多 10 位")
    if conn.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
        conn.close()
        raise HTTPException(409, "这个账号已存在")

    mid = req.member_id.strip()
    if mid:
        if not conn.execute("SELECT 1 FROM members WHERE id=?", (mid,)).fetchone():
            conn.close()
            raise HTTPException(404, "要绑定的档案不存在")
        if conn.execute("SELECT 1 FROM users WHERE member_id=?", (mid,)).fetchone():
            conn.close()
            raise HTTPException(409, "这份档案已经绑了别的账号")
    elif req.name.strip():
        name = req.name.strip()[:20]
        mid = _unique_member_id(conn, name)
        n = conn.execute("SELECT COUNT(*) c FROM members").fetchone()["c"]
        conn.execute(
            """INSERT INTO members (id,name,alias,role,industry,company,bio,tags,provides,needs,events,color,source_path,updated_at,contact,visibility)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (mid, name, "", "", "", "", "", db.to_json_field([]), db.to_json_field([]),
             db.to_json_field([]), db.to_json_field([]), PALETTE[n % len(PALETTE)], "",
             db.now(), "", "public"),
        )
    else:
        mid = ""

    uid = "u-" + uuid.uuid4().hex[:12]
    pw_hash, salt = auth.hash_password(req.password)
    ts = db.now()
    conn.execute(
        """INSERT INTO users (id,username,password_hash,salt,role,status,member_id,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?)""",
        (uid, username, pw_hash, salt, req.role, auth.STATUS_ACTIVE, mid, ts, ts),
    )
    conn.commit()
    row = conn.execute(USER_SELECT + " WHERE u.id=?", (uid,)).fetchone()
    conn.close()
    return _row(row)


@router.patch("/users/{uid}")
@coordinated
def update_user(uid: str, req: UpdateUserRequest, admin: dict = Depends(auth.require_admin)):
    conn = db.get_conn()
    target = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not target:
        conn.close()
        raise HTTPException(404, "用户不存在")

    _protect_account(conn, admin, target)
    if req.role is not None and req.role != target["role"]:
        if auth.ROLE_SUPERADMIN in (req.role, target["role"]):
            if not auth.can_manage_superadmins(admin):
                conn.close()
                raise HTTPException(403, "只有站点所有者可以分配或撤销超级管理员")
        elif not auth.is_superadmin(admin):
            conn.close()
            raise HTTPException(403, "没有修改账号角色的权限")
    fields: dict = {}

    if req.username is not None:
        username = req.username.strip()
        if not USERNAME_RE.match(username):
            conn.close()
            raise HTTPException(400, "账号格式不合法")
        if conn.execute("SELECT 1 FROM users WHERE username=? AND id<>?", (username, uid)).fetchone():
            conn.close()
            raise HTTPException(409, "这个账号已被占用")
        fields["username"] = username

    if req.password:
        problem = auth.password_problem(req.password)
        if problem:
            conn.close()
            raise HTTPException(400, problem)
        fields["password_hash"], fields["salt"] = auth.hash_password(req.password)

    if req.role is not None:
        if req.role not in ("superadmin", "admin", "member"):
            conn.close()
            raise HTTPException(400, "role 只能是 superadmin、admin 或 member")
        if req.role == auth.ROLE_SUPERADMIN and target["role"] != auth.ROLE_SUPERADMIN:
            count = conn.execute("SELECT COUNT(*) c FROM users WHERE role=?", (auth.ROLE_SUPERADMIN,)).fetchone()["c"]
            if count >= auth.MAX_SUPERADMINS:
                conn.close()
                raise HTTPException(409, "超级管理员最多 10 位")
        # 别把最后一个管理员降级，否则没人能进管理台了
        if target["role"] in ("admin", "superadmin") and req.role == "member":
            left = conn.execute(
                "SELECT COUNT(*) c FROM users WHERE role IN ('admin','superadmin') AND status='active' AND id<>?", (uid,)
            ).fetchone()["c"]
            if left == 0:
                conn.close()
                raise HTTPException(400, "这是最后一个管理员，不能降级")
        fields["role"] = req.role

    if req.status is not None:
        if req.status not in ("active", "disabled"):
            conn.close()
            raise HTTPException(400, "status 只能是 active 或 disabled")
        if target["id"] == admin["id"] and req.status == "disabled":
            conn.close()
            raise HTTPException(400, "不能禁用自己")
        fields["status"] = req.status

    if req.member_id is not None:
        mid = req.member_id.strip()
        if mid:
            if not conn.execute("SELECT 1 FROM members WHERE id=?", (mid,)).fetchone():
                conn.close()
                raise HTTPException(404, "要绑定的档案不存在")
            dup = conn.execute("SELECT 1 FROM users WHERE member_id=? AND id<>?", (mid, uid)).fetchone()
            if dup:
                conn.close()
                raise HTTPException(409, "这份档案已经绑了别的账号")
        fields["member_id"] = mid or None

    if not fields:
        conn.close()
        raise HTTPException(400, "没有要更新的内容")

    fields["updated_at"] = db.now()
    sets = ", ".join(f"{k}=?" for k in fields)
    conn.execute(f"UPDATE users SET {sets} WHERE id=?", (*fields.values(), uid))

    if fields.get('status')=='disabled' or ('member_id' in fields and fields['member_id']!=target['member_id']):
        conn.execute("UPDATE profile_reviews SET status='cancelled',reviewed_at=? WHERE user_id=? AND status='pending'",(db.now(),uid))
    # 改密码或被禁用时，把已登录的会话全部踢掉
    if "password_hash" in fields or fields.get("status") == "disabled":
        conn.execute("DELETE FROM sessions WHERE user_id=?", (uid,))

    conn.commit()
    row = conn.execute(USER_SELECT + " WHERE u.id=?", (uid,)).fetchone()
    conn.close()
    return _row(row)


@router.post("/users/{uid}/reset-token")
def create_reset_token(uid: str, admin: dict = Depends(auth.require_admin)):
    """生成一次性密码重置令牌。

    明文只在这里返回一次，库里只存 sha256 摘要；同一用户只保留最新一个未用令牌。
    走线下发给本人，避免引入邮件服务。
    """
    conn = db.get_conn()
    target = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not target:
        conn.close()
        raise HTTPException(404, "用户不存在")
    _protect_account(conn, admin, target)
    conn.execute("DELETE FROM password_resets WHERE user_id=? AND used_at IS NULL", (uid,))
    conn.commit()
    conn.close()

    token, expires_at = auth.issue_reset_token(uid, admin["id"])
    return {
        "ok": True,
        "username": target["username"],
        "token": token,
        "expires_at": expires_at,
        "hint": "令牌 24 小时内有效、只能用一次；重置后该账号所有旧会话会立即失效。",
    }


@router.delete("/users/{uid}")
@coordinated
def delete_user(uid: str, admin: dict = Depends(auth.require_admin)):
    """删除登录账号（不动成员档案与知识库页面）。有业务记录的一律拒绝，改用禁用。"""
    if uid == admin["id"]:
        raise HTTPException(400, "不能删除自己；要停用请让另一个管理员操作，或先禁用")

    conn = db.get_conn()
    target = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not target:
        conn.close()
        raise HTTPException(404, "用户不存在")

    _protect_account(conn, admin, target)
    if target["role"] == auth.ROLE_ADMIN and target["status"] == auth.STATUS_ACTIVE:
        others = conn.execute(
            "SELECT COUNT(*) c FROM users WHERE role IN ('admin','superadmin') AND status=? AND id<>?",
            (auth.STATUS_ACTIVE, uid),
        ).fetchone()["c"]
        if others == 0:
            conn.close()
            raise HTTPException(400, "这是最后一个启用的管理员，删了没人能进后台")

    member_id = target["member_id"] or ""
    need_count = conn.execute(
        "SELECT COUNT(*) c FROM needs WHERE author_id=?", (member_id,)
    ).fetchone()["c"] if member_id else 0
    claim_count = conn.execute(
        "SELECT COUNT(*) c FROM claims WHERE user_id=?", (uid,)
    ).fetchone()["c"]
    if need_count or claim_count:
        conn.close()
        raise HTTPException(
            409,
            f"这个账号有 {need_count} 条需求、{claim_count} 条对接申请，删掉会让历史记录失去作者。"
            "请改用「禁用」：账号登不上，但档案和知识库都保留。",
        )

    conn.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    conn.execute("DELETE FROM password_resets WHERE user_id=?", (uid,))
    conn.execute("UPDATE profile_reviews SET status='cancelled',reviewed_at=? WHERE user_id=? AND status='pending'",(db.now(),uid))
    conn.execute("DELETE FROM users WHERE id=?", (uid,))
    conn.commit()
    conn.close()
    return {"ok": True, "username": target["username"], "member_kept": bool(member_id)}
