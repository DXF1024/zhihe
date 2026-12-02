import re

from fastapi import APIRouter, Depends, HTTPException

import auth
import config
import db

# 撮合看板是整个成员库的横向比对，属于运营视角，只给管理员
router = APIRouter(
    prefix="/api/match",
    tags=["match"],
    dependencies=[Depends(auth.require_admin)],
)


_PAGE_CACHE: dict[tuple[str, int], str] = {}


def _page_text(member: dict) -> str:
    """人物页正文（知识库里只有这里才写了「本场要点」「待跟进」等细节）。

    文件按 (路径, mtime) 缓存，避免撮合时每个成员都读一次磁盘。
    """
    src = str(member.get("source_path") or "").strip()
    if not src:
        return ""
    path = config.VAULT / src
    try:
        if config.PEOPLE_DIR.resolve() not in path.resolve().parents:
            return ""
        key = (str(path), path.stat().st_mtime_ns)
        hit = _PAGE_CACHE.get(key)
        if hit is not None:
            return hit
        text = path.read_text(encoding="utf-8", errors="replace")[:8000]
        if len(_PAGE_CACHE) > 2000:
            _PAGE_CACHE.clear()
        _PAGE_CACHE[key] = text
        return text
    except OSError:
        return ""


def _member_with_page(member: dict) -> dict:
    m = dict(member)
    m["page_text"] = _page_text(m)
    return m


# 这些词在任何一份档案里都可能出现，用来匹配只会制造假阳性
STOP = {"ai", "aigc", "的", "和", "与", "及", "等", "人", "资源"}


def _token_map(text) -> dict[str, str]:
    """token → 原文，匹配用小写，展示用原样。"""
    if isinstance(text, list):
        text = " ".join(str(x) for x in text)
    parts = re.split(r"[\s,，、;；/·|]+", str(text or ""))
    tokens = {}
    for p in parts:
        key = p.strip().lower()
        if len(key) >= 2 and key not in STOP:
            tokens.setdefault(key, p.strip())
    return tokens


def _tokens(text) -> set[str]:
    return set(_token_map(text))


def _lcs_len(a: str, b: str) -> int:
    """最长公共子串长度（中文没有空格分词，「微信小程序」和「活动小程序体验码」只能靠字面重合）。"""
    if not a or not b:
        return 0
    prev = [0] * (len(b) + 1)
    best = 0
    for ch in a:
        cur = [0] * (len(b) + 1)
        for j, bc in enumerate(b, 1):
            if ch == bc:
                cur[j] = prev[j - 1] + 1
                if cur[j] > best:
                    best = cur[j]
        prev = cur
    return best


_CJK_RE = re.compile(r"[\u4e00-\u9fff]")


def _cjk_only(s: str) -> str:
    return "".join(ch for ch in s if "\u4e00" <= ch <= "\u9fff")


def _soft_hit(tag: str, blob: str, min_len: int = 2) -> bool:
    """需求词和档案文本的字面重合。

    - 完整包含直接算命中（「短剧」⊂「AI短剧全流程制作」）；
    - 中文按「共享 ≥2 个连续汉字」放宽（「微信小程序」↔「活动小程序体验码」）；
    - 纯英文/数字不做字面模糊：garden 和 wooden 会共享「den」，那是误报。
    """
    if not tag or not blob:
        return False
    a, b = tag.lower(), blob.lower()
    if a in b or b in a:
        return True
    a_cjk, b_cjk = _cjk_only(a), _cjk_only(b)
    if a_cjk and b_cjk:
        return _lcs_len(a_cjk, b_cjk) >= min_len
    return False


def score(need: dict, member: dict) -> tuple[int, list[str]]:
    """按可解释的规则打分。每条加分都对应一句人话，前端直接展示。"""
    need_tags = _tokens(need.get("tags"))
    role = (member.get("role") or "").lower()
    bio = (member.get("bio") or "").lower()
    m_tag_map = {**_token_map(member.get("tags")), **_token_map(member.get("provides"))}
    m_tags = set(m_tag_map)

    total, reasons = 0, []

    if need_tags:
        # 1. 与档案标签/可提供资源重合；长短语里包含需求词也算，避免「AI短剧全流程制作」匹配不上「短剧」
        overlap = need_tags & m_tags
        partial = []
        for t in sorted(need_tags - overlap):
            # 先找完整包含，再放宽到中文连续字面重合（小程序 ↔ 活动小程序体验码）
            hit = next((k for k in sorted(m_tags) if t in k or k in t), "")
            if not hit:
                cands = [(k, _lcs_len(t, k)) for k in m_tags if _soft_hit(t, k)]
                cands.sort(key=lambda x: -x[1])
                hit = cands[0][0] if cands else ""
            if hit:
                partial.append(f"{t}（{m_tag_map[hit]}）")
        if overlap or partial:
            matched = len(overlap) + len(partial)
            total += round(matched / len(need_tags) * 40)
            reasons.append(f"标签重合：{'、'.join(sorted(overlap) + partial)}")

        # 2. 需求关键词出现在身份描述里
        in_role = [t for t in need_tags if _soft_hit(t, role)]
        if in_role:
            total += min(len(in_role) * 18, 36)
            reasons.append(f"身份对口：{'、'.join(in_role)}")

        # 3. 出现在档案摘要里
        in_bio = [t for t in need_tags if t not in in_role and _soft_hit(t, bio)]
        if in_bio:
            total += min(len(in_bio) * 10, 20)
            reasons.append(f"档案里提到：{'、'.join(in_bio)}")

        # 4. 出现在知识库人物页全文里（DB 只存摘要字段，本场要点/参会记录等只在页面里）
        page = (member.get("page_text") or "").lower()
        if page:
            matched_tags = overlap | {p.split("（")[0] for p in partial}
            in_page = [t for t in need_tags if t not in matched_tags
                       and t not in in_role and t not in in_bio and _soft_hit(t, page)]
            if in_page:
                total += min(len(in_page) * 20, 40)
                reasons.append(f"知识库档案提到：{'、'.join(in_page)}")

    if need.get("type") == "seek" and member.get("provides"):
        total += 10
        reasons.append("档案里有可提供资源")
    if need.get("type") == "offer" and member.get("needs"):
        total += 10
        reasons.append("档案里写了正在找的东西")

    filled = sum(bool(member.get(k)) for k in ("role", "bio", "tags", "provides", "events"))
    total += filled * 2

    return min(round(total), 99), reasons


@router.get("/intros")
def list_intros(limit: int = 20):
    """管理端总览：谁把谁介绍给了哪条需求。"""
    conn = db.get_conn()
    rows = conn.execute(
        """SELECT mt.id, mt.need_id, mt.member_id, mt.score, mt.reason, mt.status,
                  mt.note, mt.created_at,
                  n.title AS need_title, n.status AS need_status,
                  m.name AS member_name, m.role AS member_role, m.color AS member_color
           FROM matches mt
           LEFT JOIN needs n ON n.id = mt.need_id
           LEFT JOIN members m ON m.id = mt.member_id
           ORDER BY mt.created_at DESC LIMIT ?""",
        (max(1, min(limit, 100)),),
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


@router.get("/{need_id}")
def match_for_need(need_id: str, limit: int = 8):
    conn = db.get_conn()
    need_row = conn.execute("SELECT * FROM needs WHERE id=?", (need_id,)).fetchone()
    if not need_row:
        conn.close()
        raise HTTPException(404, "need not found")
    need = db.row_to_dict(need_row)

    members = [db.row_to_dict(r) for r in conn.execute("SELECT * FROM members").fetchall()]
    intros = {
        r["member_id"]: dict(r)
        for r in conn.execute(
            "SELECT member_id, status, note, created_at FROM matches WHERE need_id=?", (need_id,)
        ).fetchall()
    }
    conn.close()

    scored = []
    for m in members:
        if m["id"] == need["author_id"]:
            continue
        s, reasons = score(need, _member_with_page(m))
        if s <= 0 or not reasons:
            continue
        intro = intros.get(m["id"])
        scored.append({
            "member": {k: m[k] for k in ("id", "name", "alias", "role", "color", "tags", "events")},
            "score": s,
            "reasons": reasons,
            "intro_status": (intro or {}).get("status", ""),
            "intro_at": (intro or {}).get("created_at", ""),
            "intro_note": (intro or {}).get("note", ""),
        })

    scored.sort(key=lambda x: (-x["score"], x["intro_status"] == "introduced"))
    return {
        "need": {"id": need["id"], "title": need["title"], "type": need["type"], "tags": need["tags"]},
        "candidates": scored[:limit],
        # 只有一个人都没算出来才算弱匹配；分数低但有明确命中理由的情况仍然可用
        "weak": len(scored) == 0,
    }


@router.post("/{need_id}/intro")
def mark_intro(need_id: str, payload: dict):
    """把「已介绍」落库。重复点击是幂等的。"""
    member_id = str(payload.get("member_id") or "").strip()
    if not member_id:
        raise HTTPException(400, "缺少 member_id")

    conn = db.get_conn()
    need_row = conn.execute("SELECT * FROM needs WHERE id=?", (need_id,)).fetchone()
    if not need_row:
        conn.close()
        raise HTTPException(404, "need not found")
    member_row = conn.execute("SELECT * FROM members WHERE id=?", (member_id,)).fetchone()
    if not member_row:
        conn.close()
        raise HTTPException(404, "member not found")

    need = db.row_to_dict(need_row)
    member = db.row_to_dict(member_row)
    s, reasons = score(need, member)
    note = str(payload.get("note") or "").strip()[:200]

    conn.execute(
        """INSERT INTO matches (need_id,member_id,score,reason,status,note,created_at)
           VALUES (?,?,?,?,'introduced',?,?)
           ON CONFLICT(need_id,member_id) DO UPDATE SET
             status='introduced', score=excluded.score, reason=excluded.reason,
             note=CASE WHEN excluded.note<>'' THEN excluded.note ELSE matches.note END""",
        (need_id, member_id, s, "；".join(reasons), note, db.now()),
    )
    conn.commit()
    row = conn.execute(
        "SELECT * FROM matches WHERE need_id=? AND member_id=?", (need_id, member_id)
    ).fetchone()
    conn.close()
    d = dict(row)
    d["member_name"] = member.get("name", "")
    d["need_title"] = need.get("title", "")
    return d

