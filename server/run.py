"""启动脚本：先把 .env 读进环境变量，再拉起 uvicorn。

deepseek.py 在模块加载时读环境变量，所以必须在导入 app 之前完成注入。
"""

import os
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))

from envutil import load_env  # noqa: E402


if __name__ == "__main__":
    n = load_env(BASE / ".env")
    print(f"[env] loaded {n} vars, deepseek key {'set' if os.getenv('DEEPSEEK_API_KEY') else 'MISSING'}")

    import uvicorn

    port = int(os.getenv("PORT") or (sys.argv[1] if len(sys.argv) > 1 else 3200))
    host = os.getenv("HOST", "127.0.0.1")
    uvicorn.run("main:app", host=host, port=port, app_dir=str(BASE), reload=False)
