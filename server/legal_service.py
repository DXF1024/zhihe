"""Versioned public terms and explicit, transactional acceptance records."""
import hashlib
import json
import re
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException
from pydantic import BaseModel, Field, StrictBool
import db

ROOT = Path(__file__).parent / 'legal_docs'
TITLES = {'service': '服务条款', 'privacy': '隐私条款', 'disclaimer': '声明条款'}
STATEMENT = '我已阅读并理解《服务条款》《隐私条款》和《声明条款》，同意上述条款，并遵守平台使用规则。'


class Acceptance(BaseModel):
    legal_accepted: StrictBool = False
    legal_version: str = Field(default='', max_length=64)


@lru_cache(maxsize=8)
def _load(root, stamps):
    root = Path(root)
    settings = json.loads((root / 'settings.json').read_text(encoding='utf-8'))
    documents = {}
    for name in TITLES:
        text = (root / (name + '.md')).read_text(encoding='utf-8')
        for key in ('operator', 'contact', 'version_label'):
            text = text.replace('{{' + key + '}}', settings[key])
        documents[name] = text
    canonical = json.dumps({'documents': documents, 'statement': STATEMENT}, ensure_ascii=False, sort_keys=True)
    return {'version': hashlib.sha256(canonical.encode()).hexdigest(),
            'operator': settings['operator'], 'contact': settings['contact'],
            'version_label': settings['version_label'], 'statement': STATEMENT,
            'documents': documents, 'canonical': canonical}


def current():
    files = ['settings.json', *(name + '.md' for name in TITLES)]
    return _load(str(ROOT), tuple((ROOT / f).stat().st_mtime_ns for f in files))


def public():
    policy = current()
    return {k: policy[k] for k in ('version', 'version_label', 'statement')} | {
        'documents': [{'title': title, 'url': '/legal/' + name + '?version=' + policy['version']}
                      for name, title in TITLES.items()]}


def validate(req):
    if req.legal_accepted is not True:
        raise HTTPException(400, '请阅读并勾选同意《服务条款》《隐私条款》和《声明条款》')
    policy = current()
    if req.legal_version != policy['version']:
        raise HTTPException(409, '条款版本已更新，请刷新页面阅读并重新确认')
    return policy


def record(conn, subject, policy, request, entrypoint):
    """Caller owns the transaction, so failed registration never creates consent."""
    stamp = datetime.now(timezone.utc).isoformat(timespec='seconds')
    conn.execute('INSERT OR IGNORE INTO legal_versions(version,label,content,created_at) VALUES(?,?,?,?)',
                 (policy['version'], policy['version_label'], policy['canonical'], stamp))
    conn.execute('''INSERT OR IGNORE INTO legal_acceptances
                    (subject,version,accepted_at,entrypoint,ip,user_agent) VALUES(?,?,?,?,?,?)''',
                 (subject, policy['version'], stamp, entrypoint,
                  request.client.host if request.client else '', request.headers.get('user-agent', '')[:200]))


def has_accepted(user):
    with db.connection() as conn:
        return conn.execute('SELECT 1 FROM legal_acceptances WHERE subject=? AND version=?',
                            ('user:' + user['id'], current()['version'])).fetchone() is not None


def document(name, version=''):
    if name not in TITLES:
        raise HTTPException(404, '条款不存在')
    policy = current()
    if not version or version == policy['version']:
        return policy['documents'][name], policy['version_label']
    if not re.fullmatch(r'[a-f0-9]{64}', version):
        raise HTTPException(404, '条款版本不存在')
    with db.connection() as conn:
        row = conn.execute('SELECT content,label FROM legal_versions WHERE version=?', (version,)).fetchone()
    if not row:
        raise HTTPException(404, '条款版本不存在，请返回查看当前版本')
    return json.loads(row['content'])['documents'][name], row['label']
