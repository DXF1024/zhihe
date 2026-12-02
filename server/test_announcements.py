"""Announcement permissions and collaborative publishing lifecycle."""
from test_workflow_closure import actors


def test_announcement_lifecycle(actors):
    owner, member, _, admin = actors
    payload = dict(title='沙龙安排',body='<script>alert(1)</script>',schedule='周日 14:00',location='社区',status='draft')
    assert member.post('/api/announcements',json=payload).status_code == 403
    created = admin.post('/api/announcements',json=payload)
    assert created.status_code == 200, created.text
    aid=created.json()['id']
    assert member.get('/api/announcements').json()['items'] == []
    assert owner.get('/api/announcements').json()['items'][0]['id']==aid
    payload.update(status='published',revision=1)
    assert owner.put(f'/api/announcements/{aid}',json=payload).status_code==200
    assert len(member.get('/api/announcements').json()['items'])==1
    assert admin.put(f'/api/announcements/{aid}',json=payload).status_code==409
    payload.update(status='draft',revision=2)
    assert member.put(f'/api/announcements/{aid}',json=payload).status_code==403
    assert admin.put(f'/api/announcements/{aid}',json=payload).status_code==200
    assert member.get('/api/announcements').json()['items']==[]
    assert admin.post('/api/announcements',json={**payload,'title':'  '}).status_code==422
    assert admin.post('/api/announcements',json={**payload,'body':'x'*10001}).status_code==422
    member.cookies.clear()
    assert member.get('/api/announcements').status_code==401


def test_qr_and_delete(actors):
    import base64
    from io import BytesIO
    from PIL import Image
    owner,member,_,admin=actors
    output=BytesIO();Image.new('RGB',(64,64),'white').save(output,format='PNG')
    data='data:image/png;base64,'+base64.b64encode(output.getvalue()).decode()
    payload=dict(title='二维码公告',body='联系客服',status='draft',qr_image=data)
    aid=admin.post('/api/announcements',json=payload).json()['id']
    path=f'/api/announcements/{aid}'
    assert member.get(path+'/qr').status_code==404
    response=admin.get(path+'/qr')
    assert response.status_code==200
    assert response.headers['content-type']=='image/png'
    assert 'no-store' in response.headers['cache-control']
    payload.update(status='published',revision=1,qr_image=None)
    assert owner.put(path,json=payload).status_code==200
    assert member.get(path+'/qr').status_code==200
    assert member.get('/api/announcements').json()['items'][0]['has_qr']==1
    assert member.delete(path+'?revision=2').status_code==403
    assert admin.delete(path+'?revision=1').status_code==409
    payload.update(status='draft',revision=2)
    assert admin.put(path,json=payload).status_code==200
    assert member.get(path+'/qr').status_code==404
    payload.update(revision=3,qr_image='')
    assert admin.put(path,json=payload).status_code==200
    assert admin.get(path+'/qr').status_code==404
    assert admin.delete(path+'?revision=4').status_code==200
    assert admin.get(path+'/qr').status_code==404
    assert admin.get('/api/announcements').json()['items']==[]
    member.cookies.clear()
    assert member.get(path+'/qr').status_code==401
    for invalid in ['data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,bm90IGFuIGltYWdl', 'data:image/png;base64,@@@']:
        assert admin.post('/api/announcements',json={**payload,'qr_image':invalid}).status_code==422
    output=BytesIO();Image.new('RGB',(2049,1)).save(output,format='PNG')
    oversized='data:image/png;base64,'+base64.b64encode(output.getvalue()).decode()
    assert admin.post('/api/announcements',json={**payload,'qr_image':oversized}).status_code==422
