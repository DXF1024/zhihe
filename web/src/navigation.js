/** 切换回总览/需求大厅时静默刷新，别整页转圈，也能及时看到「已采纳」提示 */
async function refreshClaims() {
  if(state.view === "home") await loadAnnouncements();
  try {
    const [needs, mine] = await Promise.all([api('/needs'), api('/needs/claims/mine')]);
    state.needs = Array.isArray(needs) ? needs : [];
    state.claimsMine = Array.isArray(mine) ? mine : [];
    if (state.view === 'home' || state.view === 'needs') renderPage();
  } catch {}
}

function renderPage() {
  const views = {
    home: viewHome, needs: viewNeeds, members: viewMembers,
    match: viewMatch, ingest: () => viewIngest(), report: () => viewReport(), profile: viewProfile,
    ask: viewAsk, editor: viewEditor, transcripts: viewTranscripts, checkin: () => viewCheckin(), life: viewLife,
  };
  const fn = views[state.view] || viewHome;
  const inner = state.ready
    ? fn()
    : `<section class="card"><div class="empty">${icon('clock')}<div>${state.error ? '后端没连上：' + esc(state.error) : '加载中…'}</div></div></section>`;

  $('#page').innerHTML = `<div class="page-inner">${inner}</div>`;
  $('#page').scrollTop = 0;
}

function render() {
  renderSidebar();
  renderTopbar();
  renderPage();
}

function go(v) {
  if (ADMIN_VIEWS.includes(v) && !isAdmin()) {
    toast('这一页只对管理员开放', 'bad');
    return;
  }
  if (state.view === 'ingest') saveIngest();
  if (v !== 'checkin' && typeof stopCheckinPoll === 'function') stopCheckinPoll();
  state.view = v;
  state.query = '';
  // 离开编辑器时把 /editor?path=... 还原成首页地址，免得刷新又跳回来
  if (v !== 'editor' && /\/editor$/.test(location.pathname)) {
    try { history.replaceState(null, '', BASE + '/'); } catch {}
  }
  toggleSidebar(false);
  render();
  if (v === 'home' || v === 'needs') refreshClaims();
  loadNotifications();
  if (v === 'match') ensureMatch();
  if (v === 'ingest') ensureIngest();
  if (v === 'report') ensureReport(true);
  if (v === 'editor') ensureEditor();
  if (v === 'transcripts') ensureTranscripts();
  if (v === 'checkin') ensureCheckin();
  if (v === 'life') ensureLife();
  if (v === 'ask') setTimeout(() => $('#ask-q')?.focus(), 60);
}

function openKb(path) {
  if(!canAccessKb()){toast("尚未获得知识库访问权限", "bad");return;}
  window.location.href = KB_BASE + '/' + (path || '');
}

function setFilter(f) {
  state.filter = f;
  renderPage();
}

let searchTimer;
function onSearch(v) {
  state.query = v;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(renderPage, 180);
}

function focusSearch() {
  if (state.view !== 'members') go('members');
  setTimeout(() => { const el = $('#memberSearch'); if (el) el.focus(); }, 60);
}

window.addEventListener('storage', event => {
  if(event.key !== 'tea-theme' && event.key !== null) return;
  state.theme = event.newValue === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);
  renderTopbar();
});

function toggleTheme() {
  state.theme = state.theme === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);
  localStorage.setItem('tea-theme', state.theme);
  render();
}

function toggleSidebar(force) {
  const sb = $('#sidebar'), sc = $('#scrim');
  const on = force === undefined ? !sb.classList.contains('open') : force;
  sb.classList.toggle('open', on);
  sc.classList.toggle('on', on);
}

