"""Declarative Dataview queries over authorized in-memory pages only. No I/O or eval."""
import re
from collections import defaultdict
FM_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.S)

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
