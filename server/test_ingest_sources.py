from test_security_redesign import consent_fields
from test_login_helper import login
"""Isolated source lifecycle tests. Never read production secrets or call AI."""
import asyncio
import base64
import pytest
from test_security_redesign import config, db, main, auth
from routers import ingest
import ingest_sources
from fastapi.testclient import TestClient
from fastapi import HTTPException

@pytest.fixture
def sandbox(monkeypatch, tmp_path):
    monkeypatch.setattr(db, 'DB_PATH', tmp_path/'app.db')
    monkeypatch.setattr(config, 'VAULT', tmp_path/'vault')
    config.VAULT.mkdir()
    for attr, rel in [('PEOPLE_DIR','wiki/02-people'),('CONCEPT_DIR','wiki/03-concepts'),('EVENT_DIR','wiki/01-events'),('TRANSCRIPT_DIR','raw/01-transcripts')]:
        monkeypatch.setattr(config,attr,config.VAULT/rel)
        getattr(config,attr).mkdir(parents=True,exist_ok=True)
    monkeypatch.setattr(ingest,'_member_for_path',lambda _:None)
    return tmp_path

def create(text=None, **kwargs):
    return ingest_sources.create(ingest.SourceRequest(text=text or ('仅本次补充材料，不属于任何历史活动。'*8), **kwargs), {'id':'admin'})

async def fake_extract(*args):
    return {'summary':'本次补充','drafts':[{'type':'person','title':'测试成员','path':'wiki/02-people/测试成员.md','body':'---\ntitle: 测试成员\n---\n## 本场要点\n- 本次新增说明'}, {'type':'event','title':'猜测活动','path':'wiki/01-events/猜测活动.md','body':'wrong'}]}

def test_source_survives_ai_failure(sandbox, monkeypatch):
    source=create()
    async def fail(*args): raise ingest.deepseek.UpstreamError(502,'test outage')
    monkeypatch.setattr(ingest.deepseek,'extract',fail)
    with pytest.raises(HTTPException): asyncio.run(ingest.extract(ingest.ExtractRequest(source_id=source['id']),{}))
    assert ingest_sources.get(source['id'])['text']==source['text']
    assert (config.VAULT/source['raw_path']).exists()
    assert ingest_sources.get(source['id'])['state']=='saved'

def test_no_event_separate_sources_and_exact_original(sandbox):
    raw=b'\xef\xbb\xbf---\r\ntitle: original\r\n---\r\nHello\r\n'
    a=create(filename='original.md',original_base64=base64.b64encode(raw).decode())
    b=create()
    assert a['id']!=b['id'] and a['raw_path']!=b['raw_path']
    assert a['event']==a['occurred_on']==''
    assert ingest.original(a['id']).body==raw
    assert 'event: ""' in (config.VAULT/a['raw_path']).read_text(encoding='utf-8')
    assert create(kind='note')['raw_path'].startswith('raw/05-manual-notes/')

def test_recover_publish_lineage_and_stale_guard(sandbox, monkeypatch):
    monkeypatch.setattr(ingest.deepseek,'extract',fake_extract)
    target=config.PEOPLE_DIR/'测试成员.md'
    old='---\ntitle: 测试成员\n---\n## 本场要点\n- OLD_SALON\n'
    target.write_text(old,encoding='utf-8')
    src=create(speaker='测试成员')
    response=asyncio.run(ingest.extract(ingest.ExtractRequest(source_id=src['id']),{}))
    assert len(response['drafts'])==1
    saved=ingest_sources.get(src['id'])
    draft=ingest.Draft(**saved['drafts'][0])
    assert draft.body.startswith(old) and '交流记录与补充' in draft.body
    assert src['raw_path'][:-3] in draft.body
    # Concurrent change cannot be bypassed with force.
    target.write_text(old+'concurrent',encoding='utf-8')
    blocked=ingest.publish(ingest.PublishRequest(source_id=src['id'],drafts=[draft],force=True))
    assert blocked['blocked']==1 and blocked['written']==0
    target.write_text(old,encoding='utf-8')
    result=ingest.publish(ingest.PublishRequest(batches=[ingest.PublishBatch(source_id=src['id'],drafts=[draft])]))
    assert result['written']==1 and result['failed']==0
    assert ingest_sources.get(src['id'])['state']=='published'
    assert (config.VAULT/src['raw_path']).exists()

def test_missing_source_bad_paths_and_archive_failure(sandbox,monkeypatch):
    d=ingest.Draft(title='x',path='wiki/03-concepts/x.md',body='x')
    with pytest.raises(HTTPException): ingest.publish(ingest.PublishRequest(drafts=[d]))
    for path in ['raw/01-transcripts/x.md','../x.md','wiki/03-concepts/../x.md','wiki/03-concepts/a/b.md','templates/x.md','wiki/03-concepts/x.txt']:
        with pytest.raises(HTTPException): ingest._safe_target(path)
    source=create()
    d.base_hash=ingest._hash('')
    def fail(src): raise OSError('disk full')
    monkeypatch.setattr(ingest_sources,'ensure_raw',fail)
    with pytest.raises(OSError): ingest.publish(ingest.PublishRequest(source_id=source['id'],drafts=[d]))
    assert not (config.VAULT/d.path).exists()

def test_preview_retained_drafts_and_aggregated_errors(sandbox):
    source=create()
    ds=[ingest.Draft(title='a',path='wiki/03-concepts/a.md',body='A',base_hash=ingest._hash('')),
        ingest.Draft(title='b',path='wiki/03-concepts/b.md',body='B',base_hash=ingest._hash(''),selected=False)]
    ingest.save_drafts(source['id'],ingest.DraftUpdate(drafts=ds))
    preview=ingest.preview(ingest.DraftUpdate(drafts=ds))
    assert '+A' in preview['items'][0]['diff']
    req=ingest.PublishRequest(batches=[ingest.PublishBatch(source_id=source['id'],drafts=ds[:1])])
    assert ingest.publish(req)['written']==1
    assert [d['title'] for d in ingest_sources.get(source['id'])['drafts']]==['b']
    ds[1].path='raw/x.md'
    req.batches[0].drafts=[ds[1]]
    assert ingest.publish(req)['failed']==1

def test_source_endpoints_admin_only(sandbox):
    import ratelimit
    ratelimit.reset()
    source=create()
    with TestClient(main.app) as admin, TestClient(main.app) as reader, TestClient(main.app) as guest:
        assert login(admin, {**consent_fields(), 'username':'admin','password':'Test-Admin!429'}).status_code==200
        code=admin.post('/api/security/invitations',json={'hours':1}).json()['code']
        assert reader.post('/api/auth/register',json={**consent_fields(), 'username':'source_reader','name':'Reader','password':'Example!Pass429','invite_code':code}).status_code==200
        for path in ['/api/ingest/sources','/api/ingest/sources/'+source['id'],'/api/ingest/sources/'+source['id']+'/original']:
            assert admin.get(path).status_code==200
            assert reader.get(path).status_code==403
            assert guest.get(path).status_code==401
        for client,code in [(reader,403),(guest,401)]:
            assert client.post('/api/ingest/sources',json={'text':'x'*100}).status_code==code
            assert client.post('/api/ingest/extract',json={'source_id':source['id']}).status_code==code
        index=admin.get('/kb/static/contentIndex.json')
        assert source['text'] not in index.text
        assert reader.get('/kb/'+source['raw_path']).status_code==403


def test_new_person_keeps_profile_fields_without_invented_event(sandbox,monkeypatch):
    async def model(*args):
        return {'drafts':[{'type':'person','title':'New','path':'wiki/02-people/New.md',
                          'body':'---\ntitle: New\nrole: Instructor\nevents: [Guessed event]\n---\nNew supplement'}]}
    monkeypatch.setattr(ingest.deepseek,'extract',model)
    src=create()
    result=asyncio.run(ingest.extract(ingest.ExtractRequest(source_id=src['id']),{}))
    body=result['drafts'][0]['body']
    assert 'Instructor' in body and 'Guessed event' not in body and 'New supplement' in body
