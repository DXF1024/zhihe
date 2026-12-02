from test_security_redesign import consent_fields
from test_workflow_closure import actors
import pytest
import db, config, main, ratelimit, request_guard
from fastapi import HTTPException


def test_ai_admission_releases_and_bounds():
    ratelimit.reset()
    with request_guard.admit('one'):
        with pytest.raises(HTTPException) as duplicate:
            with request_guard.admit('one'): pass
        assert duplicate.value.status_code==429
        with request_guard.admit('two'):
            with pytest.raises(HTTPException):
                with request_guard.admit('three'): pass
    with request_guard.admit('one'): pass
    assert not request_guard._ACTIVE


def test_ai_errors_hide_upstream_details(actors,monkeypatch):
    from routers import life
    from ai import deepseek
    _,member,_,_=actors
    monkeypatch.setattr(life.life_book,'search',lambda *args:[{'n':1,'chapter_title':'Chapter','heading':'Heading','item_title':'Item','text':'Source'}])
    async def fail(*args,**kwargs):raise deepseek.UpstreamError(502,'SECRET_CANARY https://upstream.invalid key')
    monkeypatch.setattr(deepseek,'chat',fail)
    result=member.post('/api/life/ask',json={'question':'如何选择工作'})
    assert result.status_code==502
    assert result.json()['request_id']==result.headers['x-request-id']
    assert 'CANARY' not in result.text and 'upstream' not in result.text
    assert not request_guard._ACTIVE


def test_checkin_expiry_rotation_and_public_scope(actors):
    owner,member,_,manager=actors
    path=config.EVENT_DIR/'expiry.md';path.write_text('---\ntitle: Public event\ndate: 2026-11-03\n---\n',encoding='utf-8')
    created=manager.post('/api/checkin/sessions',json={'event_key':'wiki/01-events/expiry.md'}).json()
    token=created['token'];assert len(token)>=32
    info=member.get('/api/checkin/token/'+token)
    assert info.status_code==200
    assert not {'members','contact','token','event_key'} & info.json().keys()
    assert member.get('/api/checkin/sessions/'+created['id']).status_code==403
    with db.connection() as c:
        c.execute("UPDATE checkin_sessions SET expires_at='2000-01-01 00:00:00' WHERE id=?",(created['id'],));c.commit()
    assert member.get('/api/checkin/token/'+token).status_code==410
    assert member.post('/api/checkin/name',json={**consent_fields(), 'token':token,'name':'Guest'}).status_code==409
    fresh=manager.post('/api/checkin/sessions/'+created['id']+'/reopen').json()
    assert fresh['token']!=token
    assert member.get('/api/checkin/token/'+token).status_code==404
    assert member.get('/api/checkin/token/'+fresh['token']).status_code==200
    manager.post('/api/checkin/sessions/'+created['id']+'/close')
    assert member.get('/api/checkin/token/'+fresh['token']).status_code==410


def test_roles_and_source_artifacts(actors):
    owner,member,_,manager=actors
    for route in ('/api/ingest/extract','/api/report/generate','/api/ingest/rebuild'):
        assert member.post(route,json={}).status_code==403
    assert manager.get('/api/security/invitations').status_code==403
    assert owner.get('/api/security/invitations').status_code==200
    for route in ('/app.js','/src/core.js','/assets-manifest.json','/assets/core.js.map','/package.json','/server/.env','/openapi.json'):
        assert member.get(route).status_code==404,route
    member.cookies.clear()
    assert member.post('/api/ask',json={'question':'test'}).status_code==401
    assert member.get('/api/checkin/sessions').status_code==401


def test_ai_filters_ungranted_material_and_contacts(actors):
    from routers import ask
    owner,member,_,_=actors
    user=member.get('/api/auth/me').json()['user']
    folder=config.VAULT/'wiki/03-concepts';folder.mkdir(parents=True)
    (folder/'private.md').write_text('UNGRANTED_CANARY private document',encoding='utf-8')
    with db.connection() as c:
        c.execute("UPDATE members SET bio='提供摄影服务，电话 13812345678',contact='13812345678' WHERE id=?",(user['member_id'],));c.commit()
    corpus=ask._authorized_corpus(user)
    text=str(corpus['docs'])
    assert 'UNGRANTED_CANARY' not in text
    assert '13812345678' not in text
    assert '摄影' in text


def test_actual_provider_payloads_are_redacted_and_bounded(actors, monkeypatch):
    import asyncio, httpx, json
    from ai import deepseek, report, privacy
    captured = []
    class FakeClient:
        def __init__(self, **kwargs): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        async def post(self, url, *, json, headers):
            captured.append(json)
            return httpx.Response(200, json={'choices':[{'message':{'content':'{"drafts": [], "body": "ok"}'}}]})
    monkeypatch.setattr(deepseek, 'API_KEY', 'test-placeholder')
    monkeypatch.setattr(httpx, 'AsyncClient', FakeClient)
    source = '提供摄影服务，电话 13987654321，邮箱 private@example.com，微信: private_wx_42'
    asyncio.run(deepseek.chat([{'role':'user','content':source}]))
    asyncio.run(deepseek.extract(source))
    asyncio.run(report.generate(source, 'wechat', '活动'))
    assert len(captured) == 3
    for payload in captured:
        text = json.dumps(payload, ensure_ascii=False)
        assert '摄影' in text
        assert all(value not in text for value in ('13987654321','private@example.com','private_wx_42'))
    with pytest.raises(HTTPException) as error:
        asyncio.run(deepseek.chat([{'role':'user','content':'x'*(privacy.MAX_INPUT_CHARS+1)}]))
    assert error.value.status_code == 400
    assert len(captured) == 3


def test_manual_rebuild_and_body_limits(actors):
    _, member, _, manager = actors
    for _ in range(6):
        assert manager.post('/api/ingest/rebuild').status_code == 200
    denied = manager.post('/api/ingest/rebuild')
    assert denied.status_code == 429 and denied.headers.get('retry-after')
    assert member.post('/api/ask', content=b'x'*2_000_001).status_code == 413
    assert member.post('/api/ask', content=iter([b'x'*1_100_000]*2)).status_code == 413


def test_status_hides_provider_and_report_rechecks_role(actors, monkeypatch):
    from routers import report
    _, _, _, manager = actors
    monkeypatch.setattr(report.ingest, '_materials', lambda: [])
    monkeypatch.setattr(report.ingest, '_known_titles', lambda: [])
    info = manager.get('/api/ingest/status')
    assert info.status_code == 200
    assert not {'model','base_url'} & info.json().keys()
    event = config.EVENT_DIR/'test.md'
    event.write_text('---\ntitle: 活动\n---\n摄影交流', encoding='utf-8')
    uid = manager.get('/api/auth/me').json()['user']['id']
    async def demote(*args):
        with db.connection() as conn:
            conn.execute("UPDATE users SET role='member' WHERE id=?", (uid,)); conn.commit()
        return {'body':'SENSITIVE_RESULT'}
    monkeypatch.setattr(report.ai_report, 'generate', demote)
    result = manager.post('/api/report/generate', json={'event':'test.md'})
    assert result.status_code == 403
    assert 'SENSITIVE_RESULT' not in result.text


def test_report_does_not_attach_other_attendees_needs(actors):
    from routers import report
    _, alice, bob, _ = actors
    alice.post('/api/needs', json={'title':'参加者需求','type':'seek','body':'text'})
    bob.post('/api/needs', json={'title':'UNRELATED_NEED','type':'seek','body':'text'})
    assert '参加者需求' in str(report._open_needs(['alice']))
    assert 'UNRELATED_NEED' not in str(report._open_needs(['alice']))
