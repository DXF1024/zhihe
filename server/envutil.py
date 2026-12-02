"""读 server/.env 的唯一实现。

之前 run.py / config.py / build.py 各写了一份，行为还不一致：
- 不支持行内注释（照 README 示例写 `VAULT_PATH=...   # 注释` 会把注释当值）
- 有的用 utf-8、有的用 utf-8-sig（带 BOM 时第一个键会失效）
- 不认 `export KEY=...` 写法

统一到这里：UTF-8-SIG、去行内注释（引号内的 # 不算）、支持 export、不覆盖已有环境变量。
"""

import os
import re
from pathlib import Path

_LINE_RE = re.compile(r"^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$")


def _strip_inline_comment(value: str) -> str:
    quote = ""
    for i, ch in enumerate(value):
        if quote:
            if ch == quote:
                quote = ""
        elif ch in ("'", '"'):
            quote = ch
        elif ch == "#" and (i == 0 or value[i - 1].isspace()):
            return value[:i].rstrip()
    return value


def load_env(path: Path) -> int:
    """把 .env 读进 os.environ，返回实际写入的键数（已存在的键不覆盖）。"""
    path = Path(path)
    if not path.exists():
        return 0
    count = 0
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        m = _LINE_RE.match(line)
        if not m:
            continue
        key, value = m.group(1), _strip_inline_comment(m.group(2).strip())
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        if key and key not in os.environ:
            os.environ[key] = value
            count += 1
    return count
