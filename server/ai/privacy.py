"""The final provider boundary: bound and redact every outgoing user message."""
from fastapi import HTTPException
import knowledge

MAX_INPUT_CHARS = 60_000


def prepare_messages(messages: list[dict]) -> list[dict]:
    # Reject oversized input explicitly instead of silently losing source material.
    if sum(len(m.get('content', '')) for m in messages) > MAX_INPUT_CHARS:
        raise HTTPException(400, '本次整理内容过长，请拆分材料后重试（总输入最多 6 万字）')
    return [dict(m, content=knowledge.redact_contacts(m['content']))
            if m.get('role') != 'system' else dict(m) for m in messages]
