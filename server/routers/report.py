"""战报生成：把一场活动的知识沉淀写成可以对外发布的稿件。

数据源全部来自 vault 与数据库，不额外维护一份「战报素材」：
    wiki/01-events/*.md   活动纪要（已经是整理过的精华，主素材）
    wiki/02-people/*.md   参会者档案（抽 role + 本场要点）
    needs 表              需求大厅里还 open 的需求
"""

from write_coordination import coordinated
import json
import re
import time
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

import auth
import config
import db
from ai import report as ai_report
from routers import ingest

# 战报是对外发布物，调 DeepSeek 也烧额度，只给管理员
router = APIRouter(
    prefix="/api/report",
    tags=["report"],
    dependencies=[Depends(auth.require_admin)],
)

FM_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.S)

TONES = {
    "wechat": "公众号推文",
    "moments": "朋友圈短文",
    "memo": "内部纪要",
}


# ---------------- frontmatter 解析（只覆盖本库用到的写法） ----------------

def _split_fm(text: str) -> tuple[dict, str]:
    m = FM_RE.match(text)
    if not m:
        return {}, text
    data: dict = {}
    cur = None
    for line in m.group(1).split("\n"):
        if re.match(r"^\s+-\s+", line) and cur:
            data.setdefault(cur, [])
            if not isinstance(data[cur], list):
                data[cur] = [data[cur]]
            data[cur].append(line.strip()[1:].strip().strip('"').strip("'"))
            continue
        kv = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if not kv:
            continue
        k, v = kv.group(1), kv.group(2).strip()
        cur = k
        if v.startswith("[") and v.endswith("]"):
            inner = v[1:-1].strip()
            data[k] = [x.strip().strip('"').strip("'") for x in inner.split(",") if x.strip()] if inner else []
        elif v == "":
            data[k] = []
        else:
            data[k] = v.strip('"').strip("'")
    return data, text[m.end():]


def _section_bullets(body: str, names: list[str], limit: int = 3) -> list[str]:
    """取某几个 `## 小节` 下的列表条目，按出现顺序。"""
    out, grabbing = [], False
    for line in body.split("\n"):
        if line.startswith("## "):
            head = line[3:].strip()
            grabbing = any(head.startswith(n) for n in names)
            continue
        if grabbing and line.strip().startswith(("- ", "* ")):
            item = line.strip()[2:].strip()
            item = re.sub(r"\*\*|\[\[|\]\]", "", item)
            if item:
                out.append(item)
                if len(out) >= limit:
                    break
    return out


def _person_brief(name: str) -> str:
    p = config.PEOPLE_DIR / f"{name}.md"
    if not p.exists():
        return ""
    text = p.read_text(encoding="utf-8", errors="replace")
    fm, body = _split_fm(text)
    role = str(fm.get("role") or "").strip()
    points = _section_bullets(body, ["本场要点", "本场观点", "核心观点"], limit=3)
    if not role and not points:
        return ""
    head = f"- {name}"
    if role:
        head += f"（{role}）"
    if points:
        head += "：" + "；".join(points)
    return head


def _open_needs(attendees: list[str]) -> list[str]:
    try:
        conn = db.get_conn()
        rows = conn.execute(
            "SELECT n.title, n.type, n.tags, m.name FROM needs n "
            "LEFT JOIN members m ON m.id = n.author_id "
            "WHERE n.status = 'open' ORDER BY n.created_at DESC"
        ).fetchall()
        conn.close()
    except Exception:
        return []

    inside, outside = [], []
    for r in rows:
        try:
            tags = json.loads(r["tags"] or "[]")
        except Exception:
            tags = []
        label = {"seek": "求助", "offer": "可提供", "partner": "找合作", "idea": "想法"}.get(r["type"], "需求")
        line = f"- [{label}] {r['title']}"
        if r["name"]:
            line += f"（{r['name']}）"
        if tags:
            line += " · 标签：" + "、".join(tags)
        (inside if r["name"] in attendees else outside).append(line)
    return inside


# ---------------- 素材组装 ----------------

def _event_path(name: str) -> Path:
    if not name:
        raise HTTPException(400, "没有指定活动")
    # 只允许 EVENT_DIR 下的直接子文件，挡住路径穿越
    p = (config.EVENT_DIR / name).resolve()
    if config.EVENT_DIR.resolve() not in p.parents or p.suffix != ".md":
        raise HTTPException(400, "活动文件名不合法")
    if not p.exists():
        raise HTTPException(404, "找不到这个活动")
    return p


def _transcript_days() -> list[dict]:
    """按日期把 raw 转写分组：没有活动纪要时也能直接拿转写当素材。"""
    days: dict[str, list[Path]] = {}
    if config.TRANSCRIPT_DIR.exists():
        for p in sorted(config.TRANSCRIPT_DIR.glob("*.md")):
            m = re.match(r"(\d{4}-\d{2}-\d{2})-(.+)$", p.stem)
            if not m:
                continue
            days.setdefault(m.group(1), []).append(p)
    out = []
    for day, files in sorted(days.items(), reverse=True):
        speakers = []
        for f in files:
            name = ingest.transcript_speaker(f)
            if name and name not in speakers:
                speakers.append(name)
        out.append({
            "kind": "transcripts",
            "value": f"transcripts:{day}",
            "date": day,
            "title": f"{day}（仅转写，{len(files)} 段）",
            "speakers": speakers,
            "files": len(files),
            "chars": sum(f.stat().st_size for f in files),
        })
    return out


def _transcript_speakers(day: str) -> list[str]:
    for d in _transcript_days():
        if d["date"] == day:
            return d["speakers"]
    return []


def _transcript_material(day: str, limit_chars: int = 9000) -> tuple[str, list[str]]:
    """把某一天的所有转写拼成素材，带发言人小标题。"""
    parts, speakers, total = [], [], 0
    if not config.TRANSCRIPT_DIR.exists():
        return "", []
    for p in sorted(config.TRANSCRIPT_DIR.glob(f"{day}-*.md")):
        name = ingest.transcript_speaker(p) or "未署名"
        text = p.read_text(encoding="utf-8", errors="replace")
        fm, body = _split_fm(text)
        body = body.strip() or text.strip()
        if name not in speakers:
            speakers.append(name)
        piece = f"### {name}（{fm.get('speaker') or name}）\n{body}"
        if total + len(piece) > limit_chars:
            piece = piece[: max(0, limit_chars - total)]
        parts.append(piece)
        total += len(piece)
        if total >= limit_chars:
            break
    return "\n\n".join(parts), speakers


def _event_attendees(fm: dict, path: Path) -> list[str]:
    att = fm.get("attendees") or []
    if isinstance(att, str):
        att = [att]
    att = [str(a).strip() for a in att if str(a).strip()]
    if att:
        return att
    # 活动页没写 attendees：按同一天的转写发言人推断，不然参会者档案一条都读不到
    day = str(fm.get("date") or "").strip()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
        m = re.match(r"(\d{4}-\d{2}-\d{2})", path.stem)
        day = m.group(1) if m else ""
    return _transcript_speakers(day) if day else []


def _concept_snippets(material: str, limit: int = 5) -> str:
    """只挑素材里真的提到的概念词条，避免把整本概念库塞进战报。"""
    if not config.CONCEPT_DIR.exists():
        return ""
    hits = []
    for p in sorted(config.CONCEPT_DIR.glob("*.md")):
        if p.stem not in material and p.stem.lower() not in material.lower():
            continue
        text = p.read_text(encoding="utf-8", errors="replace")
        _, body = _split_fm(text)
        line = next((l.strip()[2:].strip() for l in body.split("\n")
                     if l.strip().startswith(("- ", "* "))), "")
        line = re.sub(r"\*\*|\[\[|\]\]", "", line)[:80]
        hits.append(f"- {p.stem}：{line}" if line else f"- {p.stem}")
        if len(hits) >= limit:
            break
    return "\n".join(hits)


@router.get("/events")
def list_events():
    sources = []
    events = []
    if config.EVENT_DIR.exists():
        for p in sorted(config.EVENT_DIR.glob("*.md"), reverse=True):
            fm, _ = _split_fm(p.read_text(encoding="utf-8", errors="replace"))
            att = _event_attendees(fm, p)
            item = {
                "file": p.name,
                "title": fm.get("title") or p.stem,
                "date": fm.get("date") or "",
                "topic": fm.get("topic") or "",
                "status": fm.get("status") or "",
                "attendees": len(att),
                "attendees_names": att,
                "chars": p.stat().st_size,
            }
            events.append(item)
            sources.append({"kind": "event", "value": f"event:{p.name}", **item})
    for d in _transcript_days():
        sources.append(d)
    return {"events": events, "sources": sources, "tones": TONES}


class GenerateRequest(BaseModel):
    event: str = ""                # 兼容旧参数：wiki/01-events 下的文件名
    source: str = ""               # event:<文件名> 或 transcripts:<日期>
    tone: str = "wechat"
    include_needs: bool = True     # 附带需求大厅
    include_concepts: bool = False # 附带概念词条


@router.post("/generate")
async def generate(req: GenerateRequest, request: Request = None):
    tone = req.tone if req.tone in TONES else "wechat"
    source = req.source or (f"event:{req.event}" if req.event else "")

    event_meta = {"file": "", "title": "", "date": "", "location": "", "attendees": 0}
    if source.startswith("transcripts:"):
        day = source.split(":", 1)[1]
        body, attend_names = _transcript_material(day)
        if not body:
            raise HTTPException(404, f"{day} 这天没有转写")
        title = f"{day} AI交流会"
        attendees = attend_names
        material_parts = [f"### 活动纪要（由 {day} 当天的转写原文汇总）\n{body}"]
    else:
        fname = source[len("event:"):] if source.startswith("event:") else req.event
        path = _event_path(fname)
        fm, body = _split_fm(path.read_text(encoding="utf-8", errors="replace"))
        title = str(fm.get("title") or path.stem)
        attendees = _event_attendees(fm, path)
        event_meta = {
            "file": path.name, "title": title,
            "date": str(fm.get("date") or ""),
            "location": str(fm.get("location") or ""),
            "attendees": len(attendees),
        }
        material_parts = [f"### 活动纪要\n{body.strip()}"]

    briefs = [b for b in (_person_brief(n) for n in attendees) if b]
    needs = _open_needs(attendees) if req.include_needs else []

    if briefs:
        material_parts.append("### 参会者档案摘要\n" + "\n".join(briefs))
    if needs:
        material_parts.append("### 需求大厅里还没被接住的需求\n" + "\n".join(needs))
    material = "\n\n".join(material_parts)
    if req.include_concepts:
        concepts = _concept_snippets(material)
        if concepts:
            material += "\n\n### 素材里提到的概念词条\n" + concepts

    t0 = time.time()
    if request:
        auth.current_admin(request)
    try:
        result = await ai_report.generate(material, tone, title)
    except ai_report.deepseek.NotConfigured as e:
        raise HTTPException(503, str(e))
    except ai_report.deepseek.UpstreamError as e:
        raise HTTPException(502, str(e))
    if request:
        auth.current_admin(request)
    elapsed = round(time.time() - t0, 1)

    draft = str(result.get("body") or "").strip()
    if not draft:
        raise HTTPException(502, "模型返回了空内容")

    quotes = result.get("quotes") or []
    if not isinstance(quotes, list):
        quotes = []
    notes = result.get("notes") or []
    if not isinstance(notes, list):
        notes = []

    return {
        "tone": tone,
        "tone_label": TONES[tone],
        "title": str(result.get("title") or title).strip(),
        "body": draft,
        "quotes": [q for q in quotes if isinstance(q, dict) and q.get("text")],
        "notes": [ str(n) for n in notes if str(n).strip() ],
        "words": len(re.sub(r"\s", "", draft)),
        "seconds": elapsed,
        "usage": result.get("usage", {}),
        "event": {
            **event_meta,
            "title": title,
            "attendees": len(attendees),
        },
        "source": source,
        "stats": {
            "material_chars": len(material),
            "briefs": len(briefs),
            "needs": len(needs),
        },
    }


# ---------------- 战报归档 ----------------

class SaveRequest(BaseModel):
    event: str = ""
    title: str = ""
    body: str = Field(max_length=200_000)
    tone: str = "wechat"
    date: str = ""       # 仅转写场次时用
    source: str = ""     # event:<文件> / transcripts:<日期>


def _vault_str(value: str) -> str:
    """JSON 字符串同时也是合法的 YAML 双引号字符串，省得自己转义。"""
    return json.dumps(str(value), ensure_ascii=False)


def _safe_stem(text: str) -> str:
    text = re.sub(r'[\\/:*?"<>|\r\n\t]', " ", str(text))
    text = re.sub(r"\s+", " ", text).strip().strip(".")[:60]
    return text or "未命名战报"


@router.post("/save")
@coordinated
def save_report(req: SaveRequest, _: dict = Depends(auth.require_admin)):
    fm: dict = {}
    source_field = req.source or ""
    if req.event:
        try:
            event_path = _event_path(req.event)
        except HTTPException:
            event_path = None
        if event_path:
            fm, _ = _split_fm(event_path.read_text(encoding="utf-8", errors="replace"))
            source_field = "wiki/01-events/" + event_path.name
    event_title = str(fm.get("title") or req.event or req.date or "未命名活动").strip()
    title = (req.title or event_title).strip()[:80]
    body = req.body.strip()
    if not body:
        raise HTTPException(400, "战报正文是空的，没有可保存的内容")

    tone = req.tone if req.tone in TONES else "wechat"
    event_date = str(fm.get("date") or req.date or "").strip()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", event_date):
        event_date = datetime.now().strftime("%Y-%m-%d")
    attendees = fm.get("attendees") or []
    if isinstance(attendees, str):
        attendees = [attendees]

    config.REPORT_DIR.mkdir(parents=True, exist_ok=True)
    stem = f"{event_date}-{_safe_stem(title)}"
    target = config.REPORT_DIR / f"{stem}.md"
    if target.exists():
        target = config.REPORT_DIR / f"{stem}-{datetime.now().strftime('%H%M%S')}.md"
    n = 2
    while target.exists():
        target = config.REPORT_DIR / f"{stem}-{datetime.now().strftime('%H%M%S')}-{n}.md"
        n += 1

    lines = [
        "---",
        f"title: {_vault_str(title)}",
        "type: report",
        f"event: {_vault_str(event_title)}",
        f"date: {event_date}",
        f"tone: {tone}",
        f"attendees: {len(attendees)}",
        f"source: {_vault_str(source_field)}",
        f"created: {datetime.now().strftime('%Y-%m-%d')}",
        "tags:",
        "  - report",
        "---",
        "",
        body,
        "",
    ]
    target.write_text("\n".join(lines), encoding="utf-8")
    rebuild = ingest.start_rebuild()

    return {
        "path": f"wiki/04-reports/{target.name}",
        "url": config.kb_url(f"wiki/04-reports/{target.stem}"),
        "title": title,
        "event": event_title,
        "date": event_date,
        "rebuild": rebuild,
    }
