/* ================= 工具 ================= */
function av(m, size = 28) {
  if (!m) return '';
  const c = m.color || '#2E6B56';
  const rgb = c.replace('#', '');
  const r = parseInt(rgb.slice(0, 2), 16), g = parseInt(rgb.slice(2, 4), 16), b = parseInt(rgb.slice(4, 6), 16);
  return `<span class="av" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.39)}px;background:rgba(${r},${g},${b},.13);color:${c}">${esc((m.name || '?').slice(0, 1))}</span>`;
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

const needMeta = t => ({
  seek: ['求资源', 'b-concept'],
  offer: ['给资源', 'b-person'],
  partner: ['找搭子', 'b-event'],
  idea: ['项目想法', 'b-gray'],
}[t] || ['需求', 'b-gray']);

const needStatusMeta = s => ({
  open: ['进行中', 'b-person'],
  matched: ['已匹配', 'b-event'],
  done: ['已完成', 'b-gray'],
  closed: ['已关闭', 'b-gray'],
}[s] || ['进行中', 'b-person']);

const fmtDate = s => (s || '').slice(0, 10).replace(/-/g, '.');

/* ================= 布局 ================= */
const NAV = [
  { g: '社区', items: [
    { id: 'home', label: '总览', icon: 'home' },
    { id: 'needs', label: '需求大厅', icon: 'spark', count: () => state.needs.filter(n => n.status === 'open').length },
    { id: 'members', label: '成员', icon: 'users', count: () => state.members.length },
  ]},
  { g: '知识', items: [
    { id: 'kb', label: '知识库', icon: 'book', external: true },
    { id: 'ask', label: '问知识库', icon: 'spark' },
    { id: 'ingest', label: '知识入库', icon: 'upload', adminOnly: true },
    { id: 'editor', label: '词条编辑', icon: 'edit', adminOnly: true },
    { id: 'transcripts', label: '转写原文', icon: 'file', adminOnly: true },
  ]},
  { g: '工具', items: [
    { id: 'life', label: '人生决策', icon: 'spark' },
  ]},
  { g: '运营', items: [
    { id: 'match', label: '撮合看板', icon: 'link', adminOnly: true },
    { id: 'report', label: '战报生成', icon: 'file', adminOnly: true },
    { id: 'checkin', label: '线下签到', icon: 'check', adminOnly: true },
  ]},
  { g: '我的', items: [
    { id: 'profile', label: '我的档案', icon: 'user' },
    { id: 'admin', label: '管理台', icon: 'shield', adminOnly: true, href: '/admin' },
  ]},
];

// 只对管理员开放的视图，前端过滤 + 后端接口双保险
const ADMIN_VIEWS = ['editor', 'ingest', 'match', 'report', 'transcripts', 'checkin'];

const canAccessKb = () => isAdmin() || !!state.auth.canAccessKb;
async function refreshKbAccess(){
  if(!state.auth.user)return;
  const account=state.auth.user;
  try{const d=await api('/auth/me');if(account!==state.auth.user)return;
    const changed=state.auth.canAccessKb!==!!d.can_access_kb;
    state.auth.canAccessKb=!!d.can_access_kb;
    if(changed){renderSidebar();renderTopbar();if(state.view==='home')renderPage();}
  }catch{}
}
window.addEventListener('focus',refreshKbAccess);
function renderSidebar() {
  const nav = NAV.map(group => {
    const items = group.items.filter(it => (!it.adminOnly || isAdmin()) && (it.id!=='kb' || canAccessKb()));
    if (!items.length) return '';
    return `<div class="nav-group"><div class="nav-label">${group.g}</div>${
      items.map(it => {
        const cnt = it.count ? it.count() : '';
        const on = state.view === it.id ? ' on' : '';
        const action = it.href ? `onclick="location.href='${BASE + it.href}'"`
          : it.external ? `onclick="openKb()"` : `onclick="go('${it.id}')"`;
        return `<button class="nav-item${on}" ${action}>${icon(it.icon)}<span>${it.label}</span>${cnt !== '' && cnt !== 0 ? `<i class="nav-count">${cnt}</i>` : ''}</button>`;
      }).join('')
    }</div>`;
  }).join('');

  const me = meInList();
  const nm = me?.name || state.auth.user?.username || '';
  // 副标题只放角色，identity 常常很长（「社区主持人 · 活动组织者」），
  // 挤在一起会被侧栏截断，反而看不出是管理员还是普通成员。
  const sub = isAdmin() ? '管理员' : '普通成员';

  $('#sidebar').innerHTML = `
    <div class="brand" onclick="go('home')">
      <div class="brand-mark">${BRAND_MARK}</div>
      <div><div class="brand-name">知合</div><div class="brand-sub">AI 私域知识中枢</div></div>
    </div>
    <div class="nav-scroll">${nav}</div>
    <div class="side-user" onclick="go('profile')" title="我的档案">
      ${av(me || { name: nm, color: '#2E6B56' }, 30)}
      <div style="min-width:0">
        <div class="nm" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(nm)}</div>
        <div class="rl">${esc(sub)}</div>
      </div>
      <button class="out" onclick="event.stopPropagation();doLogout()" title="退出登录">${icon('logout')}</button>
    </div>`;
}

const VIEW_META = {
  home: ['社区', '总览'], needs: ['社区', '需求大厅'], members: ['社区', '成员'],
  ingest: ['知识', '知识入库'], editor: ['知识', '词条编辑'], ask: ['知识', '问知识库'],
  match: ['运营', '撮合看板'], report: ['运营', '战报生成'], life: ['工具', '人生决策'],
  profile: ['我的', '档案'],
};

function renderTopbar() {
  const meta = VIEW_META[state.view] || ['社区', '总览'];
  $('#topbar').innerHTML = `
    <button class="icon-btn menu-btn" onclick="toggleSidebar()" aria-label="打开导航">${icon('menu')}</button>
    <div class="crumb"><span class="pre">${meta[0]}</span><span class="sep">/</span><b>${meta[1]}</b></div>
    <button class="search-trigger" onclick="openPalette()" aria-label="打开命令面板">
      ${icon('search')}<span class="ph">搜索成员、需求或页面…</span><span class="kbd">⌘K</span>
    </button>
    <div class="notif-wrap">
      <button class="icon-btn notif-btn" onclick="toggleNotifs(event)" aria-label="通知">
        ${icon('bell')}${state.notifications.unread ? `<span class="notif-dot">${state.notifications.unread > 99 ? '99+' : state.notifications.unread}</span>` : ''}
      </button>
      ${state.notifications.open ? notifPanelHtml() : ''}
    </div>
    <button class="icon-btn" onclick="toggleTheme()" aria-label="切换主题">${state.theme === 'light' ? icon('moon') : icon('sun')}</button>
${canAccessKb()?`<button class="btn btn-primary btn-sm" onclick="openKb()">${icon('book')}打开知识库</button>`:''}`;
}

