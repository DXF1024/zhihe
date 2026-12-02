async function consentContact(needId, claimId, consent) {
  try {
    await api('/needs/' + encodeURIComponent(needId) + '/claims/' + encodeURIComponent(claimId) + '/contact', {method:'POST', body:{consent}});
    toast(consent ? '已确认，双方同意后等待管理员审核' : '已撤回同意');
    await openNeed(needId);
  } catch(e) { toast(e.message, 'bad'); }
}
async function loadAnnouncements() {
  const generation = accountGeneration;
  try {
    const result = await api('/announcements');
    if (generation !== accountGeneration) return;
    state.announcements = result.items;
    state.announcementError = '';
  } catch(e) {
    if (generation === accountGeneration) {state.announcements = [];state.announcementError = e.message;}
  }
}
async function refreshAnnouncements() {await loadAnnouncements();if(state.view==='home') renderPage();}
function salonAnnouncements() {
  const items = state.announcements || [];
  return `<section class="salon-board" aria-label="沙龙安排公告">
    <header class="salon-heading"><div><div class="salon-eyebrow">COMMUNITY SALON</div><h2>沙龙安排<span>在交流中，遇见新的可能</span></h2></div>
      <div class="salon-actions"><button class="btn btn-ghost btn-sm" onclick="refreshAnnouncements()">刷新</button>${isAdmin()?`<button class="btn btn-primary btn-sm" onclick="editAnnouncement()">${icon('plus')}发布公告</button>`:''}</div>
    </header>
    ${state.announcementError?`<div class="salon-empty">公告加载失败：${esc(state.announcementError)}</div>`:
    items.length?`<div class="salon-list">${items.map(a=>`<article class="salon-event">
      <div class="salon-event-main">
        <div class="salon-kicker"><span class="salon-status ${a.status==='draft'?'is-draft':''}">${a.status==='draft'?'草稿 · 仅管理员可见':'社区沙龙'}</span><span>相聚 · 分享 · 连接</span></div>
        <h3>${esc(a.title)}</h3>
        ${(a.schedule||a.location)?`<div class="salon-facts">${a.schedule?`<div><span class="salon-fact-label">${icon('clock')}活动时间</span><strong>${esc(a.schedule)}</strong></div>`:''}${a.location?`<div><span class="salon-fact-label">${icon('home')}活动地点</span><strong>${esc(a.location)}</strong></div>`:''}</div>`:''}
        <div class="salon-body-label">活动安排</div><div class="salon-body">${esc(a.body)}</div>
      </div>
      ${a.has_qr?`<aside class="salon-contact"><span class="salon-contact-label">报名与咨询</span><button class="salon-qr-button" type="button" aria-label="放大客服微信二维码" onclick="openSalonQr(${a.id},${a.revision})"><img src="/api/announcements/${a.id}/qr?v=${a.revision}" alt="客服微信二维码" loading="lazy"></button><strong>添加客服微信</strong><p>扫码了解活动详情<br>点击二维码可放大</p></aside>`:''}
      <footer class="salon-footer"><span>更新于 ${esc(a.updated_at)}</span>${isAdmin()?`<div class="salon-actions"><button class="btn btn-ghost btn-sm" onclick="editAnnouncement(${a.id})">编辑公告</button><button class="salon-delete" onclick="deleteAnnouncement(${a.id},${a.revision},this)">删除</button></div>`:''}</footer>
    </article>`).join('')}</div>`:'<div class="salon-empty"><span>下一次相聚，正在酝酿</span><p>新的沙龙安排将在这里发布，敬请期待。</p></div>'}
  </section>`;
}
function editAnnouncement(id) {
  if(!isAdmin()) return;
  const a = id ? (state.announcements||[]).find(x=>x.id===id) : {title:'',schedule:'',location:'',body:'',revision:0};
  if(!a) return;
  $('#overlays').innerHTML = `<div class="overlay"><div class="sheet-modal salon-editor" role="dialog" aria-label="编辑沙龙公告">
    <div class="sheet-hd"><div><h2>${id?'编辑沙龙公告':'新增沙龙公告'}</h2><p>发布后所有社区成员可见；草稿仅管理员可见。</p></div><button class="btn btn-ghost" onclick="closeOverlay()">关闭</button></div>
    <form class="sheet-bd" id="salon-form">
      <div class="field"><label for="salon-title">公告标题</label><input class="inp" id="salon-title" name="title" required maxlength="120" value="${esc(a.title)}"></div>
      <div class="field"><label for="salon-schedule">活动时间（选填）</label><input class="inp" id="salon-schedule" name="schedule" maxlength="200" placeholder="例如：11月8日 周日 14:00—17:00" value="${esc(a.schedule)}"></div>
      <div class="field"><label for="salon-location">活动地点（选填）</label><input class="inp" id="salon-location" name="location" maxlength="300" value="${esc(a.location)}"></div>
      <div class="field"><label for="salon-body">活动安排 / 参与说明</label><textarea class="inp" id="salon-body" name="body" required maxlength="10000" rows="8">${esc(a.body)}</textarea></div>
      <div class="field"><label for="salon-qr">客服微信二维码（选填）</label><input class="inp" id="salon-qr" type="file" accept="image/png,image/jpeg"><p class="sub">PNG / JPEG，不超过 1 MB，宽高不超过 2048 像素。发布后成员可扫码了解活动详情。</p><img id="salon-qr-preview" alt="二维码预览" ${a.has_qr?`src="/api/announcements/${a.id}/qr?v=${a.revision}"`:'hidden'} style="width:160px;height:160px;object-fit:contain;background:white;margin:10px 0"><button type="button" class="btn btn-ghost btn-sm" id="salon-qr-remove">移除二维码</button></div>
      <p id="salon-error" role="alert" class="sub"></p>
      <div class="row"><button type="submit" class="btn btn-primary" value="published">${a.status==='published'?'保存并更新公告':'发布到社区总览'}</button>
      <button type="submit" class="btn btn-ghost" value="draft">${a.status==='published'?'撤回为草稿':'保存草稿'}</button></div>
    </form></div></div>`;
  const form = $('#salon-form');
  let qrImage = null, qrReading = false, qrSequence = 0;
  const preview = form.querySelector('#salon-qr-preview');
  form.querySelector('#salon-qr').onchange = async event => {
    const sequence = ++qrSequence;
    const file = event.target.files[0];
    if(!file) {qrReading=false;return;}
    qrReading = true;
    try {
      if(!['image/png','image/jpeg'].includes(file.type)||file.size>1000000) throw Error('请选择不超过 1 MB 的 PNG/JPEG 图片');
      const data = await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('读取图片失败'));reader.readAsDataURL(file);});
      const img = new Image();img.src=data;await img.decode();
      if(img.width>2048||img.height>2048) throw Error('图片宽高不能超过 2048 像素');
      if(sequence!==qrSequence)return;
      qrImage=data;preview.src=data;preview.hidden=false;form.querySelector('#salon-error').textContent='';
    } catch(e) {if(sequence===qrSequence){event.target.value='';form.querySelector('#salon-error').textContent=e.message;}}
    finally {if(sequence===qrSequence)qrReading=false;}
  };
  form.querySelector('#salon-qr-remove').onclick=()=>{++qrSequence;qrReading=false;qrImage='';preview.removeAttribute('src');preview.hidden=true;form.querySelector('#salon-qr').value='';};
  form.onsubmit = async event => {
    event.preventDefault();
    if(form.dataset.busy) return;
    if(qrReading){form.querySelector('#salon-error').textContent='图片正在读取，请稍候';return;}
    const payload = Object.fromEntries(new FormData(form));
    payload.status = event.submitter?.value || 'draft';payload.revision=a.revision;payload.qr_image=qrImage;
    if(!payload.title.trim()||!payload.body.trim()) {form.querySelector('#salon-error').textContent='请填写标题和活动安排';return;}
    if(payload.status==='draft'&&a.status==='published'&&!confirm('撤回后成员将无法查看这条公告，确定撤回？')) return;
    form.dataset.busy='1';form.querySelectorAll('button').forEach(b=>b.disabled=true);
    try {
      await api('/announcements'+(id?'/'+id:''), {method:id?'PUT':'POST',body:payload});
      if(form.isConnected) closeOverlay();
      await refreshAnnouncements();toast(payload.status==='published'?'公告已发布':'已保存为草稿');
    } catch(e) {if(form.isConnected) form.querySelector('#salon-error').textContent=e.message;}
    finally {delete form.dataset.busy;form.querySelectorAll('button').forEach(b=>b.disabled=false);}
  };
}

async function deleteAnnouncement(id, revision, button) {
  if(!isAdmin()||!confirm('确定永久删除这条公告和附带的二维码？删除后无法恢复。')) return;
  button.disabled=true;
  try {
    await api(`/announcements/${id}?revision=${revision}`,{method:'DELETE'});
    await refreshAnnouncements();toast('公告已删除');
  } catch(e) {toast(e.message,'bad');}
  finally {button.disabled=false;}
}

function openSalonQr(id, revision) {
  if(!Number.isInteger(id)||!Number.isInteger(revision)) return;
  const opener=document.activeElement;
  const dialog=document.createElement('dialog');
  dialog.className='salon-qr-dialog';
  dialog.setAttribute('aria-label','客服微信二维码');
  dialog.innerHTML=`<div class="salon-qr-dialog-head"><h2>添加客服微信</h2><button type="button" class="btn btn-ghost btn-sm" autofocus>关闭</button></div><img src="/api/announcements/${id}/qr?v=${revision}" alt="放大的客服微信二维码"><p>扫码了解活动详情</p>`;
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.onclick=event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}};
  dialog.addEventListener('close',()=>{dialog.remove();if(opener?.isConnected)opener.focus();},{once:true});
  $('#overlays').append(dialog);
  dialog.showModal();
}
