import os
import re
from pathlib import Path
from urllib.parse import quote

BASE_DIR = Path(__file__).resolve().parent.parent
SERVER_DIR = Path(__file__).resolve().parent


def _load_dotenv() -> int:
    """读 server/.env（统一走 envutil，支持行内注释/BOM/export）。"""
    import envutil

    return envutil.load_env(SERVER_DIR / ".env")


_load_dotenv()

# vault 路径可以用环境变量覆盖（部署到服务器后不再是本机 Obsidian 目录）：
#   VAULT_PATH=/data/vault python run.py 3200
VAULT = Path(
    os.getenv("VAULT_PATH") or str(BASE_DIR / "vault")
).expanduser()

CONTENT = Path(os.getenv("CONTENT_DIR") or (BASE_DIR / "content"))
WEB = BASE_DIR / "web"
DB_PATH = SERVER_DIR / "data" / "app.db"

PEOPLE_DIR = VAULT / "wiki" / "02-people"
CONCEPT_DIR = VAULT / "wiki" / "03-concepts"
EVENT_DIR = VAULT / "wiki" / "01-events"
REPORT_DIR = VAULT / "wiki" / "04-reports"
TRANSCRIPT_DIR = VAULT / "raw" / "01-transcripts"


def kb_url(rel: str) -> str:
    """vault 相对路径 → Quartz 页面地址（小写、空白转连字符，和构建产物一致）。"""
    parts = [quote(re.sub(r"\s+", "-", p.strip().lower()), safe="") for p in rel.split("/")]
    return "/kb/" + "/".join(parts)
