"""把 members 表里的档案字段写回 vault 人物页（我的档案 → 知识库）。

方向和原来相反：原来只有 vault → members（AI 从转写整理，用户只能被动接受），
现在用户在「我的档案」里填的内容（公司、行业、身份、一句话介绍、能提供、正在找）
会写回 wiki/02-people/*.md，再触发重建，知识库页面跟档案保持一致。

只改这几处，其余段落（参会记录、本场要点等）原样保留：
- frontmatter：title / role / industry / company / aliases / tags / events / updated
- 正文第一段引用（`> 一句话介绍`）
- 「可对接资源」（或「能提供」）小节
- 「待对接需求」（或「需求 / 想找 / 求助」）小节
"""

from write_coordination import coordinated
import html
import json
import re
import shutil
from datetime import date
from pathlib import Path

import config

FM_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.S)
KEY_RE = re.compile(r"^([A-Za-z_][\w-]*):\s*(.*)$")

PROVIDE_NAMES = ["可对接资源", "能提供"]
NEED_NAMES = ["待对接需求", "需求", "想找", "求助"]

# 用户档案 → 人物页 frontmatter 的字段映射（简单字段）
FM_SCALAR = {"name": "title", "role": "role", "industry": "industry", "company": "company"}
# 列表字段
FM_LIST = {"alias": "aliases", "tags": "tags", "events": "events"}


def _yaml_scalar(v: str) -> str:
    """frontmatter 里的字符串：能用裸词的用裸词，否则用 JSON 风格双引号（YAML 兼容）。"""
    s = str(v or "").strip()
    if not s:
        return '""'
    if re.fullmatch(r"[^\s:#\[\]{},&*!|>'\"%@`-][^:#\[\]{},]*", s):
        return s
    return json.dumps(s, ensure_ascii=False)


def _set_fm_fields(text: str, updates: dict) -> str:
    """改 frontmatter 里指定的键，保留其他键和顺序；没有的键追加到末尾。"""
    m = FM_RE.match(text)
    if not m:
        # 没有 frontmatter 就补一个
        lines = ["---"]
        for k, v in updates.items():
            lines.extend(_fm_lines(k, v))
        lines += ["---", ""]
        return "\n".join(lines) + text

    fm_lines = m.group(1).split("\n")
    # 把 frontmatter 拆成 (key, [原始行]) 块
    blocks, cur = [], None
    for line in fm_lines:
        kv = KEY_RE.match(line)
        if kv and not line.startswith((" ", "\t")):
            cur = [kv.group(1), [line]]
            blocks.append(cur)
        elif cur is not None:
            cur[1].append(line)
        else:
            blocks.append([None, [line]])

    remaining = dict(updates)
    out_lines = []
    for key, lines in blocks:
        if key is None:
            out_lines.extend(lines)
            continue
        if key in remaining:
            out_lines.extend(_fm_lines(key, remaining.pop(key)))
        else:
            out_lines.extend(lines)
    for key, value in remaining.items():
        out_lines.extend(_fm_lines(key, value))

    body = text[m.end():]
    return "---\n" + "\n".join(out_lines) + "\n---\n" + body


def _fm_lines(key: str, value) -> list[str]:
    if isinstance(value, list):
        vals = [str(x).strip() for x in value if str(x).strip()]
        if not vals:
            return [f"{key}: []"]
        return [f"{key}:"] + [f"  - {_yaml_scalar(v)}" for v in vals]
    return [f"{key}: {_yaml_scalar(value)}"]


def _replace_section(body: str, names: list[str], bullets: list[str]) -> str:
    """把某个二级小节的内容换成给定列表；找不到就追加；列表为空时删掉这个小节。"""
    lines = body.split("\n")
    start = None
    for i, line in enumerate(lines):
        if re.match(r"^##\s+", line) and any(n in line for n in names):
            start = i
            break
    content = ([f"- {b}" for b in bullets] if bullets else [])
    if start is None:
        if not content:
            return body
        return body.rstrip("\n") + f"\n\n## {names[0]}\n\n" + "\n".join(content) + "\n"

    end = len(lines)
    for j in range(start + 1, len(lines)):
        if re.match(r"^##\s+", lines[j]) or re.match(r"^#\s+", lines[j]):
            end = j
            break

    head = lines[start]
    if not content:
        # 小节清空：连标题一起删掉
        rest = lines[:start] + lines[end:]
        return re.sub(r"\n{3,}", "\n\n", "\n".join(rest)).rstrip("\n") + "\n"

    new_sec = [head, ""] + content + [""]
    return "\n".join(lines[:start] + new_sec + lines[end:])


def _replace_bio(body: str, bio: str) -> str:
    lines = body.split("\n")
    quote = f"> {bio}"
    in_callout = False
    for i, line in enumerate(lines):
        if line.startswith("> [!"):
            in_callout = True
            continue
        if in_callout:
            if line.startswith(">"):
                continue
            in_callout = False
        if line.startswith("> ") and line.strip() != ">":
            lines[i] = quote if bio else ""
            return "\n".join(lines)
    if not bio:
        return body
    # 没有引用块：插到第一个标题之后（没有标题就放正文最前）
    insert_at = 0
    for i, line in enumerate(lines):
        if line.startswith("# "):
            insert_at = i + 1
            break
    lines[insert_at:insert_at] = ["", quote]
    return "\n".join(lines)


def apply_member_fields(text: str, member: dict, fields: list[str] | None = None) -> str:
    """把 member 里的字段套到人物页文本上。fields 为 None 表示所有同步字段。"""
    keys = set(fields) if fields else {
        "name", "alias", "role", "industry", "company", "bio", "tags", "provides", "needs", "events",
    }

    updates = {}
    for src, dst in FM_SCALAR.items():
        if src in keys and member.get(src) is not None:
            updates[dst] = member.get(src) or ""
    for src, dst in FM_LIST.items():
        if src in keys:
            val = member.get(src)
            if isinstance(val, str):
                val = [x.strip() for x in re.split(r"[,，、]", val) if x.strip()]
            vals = [str(x).strip() for x in (val or []) if str(x).strip()]
            if dst == "aliases":
                # 别名等于自己名字会被 Quartz 当成重定向页，从侧栏目录树里消失
                vals = [v for v in vals if v != str(member.get("name") or "").strip()]
            if dst == "tags" and "type: person" in text:
                # 数据库里的 tags 不含 type 标签，写回时补上，索引/筛选还能用
                if "person" not in vals:
                    vals = ["person"] + vals
            updates[dst] = vals
    if "bio" in keys:
        updates["updated"] = str(member.get("updated_at") or "")[:10] or date.today().isoformat()
    vis = str(member.get("visibility") or "").strip()
    if vis in ("public", "private"):
        updates["visibility"] = vis

    m = FM_RE.match(text)
    body = text[m.end():] if m else text
    if "bio" in keys:
        body = _replace_bio(body, _md_escape(str(member.get("bio") or "").strip()))
    if "provides" in keys:
        body = _replace_section(body, PROVIDE_NAMES,
                                [_md_escape(v) for v in (member.get("provides") or [])])
    if "needs" in keys:
        body = _replace_section(body, NEED_NAMES,
                                [_md_escape(v) for v in (member.get("needs") or [])])

    if m:
        return _set_fm_fields(text[:m.end()], updates) + body
    # 没有 frontmatter：_set_fm_fields 会补一段 fm 再把传入文本接上，
    # 这里必须只传更新后的 body，否则正文会被拼两次。
    return _set_fm_fields(body, updates)


def _md_escape(value) -> str:
    """成员自己填的文本一律当纯文本：不让它变成 HTML/脚本进公开知识库。"""
    return html.escape(str(value or ""), quote=False)


def _safe_stem(name: str) -> str:
    return re.sub(r'[\\/:*?"<>|]+', "", str(name or "")).strip() or "未命名"


def page_path(member: dict) -> Path:
    """人物页路径：优先 source_path，其次按姓名找。"""
    source = str(member.get("source_path") or "").strip()
    if source:
        p = config.VAULT / source
        try:
            if config.PEOPLE_DIR.resolve() in p.resolve().parents:
                return p
        except OSError:
            pass
    return config.PEOPLE_DIR / f"{_safe_stem(member.get('name'))}-{_safe_stem(member['id'])}.md"


def _new_page(member: dict) -> str:
    today = date.today().isoformat()
    text = "\n".join([
        "---",
        f"title: {_yaml_scalar(member.get('name') or '未命名')}",
        "type: person",
        f"role: {_yaml_scalar(member.get('role') or '')}",
        f"industry: {_yaml_scalar(member.get('industry') or '')}",
        f"company: {_yaml_scalar(member.get('company') or '')}",
        *([f"visibility: {member.get('visibility')}"] if str(member.get("visibility") or "") in ("public", "private") else []),
        f"created: {today}",
        f"updated: {today}",
        "---",
        "",
        f"> {_md_escape(member.get('bio') or '')}".rstrip(),
        "",
    ])
    return apply_member_fields(text, member)


@coordinated
def sync_member_to_vault(member_id: str, with_changed: bool = False) -> str | tuple[str, bool]:
    """把数据库里的档案写回人物页，返回 vault 相对路径（失败返回 ""）。

    with_changed=True 时返回 (path, 是否真的写盘)；调用方据此决定要不要重建，
    避免「内容没变也触发一次 Quartz」。
    """
    def _ret(rel: str, changed: bool):
        return (rel, changed) if with_changed else rel
    import db

    conn = db.get_conn()
    row = conn.execute("SELECT * FROM members WHERE id=?", (member_id,)).fetchone()
    conn.close()
    if not row:
        return _ret("", False)
    member = db.row_to_dict(row)

    target = page_path(member)
    target.parent.mkdir(parents=True, exist_ok=True)
    rel = target.relative_to(config.VAULT).as_posix()

    with db.connection() as check:
        owner = check.execute("SELECT id FROM members WHERE source_path=? AND id<>?", (rel, member_id)).fetchone()
    if owner:
        raise ValueError("人物页已属于其他成员，拒绝覆盖")
    if target.exists():
        old = target.read_text(encoding="utf-8", errors="replace")
        new = apply_member_fields(old, member)
        if new == old:
            return _ret(rel, False)
        shutil.copy2(target, target.with_suffix(".md.bak"))
    else:
        new = _new_page(member)
    target.write_text(new, encoding="utf-8")

    # 新建的页面回写 source_path，下次同步能对上
    conn = db.get_conn()
    conn.execute("UPDATE members SET source_path=? WHERE id=?", (rel, member_id))
    conn.commit()
    conn.close()
    return _ret(rel, True)
