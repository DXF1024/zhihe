"""统一资料授权与追加式访问审计。"""
import hashlib
import json
import uuid
from fastapi import HTTPException, Request
import auth
import db

ACTION_VIEW = "view"
ACTION_AI = "ai"
ACTION_EXPORT = "export"
ACTION_EDIT = "edit"

def audit(request: Request | None, user: dict | None, action: str, resource: str,
          result: str = "allowed", reason: str = ""):
    ip = (request.client.host if request and request.client else "") or ""
    ua = (request.headers.get("user-agent") if request else "") or ""
    with db.connection() as conn:
        conn.execute("BEGIN IMMEDIATE")
        previous = conn.execute("SELECT event_hash FROM audit_events ORDER BY id DESC LIMIT 1").fetchone()
        prev = previous["event_hash"] if previous else ""
        payload = {"at": db.now(), "u": (user or {}).get("id", ""), "m": (user or {}).get("member_id", ""),
                   "a": action, "r": resource, "result": result, "reason": reason, "ip": ip, "ua": ua[:200], "prev": prev}
        digest = hashlib.sha256((prev + json.dumps(payload, ensure_ascii=False, sort_keys=True)).encode()).hexdigest()
        conn.execute("""INSERT INTO audit_events(created_at,user_id,member_id,action,resource,result,reason,ip,user_agent,previous_hash,event_hash)
                       VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                     (payload["at"], payload["u"], payload["m"], action, resource, result, reason, ip, payload["ua"], prev, digest))
        conn.commit()

def has(user: dict, resource: str, action: str = ACTION_VIEW) -> bool:
    if auth.is_admin(user):
        return True
    if action == ACTION_EDIT:
        return False
    with db.connection() as conn:
        rows = conn.execute("SELECT scope, resource, actions, expires_at FROM grants WHERE user_id=?", (user.get("id", ""),)).fetchall()
        isolated = any(resource == r["path"] or resource.startswith(r["path"].rstrip("/") + "/")
                       for r in conn.execute("SELECT path FROM resource_rules WHERE isolated=1"))
    for r in rows:
        if r["expires_at"] and r["expires_at"] <= db.now():
            continue
        matches = ((r["scope"] == "all" and not resource.startswith("feature:") and not isolated)
                   or (r["scope"] == "feature" and resource == r["resource"])
                   or (r["scope"] == "path" and (resource == r["resource"] or
                       (not isolated and resource.startswith(r["resource"].rstrip("/") + "/")))))
        if matches:
            try: actions = json.loads(r["actions"])
            except Exception: actions = []
            if action in actions or "*" in actions:
                return True
    return False

def require(user: dict, request: Request | None, resource: str, action: str = ACTION_VIEW):
    if not has(user, resource, action):
        audit(request, user, action, resource, "denied", "grant_missing")
        raise HTTPException(403, "没有访问这份资料的权限")
    audit(request, user, action, resource)

def grant(user_id: str, scope: str, resource: str, actions: list[str], created_by: str, expires_at: str = ""):
    with db.connection() as conn:
        conn.execute("INSERT INTO grants(id,user_id,scope,resource,actions,expires_at,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)",
                     ("g-" + uuid.uuid4().hex[:12], user_id, scope, resource, json.dumps(sorted(set(actions))), expires_at, created_by, db.now()))
        conn.commit()


def can_access_kb(user: dict) -> bool:
    if auth.is_admin(user):
        return True
    with db.connection() as conn:
        grants=conn.execute("SELECT actions FROM grants WHERE user_id=? AND scope IN ('all','path') AND (expires_at='' OR expires_at>?)",(user.get('id',''),db.now())).fetchall()
    if not any('view' in json.loads(g['actions']) or '*' in json.loads(g['actions']) for g in grants):
        return False
    # Check actual readable resources, including expiry and isolation rules.
    import knowledge
    return any(has(user, path, ACTION_VIEW) for path, _ in knowledge.files())
