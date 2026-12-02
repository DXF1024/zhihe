"""词条编辑器（仅管理员）。

内容编辑全部在网页上完成（vault 就在本项目里），这里承担「改 vault 原文」：
保存 → 先写 .md.bak → 写 md → 记一版 wiki_versions → 触发知识库重建。

可编辑范围（2026-10-27 放宽）：
- wiki/01-events、03-concepts、04-entities、05-sources
- vault 根目录的 首页.md / AGENTS.md / 入库提示词.md
- templates/*.md

故意只读：
- wiki/02-people：人物档案由 sync_members 同步、前端「我的档案」编辑 members 表，
  这里再开一个入口会双写；
- wiki/04-reports：战报是「战报」页生成后归档的，手改会被下次归档覆盖；
- wiki/00-index：索引页的表格由构建时展开，手改没意义；
- raw/**：原始层只进不改。
"""

from write_coordination import coordinated
import difflib
import hashlib
import re
import shutil

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import auth
import access
import knowledge
import config
import db
from routers import ingest

router = APIRouter(
    prefix="/api/wiki",
    tags=["wiki"],
    dependencies=[Depends(auth.require_admin)],
)

def _permitted(user, path, action="view"):
    path = _norm(path)
    if not auth.is_admin(user) and (path in EDIT_ROOT_DOCS or path.startswith("templates/")):
        return False
    return access.has(user, path, "view") and access.has(user, path, action)


def _require(user, path, action="view"):
    if not _permitted(user, path, action):
        access.audit(None, user, action, _norm(path), "denied")
        raise HTTPException(403, "没有词条权限")
    access.audit(None, user, action, _norm(path))


FM_TITLE = re.compile(r"^title:\s*(.+)$", re.M)


def _title(text: str, fallback: str) -> str:
    m = FM_TITLE.search(text[:600])
    return m.group(1).strip().strip('"').strip("'") if m else fallback

# 可编辑目录（按编辑器左侧分组顺序）
EDIT_DIRS = [
    ("wiki/01-events", "活动页"),
    ("wiki/03-concepts", "概念页"),
    ("wiki/04-entities", "实体页"),
    ("wiki/05-sources", "来源页"),
    ("raw/01-transcripts", "转写原文"),
]
EDIT_ROOT_DOCS = ["首页.md", "AGENTS.md", "入库提示词.md"]   # vault 根目录的说明页
EDIT_TEMPLATES = "templates"                                  # 模板目录，整个目录可改

# 只读目录 → 给用户的解释
READONLY_DIRS = {
    "wiki/02-people": "人物档案请到社区里改：本人的用「我的档案」，别人的用「成员」页",
    "wiki/04-reports": "战报由「战报」页生成后归档，直接改这里会被下次归档覆盖",
    "wiki/00-index": "索引页是构建时自动展开的，手改不会保留",
    "raw/02-audio": "原始录音不进编辑器",
    "raw/03-slides": "幻灯片原件与自动提取的文字稿不进编辑器",
    "raw/04-clippings": "剪藏原文不进编辑器",
    "raw/05-manual-notes": "现场手记不进编辑器",
}


def _norm(rel_path: str) -> str:
    return str(rel_path or "").strip().replace("\\", "/").lstrip("/")


def _target(rel_path: str):
    rel = _norm(rel_path)
    if not rel:
        raise HTTPException(400, "缺少词条路径")
    if rel.startswith("../") or "/../" in rel:
        raise HTTPException(400, "路径不合法")
    if not rel.endswith(".md"):
        raise HTTPException(400, "只允许编辑 .md 文件")

    parts = rel.split("/")
    if len(parts) >= 2:
        dir_rel = f"{parts[0]}/{parts[1]}"
        if dir_rel in READONLY_DIRS:
            raise HTTPException(403, READONLY_DIRS[dir_rel])

    editable = (
        rel in EDIT_ROOT_DOCS
        or any(rel.startswith(d + "/") and rel.count("/") == 2 for d, _ in EDIT_DIRS)
        or (rel.startswith(EDIT_TEMPLATES + "/") and rel.count("/") == 1)
    )
    if not editable:
        raise HTTPException(400, "这个位置不支持网页编辑")

    target = (config.VAULT / rel).resolve()
    root = config.VAULT.resolve()
    if root not in target.parents:
        raise HTTPException(400, "路径越界")
    return target


def _rel(target) -> str:
    return target.relative_to(config.VAULT.resolve()).as_posix()


def _version(path):
    # Content identity is stable across platforms; timestamps alone can collide.
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _item(p) -> dict:
    text = p.read_text(encoding="utf-8", errors="replace")
    st = p.stat()
    rel = _rel(p)
    return {
        "path": rel,
        "title": _title(text, p.stem),
        "chars": len(text),
        "mtime": _version(p),
        "url": config.kb_url(rel[:-3]),
    }


def _tree_items(dir_rel: str) -> list[dict]:
    d = config.VAULT / dir_rel
    if not d.exists():
        return []
    items = [_item(p) for p in sorted(d.glob("*.md")) if config.VAULT.resolve() in p.resolve().parents]
    items.sort(key=lambda x: x["title"])
    return items


@router.get("/tree")
def wiki_tree(user: dict = Depends(auth.require_admin)):
    """按目录分组返回可编辑词条；根目录说明页和模板单独成组。"""
    groups = [{"dir": d, "label": label, "items": _tree_items(d)} for d, label in EDIT_DIRS]

    docs = []
    for name in EDIT_ROOT_DOCS:
        p = config.VAULT / name
        if p.exists():
            docs.append(_item(p))
    groups.append({"dir": "", "label": "根目录说明", "items": docs})

    tpl = _tree_items(EDIT_TEMPLATES)
    groups.append({"dir": EDIT_TEMPLATES, "label": "模板", "items": tpl})

    for g in groups:
        g["items"] = [i for i in g["items"] if _permitted(user, i["path"], "edit")]
    total = sum(len(g["items"]) for g in groups)
    return {"groups": groups, "total": total}


@router.get("/entry")
def get_entry(path: str, user: dict = Depends(auth.require_admin)):
    _require(user, path, "edit")
    target = _target(path)
    if not target.exists():
        raise HTTPException(404, "词条不存在")
    text = target.read_text(encoding="utf-8", errors="replace")
    if not auth.is_admin(user): text = knowledge.redact_contacts(text)
    return {
        "path": path,
        "title": _title(text, target.stem),
        "body": text,
        "chars": len(text),
        "mtime": _version(target),
        "url": config.kb_url(_rel(target)[:-3]),
    }


class EntrySave(BaseModel):
    path: str = Field(max_length=500)
    body: str = Field(max_length=200_000)
    mtime: str | None = None


class EntryRestore(BaseModel):
    path: str
    version_id: int
    mtime: str | None = None


KEEP_VERSIONS = 20      # 每个词条保留最近 20 版，再老的滚掉
DIFF_MAX_ROWS = 800     # 响应里最多回多少行 diff


@coordinated
def _write_entry(path: str, body: str, mtime: str | None, user: dict) -> dict:
    _require(user, path, "edit")
    target = _target(path)
    if not target.exists():
        raise HTTPException(404, "词条不存在，编辑器只允许修改已有词条")
    if not body.strip():
        raise HTTPException(400, "内容不能为空")
    if not auth.is_admin(user):
        current = target.read_text(encoding='utf-8', errors='replace')
        if knowledge.redact_contacts(current) != current:
            raise HTTPException(403, '此词条含联系方式，请由管理员编辑，避免覆盖受保护信息')

    current_mtime = _version(target)
    if mtime and str(mtime) != current_mtime:
        raise HTTPException(409, "这个文件刚被别处改过（可能是另一个页面或入库流程），请重新载入后再保存")

    backup = target.with_suffix(".md.bak")
    shutil.copy2(target, backup)
    target.write_text(body, encoding="utf-8")

    # 留一版历史快照。路径 + 正文 + 时间 + 操作人足够还原，不需要存 diff。
    conn = db.get_conn()
    conn.execute(
        "INSERT INTO wiki_versions (path, body, chars, saved_by, saved_at) VALUES (?,?,?,?,?)",
        (path, body, len(body), user.get("username") or "", db.now()),
    )
    conn.execute(
        "DELETE FROM wiki_versions WHERE path=? AND id NOT IN "
        "(SELECT id FROM wiki_versions WHERE path=? ORDER BY id DESC LIMIT ?)",
        (path, path, KEEP_VERSIONS),
    )
    conn.commit()
    conn.close()

    rebuild = ingest.start_rebuild()
    return {
        "ok": True,
        "path": path,
        "title": _title(body, target.stem),
        "chars": len(body),
        "mtime": _version(target),
        "backup": _rel(backup),
        "url": config.kb_url(_rel(target)[:-3]),
        "rebuild": rebuild,
    }


@router.post("/entry")
def save_entry(req: EntrySave, user: dict = Depends(auth.require_admin)):
    return _write_entry(req.path, req.body, req.mtime, user)


@router.get("/versions")
def list_versions(path: str, user: dict = Depends(auth.require_admin)):
    _require(user, path, "edit")
    _target(path)      # 只为校验路径合法性
    conn = db.get_conn()
    rows = conn.execute(
        "SELECT id, chars, saved_at, saved_by FROM wiki_versions WHERE path=? ORDER BY id DESC",
        (path,),
    ).fetchall()
    conn.close()
    return {"path": path, "items": [dict(r) for r in rows]}


@router.get("/version")
def get_version(id: int, user: dict = Depends(auth.require_admin)):
    conn = db.get_conn()
    row = conn.execute("SELECT * FROM wiki_versions WHERE id=?", (id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "版本不存在")
    _require(user, row["path"], "edit")
    result = dict(row)
    if not auth.is_admin(user): result["body"] = knowledge.redact_contacts(result["body"])
    return result


@router.get("/diff")
def diff_version(path: str, against: int, user: dict = Depends(auth.require_admin)):
    _require(user, path, "edit")
    """把某一版和当前文件逐行对比，返回带标记的行，前端直接染色渲染。"""
    target = _target(path)
    if not target.exists():
        raise HTTPException(404, "词条不存在")

    conn = db.get_conn()
    row = conn.execute(
        "SELECT body, saved_at FROM wiki_versions WHERE id=? AND path=?", (against, path)
    ).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "版本不存在")

    old_text = row["body"]
    new_text = target.read_text(encoding="utf-8", errors="replace")
    if not auth.is_admin(user):
        old_text, new_text = knowledge.redact_contacts(old_text), knowledge.redact_contacts(new_text)
    old, new = old_text.splitlines(), new_text.splitlines()
    sm = difflib.SequenceMatcher(None, old, new, autojunk=False)

    rows, added, removed = [], 0, 0
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            rows.extend({"t": " ", "text": line} for line in old[i1:i2])
        elif tag == "delete":
            rows.extend({"t": "-", "text": line} for line in old[i1:i2])
            removed += i2 - i1
        elif tag == "insert":
            rows.extend({"t": "+", "text": line} for line in new[j1:j2])
            added += j2 - j1
        else:  # replace
            rows.extend({"t": "-", "text": line} for line in old[i1:i2])
            rows.extend({"t": "+", "text": line} for line in new[j1:j2])
            removed += i2 - i1
            added += j2 - j1

    return {
        "path": path,
        "against": against,
        "against_saved_at": row["saved_at"],
        "rows": rows[:DIFF_MAX_ROWS],
        "added": added,
        "removed": removed,
        "truncated": len(rows) > DIFF_MAX_ROWS,
    }


@router.post("/entry/restore")
def restore_version(req: EntryRestore, user: dict = Depends(auth.require_admin)):
    conn = db.get_conn()
    row = conn.execute(
        "SELECT body FROM wiki_versions WHERE id=? AND path=?", (req.version_id, req.path)
    ).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "版本不存在")
    # 恢复本身也是一次写入，会再留一版快照，历史不会丢
    return _write_entry(req.path, row["body"], req.mtime, user)



