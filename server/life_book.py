"""《高性价比人生指南》独立语料：只给「人生决策」工具用，不进知识库。

书来自 https://github.com/eternity4719/HowToLiveBetter
许可：CC BY 4.0（见 data/life-book/LICENSE）。检索/引用时必须保留出处。

结构：34 个章节文件，正文是 `# 1. 不要早死` + 若干 `### 1. 系安全带…` 条目。
索引按「章 + 条」切块，回答时引用「第 X 章第 Y 条」。
"""

import math
import os
import re
from collections import Counter
from pathlib import Path

import config
from routers import ask

LIFE_DIR = Path(os.getenv("LIFE_BOOK_DIR") or (config.BASE_DIR / "data" / "life-book"))

H1_RE = re.compile(r"^#\s+(\d+)\.\s*(.+?)\s*$", re.M)
ITEM_RE = re.compile(r"\n(?=###\s+)")
ITEM_HEAD_RE = re.compile(r"^###\s+(\d+)\.\s*(.*?)\s*$")
NAV_RE = re.compile(r"^\[←[^\]]*\]\([^)]*\)\s*\n+")

_CACHE = {"key": None, "docs": [], "df": {}, "avgdl": 1.0, "chapters": []}


def _clean(text: str) -> str:
    return NAV_RE.sub("", text or "", count=1)


def _parse_chapter(path: Path) -> tuple[dict, list[dict]]:
    text = _clean(path.read_text(encoding="utf-8", errors="replace"))
    m = H1_RE.search(text)
    stem = path.stem
    nm = re.match(r"(\d+)", stem)
    num = int(m.group(1)) if m else (int(nm.group(1)) if nm else 0)
    title = m.group(2) if m else re.sub(r"^\d+[-.\s]*", "", stem)
    chapter = {"id": path.stem, "num": num, "title": title, "file": path.name,
               "items": 0}
    docs = []
    for section in ITEM_RE.split(text):
        section = section.strip()
        if not section.startswith("###"):
            continue
        first, _, body = section.partition("\n")
        hm = ITEM_HEAD_RE.match(first.strip())
        if not hm:
            continue
        item_no = int(hm.group(1))
        item_title = hm.group(2).strip()
        # 只把条目正文交给检索/引用，去掉标题行和成本标签注释
        body_text = body.strip()
        body_text = re.sub(r"<!--.*?-->", "", body_text, flags=re.S).strip()
        full = body_text
        heading = f"第 {num} 章第 {item_no} 条"
        toks = Counter(ask._tokens(title))
        toks.update(ask._tokens(title))
        toks.update(ask._tokens(item_title))
        toks.update(ask._tokens(heading))
        for t in ask._tokens(body):
            toks[t] += 1
        if not toks:
            continue
        docs.append({
            "chapter_id": path.stem, "chapter_num": num, "chapter_title": title,
            "item_no": item_no, "item_title": item_title, "heading": heading,
            "text": full, "tokens": toks, "length": sum(toks.values()),
        })
    chapter["items"] = len(docs)
    return chapter, docs


def _corpus() -> dict:
    # 只读章节文件（01-xxx.md），别把 README/ATTRIBUTION 也当章节
    files = sorted(p for p in LIFE_DIR.glob("*.md") if re.match(r"^\d+[-.]", p.name))
    key = tuple((str(p), p.stat().st_mtime_ns) for p in files)
    if _CACHE["key"] == key:
        return _CACHE
    docs, chapters = [], []
    for p in files:
        ch, ds = _parse_chapter(p)
        chapters.append(ch)
        docs.extend(ds)
    df = Counter()
    for d in docs:
        df.update(d["tokens"].keys())
    avgdl = sum(d["length"] for d in docs) / max(1, len(docs))
    chapters.sort(key=lambda x: x["num"])
    _CACHE.update(key=key, docs=docs, df=df, avgdl=avgdl, chapters=chapters)
    return _CACHE


def chapters() -> list[dict]:
    return [{k: v for k, v in c.items()} for c in _corpus()["chapters"]]


def chapter_body(chapter_id: str) -> dict | None:
    corpus = _corpus()
    ch = next((c for c in corpus["chapters"] if c["id"] == chapter_id), None)
    if not ch:
        return None
    path = LIFE_DIR / ch["file"]
    text = _clean(path.read_text(encoding="utf-8", errors="replace"))
    return {"id": ch["id"], "num": ch["num"], "title": ch["title"], "body": text}


def search(question: str, top_k: int = 4) -> list[dict]:
    top_k = max(1, min(int(top_k or 4), 6))
    corpus = _corpus()
    docs, df, avgdl = corpus["docs"], corpus["df"], corpus["avgdl"]
    n = len(docs)
    if not n:
        return []
    qs = sorted(set(ask._tokens(question)))
    if not qs:
        return []
    scored = []
    for d in docs:
        s = 0.0
        hits = []
        for t in qs:
            tf = d["tokens"].get(t)
            if not tf:
                continue
            idf = math.log(1 + (n - df.get(t, 0) + 0.5) / (df.get(t, 0) + 0.5))
            w = idf * tf * (ask.K1 + 1) / (tf + ask.K1 * (1 - ask.B + ask.B * d["length"] / max(avgdl, 1e-9)))
            s += w
            hits.append((w, t))
        if s > 0:
            hits.sort(key=lambda x: -x[0])
            scored.append((s, d, [t for _, t in hits]))
    scored.sort(key=lambda x: -x[0])
    out = []
    for s, d, best in scored[:top_k]:
        out.append({
            "n": len(out) + 1,
            "chapter_num": d["chapter_num"],
            "chapter_title": d["chapter_title"],
            "item_no": d["item_no"],
            "item_title": d["item_title"],
            "heading": d["heading"],
            "quote": ask._snippet(d["text"], best),
            "text": d["text"][:1400],
            "score": round(s, 2),
        })
    return out


def daily_questions() -> list[str]:
    return [
        "每天通勤两小时，值不值？",
        "朋友让我替他做担保，签不签？",
        "该不该裸辞去创业？",
        "花两万块报个培训班，划算吗？",
        "要不要为了孩子买学区房？",
        "经常熬夜加班，怎么算这笔账？",
        "父母年纪大了，要不要接来一起住？",
        "要不要贷款买一辆车？",
        "该不该和同事合伙做生意？",
        "每年体检，哪些项目真的值得做？",
        "要不要出国留学？",
        "被裁员了，先做什么？",
    ]
