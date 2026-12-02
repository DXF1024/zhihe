"""站内通知：写一条给某个用户，或广播给所有管理员。

通知只是"待办/提醒"，不承担聊天。link 用 `need:<id>` / `member:<id>` 这种短格式，
前端负责打开对应详情；这样通知本身不依赖前端路由。
"""

import json
from datetime import datetime, timezone

import db


def push(user_id: str, type_: str, title: str, body: str = "", link: str = "", meta: dict | None = None) -> int | None:
    if not user_id:
        return None
    conn = db.get_conn()
    cur = conn.execute(
        "INSERT INTO notifications (user_id,type,title,body,link,meta,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)",
        (user_id, type_, title, body, link, json.dumps(meta or {}, ensure_ascii=False), db.now(), datetime.now(timezone.utc).isoformat(timespec="microseconds")),
    )
    conn.commit()
    nid = cur.lastrowid
    conn.close()
    return nid


def user_ids_for_member(member_id: str) -> list[str]:
    if not member_id:
        return []
    conn = db.get_conn()
    rows = conn.execute("SELECT id FROM users WHERE member_id=?", (member_id,)).fetchall()
    conn.close()
    return [r["id"] for r in rows]


def user_ids_for_admins() -> list[str]:
    conn = db.get_conn()
    rows = conn.execute("SELECT id FROM users WHERE role IN ('admin','superadmin') AND status='active'").fetchall()
    conn.close()
    return [r["id"] for r in rows]


def notify_member(member_id: str, type_: str, title: str, body: str = "", link: str = "", meta: dict | None = None) -> int:
    n = 0
    for uid in user_ids_for_member(member_id):
        if push(uid, type_, title, body, link, meta):
            n += 1
    return n


def notify_admins(type_: str, title: str, body: str = "", link: str = "", meta: dict | None = None) -> int:
    n = 0
    for uid in user_ids_for_admins():
        if push(uid, type_, title, body, link, meta):
            n += 1
    return n


def review_admins(conn, type_: str, title: str, body: str, tab: str, review_id: str):
    """Write review reminders in the submission transaction; no partial success."""
    for row in conn.execute("SELECT id FROM users WHERE role='superadmin' AND status='active'").fetchall():
        event(conn,row['id'],type_,title,body,'admin:'+tab,review_id)



def event(conn, user_id, type_, title, body, link, event_key):
    """One notification per recipient/event. A changed result reopens that item."""
    meta=json.dumps({'event_key':event_key}, ensure_ascii=False)
    row=conn.execute('SELECT id,title,body,link FROM notifications WHERE user_id=? AND type=? AND meta=? ORDER BY id DESC LIMIT 1',
                     (user_id,type_,meta)).fetchone()
    if row:
        if (row['title'],row['body'],row['link']) != (title,body,link):
            conn.execute("UPDATE notifications SET title=?,body=?,link=?,read_at='',deleted_at='',revision=revision+1,updated_at=? WHERE id=?",
                         (title,body,link,datetime.now(timezone.utc).isoformat(timespec="microseconds"),row['id']))
        return row['id']
    return conn.execute('INSERT INTO notifications(user_id,type,title,body,link,meta,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
                        (user_id,type_,title,body,link,meta,db.now(),datetime.now(timezone.utc).isoformat(timespec="microseconds"))).lastrowid
