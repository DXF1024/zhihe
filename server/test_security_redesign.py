"""Isolated integration tests; never load project secrets or write real data."""
import sys
import tempfile
import types
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
# config imports envutil at import time; suppress dotenv before importing the app.
sys.modules['envutil'] = types.SimpleNamespace(load_env=lambda *_: 0)
import os
import json
os.environ['COOKIE_SECURE'] = '0'
os.environ['ADMIN_PASSWORD'] = 'Test-Admin!429'
import config
import db
import auth
import access
from test_login_helper import login
from fastapi.testclient import TestClient
import main
from routers import ingest, ask


def consent_fields():
    import legal_service
    return {"legal_accepted": True, "legal_version": legal_service.current()["version"]}

import knowledge


def test_overview_uses_only_visible_documents():
    visible={'one':{'title':'Allowed event','filePath':'wiki/01-events/allowed.md','content':''}}
    html=knowledge.render_markdown('# Events\n\n```dataview\nTABLE file.link\nFROM "wiki/01-events"\nSORT file.name DESC\n```',visible)
    assert 'Allowed event' in html and '/kb/wiki/01-events/allowed' in html
    assert 'TABLE file.link' not in html
    assert 'hidden' not in html


def test_quartz_projection_and_dataview():
    visible = {
        'people/a': {'slug':'people/a','title':'Allowed','filePath':'people/a.md','content':'',
                     'metadata':{'industry':'AI','role':'Organizer'},'links':[]},
        'people/b': {'slug':'people/b','title':'Other','filePath':'people/b.md','content':'',
                     'metadata':{'industry':'Art','role':'Designer'},'links':[]},
    }
    rendered = knowledge.render_markdown('```dataview\nTABLE industry AS Industry, role AS Role\nFROM "people"\nWHERE industry = "AI"\nSORT file.name DESC\nLIMIT 1\n```',visible)
    assert '<table>' in rendered and 'Organizer' in rendered and 'Designer' not in rendered
    assert 'Allowed' in rendered and '/kb/people/a' in rendered
    grouped = knowledge.render_markdown('```dataview\nTABLE rows.file.link AS People\nFROM "people"\nGROUP BY industry\n```',visible)
    assert 'Allowed' in grouped and 'Other' in grouped
    assert '暂不支持' in knowledge.query_table('TABLE file.link\nFROM "people"\nWHERE unknown()',visible)
    page = knowledge.page('Safe <title>',knowledge.render_markdown('# Section\n\n<script>bad()</script>',visible),data=visible)
    assert '<script>' not in page and '<title>Safe &lt;title&gt;</title>' in page
    assert 'id="section"' in page and 'href="#section"' in page
    assert 'KB_SHELL_TITLE' not in page and 'data-data-fns' not in page


def test_public_index_has_no_document_text_or_frontmatter():
    visible = {
        'secret': {'slug':'secret','title':'Visible title','filePath':'secret.md',
                   'content':'private body with phone 13800138000',
                   'metadata':{'contact':'13800138000','password':'never'},
                   'links':[],'tags':['public']},
    }
    # Regression guard for the exact URL that previously returned the corpus.
    old = knowledge.index
    knowledge.index = lambda _user: visible
    try:
        exposed = knowledge.public_index({'id':'u','role':'member'})
    finally:
        knowledge.index = old
    raw = json.dumps(exposed, ensure_ascii=False)
    assert 'private body' not in raw and '13800138000' not in raw and 'password' not in raw
    assert exposed['secret']['content'] == ''
    assert set(exposed['secret']) == {'slug','title','filePath','links','tags','content'}


def test_sensitive_data_entrypoints(monkeypatch, tmp_path):
    import ratelimit
    ratelimit.reset()
    monkeypatch.setattr(db,'DB_PATH',tmp_path/'app.db')
    monkeypatch.setattr(config,'VAULT',tmp_path/'vault')
    config.VAULT.mkdir()
    monkeypatch.setattr(config,'PEOPLE_DIR',config.VAULT/'wiki/02-people')
    config.PEOPLE_DIR.mkdir(parents=True)
    rel='wiki/03-concepts/visible.md'
    target=config.VAULT/rel; target.parent.mkdir(parents=True)
    target.write_text('---\ntitle: Visible\ndescription: FRONTMATTER_CANARY\n---\n# Visible\nBODY_CANARY_817\n[[hidden]]',encoding='utf-8')
    (target.parent/'hidden.md').write_text('---\ntitle: HIDDEN_TITLE_CANARY\n---\nHIDDEN_BODY_CANARY',encoding='utf-8')
    for name in ('app.db','backup.zip','secrets.sql','private.pem','server.env'):
        (config.VAULT/name).write_text('FILE_CANARY',encoding='utf-8')
    with TestClient(main.app) as admin, TestClient(main.app) as reader, TestClient(main.app) as guest:
        assert login(admin, {**consent_fields(), 'username':'admin','password':'Test-Admin!429'}).status_code==200
        code=admin.post('/api/security/invitations',json={'hours':1}).json()['code']
        account=reader.post('/api/auth/register',json={**consent_fields(), 'username':'reader','name':'Reader','password':'Example!Pass429','invite_code':code}).json()
        uid=account['user']['id']; mid=account['member']['id']
        assert admin.post('/api/security/grants',json={'user_ids':[uid],'scope':'path','resource':rel,'actions':['view']}).status_code==200
        with db.connection() as c:
            version=c.execute('INSERT INTO wiki_versions(path,body,chars,saved_at) VALUES(?,?,?,?)',(rel,'OLD_BODY_CANARY',15,db.now())).lastrowid
            c.execute('UPDATE members SET contact=?,provides=? WHERE id=?',('contact_canary_123','["contact_canary_123"]',mid));c.commit()
        for endpoint in ('/kb/static/contentIndex.json','/kb/index.json'):
            assert guest.get(endpoint).status_code==401
            for client in (admin,reader):
                response=client.get(endpoint)
                assert response.status_code==200
                assert all(not item.get('content') and 'metadata' not in item for item in response.json().values())
                assert 'BODY_CANARY' not in response.text and 'FRONTMATTER_CANARY' not in response.text
                assert 'no-store' in response.headers['cache-control']
            assert 'HIDDEN_TITLE_CANARY' not in reader.get(endpoint).text
            assert reader.get(endpoint).json()['wiki/03-concepts/visible']['links']==[]
        search=reader.get('/kb/search',params={'q':'BODY_CANARY_817'})
        assert search.status_code==200 and search.json()['items']==[{'title':'Visible','url':knowledge.document_url(rel)}]
        assert 'BODY_CANARY' not in search.text
        assert reader.get('/kb/search',params={'q':'HIDDEN_BODY_CANARY'}).json()['items']==[]
        assert reader.get('/kb/search',params={'q':'*'}).status_code==400
        assert reader.get('/kb/'+rel).status_code==200
        assert reader.get('/kb/'+rel+'?download=1').status_code==403
        for url in ('/api/wiki/entry?path='+rel,'/api/wiki/versions?path='+rel,'/api/wiki/version?id='+str(version),'/api/wiki/diff?path='+rel+'&against='+str(version)):
            assert reader.get(url).status_code==403
            assert guest.get(url).status_code==401
            assert admin.get(url).status_code==200
        for url in ('/kb/static/encryptedContentIndex.json','/kb/sitemap.xml','/kb/index.xml','/kb/_assets/shell.html','/kb/app.db','/kb/backup.zip','/kb/secrets.sql','/kb/private.pem','/kb/server.env','/server/data/app.db','/.env','/.git/config','/public/static/contentIndex.json','/vault/wiki/03-concepts/visible.md','/admin.html/','/security.html/'):
            assert admin.get(url,follow_redirects=False).status_code==404, url
        for client in (admin,reader):
            response=client.get('/api/members')
            assert 'contact_canary_123' not in response.text and all('contact' not in item for item in response.json())
        assert 'contact_canary_123' in reader.get('/api/auth/me').text
        for url in ('/api/security/resources','/api/security/audit','/api/security/grants','/api/admin/users','/api/report/events','/api/checkin/export.csv'):
            assert guest.get(url).status_code==401,url
            assert reader.get(url).status_code==403,url
        grant_id=admin.get('/api/security/grants').json()['items'][0]['id']
        admin.delete('/api/security/grants/'+grant_id)
        assert reader.get('/kb/search',params={'q':'BODY_CANARY_817'}).json()['items']==[]
        assert reader.get('/kb/'+rel).status_code==403
        monkeypatch.setattr(ratelimit,'hit',lambda *args,**kwargs:(False,30))
        assert reader.get('/kb/search',params={'q':'BODY_CANARY_817'}).status_code==429


def test_static_publish_allowlist(tmp_path):
    from fastapi import FastAPI
    app=FastAPI()
    for name in ('index.html','.env','app.db','backup.zip','unexpected.js'):
        (tmp_path/name).write_text('STATIC_CANARY',encoding='utf-8')
    app.mount('/',main.PublicWebFiles(directory=tmp_path,html=True))
    with TestClient(app) as client:
        assert client.get('/').status_code==200
        for name in ('.env','app.db','backup.zip','unexpected.js'):
            assert client.get('/'+name).status_code==404


def test_security_flow(monkeypatch):
    with tempfile.TemporaryDirectory(prefix='zhihe-acl-') as tmp:
        root = Path(tmp)
        monkeypatch.setattr(db, 'DB_PATH', root / 'app.db')
        for name in ('VAULT', 'CONTENT'):
            monkeypatch.setattr(config, name, root / name.lower())
        config.VAULT.mkdir()
        monkeypatch.setattr(config, 'PEOPLE_DIR', config.VAULT / 'wiki/02-people')
        config.PEOPLE_DIR.mkdir(parents=True)
        path = 'wiki/03-concepts/secret.md'
        doc = config.VAULT / path
        doc.parent.mkdir(parents=True)
        doc.write_text('# Confidential\nOrchid confidential research.\n<script>alert(1)</script>', encoding='utf-8')
        monkeypatch.setattr(ingest, 'start_rebuild', lambda: {'status': 'test'})
        with TestClient(main.app) as admin, TestClient(main.app) as alice, TestClient(main.app) as bob, TestClient(main.app) as guest:
            assert guest.get('/kb/').status_code == 401
            browser_redirect = guest.get('/kb/', headers={'Accept':'text/html'}, follow_redirects=False)
            assert browser_redirect.status_code == 302
            assert browser_redirect.headers['location'] == '/?next=%2Fkb%2F'
            assert guest.get('/kb/static/contentIndex.json').status_code == 401
            assert guest.get('/admin.html', follow_redirects=False).status_code == 302
            assert login(admin, {**consent_fields(), 'username':'admin','password':'Test-Admin!429'}).status_code == 200
            def register(client, username):
                invite = admin.post('/api/security/invitations', json={'hours':24}).json()
                payload = {**consent_fields(), 'username':username,'password':'Example!Pass429','name':username,'invite_code':invite['code']}
                r = client.post('/api/auth/register', json=payload)
                assert r.status_code == 200, r.text
                assert guest.post('/api/auth/register', json=payload | {'username':username+'2','name':username+'2'}).status_code == 400
                return r.json()
            a, b = register(alice, 'alice'), register(bob, 'bobby')
            uid, mid = a['user']['id'], a['member']['id']
            assert alice.get('/api/security/audit').status_code == 403
            assert alice.get('/kb/_assets/assets.json').status_code == 404
            assert alice.get('/kb/static/encryptedContentIndex.json').status_code == 404
            assert alice.get('/kb/_assets/shell.html').status_code == 404
            import json
            asset = json.loads((Path(knowledge.__file__).parent/'kb_ui/assets.json').read_text(encoding='utf-8'))[0]
            assert alice.get('/kb/_assets/'+asset).status_code == 200
            assert alice.get('/kb/'+path).status_code == 403
            assert 'Confidential' not in alice.get('/kb/static/contentIndex.json').text
            assert not any(d['path']==path for d in ask._authorized_corpus(a['user'])['docs'])
            g=admin.post('/api/security/grants',json={'user_ids':[uid],'scope':'path','resource':path,'actions':['view','ai','export']})
            assert g.status_code == 200, g.text
            r=alice.get('/kb/'+path)
            assert r.status_code == 200 and '<script>' not in r.text
            assert "script-src 'self'" in r.headers['content-security-policy']
            assert "unsafe-inline" not in r.headers['content-security-policy'].split("script-src",1)[1].split(";",1)[0]
            assert 'id="quartz-root"' in r.text
            assert 'data-data-fns' not in r.text
            assert 'no-store' in r.headers['cache-control']
            public_index = alice.get('/kb/static/contentIndex.json').text
            assert 'Confidential' not in public_index and 'Orchid confidential' not in public_index
            assert 'secret.md' in public_index
            assert alice.get('/kb/'+path+'?download=1').status_code == 200
            assert bob.get('/kb/'+path).status_code == 403
            assert any(d['path']==path for d in ask._authorized_corpus(a['user'])['docs'])
            async def model(messages, **kwargs):
                assert 'Orchid confidential' in messages[1]['content']
                assert 'alice-contact' not in messages[1]['content']
                return {'content':'Synthetic response','usage':{}}
            monkeypatch.setattr(ask.deepseek, 'chat', model)
            assert alice.post('/api/ask', json={'question':'Orchid confidential'}).status_code == 200
            assert alice.get('/api/wiki/entry',params={'path':path}).status_code == 403
            grant=admin.get('/api/security/grants').json()['items'][0]
            assert admin.delete('/api/security/grants/'+grant['id']).status_code == 200
            assert alice.get('/kb/'+path).status_code == 403
            assert alice.get('/api/wiki/entry',params={'path':path}).status_code == 403
            assert 'Confidential' not in alice.get('/kb/static/contentIndex.json').text
            assert not any(d['path']==path for d in ask._authorized_corpus(a['user'])['docs'])
            denied_answer=alice.post('/api/ask',json={'question':'Orchid confidential'}).json()
            assert not denied_answer['sources']
            assert alice.post('/api/members/'+mid+'/export').status_code == 403
            assert admin.post('/api/security/grants',json={'user_ids':[uid],'scope':'feature','resource':'feature:card','actions':['export']}).status_code == 200
            assert alice.post('/api/members/'+mid+'/export').status_code == 200
            pending=alice.patch('/api/auth/profile',json={'bio':'New approved bio','contact':'alice-contact'}).json()
            assert pending['member']['bio'] != 'New approved bio'
            rid=pending['review']['id']
            before_repeat=admin.get('/api/notifications').json()['unread']
            repeated=alice.patch('/api/auth/profile',json={'bio':'New approved bio','contact':'alice-contact'}).json()
            assert repeated['review']['id']==rid
            assert admin.get('/api/notifications').json()['unread']==before_repeat
            notice=admin.get('/api/notifications').json()['items'][0]
            assert notice['type']=='profile_review_pending' and notice['link']=='admin:profiles'
            assert 'alice-contact' not in notice['body']
            assert alice.patch('/api/notifications/'+str(notice['id'])+'/read').status_code == 404
            assert not any(n['id']==notice['id'] for n in bob.get('/api/notifications').json()['items'])
            assert admin.patch('/api/notifications/'+str(notice['id'])+'/read').status_code == 200
            approved=admin.post('/api/security/profile-reviews/'+rid,json={'approve':True})
            assert approved.status_code == 200, approved.text
            assert admin.post('/api/security/profile-reviews/'+rid,json={'approve':True}).status_code == 409
            stale=alice.patch('/api/auth/profile',json={'bio':'stale'}).json()['review']['id']
            assert admin.patch('/api/members/'+mid,json={'bio':'admin changed'}).status_code == 200
            assert admin.post('/api/security/profile-reviews/'+stale,json={'approve':True}).status_code == 409
            assert admin.patch('/api/members/'+mid,json={'name':b['member']['name']}).status_code == 409
            assert alice.get('/api/auth/me').json()['member']['bio']=='admin changed'
            assert 'contact' not in bob.get('/api/members/'+mid).json()
            assert admin.patch('/api/members/'+b['member']['id'],json={'contact':'bob-contact'}).status_code == 200
            n=alice.post('/api/needs',json={'title':'Help','type':'seek','body':'Need assistance'}).json()
            nid=n['id']
            claim=bob.post('/api/needs/'+nid+'/claim',json={'message':'I can help'}).json()['claim_id']
            assert admin.get('/api/notifications').json()['items'][0]['link']=='admin:claims'
            prefix='/api/needs/'+nid+'/claims/'+claim
            assert alice.patch(prefix,json={'status':'accepted'}).status_code == 409
            assert admin.post(prefix+'/review',json={'approve':True}).status_code == 200
            assert alice.patch(prefix,json={'status':'accepted'}).status_code == 200
            assert not bob.get('/api/needs/'+nid).json()['author_contact']
            assert admin.post(prefix+'/contact-review',json={'approve':True}).status_code == 409
            assert bob.post(prefix+'/contact',json={'consent':True}).status_code == 200
            assert admin.post(prefix+'/contact-review',json={'approve':True}).status_code == 409
            assert alice.post(prefix+'/contact',json={'consent':True}).status_code == 200
            notices=admin.get('/api/notifications').json()
            assert notices['items'][0]['title']=='联系方式交换待审核'
            assert notices['items'][0]['link']=='admin:claims'
            assert alice.post(prefix+'/contact',json={'consent':True}).status_code == 200
            assert admin.get('/api/notifications').json()['unread']==notices['unread']
            assert admin.post(prefix+'/contact-review',json={'approve':True}).status_code == 200
            original=bob.get('/api/notifications').json()
            result=next(n for n in original['items'] if n['title']=='联系方式交换审核结果')
            assert bob.patch('/api/notifications/'+str(result['id'])+'/read').status_code==200
            count=bob.get('/api/notifications').json()['unread']
            for _ in range(3):
                assert admin.post(prefix+'/contact-review',json={'approve':True}).status_code==200
            after=bob.get('/api/notifications').json()
            assert after['unread']==count
            assert len([n for n in after['items'] if n['title']=='联系方式交换审核结果'])==1
            assert admin.post(prefix+'/contact-review',json={'approve':False}).status_code==200
            changed=next(n for n in bob.get('/api/notifications').json()['items'] if n['title']=='联系方式交换审核结果')
            assert changed['id']==result['id'] and changed['body']=='未批准' and not changed['read_at']
            assert admin.post(prefix+'/contact-review',json={'approve':True}).status_code==409
            assert bob.post(prefix+'/contact',json={'consent':True}).status_code==200
            assert alice.post(prefix+'/contact',json={'consent':True}).status_code==200
            assert admin.post(prefix+'/contact-review',json={'approve':True}).status_code==200
            assert bob.get('/api/needs/'+nid).json()['author_contact']=='alice-contact'
            assert alice.get('/api/needs/'+nid).json()['claims'][0]['member']['contact']=='bob-contact'
            assert bob.post(prefix+'/contact',json={'consent':False}).status_code == 200
            assert not bob.get('/api/needs/'+nid).json()['author_contact']
            assert alice.post('/api/needs/'+nid+'/select',json={'claim_id':claim}).status_code == 200
            assert bob.post('/api/needs/'+nid+'/outcome',json={'description':'Private partner feedback'}).status_code == 200
            assert alice.get('/api/needs/'+nid).json()['feedback'][0]['note']=='Private partner feedback'
            assert not admin.post('/api/security/invitations',json={'hours':0}).is_success
            assert alice.post('/api/needs/'+nid+'/outcome',json={}).status_code == 200
            assert not alice.get('/api/needs/'+nid).json()['case_path']
            assert alice.post('/api/security/invitations',json={}).status_code == 403
            assert alice.patch('/api/auth/profile',json={'bio':'x'*2001}).status_code == 400
            assert alice.post('/api/needs',json={'title':'x'*121,'type':'seek'}).status_code == 400
            assert alice.patch('/api/auth/profile',headers={'Origin':'https://attacker.invalid'},json={'bio':'bad'}).status_code == 403
            assert alice.post('/api/needs',content=iter([b' '*1_100_000,b' '*1_100_000]),headers={'content-type':'application/json'}).status_code == 413
            assert alice.post('/api/needs',content='{}',headers={'content-length':'invalid'}).status_code == 400
            events=admin.get('/api/security/audit').json()['items']
            assert any(e['action']=='contact_approve' for e in events)
            assert any(e['result']=='denied' for e in events)
            with db.connection() as c:
                import sqlite3
                try: c.execute('DELETE FROM audit_events')
                except sqlite3.IntegrityError: pass
                else: raise AssertionError('Audit history must be append-only')
        # Legacy SQLite connection context managers commit but rely on GC to close.
        # Release unreachable handles before Windows removes this temporary directory.
        import gc
        gc.collect()


def test_grant_isolation_and_expiry(monkeypatch, tmp_path):
    monkeypatch.setattr(db, 'DB_PATH', tmp_path/'acl.db')
    db.init_db()
    user={'id':'test-member','role':'member'}
    access.grant(user['id'],'all','',['view','ai'],'admin')
    assert access.has(user,'wiki/shared/a.md')
    assert not access.has(user,'feature:card','export')
    with db.connection() as c:
        c.execute("INSERT INTO resource_rules(path,isolated) VALUES('wiki/shared/private.md',1)")
        c.commit()
    assert not access.has(user,'wiki/shared/private.md')
    access.grant(user['id'],'path','wiki/shared',['view'],'admin')
    assert not access.has(user,'wiki/shared/private.md')
    access.grant(user['id'],'path','wiki/shared/private.md',['view'],'admin')
    assert access.has(user,'wiki/shared/private.md')
    assert not access.has(user,'wiki/shared/private.md','ai')
    access.grant(user['id'],'feature','feature:card',['export'],'admin',db.from_now(-1))
    assert not access.has(user,'feature:card','export')
    assert not access.has(user,'wiki/shared/a.md','export')


def test_invitation_consumed_once_concurrently(monkeypatch, tmp_path):
    from concurrent.futures import ThreadPoolExecutor
    import hashlib
    monkeypatch.setattr(db,'DB_PATH',tmp_path/'race.db')
    monkeypatch.setattr(config,'VAULT',tmp_path/'vault')
    db.init_db()
    with TestClient(main.app) as admin:
        assert login(admin, {**consent_fields(), 'username':'admin','password':'Test-Admin!429'}).status_code==200
        code=admin.post('/api/security/invitations',json={'hours':1}).json()['code']
        def register(n):
            with TestClient(main.app) as c:
                return c.post('/api/auth/register',json={**consent_fields(), 'username':'race'+str(n),'name':'race'+str(n),'password':'Example!Pass429','invite_code':code}).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            assert sorted(pool.map(register,[1,2]))==[200,400]
        with db.connection() as c:
            row=c.execute('SELECT * FROM invitations WHERE token_hash=?',(hashlib.sha256(code.encode()).hexdigest(),)).fetchone()
            assert row['used_by'] and row['used_at']
            assert code not in str([dict(r) for r in c.execute('SELECT * FROM audit_events')])


def test_grant_scope_and_isolation_workflow(monkeypatch, tmp_path):
    import ratelimit
    ratelimit.reset()
    monkeypatch.setattr(db, 'DB_PATH', tmp_path/'grants.db')
    monkeypatch.setattr(config, 'VAULT', tmp_path/'vault')
    config.VAULT.mkdir()
    with TestClient(main.app) as admin, TestClient(main.app) as reader:
        assert login(admin, {**consent_fields(), 'username':'admin','password':'Test-Admin!429'}).status_code == 200
        code=admin.post('/api/security/invitations',json={'hours':1}).json()['code']
        account=reader.post('/api/auth/register',json={**consent_fields(), 'username':'grantreader','name':'Grant Reader','password':'Example!Pass429','invite_code':code}).json()
        user=account['user']
        base={'user_ids':[user['id']], 'scope':'all', 'actions':['view']}
        assert admin.post('/api/security/grants',json={**base,'resources':['wiki/secret.md']}).status_code == 400
        assert admin.get('/api/security/grants').json()['items'] == []
        assert admin.post('/api/security/grants',json=base).status_code == 200
        assert access.has(user,'wiki/secret.md')
        assert reader.post('/api/security/resource-rules',json={'path':'wiki/secret.md'}).status_code == 403
        assert admin.post('/api/security/resource-rules',json={'path':'wiki/secret.md','isolated':True}).status_code == 200
        assert admin.get('/api/security/resource-rules').json()['items'] == [{'path':'wiki/secret.md','isolated':1}]
        assert not access.has(user,'wiki/secret.md')
        assert access.has(user,'wiki/other.md')
        assert admin.post('/api/security/grants',json={**base,'scope':'path','resources':['wiki']}).status_code == 200
        assert not access.has(user,'wiki/secret.md')
        assert admin.post('/api/security/grants',json={**base,'scope':'path','resources':['wiki/secret.md']}).status_code == 200
        assert access.has(user,'wiki/secret.md')
        assert not access.has(user,'wiki/secret.md','export')
        direct=next(g for g in admin.get('/api/security/grants').json()['items'] if g['resource']=='wiki/secret.md')
        assert admin.delete('/api/security/grants/'+direct['id']).status_code == 200
        assert not access.has(user,'wiki/secret.md')
        assert admin.post('/api/security/resource-rules',json={'path':'wiki/secret.md','isolated':False}).status_code == 200
        assert admin.get('/api/security/resource-rules').json()['items'] == []
        assert access.has(user,'wiki/secret.md')


def test_review_notifications_all_active_admins_atomic(monkeypatch,tmp_path):
    import notify
    monkeypatch.setattr(db,'DB_PATH',tmp_path/'notifications.db')
    db.init_db()
    with db.connection() as c:
        for uid,role,status in [('a1','superadmin','active'),('a2','admin','active'),('disabled','admin','disabled'),('ordinary','admin','active'),('member','member','active')]:
            c.execute("INSERT INTO users(id,username,password_hash,salt,role,status,created_at,updated_at) VALUES(?,?, '', '',?,?,?,?)",(uid,uid,role,status,db.now(),db.now()))
        c.commit()
        notify.review_admins(c,'profile_review_pending','Review','No sensitive fields','profiles','p1')
        c.rollback()
        assert c.execute('SELECT COUNT(*) FROM notifications').fetchone()[0]==0
        notify.review_admins(c,'profile_review_pending','Review','No sensitive fields','profiles','p1')
        c.commit()
        assert {r['user_id'] for r in c.execute('SELECT user_id FROM notifications')}=={'a1'}


def test_notification_read_snapshot_preserves_new_arrivals(monkeypatch,tmp_path):
    import notify
    monkeypatch.setattr(db,'DB_PATH',tmp_path/'read.db')
    monkeypatch.setattr(config,'VAULT',tmp_path/'vault')
    with TestClient(main.app) as admin:
        assert login(admin, {**consent_fields(), 'username':'admin','password':'Test-Admin!429'}).status_code==200
        uid=admin.get('/api/auth/me').json()['user']['id']
        first=notify.push(uid,'test','Viewed notice')
        other=notify.push('another-user','test','Private notice')
        latest=notify.push(uid,'test','New arrival')
        assert admin.post('/api/notifications/read-all',json={'through_id':first}).status_code==200
        data=admin.get('/api/notifications').json()
        assert data['unread']==1
        assert next(n for n in data['items'] if n['id']==first)['read_at']
        assert not next(n for n in data['items'] if n['id']==latest)['read_at']
        with db.connection() as c:
            assert not c.execute('SELECT read_at FROM notifications WHERE id=?',(other,)).fetchone()['read_at']
        assert admin.post('/api/notifications/read-all',json={'through_id':first}).status_code==200
        assert admin.get('/api/notifications').json()['unread']==1
        assert admin.post('/api/notifications/read-all',json={}).status_code==200
        assert admin.get('/api/notifications').json()['unread']==0


def test_kb_entry_uses_effective_permissions(monkeypatch,tmp_path):
    monkeypatch.setattr(db,'DB_PATH',tmp_path/'kb-access.db')
    monkeypatch.setattr(config,'VAULT',tmp_path/'vault')
    config.VAULT.mkdir()
    (config.VAULT/'private.md').write_text('Private',encoding='utf-8')
    db.init_db()
    user={'id':'u','role':'member'}
    assert access.can_access_kb({'role':'admin'})
    assert not access.can_access_kb(user)
    access.grant('u','feature','feature:card',['export'],'admin')
    assert not access.can_access_kb(user)
    access.grant('u','path','private.md',['view'],'admin','2000-01-01 00:00:00')
    assert not access.can_access_kb(user)
    access.grant('u','all','',['view'],'admin')
    assert access.can_access_kb(user)
    with db.connection() as c:
        c.execute("INSERT INTO resource_rules(path,isolated) VALUES('private.md',1)")
        c.commit()
    assert not access.can_access_kb(user)
    access.grant('u','path','private.md',['view'],'admin')
    assert access.can_access_kb(user)
    with db.connection() as c:
        c.execute("DELETE FROM grants WHERE user_id='u'")
        c.commit()
    assert not access.can_access_kb(user)


def test_editor_admin_only_even_with_legacy_grant(monkeypatch,tmp_path):
    import ratelimit
    from routers import wiki
    ratelimit.reset()
    monkeypatch.setattr(db,'DB_PATH',tmp_path/'editor.db')
    monkeypatch.setattr(config,'VAULT',tmp_path/'vault')
    rel='wiki/03-concepts/test.md'
    target=config.VAULT/rel
    target.parent.mkdir(parents=True)
    target.write_text('Original',encoding='utf-8')
    monkeypatch.setattr(wiki.ingest,'start_rebuild',lambda: {'ok':True})
    with TestClient(main.app) as admin, TestClient(main.app) as reader:
        assert login(admin, {**consent_fields(), 'username':'admin','password':'Test-Admin!429'}).status_code==200
        code=admin.post('/api/security/invitations',json={'hours':1}).json()['code']
        account=reader.post('/api/auth/register',json={**consent_fields(), 'username':'editorreader','name':'Reader','password':'Example!Pass429','invite_code':code}).json()
        user=account['user']
        access.grant(user['id'],'all','',['view','edit'],'admin')
        assert not access.has(user,rel,'edit')
        assert reader.get('/editor').status_code==403
        for path,params in [('/tree',{}),('/entry',{'path':rel}),('/versions',{'path':rel}),('/version',{'id':1}),('/diff',{'path':rel,'against':1})]:
            assert reader.get('/api/wiki'+path,params=params).status_code==403
        assert reader.post('/api/wiki/entry',json={'path':rel,'body':'Unauthorized'}).status_code==403
        assert reader.post('/api/wiki/entry/restore',json={'path':rel,'version_id':1}).status_code==403
        assert target.read_text(encoding='utf-8')=='Original'
        assert admin.post('/api/security/grants',json={'user_ids':[user['id']],'scope':'all','actions':['view','edit']}).status_code==400
        assert admin.get('/editor').status_code==200
        assert admin.get('/api/wiki/entry',params={'path':rel}).status_code==200
        assert admin.post('/api/wiki/entry',json={'path':rel,'body':'Admin edit'}).status_code==200
        assert target.read_text(encoding='utf-8')=='Admin edit'


def test_superadmin_security_boundary(monkeypatch,tmp_path):
    import ratelimit
    ratelimit.reset()
    monkeypatch.setattr(db,'DB_PATH',tmp_path/'roles.db')
    monkeypatch.setattr(config,'VAULT',tmp_path/'vault')
    with TestClient(main.app) as owner, TestClient(main.app) as manager:
        assert login(owner, {**consent_fields(), 'username':'admin','password':'Test-Admin!429'}).status_code==200
        me=owner.get('/api/auth/me').json()['user']
        assert me['role']=='superadmin' and me['member_id']
        assert owner.get('/api/auth/me').json()['member']['visibility'] == 'private'
        assert owner.get('/api/auth/me').json()['can_manage_superadmins'] is True
        created=owner.post('/api/admin/users',json={'username':'manager','password':'Manager!429','role':'admin'}).json()
        assert login(manager, {**consent_fields(), 'username':'manager','password':'Manager!429'}).status_code==200
        assert manager.get('/api/auth/me').json()['can_manage_superadmins'] is False
        assert manager.get('/admin').status_code==200
        assert manager.get('/editor').status_code==200
        for endpoint in ['invitations','grants','resources','resource-rules','profile-reviews','claims','feedback','audit']:
            assert manager.get('/api/security/'+endpoint).status_code==403
            assert owner.get('/api/security/'+endpoint).status_code==200
        assert manager.get('/security').status_code==403
        assert manager.post('/api/security/invitations',json={'hours':1}).status_code==403
        assert manager.delete('/api/security/grants/fake').status_code==403
        assert manager.post('/api/needs/fake/claims/fake/review',json={'approve':True}).status_code==403
        assert manager.post('/api/needs/fake/claims/fake/contact-review',json={'approve':True}).status_code==403
        for changes in [{'password':'Takeover!429'},{'role':'member'},{'status':'disabled'},{'member_id':''}]:
            assert manager.patch('/api/admin/users/'+me['id'],json=changes).status_code==403
        assert manager.delete('/api/admin/users/'+me['id']).status_code==403
        assert manager.post('/api/admin/users/'+me['id']+'/reset-token').status_code==403
        assert manager.patch('/api/admin/users/'+created['id'],json={'role':'superadmin'}).status_code==403
        assert manager.post('/api/admin/users',json={'username':'escalated','password':'Takeover!429','role':'admin'}).status_code==403
        member=manager.post('/api/admin/users',json={'username':'ordinary','password':'Member!429','role':'member'})
        assert member.status_code==200
        assert manager.patch('/api/admin/users/'+member.json()['id'],json={'role':'admin'}).status_code==403
        assert owner.patch('/api/admin/users/'+member.json()['id'],json={'role':'admin'}).status_code==200
        assert owner.patch('/api/admin/users/'+me['id'],json={'role':'member'}).status_code==403
        # The owner may delegate full security access, but the delegate cannot
        # delegate the superadmin role again.
        assert owner.patch('/api/admin/users/'+created['id'],json={'role':'superadmin'}).status_code==200
        assert manager.get('/api/security/invitations').status_code==200
        assert manager.patch('/api/admin/users/'+member.json()['id'],json={'role':'superadmin'}).status_code==403


def test_ten_superadmin_constraint(monkeypatch,tmp_path):
    import sqlite3
    import pytest
    monkeypatch.setattr(db,'DB_PATH',tmp_path/'single-owner.db')
    db.init_db()
    with db.connection() as c:
        for uid in ['owner', *[f'super{i}' for i in range(2, 12)]]:
            c.execute("INSERT INTO users(id,username,password_hash,salt,role,status,created_at,updated_at) VALUES(?,?, '', '', 'admin','active',?,?)",(uid,uid,db.now(),db.now()))
        for uid in ['owner', *[f'super{i}' for i in range(2, 11)]]:
            c.execute("UPDATE users SET role='superadmin' WHERE id=?", (uid,))
        c.commit()
        with pytest.raises(sqlite3.IntegrityError):
            c.execute("UPDATE users SET role='superadmin' WHERE id='super11'")
        c.rollback()
        assert c.execute("SELECT COUNT(*) FROM users WHERE role='superadmin'").fetchone()[0]==10


def test_delete_notices_private_idempotent_and_event_safe(monkeypatch,tmp_path):
    import notify
    monkeypatch.setattr(db,'DB_PATH',tmp_path/'delete-notices.db')
    monkeypatch.setattr(config,'VAULT',tmp_path/'vault')
    with TestClient(main.app) as admin:
        assert login(admin, {**consent_fields(), 'username':'admin','password':'Test-Admin!429'}).status_code==200
        uid=admin.get('/api/auth/me').json()['user']['id']
        with db.connection() as c:
            own=notify.event(c,uid,'result','Result','Approved','admin:claims','event1')
            c.commit()
        other=notify.push('someone-else','test','Other private notice')
        fresh=notify.push(uid,'test','Arrived after selection')
        assert admin.post('/api/notifications/delete',json={'ids':[own,other]}).json()['deleted']==1
        assert admin.post('/api/notifications/delete',json={'ids':[own]}).json()['deleted']==0
        data=admin.get('/api/notifications').json()
        assert data['unread']==1 and [n['id'] for n in data['items']]==[fresh]
        assert admin.patch('/api/notifications/'+str(own)+'/read').status_code==404
        with db.connection() as c:
            assert c.execute('SELECT deleted_at FROM notifications WHERE id=?',(other,)).fetchone()[0]==''
            notify.event(c,uid,'result','Result','Approved','admin:claims','event1')
            c.commit()
        assert [n['id'] for n in admin.get('/api/notifications').json()['items']]==[fresh]
        with db.connection() as c:
            notify.event(c,uid,'result','Result','Rejected','admin:claims','event1')
            c.commit()
        assert admin.get('/api/notifications').json()['unread']==2
