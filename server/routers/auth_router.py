"""注册、登录、登出、当前用户、我的档案。"""

import os
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

import auth
import access
import db
import member_fields
import member_to_vault
import ratelimit
import legal_service as legal
import captcha_service

router = APIRouter(prefix="/api/auth", tags=["auth"])

# 与 sync_members.py 用同一套色板，保证新注册的人和 vault 里的人是同一套视觉
PALETTE = ["#2E6B56", "#B4611F", "#38536E", "#7A5C8E", "#A6402F", "#3F6B4A", "#8A5A2B", "#4A6B7C"]

USERNAME_RE = re.compile(r"^[A-Za-z0-9_.@+-]{3,40}$")


# ---------------- 入参 ----------------

class RegisterRequest(legal.Acceptance):
    invite_code: str = Field(min_length=8, max_length=200)
    # 长度校验放在函数里做，pydantic 的 422 返回的是英文数组，前端没法直接展示
    username: str = Field(max_length=40)
    password: str = Field(max_length=64)
    name: str = Field(max_length=20)
    role: str = Field(default="", max_length=100) # 身份，选填
    bio: str = Field(default="", max_length=2000) # 一句话介绍
    provides: list[str] = []    # 能提供什么
    needs: list[str] = []       # 正在找什么


class LoginRequest(legal.Acceptance):
    username: str = Field(max_length=40)
    password: str = Field(max_length=64)
    captcha_id: str = Field(max_length=100)
    captcha_code: str = Field(max_length=10)


class ResetPasswordRequest(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(max_length=64)


# 账号不存在时也跑一遍 PBKDF2，抹掉「查账号存在性」的时间差
_DUMMY_HASH, _DUMMY_SALT = auth.hash_password("timing-equalizer")


@router.get("/captcha")
def captcha(request: Request, response: Response):
    ip = (request.client.host if request.client else "") or "unknown"
    allowed, wait = ratelimit.hit(f"captcha:{ip}", limit=30, window_seconds=60)
    if not allowed:
        raise HTTPException(429, "验证码获取太频繁，请稍后再试", headers={"Retry-After": str(wait)})
    response.headers["Cache-Control"] = "no-store"
    return captcha_service.issue()


class ProfileRequest(BaseModel):
    name: str | None = None
    alias: str | None = None
    role: str | None = None
    industry: str | None = None
    company: str | None = None
    bio: str | None = None
    contact: str | None = None
    visibility: str | None = None
    tags: list[str] | None = None
    provides: list[str] | None = None
    needs: list[str] | None = None



def _push_profile_to_vault(member_id: str) -> dict:
    """档案保存后写回 vault 人物页并触发重建，让知识库跟着变。"""
    try:
        rel, changed = member_to_vault.sync_member_to_vault(member_id, with_changed=True)
    except Exception as e:  # 写回失败不该让保存整体失败
        import logging, request_guard
        logging.getLogger('zhihe.errors').error('profile_sync_failed trace=%s type=%s', request_guard.TRACE_ID.get(), type(e).__name__)
        return {"synced": False, "error": "资料同步失败，请联系管理员"}
    if not rel:
        return {"synced": False, "error": "找不到成员档案"}
    if not changed:
        return {"synced": True, "path": rel, "changed": False, "rebuild": None}
    rebuild = None
    try:
        from routers import ingest
        rebuild = ingest.start_rebuild()
    except Exception:
        pass
    return {"synced": True, "path": rel, "changed": True, "rebuild": rebuild}


# ---------------- 工具 ----------------

def _clean_list(values: list[str] | None, limit: int = 12) -> list[str]:
    if not values:
        return []
    out, seen = [], set()
    for v in values:
        v = str(v).strip()[:24]
        if v and v not in seen:
            seen.add(v)
            out.append(v)
        if len(out) >= limit:
            break
    return out


def _unique_member_id(conn, name: str) -> str:
    safe = re.sub(r"[^\w\u4e00-\u9fff.-]", "", re.sub(r"\s+", "", str(name or "")))[:40] or "member"
    base = "m-" + safe
    mid, n = base, 2
    while conn.execute("SELECT 1 FROM members WHERE id=?", (mid,)).fetchone():
        mid = f"{base}-{n}"
        n += 1
    return mid


def _pick_color(conn) -> str:
    n = conn.execute("SELECT COUNT(*) c FROM members").fetchone()["c"]
    return PALETTE[n % len(PALETTE)]


def _profile_payload(user: dict) -> dict:
    member = auth.load_member(user.get("member_id"))
    conn = db.get_conn()
    mine = conn.execute(
        "SELECT COUNT(*) c FROM needs WHERE author_id=?", (user.get("member_id") or "",)
    ).fetchone()["c"]
    # 我申请的对接被采纳了、但我还没看过 → 需要显眼提示
    alerts = conn.execute(
        """SELECT COUNT(*) c FROM claims
           WHERE user_id=? AND status='accepted' AND (seen_at IS NULL OR seen_at='')""",
        (user["id"],),
    ).fetchone()["c"]
    conn.close()
    return {
        "user": user,
        "member": member,
        "need_count": mine,
        "claim_alerts": alerts,
        "can_export_card": access.has(user, "feature:card", "export"),
        "can_access_kb": access.can_access_kb(user),
        "can_manage_superadmins": auth.can_manage_superadmins(user),
    }


# ---------------- 注册 / 登录 / 登出 ----------------

@router.post("/register")
def register(req: RegisterRequest, request: Request, response: Response):
    policy = legal.validate(req)
    ip = auth.client_ip(request)
    limit = int(os.getenv("REGISTER_LIMIT_PER_HOUR") or 10)
    allowed, wait = ratelimit.hit(f"register:{ip}", limit=limit, window_seconds=3600)
    if not allowed:
        raise HTTPException(429, f"注册太频繁，请 {max(wait // 60, 1)} 分钟后再试")
    username = req.username.strip()
    name = req.name.strip()

    if len(username) < 3:
        raise HTTPException(400, "账号至少 3 位")
    if not USERNAME_RE.match(username):
        raise HTTPException(400, "账号只能用字母、数字和 _ . @ + -，长度 3–40 位")
    problem = auth.strong_password_problem(req.password)
    if problem:
        raise HTTPException(400, problem)
    if not name:
        raise HTTPException(400, "请填写姓名")

    conn = db.get_conn()
    if conn.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
        conn.close()
        raise HTTPException(409, "这个账号已经被注册了")

    import hashlib
    invite_hash = hashlib.sha256(req.invite_code.strip().encode()).hexdigest()
    conn.execute("BEGIN IMMEDIATE")
    if conn.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
        conn.close()
        raise HTTPException(409, "这个账号已经被注册了")
    invite = conn.execute("SELECT * FROM invitations WHERE token_hash=? AND used_at='' AND revoked_at='' AND expires_at>?", (invite_hash, db.now())).fetchone()
    if not invite:
        conn.close()
        raise HTTPException(400, "邀请码无效或已过期")

    # 同名档案已存在时不自动绑定：社区是实名制，但线上没法验证「你是你」，
    # 自动绑定等于让任何人冒名顶替。交给管理员在后台手动关联。
    if conn.execute("SELECT 1 FROM members WHERE name=?", (name,)).fetchone():
        conn.close()
        raise HTTPException(409, f"「{name}」已经在成员档案里了。如果是你本人，请联系管理员绑定账号")

    uid = "u-" + uuid.uuid4().hex[:12]
    mid = _unique_member_id(conn, name)
    pw_hash, salt = auth.hash_password(req.password)
    ts = db.now()

    conn.execute(
        """INSERT INTO members (id,name,alias,role,industry,company,bio,tags,provides,needs,events,color,source_path,updated_at,contact,visibility)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            mid, name, "", req.role.strip()[:20], "", "", req.bio.strip()[:200],
            db.to_json_field([]), db.to_json_field(_clean_list(req.provides)),
            db.to_json_field(_clean_list(req.needs)), db.to_json_field([]),
            _pick_color(conn), "", ts, "", "public",
        ),
    )
    conn.execute(
        """INSERT INTO users (id,username,password_hash,salt,role,status,member_id,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?)""",
        (uid, username, pw_hash, salt, auth.ROLE_MEMBER, auth.STATUS_ACTIVE, mid, ts, ts),
    )
    conn.execute("UPDATE invitations SET used_by=?, used_at=? WHERE id=?", (uid, ts, invite["id"]))
    try:
        legal.record(conn, 'user:' + uid, policy, request, 'register')
    except Exception:
        conn.rollback()
        conn.close()
        raise
    conn.commit()
    row = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    conn.close()

    import access
    access.audit(request, auth._user_public(row), "register", "invitation:" + invite["id"])
    user = auth._user_public(row)
    auth.create_session(uid, request, response)
    return _profile_payload(user)


@router.post("/login")
def login(req: LoginRequest, request: Request, response: Response):
    policy = legal.validate(req)
    username = req.username.strip()

    if not captcha_service.verify(req.captcha_id, req.captcha_code):
        raise HTTPException(400, "验证码错误或已过期，请换一张重试")

    wait = auth.lock_seconds(username, request)
    if wait:
        raise HTTPException(
            429,
            f"失败次数太多，请 {max(1, (wait + 59) // 60)} 分钟后再试",
            headers={"Retry-After": str(wait)},
        )

    conn = db.get_conn()
    row = conn.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
    conn.close()

    if not row:
        auth.verify_password(req.password, _DUMMY_HASH, _DUMMY_SALT)
        auth.record_failure(username, request)
        raise HTTPException(401, "账号或密码不对")
    if not auth.verify_password(req.password, row["password_hash"], row["salt"]):
        auth.record_failure(username, request)
        raise HTTPException(401, "账号或密码不对")
    if row["status"] != auth.STATUS_ACTIVE:
        raise HTTPException(403, "这个账号已被禁用，请联系管理员")

    auth.clear_failures(username, request)
    with db.connection() as conn:
        legal.record(conn, 'user:' + row['id'], policy, request, 'login')
        conn.commit()
    auth.create_session(row["id"], request, response)
    return _profile_payload(auth._user_public(row))


@router.post("/reset-password")
def reset_password(req: ResetPasswordRequest, request: Request):
    """用管理员生成的一次性令牌设置新密码，不需要登录。"""
    wait = auth.lock_seconds("", request, scope="reset")
    if wait:
        raise HTTPException(
            429,
            f"尝试次数太多，请 {max(1, (wait + 59) // 60)} 分钟后再试",
            headers={"Retry-After": str(wait)},
        )

    problem = auth.strong_password_problem(req.password)
    if problem:
        raise HTTPException(400, problem)

    result = auth.reset_password_with_token(req.token, req.password)
    if not result:
        auth.record_failure("", request, scope="reset")
        raise HTTPException(400, "令牌无效或已过期，请让管理员重新生成")
    return {"ok": True, **result}


@router.post("/logout")
def logout(request: Request, response: Response):
    auth.destroy_session(request, response)
    return {"ok": True}


@router.get("/me")
def me(request: Request):
    user = auth.optional_user(request)
    if not user:
        raise HTTPException(401, "未登录")
    return _profile_payload(user)


# ---------------- 我的档案 ----------------

@router.patch("/profile")
def update_profile(req: ProfileRequest, user: dict = Depends(auth.require_user)):
    import profiles
    import access
    fields = req.model_dump(exclude_none=True)
    mid = user.get("member_id")
    if not mid:
        raise HTTPException(400, "请联系管理员绑定成员档案")
    if not auth.is_admin(user):
        allowed, wait = ratelimit.hit(f"profile:{user['id']}", limit=10, window_seconds=3600)
        if not allowed: raise HTTPException(429, "提交太频繁，请稍后再试")
        rid = profiles.submit(user, mid, fields)
        access.audit(None, user, "profile_submit", rid)
        return _profile_payload(user) | {"review": {"id": rid, "status": "pending"}}
    vault = profiles.apply(mid, fields)
    return _profile_payload(user) | {"vault": vault}


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1,max_length=64)
    new_password: str = Field(min_length=8,max_length=64)


@router.post('/change-password')
def change_password(req: ChangePasswordRequest, response: Response, user: dict = Depends(auth.require_user)):
    allowed,_=ratelimit.hit('change-password:'+user['id'],limit=5,window_seconds=600)
    if not allowed: raise HTTPException(429,'尝试过于频繁，请十分钟后再试')
    problem=auth.strong_password_problem(req.new_password)
    if problem: raise HTTPException(400,problem)
    if req.current_password==req.new_password: raise HTTPException(400,'新密码不能与原密码相同')
    with db.connection() as conn:
        conn.execute('BEGIN IMMEDIATE')
        row=conn.execute("SELECT * FROM users WHERE id=? AND status='active'",(user['id'],)).fetchone()
        if not row or not auth.verify_password(req.current_password,row['password_hash'],row['salt']):
            raise HTTPException(400,'当前密码不正确')
        digest,salt=auth.hash_password(req.new_password)
        conn.execute('UPDATE users SET password_hash=?,salt=?,updated_at=? WHERE id=?',(digest,salt,db.now(),user['id']))
        conn.execute('DELETE FROM sessions WHERE user_id=?',(user['id'],))
        conn.execute('DELETE FROM password_resets WHERE user_id=?',(user['id'],))
        conn.commit()
    response.delete_cookie(auth.SESSION_COOKIE,path='/')
    return {'ok':True,'message':'密码已修改，请重新登录'}
