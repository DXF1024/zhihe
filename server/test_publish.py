"""Publishing regression tests for source-first ingestion; all data is temporary."""
from test_ingest_sources import sandbox, create, config, db, ingest


def request(src, path, body, **kwargs):
    target=config.VAULT/path
    return ingest.PublishRequest(source_id=src['id'], drafts=[ingest.Draft(
        title='Test',path=path,body=body,base_hash=ingest._hash(ingest._old(target)))], **kwargs)


def test_backup_shrink_guard_and_force(sandbox):
    src=create()
    path='wiki/03-concepts/test.md'
    target=config.VAULT/path
    old='original '*200
    target.write_text(old,encoding='utf-8')
    body='updated '*220
    assert ingest.publish(request(src,path,body))['written']==1
    assert target.with_suffix('.md.bak').read_text(encoding='utf-8')==old
    assert target.read_text(encoding='utf-8').startswith(body)
    current=target.read_text(encoding='utf-8')
    assert ingest.publish(request(src,path,'short'))['blocked']==1
    assert target.read_text(encoding='utf-8')==current
    assert ingest.publish(request(src,path,'short',force=True))['written']==1
    assert 'source:'+src['id'] in target.read_text(encoding='utf-8')


def test_dry_run_does_not_write(sandbox):
    src=create()
    before={p:p.read_bytes() for p in sandbox.rglob('*') if p.is_file()}
    result=ingest.publish(request(src,'wiki/03-concepts/new.md','new',dry_run=True))
    assert result['written']==0 and result['results'][0]['action']=='new'
    assert before=={p:p.read_bytes() for p in sandbox.rglob('*') if p.is_file()}


def test_protected_member_fields(sandbox,monkeypatch):
    monkeypatch.setattr(ingest,'_member_for_path',lambda _: {'user_edited':['provides'],'provides':['Member-owned resource']})
    src=create()
    body='---\ntitle: Member\ntype: person\n---\n## 基本信息\nAI supplement\n'
    result=ingest.publish(request(src,'wiki/02-people/Member.md',body))
    assert result['written']==1 and result['results'][0]['merged']==['provides']
    saved=(config.PEOPLE_DIR/'Member.md').read_text(encoding='utf-8')
    assert 'Member-owned resource' in saved and 'AI supplement' in saved and 'source:'+src['id'] in saved
