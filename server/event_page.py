"""活动页的合成与合并。

同一场活动通常由多个人分别入库：每人只交一份「人物页 + 本场要点」，
战报要的是「一场活动一份纪要」。这里负责两件事：

1. `build_event_text(...)`：用一次抽取的结果合成活动页草稿
2. `merge_event_page(old, new, speaker)`：发布时把新内容并进已有活动页
   —— 参会者取并集，`## 本场要点` 按发言人分块替换/追加，其他章节原样保留
"""

import re
from datetime import date

SECTION_RE = re.compile(r"^##\s+(.+?)\s*$", re.M)
SUB_RE = re.compile(r"^###\s+(.+?)\s*$", re.M)

TITLE_FALLBACK = "未命名活动"


def _split(text: str) -> tuple[dict, str]:
    """切 frontmatter（只认 key: value 和 - item，和 sync_members 同一套子集）。"""
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n?", text or "", re.S)
    if not m:
        return {}, text or ""
    fm, cur = {}, None
    for line in m.group(1).split("\n"):
        if re.match(r"^\s+-\s+", line) and cur:
            fm.setdefault(cur, [])
            if not isinstance(fm[cur], list):
                fm[cur] = [fm[cur]]
            fm[cur].append(line.strip()[1:].strip().strip('"').strip("'"))
            continue
        kv = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if kv:
            k, v = kv.group(1), kv.group(2).strip()
            cur = k
            if v.startswith("[") and v.endswith("]"):
                inner = v[1:-1].strip()
                fm[k] = [x.strip().strip('"') for x in inner.split(",") if x.strip()] if inner else []
            elif v == "":
                fm[k] = []
            else:
                fm[k] = v.strip('"').strip("'")
    return fm, (text or "")[m.end():]


def _sections(body: str) -> list[tuple[str, str]]:
    """按 ## 切正文，返回 [(标题, 正文)]。"""
    parts = re.split(r"^##\s+.*$", body or "", flags=re.M)
    heads = SECTION_RE.findall(body or "")
    out = []
    for i, head in enumerate(heads):
        out.append((head.strip(), (parts[i + 1] if i + 1 < len(parts) else "").strip()))
    return out


def parse_attendees(fm: dict) -> list[str]:
    att = fm.get("attendees") or []
    if isinstance(att, str):
        att = [att]
    return [str(a).strip() for a in att if str(a).strip()]


def parse_speaker_blocks(body: str) -> dict[str, list[str]]:
    """从「## 本场要点」里取出 `### 发言人` 的分块。"""
    for head, text in _sections(body):
        if "本场要点" in head or "核心要点" in head or "要点" in head:
            blocks, cur = {}, None
            for line in text.split("\n"):
                sub = SUB_RE.match(line)
                if sub:
                    cur = sub.group(1).strip()
                    blocks.setdefault(cur, [])
                    continue
                if cur is not None and line.strip().startswith(("- ", "* ")):
                    item = re.sub(r"\*\*|\[\[|\]\]", "", line.strip()[2:].strip())
                    if item:
                        blocks[cur].append(item)
            return blocks
    return {}


def _yaml_str(v: str) -> str:
    s = str(v or "").strip()
    if not s:
        return '""'
    if re.fullmatch(r"[^\s:#\[\]{},&*!|>'\"%@`-][^:#\[\]{},]*", s):
        return s
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _frontmatter(title: str, event_date: str, attendees: list[str], created: str, updated: str,
                 aliases: list[str] | None = None) -> str:
    lines = ["---", f"title: {_yaml_str(title)}", "type: event"]
    if aliases:
        lines.append("aliases:")
        lines.extend(f"  - {_yaml_str(a)}" for a in aliases)
    if event_date:
        lines.append(f"date: {event_date}")
    if attendees:
        lines.append("attendees:")
        lines.extend(f"  - {_yaml_str(a)}" for a in attendees)
    if created:
        lines.append(f"created: {created}")
    lines.append(f"updated: {updated}")
    lines.append("tags:")
    lines.append("  - event")
    lines.append("---")
    return "\n".join(lines)


def build_event_text(event: str, event_date: str, summary: str,
                     speaker_blocks: dict[str, list[str]], attendees: list[str] | None = None) -> str:
    """合成一份全新的活动页正文（不含合并）。"""
    today = date.today().isoformat()
    att = [a for a in (attendees or []) if a]
    text = _frontmatter(event or TITLE_FALLBACK, event_date, att, today, today) + "\n\n"
    if summary:
        text += f"## 活动概况\n\n{summary.strip()}\n\n"
    if speaker_blocks:
        text += "## 本场要点\n\n"
        for who, bullets in speaker_blocks.items():
            text += f"### {who}\n\n"
            for b in bullets:
                text += f"- {b}\n"
            text += "\n"
    return text.rstrip("\n") + "\n"


def _fm_blocks(text: str) -> list[tuple[str, list[str]]]:
    """frontmatter 按「键 + 原始行」拆出来，保留顺序和未知键。"""
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n?", text or "", re.S)
    if not m:
        return []
    blocks: list[tuple[str, list[str]]] = []
    for line in m.group(1).split("\n"):
        kv = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if kv:
            blocks.append((kv.group(1), [line]))
        elif blocks:
            blocks[-1][1].append(line)
    return blocks


def _value_to_lines(key: str, value) -> list[str]:
    if isinstance(value, list):
        vals = [str(x).strip() for x in value if str(x).strip()]
        if not vals:
            return [f"{key}: []"]
        return [f"{key}:"] + [f"  - {_yaml_str(v)}" for v in vals]
    return [f"{key}: {_yaml_str(value)}"]


def _render_fm(blocks: list[tuple[str, list[str]]], updates: dict) -> str:
    handled: dict[str, list[str]] = {}
    order: list[str] = []
    for key, lines in blocks:
        if key in updates:
            if key not in handled:
                handled[key] = _value_to_lines(key, updates[key])
                order.append(key)
            continue
        handled[key] = lines
        order.append(key)
    for key, val in updates.items():
        if key not in handled:
            handled[key] = _value_to_lines(key, val)
            order.append(key)
    out = ["---"]
    for key in order:
        out.extend(handled[key])
    out.append("---")
    return "\n".join(out) + "\n"


def _preamble(body: str) -> str:
    """第一个 ## 之前的正文（导语/引用块）。"""
    idx = body.find("\n## ")
    return (body[:idx] if idx >= 0 else "").strip()


def merge_event_page(old_text: str, new_text: str, speaker: str = "", event_date: str = "",
                     extra_aliases: list[str] | None = None,
                     extra_attendees: list[str] | None = None) -> str:
    """把新抽出的活动页并进已有活动页，尽量不丢任何东西。

    - frontmatter：只更新 title/date/attendees/aliases/updated，其余键和顺序原样保留
    - 导语（第一个 ## 之前的正文）：旧页有就保留
    - `## 活动概况`：旧页有就保留
    - `## 本场要点`：按发言人分块合并；旧页里没有 ### 的普通要点原样保留在最前面
    - 其他章节：旧页的全部保留，新页独有的追加
    """
    old_fm, old_body = _split(old_text or "")
    new_fm, new_body = _split(new_text or "")

    title = str(old_fm.get("title") or new_fm.get("title") or TITLE_FALLBACK)
    day = str(old_fm.get("date") or new_fm.get("date") or event_date or "")
    created = str(old_fm.get("created") or new_fm.get("created") or date.today().isoformat())
    updated = date.today().isoformat()

    old_aliases = old_fm.get("aliases") or []
    if isinstance(old_aliases, str):
        old_aliases = [old_aliases]
    new_aliases = new_fm.get("aliases") or []
    if isinstance(new_aliases, str):
        new_aliases = [new_aliases]
    aliases = [str(a) for a in old_aliases + new_aliases + (extra_aliases or []) if str(a).strip()]
    aliases = [a for a in dict.fromkeys(aliases) if a != title]

    old_att = parse_attendees(old_fm)
    new_att = parse_attendees(new_fm)
    att = list(dict.fromkeys(old_att + new_att + [a for a in (extra_attendees or []) if a]))
    if speaker and speaker not in att:
        att.append(speaker)

    old_blocks = parse_speaker_blocks(old_body)
    new_blocks = parse_speaker_blocks(new_body)
    blocks: dict[str, list[str]] = {k: list(v) for k, v in old_blocks.items()}
    for who, bullets in new_blocks.items():
        merged = blocks.get(who, [])
        for b in bullets:
            if b not in merged:
                merged.append(b)
        blocks[who] = merged

    def general_bullets(body: str) -> list[str]:
        for head, text in _sections(body or ""):
            if "本场要点" in head or "核心要点" in head or "要点" in head:
                out = []
                for line in text.split("\n"):
                    s = line.strip()
                    if s.startswith(("- ", "* ")) and not re.match(r"^\s+", line):
                        item = s[2:].strip()
                        if item and item not in out:
                            out.append(item)
                return out
        return []

    old_general = general_bullets(old_body)
    new_general = general_bullets(new_body)
    general = list(dict.fromkeys(old_general + new_general))

    old_secs = _sections(old_body)
    new_secs = _sections(new_body)
    overview = next((t for h, t in old_secs if "活动概况" in h or "活动简介" in h), "")
    if not overview:
        overview = next((t for h, t in new_secs if "活动概况" in h or "活动简介" in h), "")
    core = ("活动概况", "活动简介", "本场要点", "核心要点", "要点")
    others: list[tuple[str, str]] = [(h, t) for h, t in old_secs if not any(k in h for k in core)]
    seen_heads = {h for h, _ in others}
    for h, txt in new_secs:
        if any(k in h for k in core) or h in seen_heads:
            continue
        others.append((h, txt))
        seen_heads.add(h)

    updates = {
        "title": title,
        "date": day or None,
        "attendees": att,
        "aliases": aliases,
        "created": created,
        "updated": updated,
        "tags": old_fm.get("tags") or new_fm.get("tags") or ["event"],
    }
    updates = {k: v for k, v in updates.items() if v is not None}
    out = _render_fm(_fm_blocks(old_text or new_text or ""), updates) + "\n"

    pre = _preamble(old_body) or _preamble(new_body)
    if pre:
        out += pre + "\n\n"
    if overview:
        out += f"## 活动概况\n\n{overview.strip()}\n\n"
    if general or blocks:
        out += "## 本场要点\n\n"
        for b in general:
            out += f"- {b}\n"
        if general:
            out += "\n"
        for who, bullets in blocks.items():
            if not bullets:
                continue
            out += f"### {who}\n\n"
            for b in bullets:
                out += f"- {b}\n"
            out += "\n"
    for head, text in others:
        if text.strip():
            out += f"## {head}\n\n{text.strip()}\n\n"
    return out.rstrip("\n") + "\n"


def person_highlights(body: str, limit: int = 8) -> list[str]:
    """从人物页正文里取「本场要点」的列表条目（去掉双链/加粗）。"""
    for head, text in _sections(body or ""):
        if "本场要点" in head or "核心观点" in head or "本场观点" in head:
            out = []
            for line in text.split("\n"):
                s = line.strip()
                if s.startswith(("- ", "* ")):
                    item = re.sub(r"\*\*|\[\[|\]\]", "", s[2:].strip()).strip()
                    if item:
                        out.append(item)
                if len(out) >= limit:
                    break
            return out
    return []
