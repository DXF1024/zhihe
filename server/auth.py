"""认证与会话。

设计取舍：
- 密码用标准库 pbkdf2-hmac-sha256，不引第三方依赖；20 万轮，单次校验约 60ms。
- 会话用**服务端表 + HttpOnly Cookie**，不用 JWT。
  理由：同源部署，cookie 最省事；HttpOnly 让前端 JS 拿不到凭据，XSS 也偷不走；
  服务端可随时吊销（禁用用户要立刻踢下线，JWT 做不到，除非再维护一份黑名单）。
- 被禁用的用户即使拿着有效 token 也会被判定为未登录。
"""

import hashlib
import hmac
import os
import secrets
import time
import uuid
from typing import Any

from fastapi import Depends, HTTPException, Request, Response

import db

SESSION_COOKIE = "tea_session"
SESSION_DAYS = 7
PBKDF2_ROUNDS = 200_000

# 登录限流：同一账号 10 分钟内 5 次失败就锁；同一 IP 阈值放宽，
# 只用来挡「换着账号撞库」的分布式猜测，避免一个人打错密码把整个 NAT 出口锁死。
MAX_USER_FAILS = 5
MAX_IP_FAILS = 50
ATTEMPT_WINDOW = 10 * 60          # 秒
RESET_TOKEN_SECONDS = 24 * 3600   # 重置令牌有效期

ROLE_ADMIN = "admin"
ROLE_SUPERADMIN = "superadmin"
ROLE_MEMBER = "member"
MAX_SUPERADMINS = 10
STATUS_ACTIVE = "active"
STATUS_DISABLED = "disabled"


# ---------------- 密码 ----------------

def hash_password(password: str, salt: str | None = None) -> tuple[str, str]:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), bytes.fromhex(salt), PBKDF2_ROUNDS
    )
    return digest.hex(), salt


def verify_password(password: str, password_hash: str, salt: str) -> bool:
    calc, _ = hash_password(password, salt)
    return hmac.compare_digest(calc, password_hash)


WEAK_PASSWORDS = {
    "123456", "12345678", "123456789", "11111111", "password", "password1",
    "admin123", "admin1234", "demo1234", "qwerty123", "abc12345", "88888888",
}


def password_problem(password: str) -> str:
    """基础校验（后台重置/创建账号仍可用 6 位，兼容历史）。"""
    if len(password) < 8:
        return "密码至少 8 位"
    if len(password) > 64:
        return "密码不能超过 64 位"
    if password.lower() in WEAK_PASSWORDS or password.isdigit():
        return "请使用非常见的字母数字组合密码"
    return ""


def strong_password_problem(password: str) -> str:
    """自助注册 / 找回密码：至少 8 位，拒绝常见弱口令和纯数字。"""
    problem = password_problem(password)
    if problem:
        return problem
    if len(password) < 8:
        return "密码至少 8 位"
    if password.lower() in WEAK_PASSWORDS or password.isdigit():
        return "这个密码太常见，换一个字母加数字的组合"
    return ""


# ---------------- 会话 ----------------

def create_session(user_id: str, request: Request, response: Response) -> str:
    token = secrets.token_urlsafe(32)
    conn = db.get_conn()
    conn.execute("DELETE FROM sessions WHERE expires_at < ?", (db.now(),))
    conn.execute(
        "INSERT INTO sessions (token,user_id,created_at,expires_at,ip,user_agent) VALUES (?,?,?,?,?,?)",
        (
            token, user_id, db.now(), db.days_from_now(SESSION_DAYS),
            (request.client.host if request.client else "") or "",
            (request.headers.get("user-agent") or "")[:200],
        ),
    )
    # 同一账号只保留最近 10 个会话，减少 token 被长期留存的攻击面
    conn.execute(
        "DELETE FROM sessions WHERE user_id=? AND token NOT IN "
        "(SELECT token FROM sessions WHERE user_id=? ORDER BY created_at DESC LIMIT 10)",
        (user_id, user_id),
    )
    conn.execute("UPDATE users SET last_login_at=? WHERE id=?", (db.now(), user_id))
    conn.commit()
    conn.close()

    response.set_cookie(
        key=SESSION_COOKIE,
        value=token,
        max_age=SESSION_DAYS * 24 * 3600,
        httponly=True,      # 前端 JS 读不到，防 XSS 窃取
        samesite="lax",     # 跨站表单提交不带 cookie，防 CSRF
        secure=cookie_secure(),  # COOKIE_SECURE=1 时发 Secure，上线 https 必须打开
        path="/",
    )
    return token


def destroy_session(request: Request, response: Response):
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        conn = db.get_conn()
        conn.execute("DELETE FROM sessions WHERE token=?", (token,))
        conn.commit()
        conn.close()
    response.delete_cookie(SESSION_COOKIE, path="/")


# ---------------- 当前用户 ----------------

def _user_public(row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "username": row["username"],
        "role": row["role"],
        "status": row["status"],
        "member_id": row["member_id"],
        "last_login_at": row["last_login_at"],
        "created_at": row["created_at"],
    }


def optional_user(request: Request) -> dict[str, Any] | None:
    """有有效 cookie 就返回用户，否则 None。不抛异常，供页面探测用。"""
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None

    conn = db.get_conn()
    row = conn.execute(
        "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id "
        "WHERE s.token=? AND s.expires_at > ?",
        (token, db.now()),
    ).fetchone()
    conn.close()

    if not row:
        return None
    if row["status"] != STATUS_ACTIVE:
        return None      # 账号被禁用，旧 token 立即失效
    return _user_public(row)


def require_user(user: dict | None = Depends(optional_user)) -> dict[str, Any]:
    if not user:
        raise HTTPException(401, "请先登录")
    return user


def is_admin(user) -> bool:
    return bool(user and user.get('role') in (ROLE_ADMIN, ROLE_SUPERADMIN))


def is_superadmin(user) -> bool:
    return bool(user and user.get('role') == ROLE_SUPERADMIN)


def can_manage_superadmins(user) -> bool:
    """Only the designated owner may grant or revoke the superadmin role."""
    if not is_superadmin(user):
        return False
    with db.connection() as conn:
        owner = conn.execute("SELECT value FROM instance_settings WHERE key='owner_id'").fetchone()
    return bool(owner and owner["value"] == user.get("id"))


def require_superadmin(user: dict = Depends(require_user)) -> dict[str, Any]:
    if not is_superadmin(user):
        raise HTTPException(403, "需要超级管理员权限")
    return user


def require_admin(user: dict = Depends(require_user)) -> dict[str, Any]:
    if not is_admin(user):
        raise HTTPException(403, "需要管理员权限")
    return user


def current_admin(request: Request) -> dict[str, Any]:
    """Recheck long-running operations against the current session and role."""
    return require_admin(require_user(optional_user(request)))


# ---------------- 档案 ----------------

def load_member(member_id: str | None) -> dict | None:
    if not member_id:
        return None
    conn = db.get_conn()
    row = conn.execute("SELECT * FROM members WHERE id=?", (member_id,)).fetchone()
    conn.close()
    return db.row_to_dict(row)


# ---------------- cookie 安全开关 ----------------

def cookie_secure() -> bool:
    """COOKIE_SECURE=1/true/yes/on 时给会话 cookie 加 Secure。

    默认开启；仅本地 HTTP 开发时显式设 COOKIE_SECURE=0。
    也可以由 nginx 反代 + 环境变量注入，不用改代码。
    """
    v = (os.getenv("COOKIE_SECURE") or "1").strip().lower()
    return v in {"1", "true", "yes", "on"}


# ---------------- 登录限流 ----------------

def client_ip(request: Request) -> str:
    return (request.client.host if request.client else "") or ""


def _attempt_keys(username: str, request: Request) -> list[str]:
    keys = ["ip:" + client_ip(request)]
    name = (username or "").strip().lower()
    if name:
        keys.insert(0, "user:" + name + ":" + client_ip(request))
    return keys


def lock_seconds(username: str, request: Request, scope: str = "login") -> int:
    """还要锁多少秒，0 表示可以继续尝试。

    锁的判定是「窗口内失败数 >= 阈值」，不是「上次失败后等 N 秒」——
    滑窗对持续爆破更有效，也不会因为一次成功就把攻击者的进度清零。
    """
    now = int(time.time())
    keys = _attempt_keys(username, request)
    marks = ",".join("?" for _ in keys)
    conn = db.get_conn()
    rows = conn.execute(
        f"SELECT key, COUNT(*) AS n, MIN(created_ts) AS first_ts FROM login_attempts "
        f"WHERE scope=? AND created_ts > ? AND key IN ({marks}) GROUP BY key",
        (scope, now - ATTEMPT_WINDOW, *keys),
    ).fetchall()
    conn.close()

    limits = {"user": MAX_USER_FAILS, "ip": MAX_IP_FAILS}
    for r in rows:
        kind = str(r["key"]).split(":", 1)[0]
        if r["n"] >= limits.get(kind, MAX_USER_FAILS):
            return max(1, int(r["first_ts"]) + ATTEMPT_WINDOW - now)
    return 0


def record_failure(username: str, request: Request, scope: str = "login"):
    now = int(time.time())
    conn = db.get_conn()
    # 顺手清掉早就过窗的记录，表不会无限长
    conn.execute("DELETE FROM login_attempts WHERE created_ts < ?", (now - ATTEMPT_WINDOW * 3,))
    conn.executemany(
        "INSERT INTO login_attempts (scope,key,created_ts) VALUES (?,?,?)",
        [(scope, k, now) for k in _attempt_keys(username, request)],
    )
    conn.commit()
    conn.close()


def clear_failures(username: str, request: Request, scope: str = "login"):
    keys = [k for k in _attempt_keys(username, request) if not k.startswith("ip:")]
    conn = db.get_conn()
    conn.executemany(
        "DELETE FROM login_attempts WHERE scope=? AND key=?",
        [(scope, k) for k in keys],
    )
    conn.commit()
    conn.close()


# ---------------- 一次性密码重置令牌 ----------------

def issue_reset_token(user_id: str, created_by: str) -> tuple[str, str]:
    """生成一个 24 小时有效、只能用一次的重置令牌。库里只存 sha256 摘要。"""
    token = secrets.token_urlsafe(24)
    digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
    expires_at = db.from_now(RESET_TOKEN_SECONDS)
    conn = db.get_conn()
    conn.execute("DELETE FROM password_resets WHERE expires_at < ?", (db.from_now(-RESET_TOKEN_SECONDS * 7),))
    conn.execute(
        "INSERT INTO password_resets (id,user_id,token_hash,expires_at,used_at,created_at,created_by) "
        "VALUES (?,?,?,?,NULL,?,?)",
        ("pr-" + uuid.uuid4().hex[:12], user_id, digest, expires_at, db.now(), created_by),
    )
    conn.commit()
    conn.close()
    return token, expires_at


def consume_reset_token(token: str) -> str | None:
    """校验并立即作废令牌，返回 user_id；无效/过期/已用都返回 None。"""
    token = (token or "").strip()
    if not token:
        return None
    digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
    conn = db.get_conn()
    conn.execute("BEGIN IMMEDIATE")
    row = conn.execute("SELECT * FROM password_resets WHERE token_hash=?", (digest,)).fetchone()
    if not row or row["used_at"] or row["expires_at"] <= db.now():
        conn.close()
        return None
    updated = conn.execute("UPDATE password_resets SET used_at=? WHERE id=? AND used_at IS NULL", (db.now(), row["id"]))
    if not updated.rowcount:
        conn.close()
        return None
    conn.commit()
    conn.close()
    return row["user_id"]


def reset_password_with_token(token: str, password: str) -> dict | None:
    """令牌消费、改密与撤销旧会话在同一事务，失败则全部回滚。"""
    digest = hashlib.sha256((token or "").strip().encode()).hexdigest()
    password_hash, salt = hash_password(password)
    with db.connection() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT r.id,r.user_id,u.username FROM password_resets r JOIN users u ON u.id=r.user_id WHERE r.token_hash=? AND r.used_at IS NULL AND r.expires_at>?", (digest, db.now())).fetchone()
        if not row: return None
        conn.execute("UPDATE password_resets SET used_at=? WHERE id=?", (db.now(), row["id"]))
        conn.execute("UPDATE users SET password_hash=?,salt=?,updated_at=? WHERE id=?", (password_hash,salt,db.now(),row["user_id"]))
        conn.execute("DELETE FROM sessions WHERE user_id=?", (row["user_id"],))
        conn.commit()
        return {"username": row["username"]}
