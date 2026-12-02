"""Single-process admission control; never queue unbounded expensive requests."""
import threading
from contextvars import ContextVar
from contextlib import contextmanager
from fastapi import HTTPException
import ratelimit

_LOCK = threading.Lock()
_ACTIVE = set()
TRACE_ID = ContextVar('request_trace_id', default='background')
AI_PATHS = {'/api/ask', '/api/life/ask', '/api/ingest/extract', '/api/report/generate'}
ADMIN_AI = {'/api/ingest/extract', '/api/report/generate'}

@contextmanager
def admit(user_id):
    with _LOCK:
        if user_id in _ACTIVE or len(_ACTIVE) >= 2:
            raise HTTPException(429, '智能服务正在处理其他任务，请稍后重试', headers={'Retry-After':'10'})
        allowed, wait = ratelimit.hit('ai-global', 120, 3600)
        if not allowed:
            raise HTTPException(429, '智能服务本小时调用较多，请稍后重试', headers={'Retry-After':str(wait)})
        allowed, wait = ratelimit.hit('ai-user:'+user_id, 40, 3600)
        if not allowed:
            raise HTTPException(429, '本小时请求较多，请稍后重试', headers={'Retry-After':str(wait)})
        _ACTIVE.add(user_id)
    try:
        yield
    finally:
        with _LOCK:
            _ACTIVE.discard(user_id)
