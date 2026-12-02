"""Regression tests for the local workflow review; temporary data only."""
import sys, types, os
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
sys.modules['envutil']=types.SimpleNamespace(load_env=lambda *_:0)
os.environ['ADMIN_PASSWORD']='Test-Admin!429'
os.environ['COOKIE_SECURE']='0'
import pytest, db, config, auth, notify, main, ratelimit
from test_security_redesign import consent_fields
from test_login_helper import login
from fastapi.testclient import TestClient
from routers import ingest

@pytest.fixture
def actors(monkeypatch,tmp_path):
    monkeypatch.setattr(db,'DB_PATH',tmp_path/'app.db')
    monkeypatch.setattr(config,'VAULT',tmp_path/'vault')
    monkeypatch.setattr(config,'PEOPLE_DIR',config.VAULT/'wiki/02-people')
    monkeypatch.setattr(config,'EVENT_DIR',config.VAULT/'wiki/01-events')
    config.PEOPLE_DIR.mkdir(parents=True)
    config.EVENT_DIR.mkdir(parents=True)
    monkeypatch.setattr(ingest,'start_rebuild',lambda:{'status':'test'})
    ratelimit.reset()
    with TestClient(main.app,raise_server_exceptions=False) as root, TestClient(main.app) as alice, TestClient(main.app) as bob, TestClient(main.app) as manager:
        assert login(root, {**consent_fields(), 'username':'admin','password':'Test-Admin!429'}).status_code==200
        for client,name,role in [(alice,'alice','member'),(bob,'bobby','member'),(manager,'manager','admin')]:
            r=root.post('/api/admin/users',json={'username':name,'password':'Test-Pass!429','role':role,'name':name})
            assert r.status_code==200,r.text
            assert login(client, {**consent_fields(), 'username':name,'password':'Test-Pass!429'}).status_code==200
        yield root,alice,bob,manager

def setup_claim(actors):
    root,a,b,m=actors
    n=a.post('/api/needs',json={'title':'Test','type':'seek','body':'Test'}).json()['id']
    cid=b.post('/api/needs/'+n+'/claim',json={'message':'Hello'}).json()['claim_id']
    prefix=f'/api/needs/{n}/claims/{cid}'
    return n,cid,prefix

def accept(actors,p):
    r,a,b,_=actors
    assert r.post(p+'/review',json={'approve':True}).status_code==200
    assert a.patch(p,json={'status':'accepted'}).status_code==200

def test_completed_contact_stays_pending(actors):
    r,a,b,_=actors;n,c,p=setup_claim(actors);accept(actors,p)
    a.post(p+'/contact',json={'consent':True});b.post(p+'/contact',json={'consent':True})
    assert r.post(p+'/contact-review',json={'approve':True}).status_code==200
    assert c not in [x['id'] for x in r.get('/api/security/claims').json()['items']]

def test_rejected_resubmission_does_not_renotify(actors):
    r,a,b,_=actors;n,c,p=setup_claim(actors)
    note=next(x for x in r.get('/api/notifications').json()['items'] if x['type']=='claim_review')
    r.patch('/api/notifications/'+str(note['id'])+'/read')
    r.post(p+'/review',json={'approve':False})
    assert b.post('/api/needs/'+n+'/claim',json={'message':'New proposal'}).status_code==200
    notices=r.get('/api/notifications').json()['items']
    assert any(x['type']=='claim_review' and not x['read_at'] and x['id']!=note['id'] for x in notices)
    assert c in [x['id'] for x in r.get('/api/security/claims').json()['items']]


def test_selected_partner_can_be_declined_leaving_dead_end(actors):
    r,a,b,_=actors;n,c,p=setup_claim(actors);accept(actors,p)
    a.post('/api/needs/'+n+'/select',json={'claim_id':c})
    assert a.patch(p,json={'status':'declined'}).status_code==409
    payload=a.get('/api/needs/'+n).json()
    assert payload['selected_claim_id']==c and payload['status']=='matched'
    assert b.post('/api/needs/'+n+'/claim',json={'message':'Retry'}).status_code==400

def test_done_need_can_be_reopened_by_selection(actors):
    r,a,b,_=actors;n,c,p=setup_claim(actors);accept(actors,p)
    assert a.post('/api/needs/'+n+'/outcome',json={}).json()['status']=='done'
    result=a.post('/api/needs/'+n+'/select',json={'claim_id':c})
    assert result.status_code==409
    assert a.get('/api/needs/'+n).json()['status']=='done'

def test_owner_password_has_no_self_service_route(actors):
    r,_,_,_=actors;uid=r.get('/api/auth/me').json()['user']['id']
    assert r.patch('/api/admin/users/'+uid,json={'password':'Changed!429'}).status_code==403
    assert r.post('/api/admin/users/'+uid+'/reset-token').status_code==403
    paths=set(main.app.openapi()['paths'])
    assert '/api/auth/change-password' in paths
    assert r.post('/api/auth/change-password',json={'current_password':'wrong','new_password':'Changed!429'}).status_code==400
    assert r.post('/api/auth/change-password',json={'current_password':'Test-Admin!429','new_password':'Changed!429'}).status_code==200
    assert r.get('/api/auth/me').status_code==401
    assert login(r, {**consent_fields(), 'username':'admin','password':'Changed!429'}).status_code==200

def test_duplicate_grant_revocation_still_allows(actors):
    r,a,_,_=actors;uid=a.get('/api/auth/me').json()['user']['id']
    payload={'user_ids':[uid],'scope':'all','actions':['view']}
    for _ in range(2):assert r.post('/api/security/grants',json=payload).status_code==200
    rows=r.get('/api/security/grants').json()['items'];assert len(rows)==1
    r.delete('/api/security/grants/'+rows[0]['id'])
    import access
    assert not access.has({'id':uid,'role':'member'},'test.md')

def test_approved_profile_notification_failure_cannot_retry(actors,monkeypatch):
    r,a,_,_=actors
    rid=a.patch('/api/auth/profile',json={'bio':'Review update'}).json()['review']['id']
    original=notify.event
    def fail(*args,**kwargs):raise RuntimeError('simulated notification failure')
    monkeypatch.setattr(notify,'event',fail)
    result=r.post('/api/security/profile-reviews/'+rid,json={'approve':True})
    assert result.status_code==500
    assert a.get('/api/auth/me').json()['member']['bio']!='Review update'
    monkeypatch.setattr(notify,'event',original)
    assert r.post('/api/security/profile-reviews/'+rid,json={'approve':True}).status_code==200
    assert a.get('/api/auth/me').json()['member']['bio']=='Review update'


def test_checkin_two_sessions_overwrite_previous_attendees(actors):
    r,_,_,_=actors
    path=config.EVENT_DIR/'review.md'
    path.write_text('---\ntitle: Review\ndate: 2026-11-02\nattendees: []\n---\nBody',encoding='utf-8')
    sessions=[r.post('/api/checkin/sessions',json={'event_key':'wiki/01-events/review.md'}).json() for _ in range(2)]
    for session,name in zip(sessions,['Guest A','Guest B']):
        response=r.post('/api/checkin/manual',json={'session_id':session['id'],'guest_name':name})
        assert response.status_code==200,response.text
        assert r.post('/api/checkin/sessions/'+session['id']+'/writeback').status_code==200
    content=path.read_text(encoding='utf-8')
    assert 'Guest B' in content and 'Guest A' in content


def test_ai_demotion_during_response_uses_stale_role(actors,monkeypatch):
    from routers import ask
    r,a,b,m=actors
    mid=m.get('/api/auth/me').json()['user']['id']
    (config.VAULT/'secret.md').write_text('# PrivateOrchid\nPrivateOrchid secret research',encoding='utf-8')
    async def model(messages,**kwargs):
        assert 'PrivateOrchid' in messages[1]['content']
        assert r.patch('/api/admin/users/'+mid,json={'role':'member'}).status_code==200
        return {'content':'PrivateOrchid secret research','usage':{}}
    monkeypatch.setattr(ask.deepseek,'chat',model)
    result=m.post('/api/ask',json={'question':'PrivateOrchid secret research'})
    assert m.get('/api/auth/me').json()['user']['role']=='member'
    assert m.get('/kb/secret.md').status_code==403
    assert result.status_code==403 and 'PrivateOrchid' not in result.text

def test_pending_profile_survives_user_deletion(actors):
    r,a,_,_=actors
    me=a.get('/api/auth/me').json()['user']
    rid=a.patch('/api/auth/profile',json={'bio':'Orphan submission'}).json()['review']['id']
    assert r.delete('/api/admin/users/'+me['id']).status_code==200
    assert rid not in [x['id'] for x in r.get('/api/security/profile-reviews').json()['items']]
    assert r.post('/api/security/profile-reviews/'+rid,json={'approve':True}).status_code==409


def test_updated_old_notification_hidden_by_id_sort(actors):
    r,_,_,_=actors;uid=r.get('/api/auth/me').json()['user']['id']
    with db.connection() as c:
        old=notify.event(c,uid,'result','Result','First','admin:claims','old-event')
        c.commit()
    r.patch('/api/notifications/'+str(old)+'/read')
    for i in range(31):notify.push(uid,'test','Later '+str(i))
    r.post('/api/notifications/read-all',json={})
    with db.connection() as c:
        notify.event(c,uid,'result','Result','Changed','admin:claims','old-event')
        c.commit()
    data=r.get('/api/notifications').json()
    assert data['unread']==1
    assert data['items'][0]['id']==old

def test_closed_need_still_can_approve_contact(actors):
    r,a,b,_=actors;n,c,p=setup_claim(actors);accept(actors,p)
    a.post(p+'/contact',json={'consent':True});b.post(p+'/contact',json={'consent':True})
    assert a.patch('/api/needs/'+n,json={'status':'closed'}).status_code==200
    assert r.post(p+'/contact-review',json={'approve':True}).status_code==409


def test_notification_revision_prevents_reading_new_update(actors):
    r,_,_,_=actors;uid=r.get('/api/auth/me').json()['user']['id']
    with db.connection() as c:
        nid=notify.event(c,uid,'result','Result','First','admin:claims','versioned');c.commit()
    snapshot=r.get('/api/notifications').json()['items'][0]
    with db.connection() as c:
        notify.event(c,uid,'result','Result','Second','admin:claims','versioned');c.commit()
    assert r.post('/api/notifications/read-all',json={'items':[{'id':nid,'revision':snapshot['revision']}]}).status_code==200
    assert r.get('/api/notifications').json()['unread']==1


def test_profile_sync_failure_retry(actors,monkeypatch):
    from routers import auth_router
    r,a,_,_=actors
    original=auth_router._push_profile_to_vault
    monkeypatch.setattr(auth_router,'_push_profile_to_vault',lambda _: {'synced':False})
    rid=a.patch('/api/auth/profile',json={'bio':'Synced later'}).json()['review']['id']
    result=r.post('/api/security/profile-reviews/'+rid,json={'approve':True})
    assert result.status_code==200 and not result.json()['vault']['synced']
    tasks=r.get('/api/security/profile-sync').json()['items'];assert len(tasks)==1
    monkeypatch.setattr(auth_router,'_push_profile_to_vault',original)
    assert r.post('/api/security/profile-sync/'+tasks[0]['member_id']).json()['synced']
    assert not r.get('/api/security/profile-sync').json()['items']


def test_editor_parallel_saves_reject_stale_version(actors):
    from concurrent.futures import ThreadPoolExecutor
    from routers import wiki
    from fastapi import HTTPException
    r,_,_,_=actors;user=r.get('/api/auth/me').json()['user']
    rel='wiki/03-concepts/concurrent.md';p=config.VAULT/rel;p.parent.mkdir(parents=True);p.write_text('Old',encoding='utf-8')
    stamp=wiki._version(p)
    def save(text):
        try:wiki._write_entry(rel,text,stamp,user);return 200
        except HTTPException as e:return e.status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(save,['First','Second']))==[200,409]


def test_new_contact_round_requires_both_consents(actors):
    r,a,b,_=actors;n,c,p=setup_claim(actors);accept(actors,p)
    a.post(p+'/contact',json={'consent':True});b.post(p+'/contact',json={'consent':True})
    assert r.post(p+'/contact-review',json={'approve':False}).status_code==200
    assert not r.get('/api/security/claims').json()['items']
    b.post(p+'/contact',json={'consent':True})
    assert r.post(p+'/contact-review',json={'approve':True}).status_code==409
    a.post(p+'/contact',json={'consent':True})
    assert r.post(p+'/contact-review',json={'approve':True}).status_code==200
    assert not r.get('/api/security/claims').json()['items']


def test_disabled_or_rebound_user_cancels_review(actors):
    r,a,b,_=actors
    user=a.get('/api/auth/me').json()['user']
    rid=a.patch('/api/auth/profile',json={'bio':'Should not apply'}).json()['review']['id']
    assert r.patch('/api/admin/users/'+user['id'],json={'status':'disabled'}).status_code==200
    assert r.post('/api/security/profile-reviews/'+rid,json={'approve':True}).status_code==409


def test_cross_entry_publish_vs_editor_version_check(actors):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    from write_coordination import writing
    from routers import wiki
    from fastapi import HTTPException
    r,_,_,_=actors;user=r.get('/api/auth/me').json()['user']
    rel='wiki/03-concepts/shared.md';path=config.VAULT/rel;path.parent.mkdir(parents=True);path.write_text('Original',encoding='utf-8')
    stamp=wiki._version(path);started=Event()
    def save():
        started.set()
        try:wiki._write_entry(rel,'Editor',stamp,user);return 200
        except HTTPException as e:return e.status_code
    with ThreadPoolExecutor(max_workers=1) as pool:
        with writing():
            future=pool.submit(save);assert started.wait(2)
            path.write_text('Other writer update',encoding='utf-8')
        assert future.result()==409
    assert path.read_text(encoding='utf-8')=='Other writer update'


def test_checkin_revoke_all_clears_activity(actors):
    r,_,_,_=actors
    path=config.EVENT_DIR/'clear.md';path.write_text('---\ntitle: Clear\ndate: 2026-11-02\nattendees: []\n---\nBody',encoding='utf-8')
    session=r.post('/api/checkin/sessions',json={'event_key':'wiki/01-events/clear.md'}).json()
    assert r.post('/api/checkin/manual',json={'session_id':session['id'],'guest_name':'Guest'}).status_code==200
    assert r.post('/api/checkin/sessions/'+session['id']+'/writeback').json()['attendees']==['Guest']
    with db.connection() as c:c.execute("UPDATE checkins SET status='revoked'");c.commit()
    assert r.post('/api/checkin/sessions/'+session['id']+'/writeback').json()['attendees']==[]
