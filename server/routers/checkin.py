"""线下签到：活动二维码 + 成员自助 + 管理员签到台。

设计见 docs/CHECKIN-SOLUTION.md。核心约定：
- 一场活动一个 session，token 印在二维码里；关闭后不能再自助签到
- 签到记录落 SQLite（checkin_sessions / checkins），活动仍以 vault 活动页为准
- 自助签到必须登录且绑定成员；没账号/访客由管理员代签
- 只有管理员能看联系方式、导出、改状态、写回活动页
"""

from write_coordination import coordinated
import csv
import io
import re
import secrets
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

import auth
import config
import db
import ratelimit
import event_page
import legal_service as legal
from routers import ingest

router = APIRouter(prefix="/api/checkin", tags=["checkin"])

LATE_AFTER_MINUTES = 15
_STATUS_OK = ("checked_in", "late")


def _event_pages() -> list[dict]:
    """vault 里的活动页列表（活动仍以 vault 为准，不建 events 表）。"""
    out = []
    if not config.EVENT_DIR.exists():
        return out
    for p in sorted(config.EVENT_DIR.glob("*.md")):
        if any(x in p.name for x in (".bak", ".tmp")):
            continue
        try:
            text = p.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        fm, _ = event_page._split(text)
        rel = p.relative_to(config.VAULT).as_posix()
        out.append({
            "event_key": rel,
            "title": str(fm.get("title") or p.stem),
            "date": str(fm.get("date") or ""),
        })
    out.sort(key=lambda x: (x["date"], x["title"]), reverse=True)
    return out


def _session_stats(session_id: str) -> dict:
    conn = db.get_conn()
    total = conn.execute("SELECT COUNT(*) c FROM members").fetchone()["c"]
    # checked/迟到只算成员；访客单独计数，否则「应到/已到」会被访客撑大
    rows = conn.execute(
        "SELECT status, COUNT(*) c FROM checkins WHERE session_id=? AND member_id!='' "
        "AND status!='revoked' GROUP BY status", (session_id,)).fetchall()
    counts = {r["status"]: r["c"] for r in rows}
    guests = conn.execute(
        "SELECT COUNT(*) c FROM checkins WHERE session_id=? AND member_id='' AND status!='revoked'",
        (session_id,)).fetchone()["c"]
    conn.close()
    checked = counts.get("checked_in", 0) + counts.get("late", 0)
    total_checked = checked + guests
    return {
        "expected": total,
        "checked": checked,
        "late": counts.get("late", 0),
        "left": counts.get("left", 0),
        "guests": guests,
        "absent": max(total - checked, 0),
        "total": total_checked,
    }


def _session_row(row) -> dict:
    d = dict(row)
    d['expires_at'] = _expires(row)
    if d['status'] == 'open' and _expired(row): d['status'] = 'closed'
    d["stats"] = _session_stats(d["id"])
    return d


def _expires(row):
    if row['expires_at']:
        return row['expires_at']
    # Older QR links receive a bounded lifetime too; reopen creates a fresh token.
    start = datetime.fromisoformat(row['opened_at'] or row['created_at'])
    return (start + timedelta(days=7)).strftime('%Y-%m-%d %H:%M:%S')


def _expired(row):
    return datetime.fromisoformat(_expires(row)) <= datetime.now()


def _new_expiry(starts_at=''):
    anchor = datetime.now()
    if starts_at:
        try:
            start = datetime.fromisoformat(starts_at)
            if start.tzinfo: start = start.astimezone().replace(tzinfo=None)
            anchor = max(anchor, start)
        except ValueError:
            pass
    return (anchor + timedelta(days=7)).strftime('%Y-%m-%d %H:%M:%S')


def _now() -> datetime:
    return datetime.now().astimezone()


def _late(starts_at: str) -> bool:
    if not starts_at:
        return False
    try:
        start = datetime.strptime(starts_at, "%Y-%m-%d %H:%M").astimezone()
    except ValueError:
        try:
            start = datetime.fromisoformat(starts_at).astimezone()
        except ValueError:
            return False
    return _now() > start + timedelta(minutes=LATE_AFTER_MINUTES)


def _safe_event_stem(title: str) -> str:
    s = re.sub(r'[\\/:*?"<>|\r\n]+', " ", str(title or "")).strip()
    s = re.sub(r"\s+", " ", s).strip(" .")
    return s[:60] or "未命名活动"


def _create_event_page(title: str, event_date: str) -> tuple[str, bool]:
    """在 vault/wiki/01-events 下建一个活动页。已存在同名同日期的就复用。

    返回 (event_key, created)。创建后由调用方触发重建。
    """
    day = event_date.strip()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
        day = datetime.now().date().isoformat()
    config.EVENT_DIR.mkdir(parents=True, exist_ok=True)
    stem = f"{day} {_safe_event_stem(title)}"
    target = config.EVENT_DIR / f"{stem}.md"
    rel = target.relative_to(config.VAULT).as_posix()
    if target.exists():
        return rel, False
    today = datetime.now().date().isoformat()
    text = "\n".join([
        "---",
        f"title: {event_page._yaml_str(_safe_event_stem(title))}",
        "type: event",
        f"date: {day}",
        "attendees: []",
        f"created: {today}",
        f"updated: {today}",
        "tags:",
        "  - event",
        "---",
        "",
        "## 活动概况",
        "",
        "（活动信息待补充）",
        "",
        "## 本场要点",
        "",
    ])
    target.write_text(text, encoding="utf-8")
    return rel, True


class SessionCreate(BaseModel):
    event_key: str = ""          # 选已有活动页；为空则用 event_title/event_date 新建
    event_title: str = ""
    event_date: str = ""
    starts_at: str = ""          # YYYY-MM-DD HH:MM（选填，用于判断迟到）


class SelfCheckin(BaseModel):
    token: str


class ManualCheckin(BaseModel):
    session_id: str
    member_id: str = ""
    guest_name: str = ""
    guest_contact: str = ""
    note: str = ""


class CheckinPatch(BaseModel):
    status: str = ""
    note: str = ""


@router.get("/events")
def list_events(_: dict = Depends(auth.require_admin)):
    """管理员新建签到时选活动。"""
    return {"events": _event_pages()}


@router.post("/sessions")
@coordinated
def create_session(req: SessionCreate, user: dict = Depends(auth.require_admin)):
    event_key = (req.event_key or "").strip()
    created_event = False
    if not event_key:
        title = (req.event_title or "").strip()
        if not title:
            raise HTTPException(400, "请选择已有活动，或填写新活动名称")
        event_key, created_event = _create_event_page(title, req.event_date or "")
        if created_event:
            try:
                ingest.start_rebuild()
            except Exception:
                pass
    ev = next((e for e in _event_pages() if e["event_key"] == event_key), None)
    if not ev:
        raise HTTPException(400, "活动不存在，请从活动页列表里选")
    conn = db.get_conn()
    sid = "ck-" + secrets.token_hex(5)
    token = secrets.token_urlsafe(24)
    conn.execute(
        "INSERT INTO checkin_sessions (id,event_key,event_title,event_date,token,status,"
        "starts_at,opened_at,created_by,created_at) VALUES (?,?,?,?,?,'open',?,?,?,?)",
        (sid, event_key, ev["title"], ev["date"], token, (req.starts_at or "").strip(),
         db.now(), user.get("username", ""), db.now()),
    )
    conn.execute("UPDATE checkin_sessions SET expires_at=? WHERE id=?", (_new_expiry(req.starts_at), sid))
    conn.commit()
    row = conn.execute("SELECT * FROM checkin_sessions WHERE id=?", (sid,)).fetchone()
    conn.close()
    out = _session_row(row)
    out["created_event"] = created_event
    return out


@router.get("/sessions")
def list_sessions(_: dict = Depends(auth.require_admin)):
    conn = db.get_conn()
    rows = conn.execute("SELECT * FROM checkin_sessions ORDER BY created_at DESC").fetchall()
    conn.close()
    return {"sessions": [_session_row(r) for r in rows]}


@router.get("/sessions/{session_id}")
def session_detail(session_id: str, _: dict = Depends(auth.require_admin)):
    conn = db.get_conn()
    row = conn.execute("SELECT * FROM checkin_sessions WHERE id=?", (session_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "签到不存在")
    members = [dict(r) for r in conn.execute(
        "SELECT id,name,role,company,contact,visibility FROM members ORDER BY name").fetchall()]
    checkins = [dict(r) for r in conn.execute(
        "SELECT * FROM checkins WHERE session_id=? ORDER BY checked_at", (session_id,)).fetchall()]
    conn.close()
    by_member = {c["member_id"]: c for c in checkins if c["member_id"]}
    for m in members:
        c = by_member.get(m["id"])
        m["checkin"] = c
    guests = [c for c in checkins if not c["member_id"]]
    return {"session": _session_row(row), "members": members, "guests": guests}


@router.delete("/sessions/{session_id}")
def delete_session(session_id: str, _: dict = Depends(auth.require_admin)):
    """删除一场签到场次，连同它的签到记录一起删（不可恢复）。"""
    conn = db.get_conn()
    row = conn.execute("SELECT * FROM checkin_sessions WHERE id=?", (session_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "签到不存在")
    n = conn.execute("SELECT COUNT(*) c FROM checkins WHERE session_id=?", (session_id,)).fetchone()["c"]
    conn.execute("DELETE FROM checkins WHERE session_id=?", (session_id,))
    conn.execute("DELETE FROM checkin_sessions WHERE id=?", (session_id,))
    conn.commit()
    conn.close()
    return {"ok": True, "deleted_checkins": n}


@router.post("/sessions/{session_id}/close")
def close_session(session_id: str, _: dict = Depends(auth.require_admin)):
    conn = db.get_conn()
    row = conn.execute("SELECT * FROM checkin_sessions WHERE id=?", (session_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "签到不存在")
    conn.execute("UPDATE checkin_sessions SET status='closed', closed_at=? WHERE id=?",
                 (db.now(), session_id))
    conn.commit()
    row = conn.execute("SELECT * FROM checkin_sessions WHERE id=?", (session_id,)).fetchone()
    conn.close()
    return _session_row(row)


@router.post("/sessions/{session_id}/reopen")
def reopen_session(session_id: str, _: dict = Depends(auth.require_admin)):
    conn = db.get_conn()
    row = conn.execute("SELECT * FROM checkin_sessions WHERE id=?", (session_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "签到不存在")
    conn.execute("UPDATE checkin_sessions SET status='open', closed_at='',token=?,expires_at=?,opened_at=? WHERE id=?", (secrets.token_urlsafe(24),_new_expiry(),db.now(),session_id))
    conn.commit()
    row = conn.execute("SELECT * FROM checkin_sessions WHERE id=?", (session_id,)).fetchone()
    conn.close()
    return _session_row(row)


@router.post("/manual")
def manual_checkin(req: ManualCheckin, request: Request,
                   user: dict = Depends(auth.require_admin)):
    conn = db.get_conn()
    s = conn.execute("SELECT * FROM checkin_sessions WHERE id=?", (req.session_id,)).fetchone()
    if not s:
        conn.close()
        raise HTTPException(404, "签到不存在")
    now = db.now()
    if req.member_id:
        m = conn.execute("SELECT * FROM members WHERE id=?", (req.member_id,)).fetchone()
        if not m:
            conn.close()
            raise HTTPException(404, "成员不存在")
        exist = conn.execute("SELECT * FROM checkins WHERE session_id=? AND member_id=?",
                             (req.session_id, req.member_id)).fetchone()
        status = "late" if _late(s["starts_at"]) else "checked_in"
        if exist:
            conn.execute("UPDATE checkins SET status=?, method='admin', checked_at=?, operator=?, note=? WHERE id=?",
                         (status, now, user.get("username", ""), req.note, exist["id"]))
            cid = exist["id"]
        else:
            cid = "ci-" + secrets.token_hex(6)
            conn.execute(
                "INSERT INTO checkins (id,session_id,event_key,member_id,status,method,checked_at,"
                "operator,note,ip,ua) VALUES (?,?,?,?,?,'admin',?,?,?,?,?)",
                (cid, req.session_id, s["event_key"], req.member_id, status, now,
                 user.get("username", ""), req.note,
                 request.client.host if request and request.client else "",
                 request.headers.get("user-agent", "") if request else ""),
            )
        conn.commit()
        conn.close()
        return {"ok": True, "checkin_id": cid, "status": status}

    guest = (req.guest_name or "").strip()
    if not guest:
        conn.close()
        raise HTTPException(400, "请选择成员，或填写访客姓名")
    cid = "ci-" + secrets.token_hex(6)
    conn.execute(
        "INSERT INTO checkins (id,session_id,event_key,guest_name,guest_contact,status,method,"
        "checked_at,operator,note,ip,ua) VALUES (?,?,?,?,?,'checked_in','admin',?,?,?,?,?)",
        (cid, req.session_id, s["event_key"], guest, (req.guest_contact or "").strip(), now,
         user.get("username", ""), req.note,
         request.client.host if request and request.client else "",
         request.headers.get("user-agent", "") if request else ""),
    )
    conn.commit()
    conn.close()
    return {"ok": True, "checkin_id": cid, "status": "checked_in"}


@router.patch("/{checkin_id}")
def patch_checkin(checkin_id: str, req: CheckinPatch, _: dict = Depends(auth.require_admin)):
    status = (req.status or "").strip()
    if status not in ("checked_in", "late", "left", "revoked"):
        raise HTTPException(400, "状态只能是 checked_in / late / left / revoked")
    conn = db.get_conn()
    row = conn.execute("SELECT * FROM checkins WHERE id=?", (checkin_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "签到记录不存在")
    conn.execute("UPDATE checkins SET status=?, note=? WHERE id=?",
                 (status, req.note if req.note else row["note"], checkin_id))
    conn.commit()
    conn.close()
    return {"ok": True}


@router.get("/export.csv")
def export_csv(session_id: str = "", _: dict = Depends(auth.require_admin)):
    conn = db.get_conn()
    s = conn.execute("SELECT * FROM checkin_sessions WHERE id=?", (session_id,)).fetchone()
    if not s:
        conn.close()
        raise HTTPException(404, "签到不存在")
    rows = conn.execute(
        "SELECT c.*, m.name m_name, m.company m_company, m.role m_role, m.contact m_contact "
        "FROM checkins c LEFT JOIN members m ON m.id=c.member_id "
        "WHERE c.session_id=? AND c.status!='revoked' ORDER BY c.checked_at",
        (session_id,)).fetchall()
    conn.close()

    buf = io.StringIO()
    w = csv.writer(buf)
    def safe_cell(value):
        text = str(value or "")
        return "'" + text if text.lstrip().startswith(("=", "+", "-", "@")) or text.startswith(("\t", "\r", "\n")) else text
    w.writerow(["姓名", "身份", "公司", "联系方式", "状态", "方式", "签到时间", "备注"])
    for r in rows:
        name = r["m_name"] or r["guest_name"]
        w.writerow([safe_cell(x) for x in [
            name,
            "" if r["member_id"] else "访客",
            r["m_company"] or "",
            r["m_contact"] if r["member_id"] else (r["guest_contact"] or ""),
            {"checked_in": "已签到", "late": "迟到", "left": "已离场"}.get(r["status"], r["status"]),
            {"self": "自助", "admin": "管理员代签", "import": "导入"}.get(r["method"], r["method"]),
            r["checked_at"],
            r["note"] or "",
        ]])
    data = "\ufeff" + buf.getvalue()          # BOM：Excel 打开中文不乱码
    fname = f"checkin-{s['event_date'] or 'event'}.csv"
    return Response(
        content=data.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.post("/sessions/{session_id}/writeback")
@coordinated
def writeback(session_id: str, _: dict = Depends(auth.require_admin)):
    """把确认到场的成员写回活动页 attendees（触发重建）。会留 .md.bak。"""
    conn = db.get_conn()
    s = conn.execute("SELECT * FROM checkin_sessions WHERE id=?", (session_id,)).fetchone()
    if not s:
        conn.close()
        raise HTTPException(404, "签到不存在")
    rows = conn.execute(
        "SELECT COALESCE(NULLIF(m.name,''),c.guest_name) AS name FROM checkins c LEFT JOIN members m ON m.id=c.member_id "
        "WHERE c.event_key=? AND c.status IN ('checked_in','late') ORDER BY c.checked_at",
        (s["event_key"],)).fetchall()
    conn.close()
    names = list(dict.fromkeys(r["name"] for r in rows if r["name"]))
    target = (config.VAULT / s["event_key"]).resolve()
    if config.VAULT.resolve() not in target.parents or not target.exists():
        raise HTTPException(404, "活动页不存在")
    old = target.read_text(encoding="utf-8", errors="replace")
    body = event_page._render_fm(
        event_page._fm_blocks(old),
        {"attendees": names, "updated": datetime.now().date().isoformat()},
    ) + event_page._split(old)[1]
    import shutil

    shutil.copy2(target, target.with_suffix(".md.bak"))
    target.write_text(body, encoding="utf-8")
    rebuild = ingest.start_rebuild()
    return {"ok": True, "path": s["event_key"], "attendees": names, "rebuild": rebuild}


# ---------- 公开：签到页 & 成员自助 ----------
@router.get("/token/{token}")
def token_info(token: str, request: Request):
    """签到页读的基础信息；登录态有则带上我的签到状态。"""
    conn = db.get_conn()
    s = conn.execute("SELECT * FROM checkin_sessions WHERE token=?", (token,)).fetchone()
    if not s:
        conn.close()
        raise HTTPException(404, "签到链接无效")
    if s["status"] != "open" or _expired(s):
        conn.close()
        raise HTTPException(410, "签到链接已关闭或过期，请联系管理员")
    user = auth.optional_user(request)
    mine = None
    member = None
    if user:
        if user.get("member_id"):
            m = conn.execute("SELECT name FROM members WHERE id=?", (user["member_id"],)).fetchone()
            member = m["name"] if m else None
            c = conn.execute("SELECT status,checked_at FROM checkins WHERE session_id=? AND member_id=?",
                             (s["id"], user["member_id"])).fetchone()
            if c:
                mine = {"status": c["status"], "checked_at": c["checked_at"]}
    conn.close()
    return {
        "event_title": s["event_title"],
        "event_date": s["event_date"],
        "status": s["status"],
        "starts_at": s["starts_at"],
        "logged_in": bool(user),
        "member_name": member,
        "my_checkin": mine,
    }


class NameCheckin(legal.Acceptance):
    token: str
    name: str


@router.post("/name")
def name_checkin(req: NameCheckin, request: Request):
    """最简单模式：扫码后只填姓名，不需要登录/成员档案。"""
    policy = legal.validate(req)
    name = re.sub(r"\s+", " ", str(req.name or "")).strip()[:20]
    if not name:
        raise HTTPException(400, "请填写姓名")
    conn = db.get_conn()
    s = conn.execute("SELECT * FROM checkin_sessions WHERE token=?", ((req.token or "").strip(),)).fetchone()
    if not s:
        conn.close()
        raise HTTPException(404, "签到链接无效")
    if s["status"] != "open" or _expired(s):
        conn.close()
        raise HTTPException(409, "签到已关闭")

    ip = request.client.host if request and request.client else ""
    allowed, wait = ratelimit.hit(f"checkin-name:{ip}", limit=120, window_seconds=3600)
    if not allowed:
        conn.close()
        raise HTTPException(429, f"提交太频繁，请 {max(wait // 60, 1)} 分钟后再试")

    exist = conn.execute(
        "SELECT * FROM checkins WHERE session_id=? AND guest_name=? AND status!='revoked'",
        (s["id"], name)).fetchone()
    if exist:
        legal.record(conn, 'checkin:' + exist['id'], policy, request, 'guest_checkin')
        conn.commit()
        conn.close()
        return {"ok": True, "already": True, "name": name, "checked_at": exist["checked_at"]}

    cid = "ci-" + secrets.token_hex(6)
    now = db.now()
    conn.execute(
        "INSERT INTO checkins (id,session_id,event_key,guest_name,status,method,checked_at,ip,ua) "
        "VALUES (?,?,?,?,?,'self',?,?,?)",
        (cid, s["id"], s["event_key"], name, "late" if _late(s["starts_at"]) else "checked_in", now, ip, request.headers.get("user-agent", "")),
    )
    legal.record(conn, 'checkin:' + cid, policy, request, 'guest_checkin')
    conn.commit()
    conn.close()
    return {"ok": True, "already": False, "name": name, "checked_at": now}


@router.post("/self")
def self_checkin(req: SelfCheckin, request: Request,
                 user: dict = Depends(auth.require_user)):
    conn = db.get_conn()
    s = conn.execute("SELECT * FROM checkin_sessions WHERE token=?", ((req.token or "").strip(),)).fetchone()
    if not s:
        conn.close()
        raise HTTPException(404, "签到链接无效")
    if s["status"] != "open" or _expired(s):
        conn.close()
        raise HTTPException(409, "签到已关闭")
    member_id = user.get("member_id") or ""
    if not member_id:
        conn.close()
        raise HTTPException(400, "账号还没绑定成员档案，请找管理员代签")
    m = conn.execute("SELECT name FROM members WHERE id=?", (member_id,)).fetchone()
    if not m:
        conn.close()
        raise HTTPException(400, "成员档案不存在，请找管理员代签")
    exist = conn.execute("SELECT * FROM checkins WHERE session_id=? AND member_id=?",
                         (s["id"], member_id)).fetchone()
    status = "late" if _late(s["starts_at"]) else "checked_in"
    if exist:
        if exist["status"] in _STATUS_OK:
            conn.close()
            return {"ok": True, "status": exist["status"], "checked_at": exist["checked_at"],
                    "already": True, "name": m["name"]}
        conn.execute("UPDATE checkins SET status=?, method='self', checked_at=?, ip=?, ua=? WHERE id=?",
                     (status, db.now(), request.client.host if request and request.client else "",
                      request.headers.get("user-agent", "") if request else "", exist["id"]))
        cid = exist["id"]
    else:
        cid = "ci-" + secrets.token_hex(6)
        conn.execute(
            "INSERT INTO checkins (id,session_id,event_key,member_id,user_id,status,method,"
            "checked_at,ip,ua) VALUES (?,?,?,?,?,?,'self',?,?,?)",
            (cid, s["id"], s["event_key"], member_id, user.get("id", ""), status, db.now(),
             request.client.host if request and request.client else "",
             request.headers.get("user-agent", "") if request else ""),
        )
    conn.commit()
    conn.close()
    return {"ok": True, "status": status, "checked_at": db.now(), "already": False, "name": m["name"]}
