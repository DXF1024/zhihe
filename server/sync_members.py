"""从本项目 vault 同步成员档案到 SQLite。

只读 vault，单向。网页上的编辑只写数据库，由 user_edited 记录保护。
"""

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import config
import db
import member_fields

# vault 位置统一由 config 决定（可用 VAULT_PATH 环境变量覆盖）
VAULT = config.VAULT
PEOPLE_DIR = VAULT / "wiki" / "02-people"

FM_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.S)

PALETTE = ["#2E6B56", "#B4611F", "#38536E", "#7A5C8E", "#A6402F", "#3F6B4A", "#8A5A2B", "#4A6B7C"]


def unquote(v):
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        return v[1:-1]
    return v


def parse_fm(text):
    m = FM_RE.match(text)
    if not m:
        return {}
    data, cur = {}, None
    for line in m.group(1).split("\n"):
        if re.match(r"^\s+-\s+", line) and cur:
            data.setdefault(cur, [])
            if not isinstance(data[cur], list):
                data[cur] = [data[cur]]
            data[cur].append(unquote(line.strip()[1:]))
            continue
        kv = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if kv:
            k, v = kv.group(1), kv.group(2).strip()
            cur = k
            if v.startswith("[") and v.endswith("]"):
                inner = v[1:-1].strip()
                data[k] = [unquote(x) for x in inner.split(",") if x.strip()] if inner else []
            elif v == "":
                data[k] = []
            else:
                data[k] = unquote(v)
    return data


def extract_section(text, names):
    """取正文里某个二级标题下的正文。"""
    lines = text.split("\n")
    out, capture = [], False
    for line in lines:
        if re.match(r"^##\s+", line):
            capture = any(n in line for n in names)
            continue
        if capture:
            out.append(line)
    return "\n".join(out).strip()


def bullets(section):
    items = []
    for line in section.split("\n"):
        m = re.match(r"^[-*]\s+(.+)$", line.strip())
        if m:
            items.append(re.sub(r"\*\*|\[\[|\]\]", "", m.group(1)).strip("：: "))
    return items


def first_highlight(text):
    """取一句话当卡片摘要：优先「本场要点」，其次「基本信息」的第一条，最后才退回引用块。

    引用块那条路要跳过 callout 的续行——人物页开头的 `> [!warning] 来源性质`
    整段都是来源说明，抽出来当自我介绍会很难看。
    """
    sec = extract_section(text, ["本场要点", "核心要点", "要点"])
    for line in sec.split("\n"):
        line = line.strip()
        if not line or line.startswith("|") or line.startswith("#"):
            continue
        line = re.sub(r"^\*\*?\d+[\.、]\s*", "", line)
        line = re.sub(r"^[-*]\s+", "", line)
        line = re.sub(r"\*\*|\[\[|\]\]", "", line).strip()
        if len(line) >= 8:
            return line[:70]

    # 「## 基本信息」的第一条 bullet，去掉「身份：」这类前缀
    info = extract_section(text, ["基本信息"])
    for line in info.split("\n"):
        m = re.match(r"^[-*]\s+(.+)$", line.strip())
        if m:
            s = re.sub(r"\*\*|\[\[|\]\]", "", m.group(1))
            s = re.sub(r"^[^：:]{1,6}[：:]\s*", "", s).strip()
            if len(s) >= 6:
                return s[:70]

    # 最后才用正文开头的引用块，且必须落在 callout 之外
    in_callout = False
    for line in text.split("\n"):
        if line.startswith("> [!"):
            in_callout = True
            continue
        if in_callout:
            if line.startswith(">"):
                continue
            in_callout = False
        if line.startswith("> "):
            s = re.sub(r"\*\*|\[\[|\]\]", "", line[2:]).strip()
            if len(s) >= 8:
                return s[:70]
    return ""


def parse_person(path: Path) -> dict:
    """解析一份人物页。sync_members 与「恢复知识库版本」共用这一套规则。"""
    text = path.read_text(encoding="utf-8", errors="replace")
    fm = parse_fm(text)
    name = fm.get("title") or path.stem
    aliases = fm.get("aliases", [])
    if isinstance(aliases, str):
        aliases = [aliases]
    tags = fm.get("tags", [])
    if isinstance(tags, str):
        tags = [tags]
    tags = [t for t in tags if t != "person"]
    events = fm.get("events", [])
    if isinstance(events, str):
        events = [events]

    provides = bullets(extract_section(text, ["可对接资源", "能提供"]))
    needs_ = bullets(extract_section(text, ["需求", "想找", "求助"]))
    bio = first_highlight(text)
    if not bio:
        for line in text.split("\n"):
            if line.startswith("> ") and not line.startswith("> [!"):
                bio = re.sub(r"\*\*|\[\[|\]\]", "", line[2:]).strip()
                break

    return {
        "id": "m-" + re.sub(r"\s+", "", path.stem),
        "name": name,
        "alias": "、".join(aliases),
        "role": fm.get("role", ""),
        "industry": fm.get("industry", ""),
        "company": fm.get("company", ""),
        "bio": bio,
        "tags": tags,
        "provides": provides,
        "needs": needs_,
        "events": events,
        "source_path": f"wiki/02-people/{path.name}",
        "updated_at": fm.get("updated", ""),
    }


def main():
    db.init_db()
    conn = db.get_conn()
    cur = conn.cursor()
    added, updated, skipped = 0, 0, 0

    files = sorted(PEOPLE_DIR.glob("*.md"))
    parsed_ids = set()
    for i, p in enumerate(files):
        data = parse_person(p)
        linked = cur.execute("SELECT id FROM members WHERE source_path=?", (data["source_path"],)).fetchone()
        if linked: data["id"] = linked["id"]
        parsed_ids.add(data["id"])
        row = cur.execute("SELECT user_edited FROM members WHERE id=?", (data["id"],)).fetchone()
        exists = row is not None
        edited = member_fields.decode_edited(row["user_edited"]) if exists and "user_edited" in row.keys() else []
        if edited:
            skipped += 1

        values = (
            data["id"], data["name"], data["alias"], data["role"], data["industry"], data["company"],
            data["bio"], db.to_json_field(data["tags"]), db.to_json_field(data["provides"]),
            db.to_json_field(data["needs"]), db.to_json_field(data["events"]),
            PALETTE[i % len(PALETTE)], data["source_path"], data["updated_at"],
        )
        keep = [f for f in member_fields.SYNC_FIELDS if f not in edited]
        sets = [f"{c}=excluded.{c}" for c in keep] + [
            "source_path=excluded.source_path", "updated_at=excluded.updated_at",
        ]
        cur.execute(
            f"""INSERT INTO members (id,name,alias,role,industry,company,bio,tags,provides,needs,events,color,source_path,updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET {', '.join(sets)}""",
            values,
        )
        if exists:
            updated += 1
        else:
            added += 1

    # 缺失文件可能是挂载/同步故障，不自动删除成员或解绑账号。
    removed = 0
    conn.commit()
    total = cur.execute("SELECT COUNT(*) c FROM members").fetchone()["c"]
    conn.close()
    print(f"members: +{added} new, {updated} updated, -{removed} removed, "
          f"{total} total, {skipped} with local edits")


if __name__ == "__main__":
    main()


