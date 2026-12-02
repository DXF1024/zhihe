"""网页档案与 vault 同步之间的字段级豁免。

规则：用户在网页上真正改过哪些字段，就记进 members.user_edited；
sync_members 同步时跳过这些字段，其余字段仍然以 vault 为准。
"""

import json

import db

# 这些字段由 vault 同步维护，也允许网页修改；contact/visibility 只存在于数据库，不在此列
SYNC_FIELDS = (
    "name", "alias", "role", "industry", "company", "bio",
    "tags", "provides", "needs", "events",
)


def decode_edited(value) -> list[str]:
    if isinstance(value, list):
        keys = value
    else:
        try:
            keys = json.loads(value or "[]")
        except (TypeError, ValueError):
            keys = []
    if not isinstance(keys, list):
        keys = []
    return [str(k) for k in keys if str(k) in SYNC_FIELDS]


def encode_edited(keys) -> str:
    return json.dumps(sorted({str(k) for k in keys if str(k) in SYNC_FIELDS}), ensure_ascii=False)


def _json_list(value) -> list[str]:
    if isinstance(value, list):
        return [str(x).strip() for x in value if str(x).strip()]
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
        except (TypeError, ValueError):
            parsed = [value]
        if isinstance(parsed, list):
            return [str(x).strip() for x in parsed if str(x).strip()]
        value = parsed
    if value is None:
        return []
    return [str(value).strip()] if str(value).strip() else []


def changed_fields(row, payload: dict) -> list[str]:
    """只返回相对数据库当前值真正变化的字段。"""
    changed = []
    for key in SYNC_FIELDS:
        if key not in payload:
            continue
        if key in db.JSON_FIELDS:
            old = _json_list(row[key] if row is not None else [])
            new = _json_list(payload[key])
        else:
            old = str((row[key] if row is not None else "") or "").strip()
            new = str(payload[key] or "").strip()
        if old != new:
            changed.append(key)
    return changed


def merge_edited(row, changed: list[str]) -> str | None:
    """把这次改动合并进 user_edited；没有改动时返回 None。"""
    if not changed:
        return None
    existing = decode_edited(row["user_edited"]) if row is not None and "user_edited" in row.keys() else []
    return encode_edited(existing + changed)
