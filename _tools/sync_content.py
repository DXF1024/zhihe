"""vault -> content 单向同步。

原则：
1. 只读 vault，绝不回写。
2. Dataview 查询在同步时展开成静态 Markdown 表格（Quartz 不认识 dataview）。
3. 补齐 Quartz 需要的 index.md。
"""

import os
import re
import shutil
import sys
from collections import defaultdict
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

# PPT 文字提取：extract_pptx.py 与本文件同目录。
# 正常跑 python _tools/sync_content.py 时脚本目录就在 sys.path；
# 万一被别的程序按文件路径加载，再把本目录补进 sys.path 兜底。
try:
    from extract_pptx import extract_slides, render_markdown as render_slides_md
except ImportError:  # pragma: no cover - 仅非脚本方式加载时可能走到
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from extract_pptx import extract_slides, render_markdown as render_slides_md

# vault 与输出目录都可以用环境变量覆盖；默认保持本机开发路径不变
BASE_DIR = Path(__file__).resolve().parent.parent
VAULT = Path(os.getenv("VAULT_PATH") or (BASE_DIR / "vault")).expanduser()
CONTENT = Path(os.getenv("CONTENT_DIR") or (BASE_DIR / "content")).expanduser()

_PUBLISH_RAW = os.getenv("PUBLISH_RAW", "").strip().lower() in ("1", "true", "yes", "on")
# 原始层默认不上公开站点：转写里是逐字口语，含公司/项目/他人评价。
# 如果确实要公开，部署时设 PUBLISH_RAW=1。
EXCLUDE_DIRS = {".obsidian", ".trash", "templates"} | (set() if _PUBLISH_RAW else {"raw"})
EXCLUDE_FILES = {"AGENTS.md", "入库提示词.md", "MVP.html", "MVP-v2.html"}

LINK_RE = re.compile(r"\[\[([^\]]+?)\]\]")
FM_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.S)
DV_RE = re.compile(r"```dataview[ \t]*\r?\n(.*?)\r?\n```", re.S)


def norm(s):
    return re.sub(r"\s+", "", str(s)).replace("（", "(").replace("）", ")").lower()


def unquote(v):
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        return v[1:-1]
    return v


def parse_fm(text):
    m = FM_RE.match(text)
    if not m:
        return {}, 0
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
    return data, len(m.group(0))


class Vault:
    def __init__(self, root):
        self.root = root
        self.pages = {}
        self.stem = defaultdict(list)
        self.alias = defaultdict(list)
        self.inlinks = defaultdict(set)
        for p in root.rglob("*.md"):
            rel = p.relative_to(root)
            if any(part in EXCLUDE_DIRS for part in rel.parts):
                continue
            if p.name in EXCLUDE_FILES:
                continue
            text = p.read_text(encoding="utf-8", errors="replace")
            fm, fm_len = parse_fm(text)
            if str(fm.get("visibility", "")).strip("\"'").lower() == "private":
                continue
            key = str(rel).replace("\\", "/")
            aliases = fm.get("aliases", [])
            if isinstance(aliases, str):
                aliases = [aliases]
            tags = fm.get("tags", [])
            if isinstance(tags, str):
                tags = [tags]
            self.pages[key] = {
                "path": p,
                "rel": key,
                "stem": p.stem,
                "dir": str(rel.parent).replace("\\", "/"),
                "fm": fm,
                "title": fm.get("title") or p.stem,
                "type": fm.get("type", ""),
                "aliases": aliases,
                "tags": tags,
                "text": text,
                "fm_len": fm_len,
            }
            self.stem[norm(p.stem)].append(key)
            for a in aliases:
                self.alias[norm(a)].append(key)

        for key, info in self.pages.items():
            for t in LINK_RE.findall(info["text"][info["fm_len"]:]):
                target = resolve_in(self, t.split("|")[0].split("#")[0].strip())
                if target and target != key:
                    self.inlinks[target].add(key)

    def resolve(self, target):
        return resolve_in(self, target)


def resolve_in(vault, target):
    t = str(target).strip()
    if not t:
        return None
    p = norm(t[:-3] if t.lower().endswith(".md") else t)
    for path in vault.pages:
        q = norm(path[:-3] if path.endswith(".md") else path)
        if q == p:
            return path
    seg = t.split("/")[-1]
    k = norm(seg)
    hit = vault.stem.get(k) or vault.alias.get(k)
    return hit[0] if hit else None


def fmt_value(vault, key, expr):
    """求值一个 dataview 字段表达式。"""
    info = vault.pages[key]
    fm = info["fm"]
    expr = expr.strip()

    join_m = re.match(r'join\((\w+),\s*"([^"]*)"\)', expr)
    if join_m:
        field, sep = join_m.group(1), join_m.group(2)
        val = fm.get(field, [])
        if isinstance(val, str):
            val = [val]
        return sep.join(str(x) for x in val) if val else ""

    len_m = re.match(r"length\(file\.inlinks\)", expr)
    if len_m:
        return str(len(vault.inlinks.get(key, ())))

    if expr == "file.name":
        return info["stem"]
    if expr == "file.link":
        return f"[[{info['stem']}]]"
    if expr == "file.folder":
        return info["dir"]

    val = fm.get(expr, "")
    if isinstance(val, list):
        return "、".join(str(x) for x in val)
    return str(val)


def strip_self_aliases(text, stem, title):
    """删掉「别名等于本页名字」的 aliases。

    Quartz 会把这种页面当成别名重定向页，导致它不出现在侧栏目录树里
    （页面本身还在，点目录页也能打开）。同步时统一清掉，源头文件不动。
    """
    m = FM_RE.match(text)
    if not m or "aliases" not in m.group(1):
        return text
    me = {norm(stem), norm(title)}
    lines = m.group(1).split("\n")
    out, i, changed = [], 0, False
    while i < len(lines):
        line = lines[i]
        am = re.match(r"^aliases:\s*(.*)$", line, re.I)
        if not am:
            out.append(line)
            i += 1
            continue
        rest = am.group(1).strip()
        if rest.startswith("[") and rest.endswith("]"):
            vals = [unquote(x).strip() for x in rest[1:-1].split(",") if x.strip()]
            kept = [v for v in vals if norm(v) not in me]
            changed = changed or kept != vals
            if kept:
                out.append("aliases: [" + ", ".join(kept) + "]")
            i += 1
            continue
        # 块状写法：aliases: 后面跟若干 "- 名称"
        j = i + 1
        block = []
        while j < len(lines) and re.match(r"^\s*-\s+", lines[j]):
            block.append(lines[j])
            j += 1
        vals = [unquote(re.sub(r"^\s*-\s+", "", b)).strip() for b in block]
        kept = [v for v in vals if norm(v) not in me]
        changed = changed or kept != vals
        if kept:
            out.append("aliases:")
            out.extend(f"  - {v}" for v in kept)
        i = j
    if not changed:
        return text
    return "---\n" + "\n".join(out) + "\n---\n" + text[m.end():]


def split_fields(spec):
    """按逗号切分字段列表，忽略引号/括号内的逗号。"""
    out, buf, depth, inq = [], "", 0, False
    for ch in spec:
        if ch == '"':
            inq = not inq
        if not inq:
            if ch in "([":
                depth += 1
            elif ch in ")]":
                depth -= 1
            elif ch == "," and depth == 0:
                out.append(buf.strip())
                buf = ""
                continue
        buf += ch
    if buf.strip():
        out.append(buf.strip())
    return out


def aliased(expr):
    m = re.match(r"^(.*?)\s+AS\s+(.+)$", expr, re.I)
    if m:
        return m.group(1).strip(), m.group(2).strip()
    return expr.strip(), None


def render_dataview(vault, query):
    lines = [l for l in query.strip().split("\n") if l.strip()]
    if not lines:
        return ""

    head = lines[0].strip()
    m = re.match(r"^(TABLE|LIST)\b\s*(.*)$", head, re.I)
    if not m:
        return f"*（不支持的查询：{head}）*"
    kind = m.group(1).upper()
    fields = split_fields(m.group(2)) if kind == "TABLE" else []

    source, where, group_by, sort, limit = "", None, None, None, None
    for line in lines[1:]:
        s = line.strip()
        fm_ = re.match(r'^FROM\s+"([^"]+)"', s, re.I)
        if fm_:
            source = fm_.group(1)
            continue
        wm = re.match(r"^WHERE\s+(.+)$", s, re.I)
        if wm:
            where = wm.group(1).strip()
            continue
        gm = re.match(r"^GROUP\s+BY\s+(\w+)", s, re.I)
        if gm:
            group_by = gm.group(1)
            continue
        sm = re.match(r"^SORT\s+([\w.]+)\s*(ASC|DESC)?", s, re.I)
        if sm:
            sort = (sm.group(1), (sm.group(2) or "ASC").upper())
            continue
        lm = re.match(r"^LIMIT\s+(\d+)", s, re.I)
        if lm:
            limit = int(lm.group(1))

    keys = [k for k, v in vault.pages.items() if source and (v["dir"] + "/").startswith(source.rstrip("/") + "/")]

    if where:
        wm = re.match(r'^(\w+)\s*(!=|=)\s*"([^"]*)"$', where)
        if wm:
            field, op, val = wm.group(1), wm.group(2), wm.group(3)
            def ok(k):
                cur = vault.pages[k]["fm"].get(field, "")
                hit = str(cur) == val
                return hit if op == "=" else not hit
            keys = [k for k in keys if ok(k)]

    if sort:
        field, direction = sort
        if field == "file.name":
            keys.sort(key=lambda k: vault.pages[k]["stem"], reverse=(direction == "DESC"))
        else:
            keys.sort(key=lambda k: str(vault.pages[k]["fm"].get(field, "")), reverse=(direction == "DESC"))
    else:
        keys.sort(key=lambda k: vault.pages[k]["stem"])

    if limit:
        keys = keys[:limit]

    if group_by:
        groups = defaultdict(list)
        for k in keys:
            gv = vault.pages[k]["fm"].get(group_by, "")
            if isinstance(gv, list):
                gv = "、".join(str(x) for x in gv)
            groups[str(gv)].append(k)
        headers = [group_by]
        exprs = []
        for f in fields or ["rows.file.link"]:
            e, label = aliased(f)
            exprs.append(e)
            headers.append(label or e)
        out = ["| " + " | ".join(headers) + " |", "| " + " | ".join("---" for _ in headers) + " |"]
        for gval in sorted(groups):
            cells = [str(gval).replace("|", "\\|")]
            for e in exprs:
                if e == "rows.file.link":
                    cells.append("、".join(f"[[{vault.pages[k]['stem']}]]" for k in groups[gval]))
                elif e == "rows.date":
                    cells.append(str(vault.pages[groups[gval][0]]["fm"].get("date", "")))
                else:
                    cells.append(str(gval) if e == group_by else "")
            out.append("| " + " | ".join(cells) + " |")
        return "\n".join(out)

    if kind == "LIST":
        return "\n".join(f"- [[{vault.pages[k]['stem']}]]" for k in keys)

    if not any(aliased(f)[0] in ("file.link", "file.name") for f in fields):
        fields = ["file.link AS 名称"] + fields
    headers, exprs = [], []
    for f in fields:
        e, label = aliased(f)
        exprs.append(e)
        headers.append(label or e)
    out = ["| " + " | ".join(headers) + " |", "| " + " | ".join("---" for _ in headers) + " |"]
    for k in keys:
        cells = []
        for e in exprs:
            v = fmt_value(vault, k, e)
            cells.append(v.replace("|", "\\|") if isinstance(v, str) else str(v))
        out.append("| " + " | ".join(cells) + " |")
    return "\n".join(out)


def write_pptx_pages(vault_root, content_root):
    """把 vault 里的 .pptx 提取成同目录的 <stem>-slides.md，返回写出的页数。

    资源复制循环只把 pptx 当二进制原样拷过去，文字进不了 Quartz / ask 检索；
    这里在复制完成后补一份纯文字页（content/raw/03-slides/xxx-slides.md）。
    没有 pptx 时什么也不做，返回 0，保证原有同步行为不变。
    """
    vault_root = Path(vault_root)
    content_root = Path(content_root)
    count = 0
    # 不写死 glob 大小写规则：先遍历所有文件，再按后缀小写判断（.PPTX 也要收）
    for p in vault_root.rglob("*"):
        if not p.is_file() or p.suffix.lower() != ".pptx":
            continue
        rel = p.relative_to(vault_root)
        if any(part in EXCLUDE_DIRS for part in rel.parts):
            continue
        # 与资源复制同一套排除规则：备份/临时文件不生成文字稿，
        # 否则旧版 PPT 的文字会混进站点和检索索引。
        if p.name.lower().endswith((".bak", ".tmp", ".swp", "~")):
            continue
        slides = extract_slides(p)
        if not slides:
            # 坏包/空包不写空页面，留个日志方便排查
            print(f"skip pptx (no slides): {rel}")
            continue
        dest = content_root / rel.parent / (rel.stem + "-slides.md")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(
            render_slides_md(slides, rel.stem, rel.as_posix()),
            encoding="utf-8",
        )
        count += 1
    return count


def _is_private_page(text: str) -> bool:
    m = FM_RE.match(text or "")
    return bool(m and re.search(r"^visibility:\s*[\"']?private[\"']?\s*$", m.group(1), re.M))


def main():
    vault = Vault(VAULT)
    print(f"vault pages: {len(vault.pages)}")

    # 输出目录必须和 vault 分开：配错 CONTENT_DIR 时 rmtree 会把源知识库删掉
    c_res, v_res = CONTENT.resolve(), VAULT.resolve()
    if c_res == v_res or v_res in c_res.parents or c_res in v_res.parents:
        raise SystemExit(f"CONTENT_DIR 与 VAULT_PATH 重叠，拒绝清理：{CONTENT} / {VAULT}")
    if CONTENT.exists():
        shutil.rmtree(CONTENT)
    CONTENT.mkdir(parents=True)

    copied, dv_count = 0, 0
    for key, info in vault.pages.items():
        # 首页会被改名成 index.md（Quartz 只认 index.md 作站点首页）。
        # 如果原样也复制一份，图谱里就会出现两个「首页」节点。
        if key == "首页.md":
            continue
        # 私有档案不进公开站点（数据库里 visibility=private 的成员）
        if _is_private_page(info["text"]):
            continue
        # 别名等于自己名字的页面会被 Quartz 当成重定向页，从侧栏目录树里消失
        text = strip_self_aliases(info["text"], info["stem"], info["title"])

        def repl(m):
            nonlocal dv_count
            dv_count += 1
            table = render_dataview(vault, m.group(1))
            return table

        text = DV_RE.sub(repl, text)
        dest = CONTENT / key
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(text, encoding="utf-8")
        copied += 1

    for p in VAULT.rglob("*"):
        if p.is_dir():
            continue
        rel = p.relative_to(VAULT)
        if any(part in EXCLUDE_DIRS for part in rel.parts):
            continue
        if p.suffix.lower() == ".md" or p.name in EXCLUDE_FILES:
            continue
        # 备份/临时文件不进站点：AI 发布会在 vault 里留 *.md.bak，
        # 之前被当成普通资源原样复制，等于把旧版本挂到 /kb 下公开可下载。
        if p.name.lower().endswith((".bak", ".tmp", ".swp", "~")):
            continue
        if p.name.lower() in {".ds_store", "thumbs.db", "desktop.ini", ".gitkeep"}:
            continue
        dest = CONTENT / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, dest)

    # pptx 文字稿页：放在资源复制之后补写，资源照旧原样复制，
    # 额外生成一份可被 Quartz 渲染、可被 ask 检索的 <stem>-slides.md。
    slides_pages = write_pptx_pages(VAULT, CONTENT)
    if slides_pages:
        print(f"pptx slides pages: {slides_pages}")

    # 首页改名：vault 里的 首页.md -> 站点根 index.md。
    # 同时补一个 aliases: [首页]，这样将来页面里写 [[首页]] 也能解析到 index，
    # 不会因为改名产生断链（当前全库 0 处引用，属于预防性处理）。
    home = VAULT / "首页.md"
    if home.exists():
        text = home.read_text(encoding="utf-8")
        if text.startswith("---"):
            end = text.find("\n---", 4)
            if end > 0:
                fm = text[4:end]
                if "aliases" not in fm:
                    text = text[:end] + "\naliases: [首页]" + text[end:]
        (CONTENT / "index.md").write_text(text, encoding="utf-8")

    # 注意：不要在这里生成 wiki/index.md。
    # 一旦存在 index.md，Quartz 会把 wiki 当成一个单独页面，侧栏目录树里
    # 就不再展开 00-index / 01-events / 02-people 这些子目录了。

    print(f"copied: {copied} md, dataview expanded: {dv_count}")
    print(f"output: {CONTENT}")


if __name__ == "__main__":
    main()



