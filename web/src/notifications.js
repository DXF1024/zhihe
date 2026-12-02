/* ---------------- 通知中心 ---------------- */
const NOTIF_ICON = {
  claim_accepted: 'check', claim_new: 'user', claim_selected: 'check',
  case_saved: 'file', contact_unreachable: 'bell',
};

let selectedNotifs=new Set();
let notifOffset=0,notifHasMore=false;
async function notifPage(delta){notifOffset=Math.max(0,notifOffset+delta);await loadNotifications();if(state.notifications.open)await readAllNotifs({items:state.notifications.items});}

let deletingNotifs=false;
function selectNotif(id,checked){if(checked)selectedNotifs.add(id);else selectedNotifs.delete(id);renderTopbar();}
function selectAllNotifs(checked){selectedNotifs=new Set(checked?state.notifications.items.map(n=>n.id):[]);renderTopbar();}
async function deleteNotifs(ids){
  if(deletingNotifs)return;
  ids=ids||state.notifications.items.filter(n=>selectedNotifs.has(n.id)).map(n=>n.id);
  if(!ids.length){toast('请先勾选通知');return;}
  if(!confirm(`删除这 ${ids.length} 条通知？仅清理自己的通知，不影响申请和审核结果。`))return;
  deletingNotifs=true;++notificationRevision;
  try{await api('/notifications/delete',{method:'POST',body:{ids}});ids.forEach(id=>selectedNotifs.delete(id));++notificationRevision;await loadNotifications();renderTopbar();}
  catch(e){toast(e.message,'bad')}finally{deletingNotifs=false;}
}
function notifPanelHtml() {
  const st = state.notifications;
  const items = st.items || [];
  const rows = items.length ? items.map(n => `
    <div class="notif-row"><input type="checkbox" aria-label="选择通知" ${selectedNotifs.has(n.id)?'checked':''} onchange="selectNotif(${n.id},this.checked)"><button class="notif-item ${n.read_at ? '' : 'unread'}" onclick="openNotif(${n.id})">
      <span class="notif-ic">${icon(NOTIF_ICON[n.type] || 'bell')}</span>
      <span class="notif-txt"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}
        <i>${fmtStamp(n.created_at)}</i></span>
    </button><button class="link-btn" onclick="deleteNotifs([${n.id}])">删除</button></div>`).join('') : `<div class="pal-empty">暂无通知</div>`;
  return `<div class="notif-panel">
    <div class="notif-hd"><b>通知</b>
      ${st.unread ? `<button class="link-btn" onclick="readAllNotifs()">全部已读</button>` : ''}
    </div>
    ${items.length?`<div class="notif-tools"><label><input type="checkbox" ${items.every(n=>selectedNotifs.has(n.id))?'checked':''} onchange="selectAllNotifs(this.checked)">全选当前列表（${items.length}）</label><button class="link-btn" onclick="deleteNotifs()">删除所选</button></div>`:''}
    <div class="notif-list">${rows}</div><div class="notif-tools">${notifOffset?'<button class="link-btn" onclick="notifPage(-30)">上一页</button>':''}${notifHasMore?'<button class="link-btn" onclick="notifPage(30)">下一页</button>':''}</div>
  </div>`;
}

// Ignore older polling responses after an acknowledgement or a newer request.
let notificationRevision = 0;
async function loadNotifications() {
  const revision=++notificationRevision;
  const account=state.auth.user;
  try {
    const d = await api('/notifications?offset='+notifOffset);
    if(revision!==notificationRevision || account!==state.auth.user)return null;
    const changed = (d.unread || 0) !== state.notifications.unread;
    notifHasMore=!!d.has_more;
    state.notifications.items = d.items || [];
    state.notifications.unread = d.unread || 0;
    if (changed || state.notifications.open) renderTopbar();
    return d;
  } catch { return null; }
}

async function toggleNotifs(e) {
  if (e) e.stopPropagation();
  state.notifications.open = !state.notifications.open;
  renderTopbar();
  if (state.notifications.open) {
    const snapshot=await loadNotifications();
    if(snapshot && state.notifications.open && snapshot.unread)await readAllNotifs(snapshot);
  }
}

async function readAllNotifs(snapshot) {
  const account=state.auth.user;
  const items=snapshot?.items || state.notifications.items;
  const through_id=Math.max(0,...items.map(n=>n.id));
  ++notificationRevision;
  try {
    await api('/notifications/read-all', { method: 'POST', body: {items:items.map(n=>({id:n.id,revision:n.revision||1}))} });
    if(account!==state.auth.user)return;
    ++notificationRevision;
    await loadNotifications();
  } catch(e) { toast('已读状态保存失败，请重试：'+e.message, 'bad'); }
}

async function openNotif(id) {
  const n = (state.notifications.items || []).find(x => x.id === id);
  if (!n) return;
  const account=state.auth.user;
  ++notificationRevision;
  try {
    if (!n.read_at) await api('/notifications/' + id + '/read?revision='+(n.revision||1), { method: 'PATCH', body: {} });
  } catch(e) { toast('已读状态保存失败，请重试：'+e.message, 'bad'); return; }
  if(account!==state.auth.user)return;
  state.notifications.open = false;
  if (!n.read_at) {
    n.read_at = '1';
    state.notifications.unread = Math.max(0, state.notifications.unread - 1);
  }
  ++notificationRevision;
  renderTopbar();
  const [kind, target] = String(n.link || '').split(':');
  if (kind === 'admin' && isSuperadmin() && ['profiles','claims'].includes(target)) location.href = './admin#security/' + target;
  else if (n.link === 'profile') go('profile');
  else if (kind === 'need' && target) openNeed(target);
  else if (kind === 'member' && target) openMember(target);
}

// 点空白处收起通知面板
document.addEventListener('click', e => {
  if (!state.notifications.open) return;
  if (e.target.closest && e.target.closest('.notif-wrap')) return;
  state.notifications.open = false;
  renderTopbar();
});

