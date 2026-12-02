"""极简进程内限流：注册、问知识库这类会被匿名/批量调用的入口用它兜底。

单进程 uvicorn 足够用；多实例部署时应换成 Redis，这里先保证「一个人不能无限刷」。
"""

import threading
import time

_LOCK = threading.Lock()
_HITS: dict[str, list[float]] = {}


def hit(key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
    """记一次调用。返回 (是否允许, 被拒时还需等待的秒数)。"""
    now = time.monotonic()
    with _LOCK:
        # Bound anonymous/IP key growth. Dropping idle keys never resets active callers.
        if len(_HITS) >= 10000 and key not in _HITS:
            for old in [k for k,v in _HITS.items() if not v or now-v[-1]>86400]:
                _HITS.pop(old, None)
            if len(_HITS) >= 10000:
                return False, 60
        q = _HITS.setdefault(key, [])
        q[:] = [t for t in q if now - t < window_seconds]
        if len(q) >= limit:
            wait = int(window_seconds - (now - q[0])) + 1
            return False, max(wait, 1)
        q.append(now)
        return True, 0


def reset() -> None:
    """测试用：清空计数。"""
    with _LOCK:
        _HITS.clear()
