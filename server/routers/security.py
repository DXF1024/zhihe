"""管理员集中管理邀请码、资料授权、档案审核和审计。"""
from write_coordination import coordinated
import hashlib
import json
import secrets
import uuid
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Request, Query
from pydantic import BaseModel, Field
import access
import auth
import config
import db
import profiles
import notify

router = APIRouter(prefix="/api/security", tags=["security"], dependencies=[Depends(auth.require_superadmin)])

class Invitation(BaseModel):
    hours: int = Field(default=24, ge=1, le=8760)

@router.post("/invitations")
def new_invitation(req: Invitation, request: Request, user: dict = Depends(auth.require_superadmin)):
    token, iid = secrets.token_urlsafe(24), "i-" + uuid.uuid4().hex[:12]
    expiry = db.from_now(req.hours * 3600)
    with db.connection() as c:
        c.execute("INSERT INTO invitations(id,token_hash,expires_at,created_at,created_by) VALUES(?,?,?,?,?)",
                  (iid, hashlib.sha256(token.encode()).hexdigest(), expiry, db.now(), user["id"]))
        c.commit()
    access.audit(request, user, "invite_create", iid)
    return {"id": iid, "code": token, "expires_at": expiry}

@router.get("/invitations")
def invitations():
    with db.connection() as c:
        return {"items": [dict(r) for r in c.execute("SELECT id,expires_at,created_at,used_by,used_at,revoked_at FROM invitations ORDER BY created_at DESC LIMIT 500")]}

@router.delete("/invitations/{iid}")
def revoke_invitation(iid: str, request: Request, user: dict = Depends(auth.require_superadmin)):
    with db.connection() as c:
        c.execute("UPDATE invitations SET revoked_at=? WHERE id=?", (db.now(), iid)); c.commit()
    access.audit(request, user, "invite_revoke", iid)
    return {"ok": True}

class Grant(BaseModel):
    user_ids: list[str] = Field(min_length=1, max_length=100)
    scope: str = "all"
    resource: str = Field(default="", max_length=500)
    resources: list[str] = Field(default_factory=list, max_length=100)
    actions: list[str] = Field(default_factory=lambda: ["view", "ai"], max_length=4)
    expires_at: str = ""

@router.post("/grants")
def create_grant(req: Grant, request: Request, user: dict = Depends(auth.require_superadmin)):
    if req.scope not in ("all", "path", "feature") or not req.actions or set(req.actions) - {"view", "ai", "export"}:
        raise HTTPException(400, "授权范围或操作无效")
    if req.scope == "all" and (req.resource or req.resources):
        raise HTTPException(400, "全库授权不能同时指定文件，请改为指定目录或文件")
    if req.scope == "feature" and (req.resources or set(req.actions) != {"export"}):
        raise HTTPException(400, "名片功能仅支持导出权限，不能同时指定资料")
    if req.scope == "path" and req.resources and req.resource and req.resource not in req.resources:
        raise HTTPException(400, "资料路径与所选列表不一致，请重新选择")
    targets = list(dict.fromkeys(req.resources or [req.resource]))
    if req.scope != "path": targets = [req.resource]
    if req.scope == "path" and any(not p or len(p)>500 or p.startswith("/") or ".." in p.split("/") or "\\" in p or ":" in p for p in targets):
        raise HTTPException(400, "资料路径无效")
    if len(targets) * len(set(req.user_ids)) > 500: raise HTTPException(400, "单次最多创建500条授权")
    if req.scope != "feature" and "view" not in req.actions: raise HTTPException(400, "资料操作必须同时授权查看")
    if req.scope == "feature" and req.resource != "feature:card": raise HTTPException(400, "功能无效")
    if req.expires_at:
        try: datetime.strptime(req.expires_at, "%Y-%m-%d %H:%M:%S")
        except ValueError: raise HTTPException(400, "到期时间格式应为 YYYY-MM-DD HH:MM:SS")
        if req.expires_at <= db.now(): raise HTTPException(400, "到期时间必须在未来")
    with db.connection() as c:
        c.execute("BEGIN IMMEDIATE")
        for uid in req.user_ids:
            if not c.execute("SELECT 1 FROM users WHERE id=?", (uid,)).fetchone(): raise HTTPException(404, "账号不存在")
        for uid in set(req.user_ids):
            for resource in targets:
                actions=json.dumps(sorted(set(req.actions)))
                duplicate=c.execute('SELECT id,actions FROM grants WHERE user_id=? AND scope=? AND resource=? AND expires_at=?',(uid,req.scope,resource,req.expires_at)).fetchall()
                identical=[r['id'] for r in duplicate if set(json.loads(r['actions']))==set(req.actions)]
                if identical:
                    for old_id in identical[1:]: c.execute('DELETE FROM grants WHERE id=?',(old_id,))
                else:
                    c.execute("INSERT INTO grants(id,user_id,scope,resource,actions,expires_at,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)", ("g-"+uuid.uuid4().hex[:12],uid,req.scope,resource,actions,req.expires_at,user["id"],db.now()))
        c.commit()
    for uid in set(req.user_ids):
        for resource in targets:
            access.audit(request, user, "grant_create", uid + ":" + resource, reason=json.dumps({"scope":req.scope,"actions":req.actions,"expires_at":req.expires_at}))
    return {"ok": True}

@router.get("/grants")
def grants(user_id: str = ""):
    with db.connection() as c:
        return {"items": [dict(r) for r in c.execute("SELECT * FROM grants WHERE (?='' OR user_id=?) ORDER BY created_at DESC", (user_id, user_id))]}

@router.delete("/grants/{gid}")
def revoke_grant(gid: str, request: Request, user: dict = Depends(auth.require_superadmin)):
    with db.connection() as c:
        row = c.execute("SELECT * FROM grants WHERE id=?", (gid,)).fetchone()
        if row:
            matches=c.execute('SELECT id,actions FROM grants WHERE user_id=? AND scope=? AND resource=? AND expires_at=?',(row['user_id'],row['scope'],row['resource'],row['expires_at'])).fetchall()
            for item in matches:
                if set(json.loads(item['actions']))==set(json.loads(row['actions'])): c.execute('DELETE FROM grants WHERE id=?',(item['id'],))
        c.commit()
    access.audit(request, user, "grant_revoke", gid, reason=json.dumps(dict(row)) if row else "not_found")
    return {"ok": True}

@router.get("/resources")
def resources():
    import knowledge
    return {"items": sorted(rel for rel, _ in knowledge.files())}


class Rule(BaseModel):
    path: str = Field(max_length=500)
    isolated: bool = True

@router.get('/resource-rules')
def resource_rules():
    with db.connection() as conn:
        return {'items': [dict(r) for r in conn.execute('SELECT * FROM resource_rules WHERE isolated=1 ORDER BY path')]}

@router.post("/resource-rules")
def resource_rule(req: Rule, request: Request, user: dict = Depends(auth.require_superadmin)):
    if not req.path or req.path.startswith("/") or ".." in req.path.split("/") or "\\" in req.path: raise HTTPException(400, "路径无效")
    with db.connection() as c:
        c.execute("INSERT OR REPLACE INTO resource_rules(path,isolated) VALUES(?,?)", (req.path, int(req.isolated))); c.commit()
    access.audit(request, user, "resource_isolation", req.path)
    return {"ok": True}

@router.get("/profile-reviews")
def reviews():
    with db.connection() as c:
        return {"items": [dict(r) for r in c.execute("SELECT p.*,m.name FROM profile_reviews p LEFT JOIN members m ON m.id=p.member_id WHERE p.status='pending' ORDER BY p.created_at")]}

class Decision(BaseModel):
    approve: bool

@router.post("/profile-reviews/{rid}")
@coordinated
def review(rid: str, req: Decision, request: Request, user: dict = Depends(auth.require_superadmin)):
    with db.connection() as c:
        r = c.execute("SELECT * FROM profile_reviews WHERE id=? AND status='pending'", (rid,)).fetchone()
    if not r: raise HTTPException(409, "申请不存在或已经处理")
    vault = profiles.apply(r["member_id"], json.loads(r["payload"]), r["base_updated_at"], rid, user["id"]) if req.approve else None
    if not req.approve:
        with db.connection() as c:
            changed = c.execute("UPDATE profile_reviews SET status='rejected',reviewed_at=?,reviewed_by=? WHERE id=? AND status='pending'", (db.now(), user["id"], rid)).rowcount
            if not changed: raise HTTPException(409, "申请已处理")
            notify.event(c,r["user_id"],"profile_review","档案修改审核结果","未通过，请联系管理员","profile",rid)
            c.commit()
    access.audit(request, user, "profile_approve" if req.approve else "profile_reject", rid)
    return {"ok": True, "vault": vault}

@router.get("/audit")
def audit_events(user_id: str = "", resource: str = "", action: str = "", since: str = "", until: str = "", before: int = 0, limit: int = Query(100, ge=1, le=500)):
    with db.connection() as c:
        rows = c.execute("""SELECT * FROM audit_events WHERE (?='' OR user_id=?) AND (?='' OR resource LIKE ?)
            AND (?='' OR action=?) AND (?='' OR created_at>=?) AND (?='' OR created_at<=?) AND (?=0 OR id<?) ORDER BY id DESC LIMIT ?""",
            (user_id,user_id,resource,"%"+resource+"%",action,action,since,since,until,until,before,before,limit)).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.get("/claims")
def pending_claims(history: bool = False):
    with db.connection() as c:
        return {"items": [dict(r) for r in c.execute("""SELECT c.*,n.title,m.name AS applicant_name,a.name AS owner_name
            FROM claims c JOIN needs n ON n.id=c.need_id LEFT JOIN members m ON m.id=c.member_id
            LEFT JOIN members a ON a.id=n.author_id
            WHERE (?=1 OR (n.status IN ('open','matched') AND ((c.admin_approved=0 AND c.status IN ('review','pending','accepted')) OR (c.status='accepted' AND c.contact_status='pending'))))
            ORDER BY c.updated_at DESC LIMIT 500""",(int(history),))]}


@router.get("/feedback")
def feedback():
    with db.connection() as c:
        return {"items": [dict(r) for r in c.execute("SELECT f.need_id AS id,n.title,f.kind AS outcome_type,f.note AS outcome_note,f.created_at AS completed_at FROM cooperation_feedback f JOIN needs n ON n.id=f.need_id ORDER BY f.created_at DESC LIMIT 500")]}


@router.get('/profile-sync')
def pending_profile_sync():
    with db.connection() as conn:
        return {'items':[dict(r) for r in conn.execute("SELECT s.*,m.name FROM profile_sync s JOIN members m ON m.id=s.member_id WHERE s.state='pending'")]}


@router.post('/profile-sync/{member_id}')
@coordinated
def retry_profile_sync(member_id: str):
    with db.connection() as conn:
        if not conn.execute("SELECT 1 FROM profile_sync WHERE member_id=? AND state='pending'",(member_id,)).fetchone():
            raise HTTPException(404,'没有待重试的同步任务')
    return profiles.sync(member_id)


@router.delete('/member-grants/{uid}')
def revoke_member_grants(uid: str, request: Request, user: dict = Depends(auth.require_superadmin)):
    with db.connection() as conn:
        conn.execute('DELETE FROM grants WHERE user_id=?',(uid,));conn.commit()
    access.audit(request,user,'grant_revoke_all',uid)
    return {'ok':True}
