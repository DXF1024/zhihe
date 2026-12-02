import html
from pathlib import Path
from fastapi import APIRouter, Depends, Request
from fastapi.responses import HTMLResponse, FileResponse
from markdown_it import MarkdownIt
import auth
import db
import legal_service as legal

router = APIRouter(tags=['legal'])


@router.get('/api/legal/current')
def current():
    return legal.public()


@router.post('/api/legal/accept')
def accept(req: legal.Acceptance, request: Request, user=Depends(auth.require_user)):
    policy = legal.validate(req)
    with db.connection() as conn:
        legal.record(conn, 'user:' + user['id'], policy, request, 'existing_account')
        conn.commit()
    return {'ok': True, 'version': policy['version']}


@router.get('/api/legal/receipt')
def receipt(user=Depends(auth.require_user)):
    with db.connection() as conn:
        rows = conn.execute('''SELECT a.version,v.label,a.accepted_at,a.entrypoint FROM legal_acceptances a
                               JOIN legal_versions v ON v.version=a.version
                               WHERE subject=? ORDER BY accepted_at DESC''', ('user:' + user['id'],)).fetchall()
    return {'items': [dict(row) for row in rows]}


@router.get('/legal/confirm')
def confirm():
    text = (Path(__file__).resolve().parents[2] / 'web/legal-confirm.html').read_text(encoding='utf-8')
    policy = legal.current()
    for key in ('operator', 'contact'):
        text = text.replace('{{' + key + '}}', html.escape(policy[key], quote=True))
    return HTMLResponse(text)


@router.get('/legal/{name}')
def page(name: str, version: str = ''):
    text, label = legal.document(name, version)
    body = MarkdownIt('commonmark', {'html': False}).render(text)
    return HTMLResponse(f'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>{html.escape(legal.TITLES[name])} · 知合</title>
<link rel="stylesheet" href="/legal.css"></head><body class="legal-page"><main class="legal-document">
<nav aria-label="条款导航"><a href="/">知合首页</a> · <a href="/legal/service">服务条款</a> ·
<a href="/legal/privacy">隐私条款</a> · <a href="/legal/disclaimer">声明条款</a> · <a href="/legal/confirm">我的确认记录</a></nav>
{body}<footer>条款版本：{html.escape(label)}。关闭此标签页可返回原页面继续操作。</footer></main></body></html>''')
