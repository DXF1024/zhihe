"""Consent must be explicit, versioned and enforced without touching real data."""
from test_workflow_closure import actors
from test_security_redesign import consent_fields
from test_login_helper import login
from fastapi.testclient import TestClient
from pathlib import Path
import shutil
import pytest
import db, config, main, legal_service as legal


def test_public_terms_and_login_require_explicit_acceptance(actors):
    root, alice, _, _ = actors
    alice.cookies.clear()
    current = alice.get('/api/legal/current').json()
    import json
    assets = json.loads((main.WEB_DIR/'assets-manifest.json').read_text(encoding='utf-8'))
    for path in [*assets,'legal.js','legal.css','legal-confirm.js','vendor/qrcode.min.js']:
        assert alice.get('/'+path).status_code == 200, path
    assert len(current['documents']) == 3
    for document in current['documents']:
        response = alice.get(document['url'])
        assert response.status_code == 200
        assert legal.current()['operator'] in response.text
        assert legal.current()['contact'] in response.text
        assert '{{' not in response.text
        assert 'no-store' in response.headers['cache-control']
    creds = {'username':'alice','password':'Test-Pass!429'}
    assert login(alice, creds).status_code == 400
    for bad in (False, 'true', 1):
        response = login(alice, {**creds,**consent_fields(),'legal_accepted':bad})
        assert response.status_code in (400,422)
        assert 'set-cookie' not in response.headers
    assert login(alice, {**creds,**consent_fields(),'legal_version':'0'*64}).status_code == 409
    assert login(alice, {**creds,**consent_fields()}).status_code == 200
    receipt = alice.get('/api/legal/receipt').json()['items']
    assert len(receipt) == 1 and receipt[0]['version'] == current['version']
    assert 'ip' not in receipt[0] and 'user_agent' not in receipt[0]
    assert alice.post('/api/legal/accept', json=consent_fields()).status_code == 200
    assert len(alice.get('/api/legal/receipt').json()['items']) == 1


def test_register_does_not_consume_invitation_without_consent(actors):
    root, alice, _, _ = actors
    code = root.post('/api/security/invitations', json={'hours':1}).json()['code']
    payload = {'username':'newconsent','name':'New Consent','password':'Test-Pass!429','invite_code':code}
    alice.cookies.clear()
    assert alice.post('/api/auth/register', json=payload).status_code == 400
    with db.connection() as conn:
        assert conn.execute("SELECT 1 FROM users WHERE username='newconsent'").fetchone() is None
        assert conn.execute("SELECT COUNT(*) FROM invitations WHERE used_at='' ").fetchone()[0] == 1
    response = alice.post('/api/auth/register', json={**payload, **consent_fields()})
    assert response.status_code == 200
    assert alice.get('/api/legal/receipt').json()['items'][0]['entrypoint'] == 'register'


def test_old_sessions_and_version_change_need_reconfirmation(actors, monkeypatch, tmp_path):
    _, alice, _, _ = actors
    old = legal.current()
    uid = alice.get('/api/auth/me').json()['user']['id']
    # A text change must invalidate acceptance even if a human forgot to bump the date.
    draft = tmp_path/'new-legal';shutil.copytree(legal.ROOT, draft)
    with (draft/'privacy.md').open('a',encoding='utf-8') as stream:stream.write('\n\nNEW_POLICY_NOTICE\n')
    monkeypatch.setattr(legal, 'ROOT', draft)
    assert legal.current()['version'] != old['version']
    response = alice.get('/api/members')
    assert response.status_code == 403 and response.json()['code'] == 'LEGAL_CONSENT_REQUIRED'
    page = alice.get('/admin', follow_redirects=False)
    assert page.status_code == 303 and page.headers['location'].startswith('/legal/confirm')
    for path in ('/','/kb/','/card','/checkin/example-token'):
        assert alice.get(path,follow_redirects=False).status_code == 303
    assert alice.get('/legal/confirm').status_code == 200
    assert alice.get('/api/legal/receipt').status_code == 200
    history = alice.get('/legal/privacy',params={'version':old['version']})
    assert history.status_code == 200 and 'NEW_POLICY_NOTICE' not in history.text
    assert alice.post('/api/legal/accept',json={'legal_accepted':True,'legal_version':old['version']}).status_code == 409
    assert alice.post('/api/legal/accept',json=consent_fields()).status_code == 200
    assert alice.get('/api/members').status_code == 200
    assert len(alice.get('/api/legal/receipt').json()['items']) == 2
    with db.connection() as conn:
        conn.execute('DELETE FROM legal_acceptances WHERE subject=?',('user:'+uid,));conn.commit()
    assert alice.post('/api/ask',json={'question':'test'}).status_code == 403
    assert alice.post('/api/auth/logout').status_code == 200
    assert alice.get('/api/auth/me').status_code == 401


def test_acceptance_cannot_be_forged_or_read_for_another_account(actors):
    root, alice, bob, _ = actors
    bob_id = bob.get('/api/auth/me').json()['user']['id']
    alice_id = alice.get('/api/auth/me').json()['user']['id']
    with db.connection() as conn:
        conn.execute('DELETE FROM legal_acceptances WHERE subject=?',('user:'+bob_id,));conn.commit()
    assert alice.post('/api/legal/accept',json={**consent_fields(),'user_id':bob_id}).status_code == 200
    assert bob.get('/api/members').status_code == 403
    assert alice.get('/api/legal/receipt',params={'user_id':bob_id}).json()['items']
    alice.cookies.clear()
    assert alice.post('/api/legal/accept',json=consent_fields()).status_code == 401
    assert alice.get('/api/legal/receipt').status_code == 401


def test_registration_and_receipt_are_atomic(actors, monkeypatch):
    root, alice, _, _ = actors
    code = root.post('/api/security/invitations',json={'hours':1}).json()['code']
    def broken(*args): raise RuntimeError('simulated consent persistence failure')
    monkeypatch.setattr(legal,'record',broken)
    with TestClient(main.app,raise_server_exceptions=False) as guest:
        response = guest.post('/api/auth/register',json={**consent_fields(),'username':'atomicconsent',
                 'name':'Atomic Consent','password':'Test-Pass!429','invite_code':code})
        assert response.status_code == 500 and 'set-cookie' not in response.headers
    with db.connection() as conn:
        assert conn.execute("SELECT 1 FROM users WHERE username='atomicconsent'").fetchone() is None
        assert conn.execute("SELECT 1 FROM members WHERE name='Atomic Consent'").fetchone() is None
        assert conn.execute("SELECT COUNT(*) FROM invitations WHERE used_at='' ").fetchone()[0] == 1


def test_guest_checkin_needs_consent_without_creating_account_acceptance(actors):
    _, _, _, manager = actors
    (config.EVENT_DIR/'consent.md').write_text('---\ntitle: Event\n---\n',encoding='utf-8')
    session = manager.post('/api/checkin/sessions',json={'event_key':'wiki/01-events/consent.md'}).json()
    with TestClient(main.app) as guest:
        body = {'token':session['token'],'name':'Consent Guest'}
        assert guest.post('/api/checkin/name',json=body).status_code == 400
        assert guest.post('/api/checkin/name',json={**body,**consent_fields()}).status_code == 200
    with db.connection() as conn:
        row = conn.execute("SELECT * FROM legal_acceptances WHERE entrypoint='guest_checkin'").fetchone()
        assert row and row['subject'].startswith('checkin:')
        assert conn.execute('SELECT 1 FROM checkins WHERE id=?',(row['subject'][8:],)).fetchone()


def test_migration_never_invents_existing_users_acceptance(actors):
    _, alice, _, _ = actors
    uid = alice.get('/api/auth/me').json()['user']['id']
    with db.connection() as conn:
        conn.execute('DELETE FROM legal_acceptances WHERE subject=?',('user:'+uid,));conn.commit()
    db.init_db();db.init_db()
    assert not legal.has_accepted({'id':uid})
