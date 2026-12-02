"""首次启动时补一个管理员账号。

不这样做的话，装好系统会卡在「没有账号能登录」——注册接口只会造普通成员，
而管理台需要 admin。只在 users 表为空时执行一次，之后跑多少次都不会重复创建。

空库首次启动必须通过 ADMIN_PASSWORD 配置强口令，不创建默认口令或演示账号。
"""

import os
import uuid

import auth
import db


def ensure_seed_accounts() -> list[str]:
    conn = db.get_conn()
    if conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"] > 0:
        conn.close()
        return []

    password = os.getenv("ADMIN_PASSWORD", "")
    if auth.strong_password_problem(password):
        conn.close()
        raise RuntimeError("首次启动必须配置强 ADMIN_PASSWORD（至少8位，不能为常见弱口令）")
    username = os.getenv("ADMIN_USERNAME") or "admin"
    uid = "u-" + username
    stamp = db.now()
    password_hash, salt = auth.hash_password(password)
    try:
        with conn:
            mid = "m-" + uuid.uuid4().hex
            conn.execute(
                "INSERT INTO members (id,name,role,visibility,updated_at) VALUES (?,?,?,?,?)",
                (mid, "站点管理员", "管理员", "private", stamp),
            )
            conn.execute(
                """INSERT INTO users (id,username,password_hash,salt,role,status,member_id,created_at,updated_at)
                   VALUES (?,?,?,?,?,?,?,?,?)""",
                (uid, username, password_hash, salt, auth.ROLE_SUPERADMIN, auth.STATUS_ACTIVE, mid, stamp, stamp),
            )
            conn.execute("INSERT INTO instance_settings (key,value) VALUES ('owner_id',?)", (uid,))
    finally:
        conn.close()
    return [username]
