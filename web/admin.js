/* ============================================================
   管理台：用户账号的列表、搜索、新增、编辑、禁用
   ============================================================ */

// 子路径部署时（https://域名/zhihe/admin）请求与跳转都要带上前缀
const BASE = (() => {
  const dir = location.pathname.slice(0, location.pathname.lastIndexOf('/'));
  return dir === '/' ? '' : dir;
})();

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ICON = {
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 5.6a3 3 0 0 1 0 5.6M17 20a6 6 0 0 0-2-4.6"/>',
  search: '<circle cx="11" cy="11" r="6.4"/><path d="m15.8 15.8 4.7 4.7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="m15 6-6 6 6 6"/><path d="M9 12h10"/>',
  logout: '<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15"/><path d="m10 8-4 4 4 4"/><path d="M6 12h9"/>',
  shield: '<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/><path d="m9 12 2 2 4-4"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
};
const icon = (n, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n] || ''}</svg>`;

const BRAND_MARK = `<svg class="brand-logo" viewBox="0 0 40 40" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><rect x="7.5" y="11.5" width="17" height="17" rx="4" transform="rotate(45 16 20)"/><rect x="15.5" y="11.5" width="17" height="17" rx="4" transform="rotate(45 24 20)"/></g><circle cx="20" cy="20" r="2.1" fill="currentColor"/></svg>`;

const S = {
  user: null, me: null,
  q: '', status: '', role: '', page: 1, size: 20,
  data: { items: [], total: 0, pages: 1 },
  stats: {},
  unbound: [],
  loading: false,
};

/* ---------------- API ---------------- */
async function api(path, opts = {}) {
  const res = await fetch(BASE + '/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });

  if (res.status === 401) { location.href = BASE + '/'; throw new Error('未登录'); }
  if (res.status === 403) { location.href = BASE + '/'; throw new Error('没有管理员权限'); }

  if (!res.ok) {
    let msg = `请求失败（${res.status}）`;
    try {
      const d = await res.json();
      msg = typeof d.detail === 'string' ? d.detail : msg;
    } catch {}
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

function toast(msg, kind = '') {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.classList.add('out'), 2600);
  setTimeout(() => el.remove(), 3100);
}

function fmt(s) {
  if (!s) return '—';
  return String(s).slice(0, 16).replace(/-/g, '.');
}

function avatarColor(seed) {
  const palette = ['#2E6B56', '#B4611F', '#38536E', '#7A5C8E', '#A6402F', '#3F6B4A'];
  let n = 0;
  for (const ch of String(seed || '')) n += ch.charCodeAt(0);
  return palette[n % palette.length];
}

/* ---------------- 数据 ---------------- */
async function loadStats() {
  S.stats = await api('/admin/stats');
}

async function loadUnbound() {
  S.unbound = await api('/admin/unbound-members');
}

async function loadUsers() {
  const p = new URLSearchParams({ q: S.q, status: S.status, role: S.role, page: S.page, size: S.size });
  S.data = await api('/admin/users?' + p.toString());
}

async function refreshAll() {
  await Promise.all([loadStats(), loadUsers()]);
  render();
}

/* ---------------- 渲染 ---------------- */
const isSuperadmin = () => S.user?.role==='superadmin';
const canManageSuperadmins = () => S.canManageSuperadmins === true;
let securityPanel = null;
let adminView = "users";
function render() {
  securityPanel?.destroy();
  const u = S.user || {};
  const m = S.me || {};

  $('#adm').innerHTML = `
    <aside class="adm-side">
      <div class="adm-brand">
        <div class="mk">${BRAND_MARK}</div>
        <div><div class="t">知合 · 管理台</div><div class="s">ZHIHE · ADMIN</div></div>
      </div>
      <nav class="adm-nav">
        <div class="lb">成员与账号</div>
        <button id="users-nav" class="on" onclick="showAdminUsers()">${icon('users')}用户管理</button>
        ${isSuperadmin()?`<button id="security-nav" class="adm-security-toggle" aria-expanded="false" aria-controls="tabs" onclick="toggleAdminSecurity()">${icon('shield')}权限与安全<span class="chevron">›</span></button>
        <div id="tabs" class="sec-nav" hidden></div>`:''}
        <details id="admin-notifications"><summary>站内通知 <span id="admin-unread"></span></summary><div id="admin-notification-list" aria-live="polite"></div><button type="button" onclick="readAdminNotifications()">全部标为已读</button></details>
        <div class="lb">当前登录</div>
        <button onclick="location.href='${BASE}/'" style="cursor:pointer">${icon('back')}返回社区</button>
        <button onclick="doLogout()">${icon('logout')}退出登录</button>
      </nav>
      <div class="adm-side-foot">
        <div style="display:flex;align-items:center;gap:8px;padding:4px 10px 6px">
          <span style="width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:650;background:${avatarColor(m.name || u.username)}1f;color:${avatarColor(m.name || u.username)}">
            ${esc((m.name || u.username || '?').slice(0, 1))}
          </span>
          <div style="min-width:0">
            <div style="font-size:12px;font-weight:600;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.name || u.username || '')}</div>
            <div style="font-size:10px;color:var(--faint)">${u.role==='superadmin'?'超级管理员':'管理员'}</div>
          </div>
        </div>
      </div>
    </aside>

    <main class="adm-main" id="users-view">
      <header class="adm-top">
        <div>
          <h1>用户管理</h1>
          <p>禁用只停登录：对方立刻掉线，但成员档案和知识库都不动，随时能启用。删除只删登录账号，且仅限没有任何需求/对接记录的号。</p>
        </div>
        <div class="right">
          <button class="icon-btn" onclick="toggleAdminTheme()" aria-label="切换主题">◐</button>
          <div class="adm-search">
            ${icon('search')}
            <input id="adm-q" placeholder="搜索账号、姓名、身份…" value="${esc(S.q)}"
                   oninput="onSearch(this.value)">
          </div>
          <button class="btn btn-primary btn-sm" onclick="openCreate()">${icon('plus')}新增用户</button>
        </div>
      </header>

      <div class="adm-body">
        ${statsHtml()}
        <div class="adm-bar">
          ${seg('status', [['', '全部状态'], ['active', '已启用'], ['disabled', '已禁用']], S.status)}
          ${seg('role', [['', '全部角色'], ['superadmin', '超级管理员'], ['admin', '管理员'], ['member', '成员']], S.role)}
          <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="refreshAll()">${icon('refresh')}刷新</button>
        </div>
        <div id="adm-table-root">${tableHtml()}</div>
      </div>
    </main><main class="sec-main" id="security-view" hidden></main>`;
  securityPanel=null;
  if(isSuperadmin()){
  $('#security-view').append($('#security-template').content.cloneNode(true));
  securityPanel = window.mountSecurityPanel(tab => {
    $('#users-view').hidden=true;$('#security-view').hidden=false;
    $('#users-nav').classList.remove('on');$('#security-nav').classList.add('on');
    $('#tabs').hidden=false;$('#security-nav').setAttribute('aria-expanded','true');
    adminView='security';history.replaceState(null,'','#security/'+tab);
  });
  }
  applyAdminRoute();
  loadAdminNotifications();
  $('#admin-notifications').addEventListener('toggle',async()=>{if($('#admin-notifications').open){await loadAdminNotifications();await readAdminNotifications();}});
}
let notificationsLoading=false;
let adminNoticeOffset=0,adminNoticeItems=[];
async function adminNoticePage(delta){adminNoticeOffset=Math.max(0,adminNoticeOffset+delta);await loadAdminNotifications();await readAdminNotifications();}
let adminNoticeIds=[],adminNoticeSelected=new Set(),adminNoticeDeleting=false;
async function deleteAdminNotices(ids){
  if(adminNoticeDeleting)return;
  ids=ids||adminNoticeIds.filter(id=>adminNoticeSelected.has(id));
  if(!ids.length){toast('请先勾选通知');return;}
  if(!confirm(`删除这 ${ids.length} 条通知？仅清理自己的通知，不影响申请和审核结果。`))return;
  adminNoticeDeleting=true;
  try{await api('/notifications/delete',{method:'POST',body:{ids}});ids.forEach(id=>adminNoticeSelected.delete(id));await loadAdminNotifications();}catch(e){toast(e.message,'bad')}finally{adminNoticeDeleting=false;}
}
async function loadAdminNotifications(){
  if(notificationsLoading || !S.user || !$('#admin-notification-list'))return;
  notificationsLoading=true;
  try{
    const data=await api('/notifications?offset='+adminNoticeOffset);adminNoticeItems=data.items;
    $('#admin-unread').textContent=data.unread?`（${data.unread} 未读）`:'';
    const host=$('#admin-notification-list');host.replaceChildren();
    adminNoticeIds=data.items.map(n=>n.id);
    if(!data.items.length)host.textContent='暂无通知';
    else {
      const bar=document.createElement('div');bar.className='notif-tools';
      const label=document.createElement('label');const all=document.createElement('input');all.type='checkbox';all.checked=adminNoticeIds.every(id=>adminNoticeSelected.has(id));
      all.onchange=()=>{adminNoticeSelected=new Set(all.checked?adminNoticeIds:[]);host.querySelectorAll('[data-notice-select]').forEach(c=>c.checked=all.checked)};
      label.append(all,document.createTextNode('全选当前列表（'+data.items.length+'）'));
      const del=document.createElement('button');del.textContent='删除所选';del.onclick=()=>deleteAdminNotices();bar.append(label,del);host.append(bar);
    }
    for(const n of data.items){
      const b=document.createElement('button');b.type='button';b.className='admin-notification';
      b.innerHTML=`<strong>${n.read_at?'':'● '}${esc(n.title)}</strong><small>${esc(n.body)}</small><small>${esc(fmt(n.created_at))}</small>`;
      b.onclick=async()=>{try{await api('/notifications/'+n.id+'/read?revision='+(n.revision||1),{method:'PATCH'});const [kind,target]=String(n.link||'').split(':');if(kind==='admin'&&isSuperadmin()&&['profiles','claims'].includes(target)){securityPanel.open(target);}else if(['need','member'].includes(kind)&&target){location.href=BASE+'/?'+kind+'='+encodeURIComponent(target);}await loadAdminNotifications();}catch(e){toast(e.message,'bad')}};
      const row=document.createElement('div');row.className='admin-notice-row';
      const check=document.createElement('input');check.type='checkbox';check.dataset.noticeSelect='';check.setAttribute('aria-label','选择通知');check.checked=adminNoticeSelected.has(n.id);
      check.onchange=()=>{if(check.checked)adminNoticeSelected.add(n.id);else adminNoticeSelected.delete(n.id);host.querySelector('.notif-tools input').checked=adminNoticeIds.every(id=>adminNoticeSelected.has(id));};
      const del=document.createElement('button');del.textContent='删除';del.onclick=()=>deleteAdminNotices([n.id]);
      row.append(check,b,del);host.append(row);
    }
    const pages=document.createElement('div');
    for(const [label,delta,visible] of [['上一页',-30,adminNoticeOffset>0],['下一页',30,data.has_more]])if(visible){const b=document.createElement('button');b.textContent=label;b.onclick=()=>adminNoticePage(delta);pages.append(b);}host.append(pages);
  }catch(e){$('#admin-unread').textContent='（加载失败）';}finally{notificationsLoading=false;}
}
async function readAdminNotifications(){try{await api('/notifications/read-all',{method:'POST',body:{items:adminNoticeItems.map(n=>({id:n.id,revision:n.revision||1}))}});await loadAdminNotifications();}catch(e){toast(e.message,'bad')}}
setInterval(()=>{if(!document.hidden)loadAdminNotifications()},15000);
window.addEventListener('focus',loadAdminNotifications);
function showAdminUsers() {
  adminView='users';$('#users-view').hidden=false;$('#security-view').hidden=true;
  $('#users-nav').classList.add('on');$('#security-nav')?.classList.remove('on');
  history.replaceState(null,'','#users');
}
function toggleAdminSecurity() {
  if(!isSuperadmin())return;
  const expanded=$('#security-nav').getAttribute('aria-expanded')==='true';
  if(expanded && adminView==='security') {$('#tabs').hidden=true;$('#security-nav').setAttribute('aria-expanded','false');return;}
  $('#tabs').hidden=false;$('#security-nav').setAttribute('aria-expanded','true');
  if(adminView!=='security')securityPanel.open('invitations');
}
function applyAdminRoute(){
  if(isSuperadmin() && location.hash.startsWith('#security'))securityPanel.open(location.hash.split('/')[1]||'invitations');
  else showAdminUsers();
}
function toggleAdminTheme(){
  const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';
  document.documentElement.dataset.theme=theme;localStorage.setItem('tea-theme',theme);
  window.dispatchEvent(new StorageEvent('storage',{key:'tea-theme',newValue:theme}));
}
window.addEventListener('hashchange',()=>{if(S.user)applyAdminRoute()});
window.addEventListener('storage',e=>{if(e.key==='tea-theme'||e.key===null)document.documentElement.dataset.theme=e.newValue==='dark'?'dark':'light'});


function statsHtml() {
  const s = S.stats;
  const items = [
    ['账号总数', s.users ?? '—', '位', '含管理员与普通成员'],
    ['已启用', s.active ?? '—', '位', s.disabled ? `${s.disabled} 位已禁用` : '没人被禁用'],
    ['管理员', s.admins ?? '—', '位', '管理社区业务与成员账号'],
    ['未认领档案', s.unclaimed_members ?? '—', '份', `共 ${s.members ?? '—'} 份成员档案`],
  ];
  return `<div class="adm-stats">${items.map(([k, v, unit, d]) =>
    `<div class="adm-stat"><div class="k">${k}</div>
      <div class="v">${v}<small>${unit}</small></div>
      <div class="d">${d}</div></div>`).join('')}</div>`;
}

function seg(key, options, current) {
  return `<div class="adm-seg">${options.map(([v, label]) =>
    `<button class="${current === v ? 'on' : ''}" onclick="setFilter('${key}','${v}')">${label}</button>`).join('')}</div>`;
}

function tableHtml() {
  const { items, total, page, pages } = S.data;

  if (S.loading) {
    return `<div class="adm-table-wrap"><div class="adm-empty">${icon('refresh')}<div>加载中…</div></div></div>`;
  }

  if (!items.length) {
    const empty = S.q || S.status || S.role
      ? `没有符合条件的用户。<br>换个关键词，或者清掉筛选。`
      : `还没有账号。<br>点右上角「新增用户」建第一个。`;
    return `<div class="adm-table-wrap"><div class="adm-empty">${icon('users')}<div>${empty}</div></div></div>`;
  }

  const rows = items.map(u => {
    const name = u.member?.name || '—';
    const color = u.member?.color || avatarColor(name);
    const isSelf = u.id === S.user.id;
    return `<tr class="${u.status === 'disabled' ? 'is-disabled' : ''}">
      <td>
        <div class="adm-user">
          <span class="av" style="background:${color}1f;color:${color}">${esc((name === '—' ? u.username : name).slice(0, 1))}</span>
          <div style="min-width:0">
            <div class="nm">${esc(name)}${isSelf ? '<span style="font-size:9.5px;color:var(--faint);font-weight:400;margin-left:6px">你</span>' : ''}</div>
            <div class="un">${esc(u.username)}</div>
          </div>
        </div>
      </td>
      <td>${esc(u.member?.role || '—')}</td>
      <td><span class="rl ${u.role==='superadmin'?'admin':u.role}">${u.role==='superadmin'?'超级管理员':u.role==='admin'?'管理员':'成员'}</span></td>
      <td><span class="st ${u.status === 'active' ? 'on' : 'off'}">${u.status === 'active' ? '启用' : '已禁用'}</span></td>
      <td class="adm-mono">${fmt(u.last_login_at)}</td>
      <td class="adm-mono">${fmt(u.created_at)}</td>
      <td>
        <div class="adm-acts">
          ${(u.role==='superadmin'&&(!canManageSuperadmins()||isSelf))||(!isSuperadmin()&&u.role!=='member'&&!isSelf)?'<span>受保护账号</span>':`<button onclick="openEdit('${u.id}')">编辑</button>
          <button onclick="issueResetToken('${u.id}')">重置密码</button>
          ${u.status === 'active'
            ? `<button class="danger" onclick="toggleStatus('${u.id}','disabled')" ${isSelf ? 'disabled style="opacity:.4;pointer-events:none"' : ''}>禁用</button>`
            : `<button class="ok-btn" onclick="toggleStatus('${u.id}','active')">启用</button>`}
          ${u.can_delete
            ? `<button class="danger" onclick="deleteUser('${u.id}')" ${isSelf ? 'disabled style="opacity:.4;pointer-events:none"' : ''}>删除</button>`
            : `<button style="opacity:.4;cursor:not-allowed" title="有 ${u.need_count} 条需求、${u.claim_count} 条对接记录，只能禁用"
                 onclick="deleteBlocked(${u.need_count}, ${u.claim_count})">删除</button>`}` }
        </div>
      </td>
    </tr>`;
  }).join('');

  return `<div class="adm-table-wrap">
    <table class="adm-table">
      <thead><tr>
        <th>账号 / 姓名</th><th>身份</th><th>角色</th><th>状态</th><th>最后登录</th><th>创建时间</th><th style="text-align:right">操作</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="adm-pager">
      <span class="info">共 ${total} 个账号 · 第 ${page} / ${pages} 页</span>
      <div class="right">
        <button class="btn btn-ghost btn-sm" onclick="setPage(${page - 1})" ${page <= 1 ? 'disabled' : ''}>上一页</button>
        <button class="btn btn-ghost btn-sm" onclick="setPage(${page + 1})" ${page >= pages ? 'disabled' : ''}>下一页</button>
      </div>
    </div>
  </div>`;
}

/* ---------------- 筛选与分页 ---------------- */
let searchTimer;
function onSearch(v) {
  S.q = v.trim();
  S.page = 1;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    await loadUsers();
    $('#adm-table-root').innerHTML = tableHtml();
  }, 280);
}

async function setFilter(key, v) {
  S[key] = v;
  S.page = 1;
  await loadUsers();
  render();
}

async function setPage(p) {
  if (p < 1 || p > S.data.pages) return;
  S.page = p;
  await loadUsers();
  $('#adm-table-root').innerHTML = tableHtml();
}

/* ---------------- 新增 / 编辑 ---------------- */
function closeOverlay() { $('#overlays').innerHTML = ''; }

/* ---------------- 一次性重置令牌 ---------------- */
let resetTokenCache = '';

async function issueResetToken(uid) {
  const u = (S.data.items || []).find(x => x.id === uid);
  const who = u ? (u.member?.name || u.username) : '该账号';
  if (!confirm(`给「${who}」生成一次性重置令牌？\n生成后旧令牌立即失效，新令牌只能用一次。`)) return;

  try {
    const r = await api(`/admin/users/${uid}/reset-token`, { method: 'POST' });
    resetTokenCache = r.token;
    $('#overlays').innerHTML = modalHtml('重置密码令牌', '线下发给本人，别丢在群里。', `
      <div class="adm-form">
        <div class="field"><label>账号</label><div class="adm-mono">${esc(r.username)}</div></div>
        <div class="field"><label>令牌（只显示这一次）</label>
          <textarea class="inp adm-mono" id="rt-token" rows="3" readonly>${esc(r.token)}</textarea></div>
        <div class="field"><label>有效期至</label><div class="adm-mono">${esc(r.expires_at)}</div></div>
        <div class="adm-hint">${esc(r.hint)}</div>
      </div>`, { handler: 'copyResetToken()', text: '复制令牌' });
  } catch (e) {
    toast(e.message || '生成失败', 'bad');
  }
}

async function copyResetToken() {
  try {
    await navigator.clipboard.writeText(resetTokenCache);
    toast('令牌已复制');
  } catch {
    const el = $('#rt-token');
    if (el) { el.select(); document.execCommand('copy'); toast('令牌已复制'); }
  }
}

function modalHtml(title, sub, bodyHtml, okLabel) {
  return `<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal adm-modal" role="dialog">
      <div class="sheet-hd">
        <div><h2>${title}</h2><p class="drawer-sub">${sub}</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon('x')}</button>
      </div>
      <div class="sheet-bd">${bodyHtml}</div>
      <div class="sheet-ft">
        <button class="btn btn-ghost" onclick="closeOverlay()">取消</button>
        <button class="btn btn-primary" onclick="${okLabel.handler}">${okLabel.text}</button>
      </div>
    </div>
  </div>`;
}

async function openCreate() {
  try { await loadUnbound(); } catch (e) { toast(e.message, 'bad'); return; }

  const opts = S.unbound.map(m =>
    `<option value="${esc(m.id)}">${esc(m.name)}${m.role ? ' · ' + esc(m.role) : ''}</option>`).join('');

  const body = `<div class="adm-form">
    <div class="adm-row">
      <div class="field"><label>账号</label>
        <input class="inp" id="cu-user" placeholder="字母数字，3 位以上" maxlength="40"></div>
      <div class="field"><label>初始密码</label>
        <input class="inp" id="cu-pass" placeholder="至少 6 位" maxlength="64"></div>
    </div>
    <div class="field"><label>角色</label>
      <select class="inp" id="cu-role">
        <option value="member">普通成员 —— 只能看社区、改自己的档案</option>
        ${isSuperadmin()?'<option value="admin">管理员 —— 业务管理，不含权限与安全</option>':''}
        ${canManageSuperadmins()?'<option value="superadmin">超级管理员 —— 全部权限（最多 10 位）</option>':''}
      </select>
    </div>
    <div class="field"><label>绑定档案</label>
      <select class="inp" id="cu-member" onchange="onBindChange(this.value)">
        <option value="">— 新建一份档案 —</option>
        ${opts ? `<optgroup label="已有但还没开通账号的档案">${opts}</optgroup>` : ''}
      </select>
      <div class="adm-hint">绑定已有档案，账号就能继承里面的人物关系与参会记录。</div>
    </div>
    <div class="field" id="cu-name-field"><label>新档案姓名</label>
      <input class="inp" id="cu-name" placeholder="真名，社区里用这个称呼" maxlength="20"></div>
    <div class="adm-err" id="cu-err"></div>
  </div>`;

  $('#overlays').innerHTML = modalHtml('新增用户', '管理员建的账号可以立即登录，不需要对方注册。',
    body, { handler: 'submitCreate()', text: '创建账号' });
  setTimeout(() => $('#cu-user')?.focus(), 80);
}

function onBindChange(v) {
  const f = $('#cu-name-field');
  if (f) f.style.display = v ? 'none' : 'flex';
}

async function submitCreate() {
  const err = $('#cu-err');
  const body = {
    username: $('#cu-user').value.trim(),
    password: $('#cu-pass').value,
    role: $('#cu-role').value,
    member_id: $('#cu-member').value,
    name: $('#cu-name').value.trim(),
  };
  if (!body.username) { err.textContent = '请填账号'; err.classList.add('show'); return; }
  if (!body.password) { err.textContent = '请填初始密码'; err.classList.add('show'); return; }
  if (!body.member_id && !body.name) { err.textContent = '要么绑定已有档案，要么填一个新档案的姓名'; err.classList.add('show'); return; }

  const btn = $('#overlays .btn-primary');
  if (btn) btn.disabled = true;
  try {
    const u = await api('/admin/users', { method: 'POST', body });
    closeOverlay();
    toast(`已创建 ${u.username}`);
    await refreshAll();
  } catch (e) {
    err.textContent = e.message;
    err.classList.add('show');
    if (btn) btn.disabled = false;
  }
}

async function openEdit(uid) {
  let u;
  try {
    const d = await api(`/admin/users?q=&size=100`);
    u = d.items.find(x => x.id === uid);
    if (!u) throw new Error('找不到这个用户');
    await loadUnbound();
  } catch (e) { toast(e.message, 'bad'); return; }

  const cur = u.member_id
    ? `<option value="${esc(u.member_id)}" selected>${esc(u.member?.name || u.member_id)}（当前绑定）</option>` : '';
  const opts = S.unbound.map(m =>
    `<option value="${esc(m.id)}">${esc(m.name)}${m.role ? ' · ' + esc(m.role) : ''}</option>`).join('');
  const isSelf = uid === S.user.id;

  const body = `<div class="adm-form">
    <div class="adm-row">
      <div class="field"><label>账号</label>
        <input class="inp" id="eu-user" value="${esc(u.username)}" maxlength="40"></div>
      <div class="field"><label>重置密码 <span class="opt">留空不改</span></label>
        <input class="inp" id="eu-pass" placeholder="新密码" maxlength="64"></div>
    </div>
    <div class="adm-row">
      <div class="field"><label>角色</label>
        <select class="inp" id="eu-role" ${isSelf ? 'disabled' : ''}>
          <option value="member" ${u.role === 'member' ? 'selected' : ''}>普通成员</option>
          <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>管理员</option>
          ${canManageSuperadmins()?`<option value="superadmin" ${u.role === 'superadmin' ? 'selected' : ''}>超级管理员</option>`:''}
        </select></div>
      <div class="field"><label>状态</label>
        <select class="inp" id="eu-status" ${isSelf ? 'disabled' : ''}>
          <option value="active" ${u.status === 'active' ? 'selected' : ''}>启用</option>
          <option value="disabled" ${u.status === 'disabled' ? 'selected' : ''}>禁用</option>
        </select></div>
    </div>
    <div class="field"><label>绑定档案</label>
      <select class="inp" id="eu-member">
        <option value="">— 不绑定 —</option>
        ${cur}
        ${opts ? `<optgroup label="其他未认领档案">${opts}</optgroup>` : ''}
      </select>
    </div>
    ${isSelf ? '<div class="adm-hint">这是你自己的账号，角色和状态不能在这里改，避免误操作把自己锁在外面。</div>' : ''}
    <div class="adm-err" id="eu-err"></div>
  </div>`;

  $('#overlays').innerHTML = modalHtml(`编辑 ${esc(u.username)}`,
    `创建于 ${fmt(u.created_at)}${u.last_login_at ? ' · 上次登录 ' + fmt(u.last_login_at) : ' · 从未登录'}`,
    body, { handler: `submitEdit('${uid}')`, text: '保存' });
}

async function submitEdit(uid) {
  const err = $('#eu-err');
  const body = {};
  const username = $('#eu-user').value.trim();
  const pass = $('#eu-pass').value;
  const roleEl = $('#eu-role');
  const statusEl = $('#eu-status');

  body.username = username;
  if (pass) body.password = pass;
  if (!roleEl.disabled) body.role = roleEl.value;
  if (!statusEl.disabled) body.status = statusEl.value;
  body.member_id = $('#eu-member').value;

  const btn = $('#overlays .btn-primary');
  if (btn) btn.disabled = true;
  try {
    await api(`/admin/users/${uid}`, { method: 'PATCH', body });
    closeOverlay();
    toast('已保存');
    await refreshAll();
  } catch (e) {
    err.textContent = e.message;
    err.classList.add('show');
    if (btn) btn.disabled = false;
  }
}

function userLabel(uid) {
  const u = (S.data.items || []).find(x => x.id === uid);
  return u ? (u.member?.name || u.username) : '该账号';
}

/* 禁用/启用：先讲清楚影响范围，再动手 */
async function toggleStatus(uid, status) {
  const disabling = status === 'disabled';
  const body = `<div class="adm-form">
    <div class="field"><label>账号</label><div class="adm-mono">${esc(userLabel(uid))}</div></div>
    <div class="field"><label>要做什么</label>
      <div>${disabling ? '禁用：立即踢下线，不能再登录' : '启用：恢复登录能力'}</div></div>
    <div class="field"><label>不会影响</label>
      <div>成员档案、知识库里的页面、历史需求与对接记录，全都保留</div></div>
    <div class="adm-hint">禁用是可逆的：想恢复随时点「启用」。真要删账号，用同一行的「删除」，但那会丢登录记录。</div>
  </div>`;
  $('#overlays').innerHTML = modalHtml(
    disabling ? '禁用这个账号？' : '启用这个账号？',
    `${esc(userLabel(uid))}（${disabling ? '禁用后立刻掉线' : '恢复后可以登录'}）`,
    body,
    { handler: `doToggleStatus('${uid}','${status}')`, text: disabling ? '确认禁用' : '确认启用' },
  );
}

async function doToggleStatus(uid, status) {
  try {
    await api(`/admin/users/${uid}`, { method: 'PATCH', body: { status } });
    closeOverlay();
    toast(status === 'disabled' ? '已禁用，对方会话已失效；档案与知识库没动' : '已启用');
    await refreshAll();
  } catch (e) {
    toast('操作失败：' + e.message, 'bad');
  }
}

/* 删除：只删登录账号。有需求/对接记录的账号后端会拒绝，这里提前提示 */
function deleteBlocked(needs, claims) {
  toast(`这个账号有 ${needs} 条需求、${claims} 条对接记录，删了历史会失去作者；请用「禁用」`, 'bad');
}

async function deleteUser(uid) {
  const u = (S.data.items || []).find(x => x.id === uid);
  const body = `<div class="adm-form">
    <div class="field"><label>账号</label><div class="adm-mono">${esc(u?.username || uid)}</div></div>
    <div class="field"><label>会删掉</label>
      <div>登录账号本身、它的会话、还没用的重置令牌</div></div>
    <div class="field"><label>不会删</label>
      <div>成员档案、知识库里的知识页、历史需求与对接记录</div></div>
    <div class="adm-hint">只有「没有任何需求/对接记录」的账号才允许删除；删掉之后同名可以重新注册。
      人还在社区、只是不再登录，请用「禁用」。</div>
  </div>`;
  $('#overlays').innerHTML = modalHtml(
    '删除登录账号？',
    `${esc(userLabel(uid))} 将无法再登录，档案与知识库保留。`,
    body,
    { handler: `doDeleteUser('${uid}')`, text: '确认删除' },
  );
}

async function doDeleteUser(uid) {
  try {
    const r = await api(`/admin/users/${uid}`, { method: 'DELETE' });
    closeOverlay();
    toast(`已删除账号 ${r.username}${r.member_kept ? '（成员档案保留）' : ''}`);
    await refreshAll();
  } catch (e) {
    closeOverlay();
    toast(e.message || '删除失败', 'bad');
  }
}

async function doLogout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch {}
  location.href = BASE + '/';
}

/* ---------------- 启动 ---------------- */
async function boot() {
  document.documentElement.setAttribute('data-theme', localStorage.getItem('tea-theme') || 'light');
  try {
    const d = await api('/auth/me');
    if (!['admin','superadmin'].includes(d.user.role)) { location.href = BASE + '/'; return; }
    S.user = d.user;
    S.me = d.member;
    S.canManageSuperadmins = d.can_manage_superadmins === true;
  } catch {
    location.href = BASE + '/';
    return;
  }
  try {
    await refreshAll();
  } catch (e) {
    $('#adm').innerHTML = `<div style="padding:60px;text-align:center;color:var(--muted);font-size:13px">加载失败：${esc(e.message)}</div>`;
  }
}

document.addEventListener('keydown', e => { if (e.key === 'Escape') closeOverlay(); });
boot();



