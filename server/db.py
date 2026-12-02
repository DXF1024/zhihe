import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

DB_PATH = Path(__file__).parent / "data" / "app.db"

SCHEMA = """
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS instance_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS salon_announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    schedule TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('draft','published')),
    revision INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    alias       TEXT,
    role        TEXT,
    industry    TEXT,
    company     TEXT,
    bio         TEXT,
    tags        TEXT DEFAULT '[]',
    provides    TEXT DEFAULT '[]',
    needs       TEXT DEFAULT '[]',
    events      TEXT DEFAULT '[]',
    color       TEXT,
    source_path TEXT,
    updated_at  TEXT
);

CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    salt          TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'member',
    status        TEXT NOT NULL DEFAULT 'active',
    member_id     TEXT,
    last_login_at TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    ip         TEXT DEFAULT '',
    user_agent TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_users_member  ON users(member_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS needs (
    id          TEXT PRIMARY KEY,
    author_id   TEXT NOT NULL,
    type        TEXT NOT NULL DEFAULT 'seek',
    title       TEXT NOT NULL,
    body        TEXT DEFAULT '',
    tags        TEXT DEFAULT '[]',
    status      TEXT NOT NULL DEFAULT 'open',
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_needs_author ON needs(author_id);
CREATE INDEX IF NOT EXISTS idx_needs_status ON needs(status);

CREATE TABLE IF NOT EXISTS matches (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    need_id     TEXT NOT NULL,
    member_id   TEXT NOT NULL,
    score       INTEGER NOT NULL,
    reason      TEXT DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'suggested',
    created_at  TEXT NOT NULL,
    UNIQUE(need_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_matches_need ON matches(need_id);

CREATE TABLE IF NOT EXISTS claims (
    id         TEXT PRIMARY KEY,
    need_id    TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    member_id  TEXT,
    message    TEXT DEFAULT '',
    status     TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(need_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_claims_need ON claims(need_id);
CREATE INDEX IF NOT EXISTS idx_claims_user ON claims(user_id);

CREATE TABLE IF NOT EXISTS ingest_jobs (
    id          TEXT PRIMARY KEY,
    event       TEXT,
    speaker     TEXT,
    source_text TEXT,
    status      TEXT NOT NULL DEFAULT 'pending',
    model       TEXT,
    result      TEXT,
    error       TEXT,
    created_at  TEXT NOT NULL,
    finished_at TEXT
);

-- 登录/重置密码的失败记录，用于滑窗限流。
-- 存 epoch 秒而不是格式化时间：窗口计算只需要整数比较，省得反复解析。
CREATE TABLE IF NOT EXISTS login_attempts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    scope      TEXT NOT NULL,          -- login | reset
    key        TEXT NOT NULL,          -- user:<账号> 或 ip:<地址>
    created_ts INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attempts_lookup ON login_attempts(scope, key, created_ts);

-- 一次性密码重置令牌。只存 sha256 摘要，明文只在生成时返回一次。
CREATE TABLE IF NOT EXISTS password_resets (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used_at    TEXT,
    created_at TEXT NOT NULL,
    created_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_resets_user ON password_resets(user_id);

-- 词条编辑历史。只存正文快照，每个词条保留最近 N 版（见 routers/wiki.py KEEP_VERSIONS）。
CREATE TABLE IF NOT EXISTS wiki_versions (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    path     TEXT NOT NULL,
    body     TEXT NOT NULL,
    chars    INTEGER NOT NULL,
    saved_by TEXT DEFAULT '',
    saved_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wiki_versions_path ON wiki_versions(path, id);

-- 线下签到场次：一场活动开一次签到（token 印在二维码里）
CREATE TABLE IF NOT EXISTS checkin_sessions (
    id          TEXT PRIMARY KEY,
    event_key   TEXT NOT NULL,              -- vault 相对路径，例：wiki/01-events/xxx.md
    event_title TEXT NOT NULL,
    event_date  TEXT DEFAULT '',
    token       TEXT NOT NULL UNIQUE,
    status      TEXT DEFAULT 'open',        -- open | closed
    starts_at   TEXT DEFAULT '',            -- YYYY-MM-DD HH:MM，用于判断迟到
    opened_at   TEXT NOT NULL,
    closed_at   TEXT DEFAULT '',
    created_by  TEXT DEFAULT '',
    created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checkin_sessions_event ON checkin_sessions(event_key);

-- 签到记录：一条 = 一个人在一场。访客 member_id 为空。
CREATE TABLE IF NOT EXISTS checkins (
    id            TEXT PRIMARY KEY,
    session_id    TEXT NOT NULL,
    event_key     TEXT NOT NULL,
    member_id     TEXT DEFAULT '',
    user_id       TEXT DEFAULT '',
    guest_name    TEXT DEFAULT '',
    guest_contact TEXT DEFAULT '',
    status        TEXT DEFAULT 'checked_in', -- checked_in | late | left | revoked
    method        TEXT DEFAULT 'self',       -- self | admin | import
    checked_at    TEXT NOT NULL,
    left_at       TEXT DEFAULT '',
    operator      TEXT DEFAULT '',
    note          TEXT DEFAULT '',
    ip            TEXT DEFAULT '',
    ua            TEXT DEFAULT ''
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_checkins_session_member
    ON checkins(session_id, member_id) WHERE member_id != '';
CREATE INDEX IF NOT EXISTS idx_checkins_session ON checkins(session_id);

-- 站内通知：采纳、新对接申请、联系方式打不通反馈等
CREATE TABLE IF NOT EXISTS notifications (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL,
    type       TEXT NOT NULL,
    title      TEXT NOT NULL,
    body       TEXT DEFAULT '',
    link       TEXT DEFAULT '',
    meta       TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    read_at    TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, id);

CREATE TABLE IF NOT EXISTS invitations (
 id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL,
 created_at TEXT NOT NULL, created_by TEXT NOT NULL, used_by TEXT DEFAULT '',
 used_at TEXT DEFAULT '', revoked_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS grants (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, scope TEXT NOT NULL,
 resource TEXT NOT NULL, actions TEXT NOT NULL, expires_at TEXT DEFAULT '',
 created_by TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_grants_user ON grants(user_id);
CREATE TABLE IF NOT EXISTS resource_rules (
 path TEXT PRIMARY KEY, isolated INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS cooperation_feedback (
 need_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT DEFAULT '', note TEXT DEFAULT '',
 created_at TEXT NOT NULL, PRIMARY KEY(need_id,user_id)
);
CREATE TABLE IF NOT EXISTS profile_reviews (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, member_id TEXT NOT NULL,
 payload TEXT NOT NULL, base_updated_at TEXT DEFAULT '', status TEXT DEFAULT 'pending',
 created_at TEXT NOT NULL, reviewed_at TEXT DEFAULT '', reviewed_by TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS audit_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL,
 user_id TEXT DEFAULT '', member_id TEXT DEFAULT '', action TEXT NOT NULL,
 resource TEXT NOT NULL, result TEXT NOT NULL, reason TEXT DEFAULT '',
 ip TEXT DEFAULT '', user_agent TEXT DEFAULT '', previous_hash TEXT NOT NULL,
 event_hash TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_events
 BEGIN SELECT RAISE(ABORT, 'audit is append only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_events
 BEGIN SELECT RAISE(ABORT, 'audit is append only'); END;
CREATE TABLE IF NOT EXISTS legal_versions (
 version TEXT PRIMARY KEY, label TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS legal_acceptances (
 subject TEXT NOT NULL, version TEXT NOT NULL REFERENCES legal_versions(version),
 accepted_at TEXT NOT NULL, entrypoint TEXT NOT NULL, ip TEXT NOT NULL, user_agent TEXT NOT NULL,
 PRIMARY KEY(subject,version)
);
"""

JSON_FIELDS = {"tags", "provides", "needs", "events", "user_edited"}

# 后来加的字段。SQLite 的 ALTER TABLE ADD COLUMN 是幂等的反面——
# 重复执行会报错，所以每次都先查一下现有列。
LATE_COLUMNS = {
    "checkin_sessions": {"expires_at": "TEXT NOT NULL DEFAULT ''"},
    "salon_announcements": {"qr_image": "TEXT NOT NULL DEFAULT ''"},
    "members": {
        "contact": "TEXT DEFAULT ''",       # 微信 / 手机，选填，仅管理员和本人可见
        "visibility": "TEXT DEFAULT 'public'",  # public | private，控制是否出现在成员列表
        "user_edited": "TEXT DEFAULT '[]'",  # 网页改过的字段，同步 vault 时跳过
    },
    "matches": {
        "note": "TEXT DEFAULT ''",          # 「已介绍」时可以留一句备注
    },
    "claims": {
        "seen_at": "TEXT DEFAULT ''",       # 申请人是否已经看过「已采纳」提示
        "admin_approved": "INTEGER DEFAULT 0",
        "contact_requested": "INTEGER DEFAULT 0",
        "owner_consent": "INTEGER DEFAULT 0",
        "applicant_consent": "INTEGER DEFAULT 0",
        "contact_approved": "INTEGER DEFAULT 0",
    },
    "needs": {
        "selected_claim_id": "TEXT DEFAULT ''",  # 作者最终选定的合作方
        "outcome_type": "TEXT DEFAULT ''",       # 合作形式：项目合作/顾问咨询/...
        "outcome_note": "TEXT DEFAULT ''",       # 项目介绍/合作说明
        "case_path": "TEXT DEFAULT ''",          # 写入知识库的案例页
        "completed_at": "TEXT DEFAULT ''",
    },
}


def now() -> str:
    return datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M:%S")


def days_from_now(days: int) -> str:
    return (datetime.now(timezone.utc).astimezone() + timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S")


def from_now(seconds: int) -> str:
    """秒级偏移，用于一次性令牌的过期时间。"""
    return (datetime.now(timezone.utc).astimezone() + timedelta(seconds=seconds)).strftime("%Y-%m-%d %H:%M:%S")


def get_conn():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def connection():
    """推荐的新代码写法：with db.connection() as conn: ...，异常也会关闭。"""
    conn = get_conn()
    try:
        yield conn
    finally:
        conn.close()


def _migrate(conn):
    """补上后加的列。重复调用安全。"""
    for table, cols in LATE_COLUMNS.items():
        existing = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
        if not existing:
            continue
        for name, ddl in cols.items():
            if name not in existing:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}")


def init_db():
    with get_conn() as conn:
        conn.executescript(SCHEMA)
        # Older releases allowed exactly one superadmin. Keep the limit in SQLite so
        # maintenance scripts cannot bypass the same ten-account ceiling as the API.
        conn.execute("DROP INDEX IF EXISTS idx_single_superadmin")
        conn.executescript("""
        CREATE TRIGGER IF NOT EXISTS limit_superadmins_insert
        BEFORE INSERT ON users WHEN NEW.role='superadmin'
        BEGIN
          SELECT CASE WHEN (SELECT COUNT(*) FROM users WHERE role='superadmin') >= 10
            THEN RAISE(ABORT, 'superadmin limit reached') END;
        END;
        CREATE TRIGGER IF NOT EXISTS limit_superadmins_update
        BEFORE UPDATE OF role ON users
        WHEN NEW.role='superadmin' AND OLD.role<>'superadmin'
        BEGIN
          SELECT CASE WHEN (SELECT COUNT(*) FROM users WHERE role='superadmin') >= 10
            THEN RAISE(ABORT, 'superadmin limit reached') END;
        END;
        """)
        _migrate(conn)
        if "deleted_at" not in {r[1] for r in conn.execute("PRAGMA table_info(notifications)")}:
            conn.execute("ALTER TABLE notifications ADD COLUMN deleted_at TEXT NOT NULL DEFAULT ''")
        columns={r[1] for r in conn.execute('PRAGMA table_info(claims)')}
        for name,definition in [('review_round','INTEGER NOT NULL DEFAULT 1'),('contact_status',"TEXT NOT NULL DEFAULT 'none'"),('contact_round','INTEGER NOT NULL DEFAULT 0')]:
            if name not in columns:
                conn.execute(f'ALTER TABLE claims ADD COLUMN {name} {definition}')
                if name=='contact_status':
                    conn.execute("UPDATE claims SET contact_status=CASE WHEN contact_approved=1 THEN 'approved' WHEN contact_requested=1 THEN 'pending' ELSE 'none' END")
        columns={r[1] for r in conn.execute('PRAGMA table_info(notifications)')}
        if 'revision' not in columns: conn.execute('ALTER TABLE notifications ADD COLUMN revision INTEGER NOT NULL DEFAULT 1')
        if 'updated_at' not in columns:
            conn.execute("ALTER TABLE notifications ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''")
            conn.execute('UPDATE notifications SET updated_at=created_at')
        conn.execute("CREATE TABLE IF NOT EXISTS profile_sync(member_id TEXT PRIMARY KEY,state TEXT NOT NULL,error TEXT NOT NULL DEFAULT '')")
        conn.commit()


def row_to_dict(row):
    if row is None:
        return None
    d = dict(row)
    for k in JSON_FIELDS:
        if k in d and isinstance(d[k], str):
            try:
                d[k] = json.loads(d[k])
            except (json.JSONDecodeError, TypeError):
                d[k] = []
    return d


def to_json_field(value):
    if isinstance(value, list):
        return json.dumps(value, ensure_ascii=False)
    if value is None:
        return "[]"
    return json.dumps([value], ensure_ascii=False)
