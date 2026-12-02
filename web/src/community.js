/* ================= 视图：总览 ================= */
function needStage(status) {
  if (status === 'open') return 'open';
  if (status === 'matched') return 'matched';
  return 'closed';
}

function viewHome() {
  const open = state.needs.filter(n => needStage(n.status) !== 'closed');
  const closed = state.needs.filter(n => needStage(n.status) === 'closed');
  const countType = (list, t) => list.filter(x => x.type === t).length;
  const byType = ['seek', 'offer', 'partner', 'idea'].map(t => ({
    t, label: needMeta(t)[0],
    n: countType(state.needs, t), open: countType(open, t), closed: countType(closed, t),
  }));
  const recent = open.slice(0, 4);

  return `
  <section class="hero" style="grid-template-columns:1fr">
    <div class="hero-copy">
      <div class="eyebrow"><i></i>${(() => {
        const me = meInList();
        return me ? `欢迎回来，${esc(me.name)}` : `${state.members.length} 位成员 · ${open.length} 条需求在流转`;
      })()}</div>
      <h1 class="display">让知识找到人，<br>让人找到彼此。</h1>
      <p class="lede">在这里找成员、发需求、跟进合作。${canAccessKb() ? '打开知识库，可以查阅已获授权的活动纪要、人物档案和概念词条。' : '如需查阅社区知识库，请联系管理员开通资料权限。'}</p>
      <div class="hero-actions">
        <button class="btn btn-primary" onclick="openNeedForm()">${icon('plus')}发一条需求</button>
        ${isAdmin()
          ? `<button class="btn btn-ghost" onclick="go('match')">${icon('link')}看撮合</button>`
          : `<button class="btn btn-ghost" onclick="go('members')">${icon('users')}找成员</button>`}
      </div>
    </div>
  </section>

  ${salonAnnouncements()}
  <section class="stat-strip">
    <div class="stat"><div class="stat-k">社区成员</div><div class="stat-v">${state.members.length}<small>位</small></div><div class="stat-d">已建档</div></div>
    <div class="stat"><div class="stat-k">需求总数</div><div class="stat-v">${state.needs.length}<small>条</small></div><div class="stat-d up">${open.length} 条进行中${closed.length ? ` · ${closed.length} 条已结束` : ''}</div></div>
    <div class="stat"><div class="stat-k">求资源</div><div class="stat-v">${byType[0].open}<small>条</small></div><div class="stat-d">${byType[0].closed ? `进行中；另有 ${byType[0].closed} 条已结束` : '进行中'}</div></div>
    <div class="stat"><div class="stat-k">可提供</div><div class="stat-v">${byType[1].open}<small>条</small></div><div class="stat-d">${byType[1].closed ? `进行中；另有 ${byType[1].closed} 条已结束` : '进行中'}</div></div>
  </section>

  <div class="home-grid">
    <section class="card">
      <div class="section-head"><h2>进行中的需求</h2><span class="cnt">${open.length}</span><button class="link" onclick="go('needs')">去大厅 ${icon('arrowR')}</button></div>
      ${recent.length ? `<div class="note-list">${recent.map(n => {
        const [label, cls] = needMeta(n.type);
        return `<div class="note-row" onclick="openNeed(${jsq(n.id)})">
          <div class="note-main">
            <div class="note-title"><span class="badge ${cls}">${label}</span>${esc(n.title)}</div>
            <div class="note-ex">${esc((n.body || '').slice(0, 90))}</div>
            <div class="note-meta"><span>${esc(n.author?.name || '')}</span><span class="dot-div"></span><span>${fmtDate(n.created_at)}</span></div>
          </div>
          <div class="note-arrow">${icon('arrowR')}</div>
        </div>`;
      }).join('')}</div>` : `<div class="empty">${icon('spark')}<div>${closed.length
        ? `现在没有进行中的需求。<br>已结束的 ${closed.length} 条在需求大厅「已结束」里。
           <div style="margin-top:14px"><button class="btn btn-ghost btn-sm" onclick="go('needs');setNeedTab('closed')">去看已结束的需求 ${icon('arrowR')}</button></div>`
        : '还没有需求。<br>发第一条，看看谁会接。'}</div></div>`}
    </section>

    <div class="home-side">
      <section class="card">
        <div class="section-head"><h2>需求构成</h2><span class="fs-11 faint">含已结束</span></div>
        <div class="card-bd">
          ${byType.map(b => `<div style="margin-bottom:14px">
            <div class="row" style="justify-content:space-between;margin-bottom:5px"><span class="fs-12">${b.label}</span><span class="fs-11 faint">${b.n}</span></div>
            <div class="meter"><i style="width:${state.needs.length ? (b.n / state.needs.length * 100) : 0}%"></i></div>
          </div>`).join('')}
        </div>
      </section>
      ${canAccessKb()?`<section class="card">
        <div class="section-head"><h2>知识库</h2></div>
        <div class="card-bd">
          <p class="sub" style="margin-bottom:12px">录音转写、人物档案、概念词条，全部以 Markdown 存在本项目的知识库里。</p>
          <button class="btn btn-ghost btn-block" onclick="openKb()">${icon('graph')}进入知识库与图谱</button>
        </div>
      </section>`:''}
    </div>
  </div>`;
}

/* ================= 视图：需求大厅 ================= */
function viewNeeds() {
  const tabs = [['all', '全部'], ['seek', '求资源'], ['offer', '给资源'], ['partner', '找搭子'], ['idea', '项目想法']];
  const tab = state.needTab;
  const stages = [['open', '招募中'], ['matched', '跟进中'], ['closed', '已结束']];
  let list = state.needs.filter(n => needStage(n.status) === tab);
  if (state.filter !== 'all') list = list.filter(n => n.type === state.filter);
  if (state.query) {
    const q = state.query.toLowerCase();
    list = list.filter(n => (n.title + n.body + (n.tags || []).join('')).toLowerCase().includes(q));
  }

  return `
  <div class="page-head-row">
    <div><h1 class="h1">需求大厅</h1><p class="page-sub">谁缺什么、谁能给什么，写下来就会有人看见。每条需求都能算出最可能帮上忙的人。</p></div>
    <button class="btn btn-primary" onclick="openNeedForm()">${icon('plus')}发一条需求</button>
  </div>
  <div class="tabs">
    ${stages.map(([value, label]) => {
      const count = state.needs.filter(n => needStage(n.status) === value).length;
      return `<button class="${tab === value ? 'on' : ''}" onclick="setNeedTab('${value}')">${label}${count ? ' ' + count : ''}</button>`;
    }).join('')}
  </div>
  <div class="tabs">${tabs.map(([k, label]) => `<button class="${state.filter === k ? 'on' : ''}" onclick="setFilter('${k}')">${label}</button>`).join('')}</div>
  ${list.length ? `<div class="need-grid">${list.map(needCard).join('')}</div>`
    : `<section class="card"><div class="empty">${icon('spark')}<div>当前分类下没有符合条件的需求。</div></div></section>`}`;
}

function setNeedTab(k) {
  state.needTab = ['open', 'matched', 'closed'].includes(k) ? k : 'open';
  renderPage();
}

/** 我申请的对接被采纳了、还没看过时，在总览和需求大厅顶部显示提示条 */
function acceptedAlerts() {
  return (state.claimsMine || []).filter(c => c.status === 'accepted' && !c.seen_at);
}

function claimAlertBanner() {
  const list = acceptedAlerts();
  if (!list.length) return '';
  return `<section class="alert-banner">${list.map(c => `
    <div class="alert-item">
      <span class="alert-icon">${icon('check')}</span>
      <div class="alert-main">
        <b>你的对接申请已被采纳</b>
        <span>「${esc(c.need?.title || '')}」· 发布人 ${esc(c.need?.author?.name || '')}，打开需求可查看进度，并按提示申请交换联系方式</span>
      </div>
      <button class="btn btn-ghost btn-sm" onclick="ackClaim('${c.id}')">知道了</button>
      <button class="btn btn-primary btn-sm" onclick="openNeed(${jsq(c.need?.id || '')})">去看需求</button>
    </div>`).join('')}</section>`;
}

async function ackClaim(id) {
  try {
    await api('/needs/claims/' + encodeURIComponent(id) + '/seen', { method: 'PATCH' });
  } catch (e) {
    toast('标记失败：' + e.message, 'bad');
    return;
  }
  const c = state.claimsMine.find(x => x.id === id);
  if (c) c.seen_at = new Date().toISOString();
  renderPage();
}

function needCard(n) {
  const [label, cls] = needMeta(n.type);
  const [sLabel, sCls] = needStatusMeta(n.status);
  return `<article class="card need-card" onclick="openNeed(${jsq(n.id)})">
    <div class="need-top"><span class="badge ${cls}">${label}</span>
      ${n.status && n.status !== 'open' ? `<span class="badge ${sCls}">${sLabel}</span>` : ''}
      ${n.my_claim === 'accepted' ? `<span class="badge b-person">你已被采纳</span>`
        : n.my_claim === 'pending' ? `<span class="badge b-gray">对接待处理</span>`
        : n.my_claim === 'declined' ? `<span class="badge b-gray">未通过</span>` : ''}
      ${n.claim_count ? `<span class="claim-count">${n.claim_count} 人想接</span>` : ''}
      <span class="time">${fmtDate(n.created_at)}</span></div>
    <h3>${esc(n.title)}</h3>
    <p class="need-desc">${esc(n.body || '')}</p>
    ${(n.tags || []).length ? `<div class="tags need-tags">${n.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
    <div class="need-foot">
      <div class="need-author">${av(n.author, 22)}<b>${esc(n.author?.name || '')}</b><span>${esc(n.author?.role || '')}</span></div>
      <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="event.stopPropagation();openMatchFor(${jsq(n.id)})">${icon('link')}找人</button>
    </div>
  </article>`;
}

/* ================= 视图：成员 ================= */
function viewMembers() {
  const q = state.query.toLowerCase();
  const list = q
    ? state.members.filter(m => (m.name + m.alias + m.role + (m.tags || []).join('')).toLowerCase().includes(q))
    : state.members;

  return `
  <div class="page-head-row">
    <div><h1 class="h1">成员</h1><p class="page-sub">从 ${state.members.length} 份人物档案里找人。身份、资源、参与的场次都在这里。</p></div>
  </div>
  <div class="card" style="margin-bottom:16px">
    <div class="toolbar" style="border-bottom:0">
      <div class="grow">${icon('search')}<input class="inp" id="memberSearch" placeholder="搜姓名、别名、身份…" value="${esc(state.query)}" oninput="onSearch(this.value)"></div>
      <span class="fs-11 faint">${list.length} / ${state.members.length}</span>
    </div>
  </div>
  ${list.length ? `<div class="need-grid">${list.map(m => `
    <article class="card need-card" onclick="openMember(${jsq(m.id)})">
      <div class="row" style="gap:11px;margin-bottom:10px">
        ${av(m, 40)}
        <div style="min-width:0">
          <div style="font-size:14.5px;font-weight:650">${esc(m.name)}${m.alias ? `<span class="fs-11 faint" style="font-weight:400;margin-left:6px">${esc(m.alias)}</span>` : ''}</div>
          <div class="fs-11 faint" style="margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.role || '')}</div>
        </div>
      </div>
      ${m.bio ? `<p class="need-desc" style="-webkit-line-clamp:3">${esc(m.bio)}</p>` : ''}
      <div class="need-foot">
        <div class="tags">${(m.tags || []).slice(0, 3).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
        <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="event.stopPropagation();openCard(${jsq(m.id)})">${icon('user')}名片</button>
        <span class="fs-11 faint">${(m.events || []).length} 场</span>
      </div>
    </article>`).join('')}</div>`
    : `<section class="card"><div class="empty">${icon('users')}<div>没有匹配的成员。</div></div></section>`}`;
}

/* ================= 视图：撮合 ================= */
function viewMatch() {
  if (state.match.loading || !state.match.data) {
    return `<div class="page-head-row"><div><h1 class="h1">撮合看板</h1>
      <p class="page-sub">按需求标签与档案信息的重合度算分，列出最该被介绍的人。</p></div></div>
      <section class="card"><div class="empty">${icon('clock')}<div>${state.needs.length ? '算分中…' : '还没有需求，先去大厅发一条。'}</div></div></section>`;
  }
  const { need, candidates } = state.match.data;
  return `
  <div class="page-head-row">
    <div><h1 class="h1">撮合看板</h1><p class="page-sub">按需求标签与档案信息的重合度算分，列出最该被介绍的人。</p></div>
    <select class="inp" style="width:auto;min-width:280px;margin-left:auto" onchange="setMatchNeed(this.value)">
      ${state.needs.map(n => `<option value="${n.id}" ${n.id === need.id ? 'selected' : ''}>${esc(n.title)}</option>`).join('')}
    </select>
  </div>

  <section class="card" style="margin-bottom:16px">
    <div class="card-bd tight">
      <div class="row" style="gap:8px;margin-bottom:6px"><span class="badge ${needMeta(need.type)[1]}">${needMeta(need.type)[0]}</span>
        <b style="font-size:14px">${esc(need.title)}</b></div>
      <div class="tags">${(need.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('') || '<span class="fs-11 faint">没有标签，撮合精度会低</span>'}</div>
    </div>
  </section>

  ${candidates.length ? `<div class="match-grid">${candidates.map(c => {
    const introduced = c.intro_status === 'introduced';
    return `<article class="card mcard ${introduced ? 'is-introduced' : ''}">
      <div class="mcard-top">
        <div class="mcard-pair">${av(c.member, 36)}
          <div style="min-width:0"><div class="nm">${esc(c.member.name)}</div>
            <div class="ids">${esc(c.member.role || '')}</div></div>
        </div>
        <div class="score">${c.score}<small>匹配度</small></div>
      </div>
      <div class="mcard-why">${c.reasons.length ? c.reasons.map(r => `<b>·</b> ${esc(r)}`).join('<br>') : '信息重叠较少，可以人工看一眼'}</div>
      <div class="mcard-foot">
        <button class="btn btn-ghost btn-sm" onclick="openMember(${jsq(c.member.id)})">看档案</button>
        ${introduced
          ? `<button class="btn btn-ghost btn-sm intro-done" disabled>${icon('check')}已介绍 · ${fmtDate(c.intro_at)}</button>`
          : `<button class="btn btn-primary btn-sm" onclick="askIntro(${jsq(need.id)},${jsq(c.member.id)})">${icon('check')}已介绍</button>`}
      </div>
    </article>`;
  }).join('')}</div>`
    : `<section class="card"><div class="empty">${icon('link')}<div>没算出合适的候选人。<br>给需求补几个具体标签再试。</div></div></section>`}

  ${introsHtml()}`;
}

function introsHtml() {
  const list = state.match.intros || [];
  if (!list.length) {
    return `<section class="card" style="margin-top:16px">
      <div class="section-head"><h2>已介绍记录</h2><span class="cnt">0</span></div>
      <div class="empty" style="padding:38px 20px">${icon('check')}<div>还没有记录。点候选人卡片上的「已介绍」，这里会留下痕迹。</div></div>
    </section>`;
  }
  return `<section class="card" style="margin-top:16px">
    <div class="section-head"><h2>已介绍记录</h2><span class="cnt">${list.length}</span>
      <span class="fs-11 faint" style="margin-left:auto">最近 ${list.length} 条</span></div>
    <div class="intro-list">
      ${list.map(x => `<div class="intro-row">
        <span class="intro-dot">${icon('check')}</span>
        <div class="intro-main">
          <div class="intro-line"><b>${esc(x.member_name || '已删除的档案')}</b>
            <span class="intro-arrow">→</span>
            <button class="intro-need" onclick="openNeed(${jsq(x.need_id || '')})">${esc(x.need_title || '需求已删除')}</button>
          </div>
          <div class="intro-meta">${fmtDate(x.created_at)}${x.note ? ' · ' + esc(x.note) : ''}${x.score ? ' · 匹配度 ' + x.score : ''}</div>
        </div>
      </div>`).join('')}
    </div>
  </section>`;
}

async function ensureMatch(needId) {
  if (!state.needs.length) return;
  const id = needId || state.match.needId || state.needs[0].id;
  state.match.needId = id;
  state.match.loading = true;
  renderPage();
  try {
    state.match.data = await api('/match/' + id);
    try { state.match.intros = await api('/match/intros?limit=20'); } catch {}
  } catch (e) {
    toast('撮合失败：' + e.message, 'bad');
    state.match.data = null;
  }
  state.match.loading = false;
  if (state.view === 'match') renderPage();
}

function setMatchNeed(id) {
  state.match.data = null;
  ensureMatch(id);
}

/** 点「已介绍」先弹一个可填备注的确认框，备注会展示给需求作者。 */
function askIntro(needId, memberId) {
  const c = (state.match.data?.candidates || []).find(x => x.member.id === memberId);
  const name = c?.member?.name || '这位成员';
  $('#overlays').innerHTML = `<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal" role="dialog" aria-label="标记已介绍">
      <div class="sheet-hd"><div><h2>标记「已介绍」</h2>
        <p class="drawer-sub">把 ${esc(name)} 介绍给这条需求。这条记录会出现在需求详情里，作者能看到。</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon('x')}</button></div>
      <div class="sheet-bd">
        <div class="field"><label>备注 <span class="opt">可选，作者能看到</span></label>
          <textarea class="inp" id="introNote" rows="3" maxlength="200" placeholder="例如：已拉群，让他直接联系你"></textarea></div>
      </div>
      <div class="sheet-ft">
        <button class="btn btn-ghost" onclick="closeOverlay()">取消</button>
        <button class="btn btn-primary" onclick="markIntro(${jsq(needId)},${jsq(memberId)}, document.querySelector('#introNote').value)">${icon('check')}确认已介绍</button>
      </div>
    </div>
  </div>`;
}

async function markIntro(needId, memberId, note = '') {
  try {
    const d = await api(`/match/${needId}/intro`, { method: 'POST', body: { member_id: memberId, note } });
    closeOverlay();
    const data = state.match.data;
    if (data && data.need?.id === needId) {
      const c = data.candidates.find(x => x.member.id === memberId);
      if (c) {
        c.intro_status = 'introduced';
        c.intro_at = d.created_at || '';
        c.intro_note = d.note || '';
      }
    }
    toast(`已记录：把 ${d.member_name || '这位成员'} 介绍给这条需求`);
    try { state.match.intros = await api('/match/intros?limit=20'); } catch {}
    if (state.view === 'match') renderPage();
  } catch (e) {
    toast('记录失败：' + e.message, 'bad');
  }
}

