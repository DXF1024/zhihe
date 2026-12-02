"""Durable ingestion sources, stored in the backed-up application database."""
import base64
import binascii
import json
import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from fastapi import HTTPException
import config
import db

FOLDERS = {'transcript': 'raw/01-transcripts', 'note': 'raw/05-manual-notes'}

def _validate_id(sid):
    if not re.fullmatch(r'[a-f0-9]{32}', sid or ''):
        raise HTTPException(400, '来源编号无效')


def _schema(conn):
    conn.execute("CREATE TABLE IF NOT EXISTS ingest_sources (id TEXT PRIMARY KEY, payload TEXT NOT NULL)")

def atomic_write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.' + uuid.uuid4().hex + '.tmp')
    try:
        with tmp.open('x', encoding='utf-8', newline='') as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)

def save(source):
    _validate_id(source['id'])
    with db.connection() as conn:
        _schema(conn)
        conn.execute("INSERT INTO ingest_sources(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
                     (source['id'], json.dumps(source, ensure_ascii=False)))
        conn.commit()


def get(sid):
    _validate_id(sid)
    with db.connection() as conn:
        _schema(conn)
        row = conn.execute("SELECT payload FROM ingest_sources WHERE id=?", (sid,)).fetchone()
    if not row:
        raise HTTPException(404, '来源不存在，请重新选择原始材料')
    return json.loads(row['payload'])

def create(req, user):
    if req.kind not in FOLDERS:
        raise HTTPException(400, '不支持的材料类型')
    if not req.text.strip():
        raise HTTPException(400, '原文不能为空')
    if req.original_base64:
        try:
            original = base64.b64decode(req.original_base64, validate=True)
        except (ValueError, binascii.Error):
            raise HTTPException(400, '原文件编码无效')
        if len(original) > 500_000 or Path(req.filename).suffix.lower() not in {'.md', '.markdown', '.txt'}:
            raise HTTPException(400, '原文件仅支持不超过 500KB 的 Markdown 或文本')
    if req.occurred_on:
        try:
            from datetime import date
            date.fromisoformat(req.occurred_on)
        except ValueError:
            raise HTTPException(400, '材料发生日期无效')
    sid = uuid.uuid4().hex
    title = req.title.strip() or ((req.speaker.strip() or '未署名') + '补充材料')
    stamp = datetime.now(timezone.utc).isoformat()
    slug = re.sub(r'[\\/:*?"<>|\s.]+', '-', title).strip('-')[:60] or 'material'
    rel = FOLDERS[req.kind] + '/source-' + sid + '-' + slug + '.md'
    source = dict(id=sid, title=title, kind=req.kind, text=req.text, event=req.event.strip(),
                  speaker=req.speaker.strip(), occurred_on=req.occurred_on, created_at=stamp,
                  created_by=user.get('id', ''), filename=req.filename,
                  original_base64=req.original_base64, raw_path=rel, drafts=[], state='saved')
    # The recoverable record is durable BEFORE RAW or AI work; a failed RAW write can be retried.
    save(source)
    ensure_raw(source)
    return source

def ensure_raw(source):
    target = config.VAULT / source['raw_path']
    if target.exists():
        return
    meta = {'title':source['title'], 'type':source['kind'], 'source_id':source['id'],
            'speaker':source['speaker'], 'event':source['event'],
            'occurred_on':source['occurred_on'], 'imported_at':source['created_at']}
    body = '---\n' + ''.join(k + ': ' + json.dumps(v, ensure_ascii=False) + '\n' for k,v in meta.items()) + '---\n\n' + source['text']
    atomic_write(target, body)

def public(source):
    return {k:v for k,v in source.items() if k not in {'original_base64'}}

def listing():
    with db.connection() as conn:
        _schema(conn)
        rows = conn.execute("SELECT payload FROM ingest_sources").fetchall()
    records = []
    for row in rows:
        item = json.loads(row['payload'])
        records.append({k:item[k] for k in ('id','title','kind','event','speaker','created_at','state','raw_path')})
    return sorted(records, key=lambda x:x['created_at'], reverse=True)
