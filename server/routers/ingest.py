from write_coordination import coordinated
import re
import hashlib
import difflib
import base64
import shutil
import subprocess
import os
import signal
import sys
import threading
import time
import logging
import ratelimit
from datetime import date
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Response, Request
from pydantic import BaseModel, Field

import auth
import ingest_sources
import config
import db
import event_page
import member_to_vault
from ai import deepseek

# 知识入库会往 vault 写文件、调 DeepSeek 烧额度，只给管理员
router = APIRouter(
    prefix="/api/ingest",
    tags=["ingest"],
    dependencies=[Depends(auth.require_admin)],
)

FM_TITLE = re.compile(r"^title:\s*(.+)$", re.M)
FM_DATE = re.compile(r"^date:\s*(.+)$", re.M)
FM_SPEAKER = re.compile(r"^speaker:\s*(.+)$", re.M)
FM_STATUS = re.compile(r"^status:\s*(.+)$", re.M)


class SourceRequest(BaseModel):
    text: str = Field(max_length=200_000)
    title: str = Field(default="", max_length=200)
    kind: str = "transcript"
    event: str = Field(default="", max_length=120)
    speaker: str = Field(default="", max_length=40)
    occurred_on: str = Field(default="", pattern=r"^(?:[0-9]{4}-[0-9]{2}-[0-9]{2})?$")
    filename: str = Field(default="", max_length=255)
    original_base64: str = Field(default="", max_length=700_000)


class ExtractRequest(BaseModel):
    source_id: str = ""
    material: str = Field(default="", max_length=300)  # raw/01-transcripts 下的文件名
    text: str = Field(default="", max_length=200_000)  # 或者直接粘贴
    event: str = Field(default="", max_length=120)
    speaker: str = Field(default="", max_length=40)


class Draft(BaseModel):
    base_hash: str | None = None
    selected: bool = True
    action: str = "new"
    type: str = "concept"
    title: str = Field(max_length=200)
    path: str = Field(max_length=500)
    excerpt: str = Field(default="", max_length=500)
    body: str = Field(max_length=200_000)


class PublishBatch(BaseModel):
    """一次入库处理产生的一组草稿（一个人 / 一段转写）。草稿箱里可以攒多组一起写入。"""
    source_id: str = ""
    drafts: list[Draft] = Field(default_factory=list, max_length=30)
    transcript: str = Field(default="", max_length=400_000)
    event: str = Field(default="", max_length=120)
    speaker: str = Field(default="", max_length=40)
    segment: str = Field(default="", max_length=80)


class PublishRequest(BaseModel):
    source_id: str = ""
    drafts: list[Draft] = Field(default_factory=list, max_length=30)
    dry_run: bool = False
    force: bool = False
    # 原始转写：发布时归档进 raw/01-transcripts/
    transcript: str = ""
    event: str = ""
    speaker: str = ""
    segment: str = ""      # 环节/主题，例如「自我介绍」「项目洽谈」；同一场同一个人可以有多个环节
    # 草稿箱：多组草稿一次写入；给了 batches 就忽略上面的单组字段
    batches: list[PublishBatch] = Field(default_factory=list, max_length=30)


DATE_RE = re.compile(r"(\d{4}-\d{2}-\d{2})")


def _safe_name(s: str) -> str:
    return re.sub(r'[\\/:*?"<>|\s]+', "", s or "").strip()


def _existing_profile(speaker: str) -> str:
    """把发言人已有的人物档案带上，供模型做合并而不是重写。"""
    if not speaker:
        return ""
    if "/" in speaker or "\\" in speaker or speaker in {".", ".."}:
        return ""
    p = config.PEOPLE_DIR / f"{speaker}.md"
    if p.exists():
        return p.read_text(encoding="utf-8", errors="replace")
    return ""


def _known_titles() -> list[str]:
    titles = []
    for d in (config.PEOPLE_DIR, config.CONCEPT_DIR, config.EVENT_DIR):
        if not d.exists():
            continue
        for p in d.glob("*.md"):
            head = p.read_text(encoding="utf-8", errors="replace")[:400]
            m = FM_TITLE.search(head)
            titles.append(m.group(1).strip().strip('"') if m else p.stem)
    return sorted(set(titles))


@router.get("/status")
def status():
    return {
        "configured": deepseek.is_configured(),
        "materials": _materials(),
        "known_titles": len(_known_titles()),
    }


def _materials() -> list[dict]:
    if not config.TRANSCRIPT_DIR.exists():
        return []
    out = []
    for p in sorted(config.TRANSCRIPT_DIR.glob("*.md"), reverse=True):
        head = p.read_text(encoding="utf-8", errors="replace")[:600]
        text = p.read_text(encoding="utf-8", errors="replace")
        out.append({
            "name": p.name,
            "date": (FM_DATE.search(head).group(1).strip() if FM_DATE.search(head) else ""),
            "speaker": (FM_SPEAKER.search(head).group(1).strip() if FM_SPEAKER.search(head) else p.stem),
            "status": (FM_STATUS.search(head).group(1).strip() if FM_STATUS.search(head) else ""),
            "chars": len(text),
        })
    return out


@router.get("/material/{name}")
def get_material(name: str):
    p = (config.TRANSCRIPT_DIR / name)
    if not p.exists() or p.parent.resolve() != config.TRANSCRIPT_DIR.resolve():
        raise HTTPException(404, "找不到这份转写")
    text = p.read_text(encoding="utf-8", errors="replace")
    head = text[:600]
    return {
        "name": p.name,
        "text": text,
        "event": (FM_TITLE.search(head).group(1).strip() if FM_TITLE.search(head) else ""),
        "speaker": (FM_SPEAKER.search(head).group(1).strip() if FM_SPEAKER.search(head) else p.stem),
        "chars": len(text),
    }


def _people_alias_map() -> dict[str, str]:
    """姓名/别名 → 档案 stem，用来把「示例昵称」这种称呼归到真实档案。"""
    out: dict[str, str] = {}
    if not config.PEOPLE_DIR.exists():
        return out
    import sync_members
    for p in config.PEOPLE_DIR.glob("*.md"):
        try:
            fm = sync_members.parse_fm(p.read_text(encoding="utf-8", errors="replace"))
        except OSError:
            continue
        names = [fm.get("title") or p.stem]
        aliases = fm.get("aliases") or []
        if isinstance(aliases, str):
            aliases = [aliases]
        names += aliases
        for n in names:
            n = str(n).strip()
            if n:
                out[n] = p.stem
    return out


def transcript_speaker(path: Path) -> str:
    """从一份 raw 转写里取发言人：优先 frontmatter 的 speaker，其次文件名。

    归档文件名可能是 `日期-姓名-环节.md`，直接按文件名解析会把环节当成姓名的一部分，
    所以 archived 文件一律以 frontmatter 为准。
    """
    try:
        head = path.read_text(encoding="utf-8", errors="replace")[:800]
    except OSError:
        head = ""
    m = FM_SPEAKER.search(head)
    if m and m.group(1).strip():
        return m.group(1).strip().strip('"').strip("'")
    name = re.sub(r"^\d{4}-\d{2}-\d{2}-", "", path.stem)
    name = re.sub(r"-\d+$", "", name).strip()
    return alias_map_name(name)


def alias_map_name(name: str) -> str:
    alias_map = _people_alias_map()
    return alias_map.get(name, name)


def _day_speakers(day: str) -> list[str]:
    """当天 raw 转写的发言人（同一天入库的人就是到场的人）。"""
    if not day or not config.TRANSCRIPT_DIR.exists():
        return []
    out = []
    for p in sorted(config.TRANSCRIPT_DIR.glob(f"{day}-*.md")):
        canon = transcript_speaker(p)
        if canon and canon not in out:
            out.append(canon)
    return out


def _body_attendees(body: str) -> list[str]:
    """活动页正文里「参会人：[[A]]、[[B]]」这类行。"""
    names: list[str] = []
    for line in (body or "").split("\n"):
        if not any(k in line for k in ("参会人", "与会", "到场", "参加")):
            continue
        for m in re.findall(r"\[\[([^\]|]+)(?:\|[^\]]+)?\]\]", line):
            n = m.strip()
            if n and n not in names:
                names.append(n)
    return names


def _same_day_event(day: str, name: str) -> Path | None:
    """同一天已经有一份活动页、但名字写法不同（「AI沙龙」vs「AI沙龙（第二次）」）时，
    并到已有那份里，避免同一个活动被拆成两页。"""
    if not day or not config.EVENT_DIR.exists():
        return None
    base = re.sub(r"[（(].*?[）)]", "", name).strip()
    best = None
    for p in config.EVENT_DIR.glob("*.md"):
        if p.stem == name:
            continue
        fm, _ = event_page._split(p.read_text(encoding="utf-8", errors="replace"))
        d = str(fm.get("date") or "")
        if not d:
            m = DATE_RE.search(p.stem)
            d = m.group(1) if m else ""
        if d != day:
            continue
        other = re.sub(r"[（(].*?[）)]", "", p.stem).strip()
        if base and other and (base.startswith(other) or other.startswith(base)):
            if best is None or len(p.stem) > len(best.stem):
                best = p
    return best


def _ensure_event_draft(drafts: list[dict], event: str, speaker: str, summary: str) -> list[dict]:
    """每次入库都保证有一份「活动页」草稿：同一场的人陆续入库时，把本场要点并进同一页。

    参会者不是只写当前这个人：已有 attendees、活动页正文里的「参会人」、当天所有转写发言人
    都会汇总进来，否则活动页会出现「一场活动只有一个人参加」。
    """
    name = (event or "").strip()
    if not name:
        return drafts
    # 活动名会被拼进文件名：清掉 Windows 非法字符和 ..，避免写 0 字节流或建子目录
    name = re.sub(r'[\\/:*?"<>|]+', " ", name)
    name = re.sub(r"\s+", " ", name).strip().strip(".")
    if not name or name in (".", ".."):
        return drafts
    m = DATE_RE.search(name)
    day = m.group(1) if m else date.today().isoformat()
    alias_map = _people_alias_map()
    who = alias_map.get((speaker or "").strip(), (speaker or "").strip()) or "本场发言"

    # 同一天已有写法不同的活动页 → 并进去，不新建重复页
    target = config.EVENT_DIR / f"{name}.md"
    canonical = name
    existing = ""
    if target.exists():
        existing = target.read_text(encoding="utf-8", errors="replace")
    else:
        alt = _same_day_event(day, name)
        if alt is not None:
            target = alt
            canonical = alt.stem
            existing = alt.read_text(encoding="utf-8", errors="replace")

    fm: dict = {}
    if existing:
        fm, _ = event_page._split(existing)
    attendees: list[str] = []
    def add_att(x: str):
        raw = str(x).strip()
        if not raw:
            return
        canon = alias_map.get(raw)
        if canon is None:
            # 没有对应人物档案的称呼（比如正文里的「示例昵称」）不进参会者列表
            canon = raw if (config.PEOPLE_DIR / f"{raw}.md").exists() else ""
        if canon and canon not in attendees:
            attendees.append(canon)
    for a in event_page.parse_attendees(fm):
        add_att(a)
    for a in _body_attendees(existing):
        add_att(a)
    for a in _day_speakers(day):
        add_att(a)
    add_att(who)
    if who and who not in attendees and who != "本场发言":
        attendees.append(who)

    bullets: list[str] = []
    for d in drafts:
        if d.get("type") == "person":
            bullets.extend(event_page.person_highlights(d.get("body") or ""))
    bullets = list(dict.fromkeys(bullets))[:12]

    merged_new = event_page.build_event_text(canonical, day, summary, {who: bullets}, attendees)
    extra_aliases = [name] if canonical != name else None
    body = event_page.merge_event_page(
        existing, merged_new, who, day,
        extra_aliases=extra_aliases, extra_attendees=attendees,
    )
    event_draft = {
        "action": "update" if existing else "new",
        "type": "event",
        "title": canonical,
        "path": f"wiki/01-events/{canonical}.md",
        "excerpt": f"活动纪要：{len(bullets)} 条本场要点 · {len(attendees)} 位参会者",
        "body": body,
    }
    rest = [d for d in drafts
            if d.get("type") != "event" and not str(d.get("path", "")).startswith("wiki/01-events/")]
    return [event_draft] + rest


DESTINATIONS = {"person": "wiki/02-people", "concept": "wiki/03-concepts",
                "event": "wiki/01-events", "entity": "wiki/04-entities"}
_SOURCE_LOCK = threading.RLock()


def _hash(body):
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def _old(target):
    return target.read_text(encoding="utf-8") if target.exists() else ""


@router.post("/sources")
def create_source(req: SourceRequest, user=Depends(auth.require_admin)):
    return ingest_sources.public(ingest_sources.create(req, user))


@router.get("/sources")
def sources():
    return {"items": ingest_sources.listing(), "destinations": DESTINATIONS}


@router.get("/sources/{sid}")
def source(sid: str):
    return ingest_sources.public(ingest_sources.get(sid))


@router.get("/sources/{sid}/original")
def original(sid: str):
    src = ingest_sources.get(sid)
    body = base64.b64decode(src["original_base64"]) if src.get("original_base64") else src["text"].encode("utf-8")
    return Response(body, media_type="text/plain; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="source-' + sid + '.txt"'})


class DraftUpdate(BaseModel):
    drafts: list[Draft] = Field(max_length=30)


@router.put("/sources/{sid}/drafts")
@coordinated
def save_drafts(sid: str, req: DraftUpdate):
    with _SOURCE_LOCK:
        src = ingest_sources.get(sid)
        for draft in req.drafts:
            _safe_target(draft.path)
        src["drafts"] = [d.model_dump() for d in req.drafts]
        src["state"] = "draft" if src["drafts"] else "saved"
        ingest_sources.save(src)
    return {"saved": True}


@router.post("/preview")
def preview(req: DraftUpdate):
    results = []
    for draft in req.drafts:
        old = _old(_safe_target(draft.path))
        results.append({"path":draft.path, "base_hash":_hash(old),
                        "diff":"\n".join(difflib.unified_diff(old.splitlines(), draft.body.splitlines(), fromfile="原词条", tofile="拟写入词条", lineterm=""))})
    return {"items":results}


@router.post("/extract")
async def extract(req: ExtractRequest, user=Depends(auth.require_admin), request: Request = None):
    if req.source_id:
        src = ingest_sources.get(req.source_id)
    else:
        # Legacy clients still archive BEFORE invoking AI.
        text = req.text
        if req.material:
            text = get_material(req.material)["text"]
        src = ingest_sources.create(SourceRequest(text=text, event=req.event, speaker=req.speaker), user)
    ingest_sources.ensure_raw(src)
    text, event, speaker = src["text"], src["event"], src["speaker"]
    if len(text.strip()) < 80:
        raise HTTPException(400, "原文已保存；整理至少需要 80 字")
    if request:
        auth.current_admin(request)
    try:
        known = [title for title in _known_titles() if title in text or title in (event, speaker)]
        result = await deepseek.extract(text, event, speaker, known, _existing_profile(speaker))
    except deepseek.NotConfigured as e:
        raise HTTPException(503, str(e))
    except deepseek.UpstreamError as e:
        raise HTTPException(502, str(e))
    if request:
        auth.current_admin(request)
    drafts = []
    for raw in result.get("drafts", [])[:30]:
        d = dict(raw)
        kind = d.get("type", "concept")
        if kind not in DESTINATIONS or (kind == "event" and not event):
            continue
        d.setdefault("path", f"{DESTINATIONS[kind]}/{d.get('title', '未命名')}.md")
        target = _safe_target(d["path"])
        old = _old(target)
        body = d.get("body", "")
        if kind == "person":
            # AI supplies only this source's supplement; historical sections stay byte-for-byte.
            supplement = re.sub(r"\A---\s*\n.*?\n---\s*\n", "", body, count=1, flags=re.S)
            supplement = supplement.replace("## 本场要点", "## 本次材料要点")
            label = re.sub(r"[\r\n#*`\[\]<>]", " ", src["title"])
            heading = f"\n\n## 交流记录与补充 · {label}（{src['id'][:8]}）\n\n"
            body = old + heading + supplement
            if not old:
                import json
                fm, _ = event_page._split(d.get("body", ""))
                fm.update(title=d.get("title", speaker), type="person", tags=["person"],
                          events=[event] if event else [])
                body = "---\n" + "".join(k + ": " + json.dumps(v, ensure_ascii=False) + "\n" for k,v in fm.items()) + "---\n" + heading + supplement
        d.update(body=body, base_hash=_hash(old), action="update" if old else "new")
        draft = Draft(**d)
        draft.body = _with_source(draft.body, src)
        drafts.append(draft.model_dump())
    with _SOURCE_LOCK:
        src = ingest_sources.get(src["id"])
        src.update(drafts=drafts, summary=result.get("summary", ""), state="draft")
        ingest_sources.save(src)
    return {"source_id":src["id"], "raw_path":src["raw_path"], "summary":src["summary"], "drafts":drafts}


def _with_source(body, src):
    marker = "<!-- source:" + src["id"] + " -->"
    if marker not in body:
        # Stable identifier avoids injecting source titles into Markdown link syntax.
        body += "\n\n" + marker + "\n来源：[[" + src["raw_path"][:-3] + "|原始材料 " + src["id"][:8] + "]]（AI 整理，管理员审核发布）\n"
    return body


def _safe_target(rel_path: str) -> Path:
    text = str(rel_path or "").replace("\\", "/")
    if ".." in text.split("/"):
        raise HTTPException(400, f"路径不合法：{rel_path}")
    if len(text.split("/")) != 3 or "/".join(text.split("/")[:2]) not in DESTINATIONS.values():
        raise HTTPException(400, "只能写入人物、活动、概念或实体目录")
    if re.search(r'[<>:"|?*\x00-\x1f]', text) or text.split("/")[-1].startswith("."):
        raise HTTPException(400, "文件名不合法")
    target = (config.VAULT / text).resolve()
    vault_root = config.VAULT.resolve()
    if vault_root not in target.parents:
        raise HTTPException(400, f"路径越界：{rel_path}")
    if target.suffix != ".md":
        raise HTTPException(400, f"只允许写 .md：{rel_path}")
    return target


REBUILD = {"running": False, "pending": False, "seconds": None, "html": None, "error": None}
_REBUILD_LOCK = threading.Lock()


def _build_once() -> None:
    script = config.BASE_DIR / "_tools" / "build.py"
    t0 = time.time()
    try:
        with subprocess.Popen(
            [sys.executable, str(script)],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, encoding="utf-8", errors="replace",
            cwd=str(config.BASE_DIR), start_new_session=(os.name != 'nt'),
        ) as r:
            try:
                r.communicate(timeout=600)
            except subprocess.TimeoutExpired:
                # Kill the dedicated build tree, including Node descendants.
                if os.name == 'nt':
                    subprocess.run(['taskkill', '/PID', str(r.pid), '/T', '/F'], capture_output=True, timeout=15)
                else:
                    os.killpg(r.pid, signal.SIGKILL)
                r.communicate()
                raise
        if r.returncode != 0:
            logging.getLogger('zhihe.errors').error('rebuild_failed exit=%s', r.returncode)
            REBUILD.update(error="资料更新失败，请联系管理员")
        else:
            html = len(list(config.BASE_DIR.joinpath("public").rglob("*.html")))
            REBUILD.update(error=None, html=html)
    except Exception as e:
        logging.getLogger('zhihe.errors').error('rebuild_failed type=%s', type(e).__name__)
        REBUILD.update(error="资料更新失败，请联系管理员")
    finally:
        REBUILD["seconds"] = round(time.time() - t0, 1)


def _run_rebuild():
    # 构建期间又有新的写盘请求：跑完这一轮再补一轮，避免「重建被丢弃、页面永远不更新」。
    while True:
        _build_once()
        with _REBUILD_LOCK:
            if REBUILD.get("pending"):
                REBUILD["pending"] = False
                continue
            REBUILD["running"] = False
            break


def start_rebuild():
    """后台重建，供路由和其他写 vault 的接口复用；重建中再请求会排队补跑一轮。"""
    with _REBUILD_LOCK:
        if REBUILD["running"]:
            REBUILD["pending"] = True
            return {"status": "queued", "seconds": None}
        REBUILD.update(running=True, pending=False, error=None, seconds=None, html=None)
    threading.Thread(target=_run_rebuild, daemon=True).start()
    return {"status": "started"}


@router.post("/rebuild")
def rebuild(user=Depends(auth.require_admin)):
    """整个流程约 100 秒，同步等待体验太差，改成轮询。"""
    allowed, wait = ratelimit.hit('manual-rebuild:'+user['id'], 6, 600)
    if not allowed:
        raise HTTPException(429, '更新请求过于频繁，请稍后重试', headers={'Retry-After': str(wait)})
    return start_rebuild()


@router.get("/rebuild/status")
def rebuild_status():
    return REBUILD




def _member_for_path(path: str) -> dict | None:
    """按人物页路径找对应成员（发布时保护用户手改过的字段用）。"""
    conn = db.get_conn()
    row = conn.execute("SELECT * FROM members WHERE source_path=?", (path,)).fetchone()
    if not row:
        stem = Path(path).stem
        row = conn.execute("SELECT * FROM members WHERE id=?", ("m-" + stem,)).fetchone()
    conn.close()
    return db.row_to_dict(row) if row else None


def _publish_one(drafts: list[Draft], transcript: str, event: str, speaker: str,
                segment: str, dry_run: bool, force: bool, source_id: str = "") -> dict:
    """写一组草稿（一个人 / 一段转写）：先全量预检，再归档 raw，最后逐个写盘。

    预检失败/被 80% 守卫拦下/写盘出错的条目都进 results（action=blocked/invalid/error），
    不会出现「raw 已写、一半词条已写、然后接口 500」的黑箱状态。
    """
    if not source_id:
        raise HTTPException(400, "此旧草稿没有原文来源，请补交原文后重新整理；禁止无来源发布")
    src = ingest_sources.get(source_id)
    if not dry_run:
        ingest_sources.ensure_raw(src)
    raw_path, raw_action = src["raw_path"], "saved"
    if source_id and any(d.base_hash is None for d in drafts):
        raise HTTPException(409, "请先审核目标词条的修改差异")
    if len({d.path for d in drafts}) != len(drafts):
        raise HTTPException(400, "同一组不能重复写入同一个目标")
    plan: list[dict] = []
    for d in drafts:
        item = {"draft": d, "target": None, "exists": False, "body": _with_source(d.body, src),
                "merged": [], "action": None, "reason": ""}
        try:
            item["target"] = _safe_target(d.path)
        except HTTPException as e:
            item.update(action="invalid", reason=str(e.detail))
            plan.append(item)
            continue
        target = item["target"]
        item["exists"] = target.exists()
        exists = item["exists"]
        if d.base_hash is not None and d.base_hash != _hash(_old(target)):
            item.update(action="blocked", reason="词条已被其他操作修改，请重新整理或重新审核差异")
            plan.append(item)
            continue

        # 人物页：用户在自己的档案里改过的字段，以档案为准，不用 AI 稿覆盖
        if d.path.startswith("wiki/02-people/"):
            m = _member_for_path(d.path)
            edited = (m or {}).get("user_edited") or []
            if edited:
                item["body"] = member_to_vault.apply_member_fields(item["body"], m, fields=edited)
                item["merged"] = edited
        elif d.path.startswith("wiki/01-events/") and exists:
            # 活动页是累积的：同一场多个人入库时按发言人合并，不能整页覆盖
            old = target.read_text(encoding="utf-8", errors="replace")
            item["body"] = event_page.merge_event_page(old, item["body"], speaker)

        if exists and not force:
            old_len = len(target.read_text(encoding="utf-8", errors="replace"))
            if len(item["body"]) < old_len * 0.8:
                item.update(action="blocked",
                            reason=f"新内容 {len(item['body'])} 字，原文件 {old_len} 字，疑似丢失原有章节")
                plan.append(item)
                continue
        item["action"] = "update" if exists else "new"
        plan.append(item)

    results, blocked = [], 0
    for item in plan:
        action = item["action"]
        if action in ("blocked", "invalid"):
            blocked += action == "blocked"
            results.append({"path": item["draft"].path, "action": action,
                            "written": False, "reason": item["reason"]})
        elif dry_run:
            results.append({"path": item["draft"].path, "action": action, "written": False})
        else:
            target, body = item["target"], item["body"]
            try:
                if item["exists"]:
                    shutil.copy2(target, target.with_suffix(".md.bak"))
                target.parent.mkdir(parents=True, exist_ok=True)
                ingest_sources.atomic_write(target, body)
                results.append({"path": item["draft"].path, "action": action,
                                "written": True, "merged": item["merged"]})
            except OSError as e:
                results.append({"path": item["draft"].path, "action": "error",
                                "written": False, "reason": f"写盘失败：{e}"})

    if not dry_run:
        done = {r["path"] for r in results if r["written"]}
        src["drafts"] = [d for d in src.get("drafts", []) if d["path"] not in done]
        src["state"] = "draft" if src["drafts"] else "published"
        ingest_sources.save(src)

    return {
        "written": sum(1 for r in results if r["written"]),
        "blocked": blocked,
        "failed": sum(1 for r in results if r["action"] in ("error", "invalid")),
        "results": results,
        "dry_run": dry_run,
        "raw_path": raw_path,
        "raw_action": raw_action,
    }


def _normalize_event_paths(batches: list) -> int:
    """同一天的活动稿如果名字写法不同（AI沙龙 / AI沙龙（第二次）），统一到一个路径。

    两个人分别整理、还没发布时，各自的草稿都以为自己是新活动；
    这里在写盘前按「日期 + 去掉括号的名字」归并，后面的稿子并进第一份（写盘时会 merge）。
    """
    first: dict[tuple[str, str], str] = {}
    changed = 0
    for b in batches:
        for d in getattr(b, "drafts", []):
            if not str(d.path).startswith("wiki/01-events/"):
                continue
            name = Path(d.path).stem
            m = DATE_RE.search(name)
            day = m.group(1) if m else ""
            base = re.sub(r"[（(].*?[）)]", "", name).strip()
            key = (day, base)
            if key not in first:
                alt = _same_day_event(day, name)
                first[key] = alt.name if alt is not None else Path(d.path).name
            canon = first[key]
            if canon != Path(d.path).name:
                d.path = f"wiki/01-events/{canon}"
                changed += 1
    return changed


@router.post("/publish")
@coordinated
def publish(req: PublishRequest):
    with _SOURCE_LOCK:
        return _publish(req)


def _publish(req: PublishRequest):
    """写草稿：支持单组（旧字段）和多组 batches（草稿箱一次写入）。"""
    batches = list(req.batches)
    if batches:
        # Keep the administrator-selected destinations unchanged.
        parts = [
            _publish_one(b.drafts, b.transcript, b.event, b.speaker, b.segment,
                         req.dry_run, req.force, b.source_id)
            if b.drafts else
            {"written": 0, "blocked": 0, "results": [], "dry_run": req.dry_run,
             "raw_path": "(预演，不写入)" if req.dry_run else "",
             "raw_action": ""}
            for b in batches
        ]
        results = [r for part in parts for r in part["results"]]
        return {
            "written": sum(p["written"] for p in parts),
            "blocked": sum(p["blocked"] for p in parts),
            "failed": sum(p.get("failed", 0) for p in parts),
            "results": results,
            "dry_run": req.dry_run,
            "batches": parts,
            "raw_path": "",
            "raw_action": "",
        }

    if not req.drafts:
        raise HTTPException(400, "没有选中的词条")
    return _publish_one(req.drafts, req.transcript, req.event, req.speaker,
                        req.segment, req.dry_run, req.force, req.source_id)




