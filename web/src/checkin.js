/* ================= 视图：线下签到（管理员签到台，扫码填姓名） ================= */
function ensureCheckin() {
  const st = state.checkin;
  if (st.loaded) return;
  loadCheckinList();
}

async function loadCheckinList() {
  const st = state.checkin;
  st.loading = true;
  st.error = '';
  try {
    const [ev, se] = await Promise.all([api('/checkin/events'), api('/checkin/sessions')]);
    st.events = ev.events || [];
    st.sessions = se.sessions || [];
    st.loaded = true;
    if (!st.selectedEvent && st.events.length) st.selectedEvent = st.events[0].event_key;
  } catch (e) {
    st.error = e.message;
  }
  st.loading = false;
  if (state.view === 'checkin') renderPage();
}

async function openCheckinSession(id) {
  const st = state.checkin;
  st.busy = true;
  st.error = '';
  try {
    const d = await api('/checkin/sessions/' + encodeURIComponent(id));
    st.session = d.session;
    st.detail = d;
    if (d.session.status === 'open') startCheckinPoll(); else stopCheckinPoll();
  } catch (e) {
    st.error = e.message;
  }
  st.busy = false;
  if (state.view === 'checkin') renderPage();
}

function startCheckinPoll() {
  stopCheckinPoll();
  if (!state.checkin.autoRefresh) return;
  if (state.checkin.session && state.checkin.session.status === 'open') {
    state.checkin.timer = setInterval(async () => {
      if (state.view !== 'checkin' || !state.checkin.session) return stopCheckinPoll();
      if (state.checkin.autoRefresh === false) return stopCheckinPoll();
      if (document.hidden) return;                       // 切到别的标签页时不刷
      try {
        const d = await api('/checkin/sessions/' + encodeURIComponent(state.checkin.session.id));
        const before = JSON.stringify((state.checkin.detail?.guests || []).map(g => [g.id, g.guest_name, g.status]));
        const after = JSON.stringify((d.guests || []).map(g => [g.id, g.guest_name, g.status]));
        state.checkin.session = d.session;
        state.checkin.detail = d;
        if (d.session.status !== 'open') stopCheckinPoll();
        if (before !== after) {                          // 名单没变就不重绘，避免闪
          const y = window.scrollY;
          renderPage();
          requestAnimationFrame(() => window.scrollTo(0, y));
        }
      } catch {}
    }, 30000);
  }
}

function toggleCheckinAuto(on) {
  state.checkin.autoRefresh = !!on;
  if (on) startCheckinPoll(); else stopCheckinPoll();
}

function stopCheckinPoll() {
  const st = state.checkin;
  if (st.timer) { clearInterval(st.timer); st.timer = null; }
}

async function refreshCheckin() {
  if (!state.checkin.session) return loadCheckinList();
  await openCheckinSession(state.checkin.session.id);
}

function backCheckinList() {
  stopCheckinPoll();
  state.checkin.session = null;
  state.checkin.detail = null;
  loadCheckinList();
}

function onCheckinEventChange(v) {
  const st = state.checkin;
  if (v === '__new__') {
    st.mode = 'new';
    st.selectedEvent = '';
    if (!st.newDate) st.newDate = new Date().toISOString().slice(0, 10);
  } else {
    st.mode = 'existing';
    st.selectedEvent = v;
  }
  renderPage();
}

async function createCheckinSession() {
  const st = state.checkin;
  const isNew = st.mode === 'new';
  if (isNew && !(st.newTitle || '').trim()) return toast('先填新活动名称', 'bad');
  if (!isNew && !st.selectedEvent) return toast('先选一场活动', 'bad');
  st.busy = true;
  st.error = '';
  renderPage();
  try {
    const body = {};
    if (isNew) {
      body.event_title = st.newTitle.trim();
      body.event_date = st.newDate || new Date().toISOString().slice(0, 10);
    } else {
      body.event_key = st.selectedEvent;
    }
    const d = await api('/checkin/sessions', { method: 'POST', body });
    st.newTitle = '';
    await openCheckinSession(d.id);
    toast('签到已创建，把二维码投到屏幕上让大家扫');
  } catch (e) {
    st.error = e.message;
    toast(e.message, 'bad');
  }
  st.busy = false;
  if (state.view === 'checkin' && !st.session) renderPage();
}

async function closeCheckinSession() {
  const s = state.checkin.session;
  if (!s) return;
  if (!confirm('关闭后大家不能再扫码提交，确定？')) return;
  try {
    await api('/checkin/sessions/' + s.id + '/close', { method: 'POST', body: {} });
    await refreshCheckin();
    toast('签到已关闭');
  } catch (e) { toast(e.message, 'bad'); }
}

async function reopenCheckinSession() {
  if(!confirm("重新开放会生成新的签到链接，旧二维码将失效，请重新分享。确定继续？")) return;
  const s = state.checkin.session;
  if (!s) return;
  try {
    await api('/checkin/sessions/' + s.id + '/reopen', { method: 'POST', body: {} });
    await refreshCheckin();
    toast('已重新开放');
  } catch (e) { toast(e.message, 'bad'); }
}

async function deleteCheckinSession(id) {
  const st = state.checkin;
  const s = st.sessions.find(x => x.id === id);
  const n = s ? (s.stats.total || 0) : 0;
  const name = s ? s.event_title : '这场签到';
  if (!confirm(`删除「${name}」？\n${n} 条签到记录会一起删除，不可恢复。`)) return;
  try {
    await api('/checkin/sessions/' + encodeURIComponent(id), { method: 'DELETE' });
    if (st.session && st.session.id === id) {
      stopCheckinPoll();
      st.session = null;
      st.detail = null;
    }
    await loadCheckinList();
    toast('签到已删除');
  } catch (e) {
    toast(e.message, 'bad');
  }
}

async function revokeCheckin(checkinId) {
  if (!confirm('把这名签到者从名单里移除？')) return;
  try {
    await api('/checkin/' + encodeURIComponent(checkinId), { method: 'PATCH', body: { status: 'revoked' } });
    await refreshCheckin();
  } catch (e) { toast(e.message, 'bad'); }
}

function checkinUrl() {
  const s = state.checkin.session;
  return s ? location.origin + BASE + '/checkin/' + s.token : '';
}

function copyCheckinUrl() {
  const url = checkinUrl();
  if (!url) return;
  navigator.clipboard?.writeText(url).then(() => toast('签到链接已复制'), () => prompt('复制链接', url));
}

function openCheckinFull() {
  $('#ck-full')?.classList.add('on');
}
function closeCheckinFull() {
  $('#ck-full')?.classList.remove('on');
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeCheckinFull();
});

async function writebackCheckin() {
  const s = state.checkin.session;
  if (!s) return;
  if (!confirm('把签到名单写回活动页 attendees？会重建知识库，并留 .md.bak。')) return;
  try {
    const d = await api('/checkin/sessions/' + s.id + '/writeback', { method: 'POST', body: {} });
    toast(`已写回活动页：${d.attendees.length} 人`);
  } catch (e) { toast(e.message, 'bad'); }
}

function checkinNameRows() {
  const d = state.checkin.detail || { guests: [] };
  const rows = (d.guests || []).slice().reverse();
  if (!rows.length) return `<div class="pal-empty">还没有人签到，把二维码投到屏幕上等大家扫。</div>`;
  return rows.map(g => `<div class="ck-row">
      <div class="ck-who"><b>${esc(g.guest_name)}</b><span>${esc(g.checked_at)}</span></div>
      <button class="btn btn-ghost btn-sm" onclick="revokeCheckin('${esc(g.id)}')">移除</button>
    </div>`).join('');
}

function viewCheckin() {
  const st = state.checkin;
  if (!st.loaded) {
    return `<div class="page-head-row"><div><h1 class="h1">线下签到</h1>
      <p class="page-sub">屏幕上放二维码，大家扫码填姓名即可。</p></div></div>
      <section class="card"><div class="empty">${icon('clock')}<div>${st.error ? '加载失败：' + esc(st.error) : '读取签到数据…'}</div></div></section>`;
  }
  if (!st.session) {
    const opts = st.events.map(e => `<option value="${esc(e.event_key)}" ${e.event_key === st.selectedEvent ? 'selected' : ''}>${esc(e.date ? e.date + ' · ' : '')}${esc(e.title)}</option>`).join('')
      + `<option value="__new__" ${st.mode === 'new' ? 'selected' : ''}>＋ 新建一场活动</option>`;
    const cards = st.sessions.map(s => {
      const on = s.status === 'open';
      return `<div class="ck-session">
        <div class="ck-session-main"><b>${esc(s.event_title)}</b>
          <span>${esc(s.event_date || '')} · <span class="badge ${on ? 'b-person' : 'b-gray'}">${on ? '进行中' : '已关闭'}</span>
          · ${s.stats.total || 0} 人已签</span></div>
        <button class="btn btn-ghost btn-sm" onclick="openCheckinSession('${esc(s.id)}')">打开签到台</button>
        <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="deleteCheckinSession('${esc(s.id)}')">删除</button>
      </div>`;
    }).join('') || `<div class="pal-empty">还没有签到场次，先在下面创建。</div>`;
    return `<div class="page-head-row"><div><h1 class="h1">线下签到</h1>
      <p class="page-sub">会前建场次 → 把二维码投到电脑屏幕上 → 大家用微信扫码填姓名 → 结束关闭并导出。</p></div>
      <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="loadCheckinList()">${icon('refresh')}刷新</button></div>
      ${st.error ? `<div class="raw-banner" style="margin-bottom:16px"><div class="txt">${esc(st.error)}</div></div>` : ''}
      <section class="card" style="padding:22px 24px;margin-bottom:16px">
        <h3 style="margin:0 0 14px">新建签到</h3>
        <div class="ck-form">
          <select class="inp" id="ck-event" onchange="onCheckinEventChange(this.value)">${opts}</select>
          ${st.mode === 'new' ? `
            <input class="inp" id="ck-new-title" placeholder="活动名称，如：社区创作交流会"
              value="${esc(st.newTitle)}" oninput="state.checkin.newTitle=this.value">
            <input class="inp" type="date" id="ck-new-date" value="${esc(st.newDate || new Date().toISOString().slice(0,10))}"
              onchange="state.checkin.newDate=this.value" title="活动日期">
          ` : ''}
          <button class="btn btn-primary" onclick="createCheckinSession()" ${st.busy ? 'disabled' : ''}>${st.busy ? '创建中…' : (st.mode === 'new' ? '新建活动并签到' : '生成签到二维码')}</button>
        </div>
        <p class="page-sub" style="margin:10px 0 0">扫码后只需要填姓名；不登录、不收手机号。</p>
      </section>
      <section class="card" style="padding:20px 24px">
        <h3 style="margin:0 0 14px">历史场次</h3>${cards}
      </section>`;
  }

  const s = st.session;
  const d = st.detail || { guests: [] };
  const url = checkinUrl();
  const qr = (typeof CardCore !== 'undefined' && CardCore.qr) ? CardCore.qr(url) : '';
  return `<div class="page-head-row">
    <div><h1 class="h1">${esc(s.event_title)}</h1>
      <p class="page-sub">${esc(s.event_date || '')} · ${s.status === 'open' ? '签到进行中，名单每 6 秒自动刷新' : '已关闭'} · 创建于 ${esc(s.created_at)}</p></div>
    <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="backCheckinList()">← 全部场次</button>
  </div>
  ${st.error ? `<div class="raw-banner" style="margin-bottom:16px"><div class="txt">${esc(st.error)}</div></div>` : ''}
  <div class="ck-board">
    <section class="card ck-qr" id="ck-print">
      <div class="ck-qr-hd">微信扫码 · 填姓名签到</div>
      ${qr ? `<img src="${qr}" alt="签到二维码" class="ck-qr-img">` : '<div class="pal-empty">二维码组件未加载</div>'}
      <div class="ck-qr-event">${esc(s.event_title)}</div><p class="sub">链接有效至 ${esc(s.expires_at || "请重新开放更新链接")}；重新开放后需重新分享二维码。</p>
      <div class="ck-qr-url mono">${esc(url)}</div>
      <div class="ck-qr-actions">
        <button class="btn btn-ghost btn-sm" onclick="copyCheckinUrl()">复制链接</button>
        <button class="btn btn-ghost btn-sm" onclick="openCheckinFull()">全屏展示</button>
        <button class="btn btn-ghost btn-sm" onclick="window.print()">打印</button>
      </div>
    </section>
    <section class="card ck-side">
      <div class="ck-total"><b>${s.stats.total || 0}</b><span>人已签到</span></div>
      <div class="ck-actions">
        <label class="ck-auto"><input type="checkbox" ${st.autoRefresh ? 'checked' : ''}
          onchange="toggleCheckinAuto(this.checked)"> 自动刷新（30 秒）</label>
        <button class="btn btn-ghost btn-sm" onclick="refreshCheckin()">${icon('refresh')}刷新</button>
        ${s.status === 'open'
          ? `<button class="btn btn-ghost btn-sm" onclick="closeCheckinSession()">关闭签到</button>`
          : `<button class="btn btn-ghost btn-sm" onclick="reopenCheckinSession()">重新开放</button>`}
        <a class="btn btn-ghost btn-sm" href="${API}/checkin/export.csv?session_id=${encodeURIComponent(s.id)}" download>导出 CSV</a>
        <button class="btn btn-ghost btn-sm" onclick="writebackCheckin()">写回活动页</button>
      </div>
      <div class="ck-members" style="margin-top:18px">${checkinNameRows()}</div>
    </section>
  </div>
  <div class="ck-full" id="ck-full" onclick="closeCheckinFull()">
    <div class="ck-full-inner" onclick="event.stopPropagation()">
      ${qr ? `<img src="${qr}" alt="签到二维码">` : ''}
      <div class="ck-full-title">${esc(s.event_title)}</div>
      <div class="ck-full-tip">微信扫码 · 填写姓名即可签到</div>
      <button class="btn btn-ghost btn-sm" onclick="closeCheckinFull()">退出全屏</button>
    </div>
  </div>`;
}

