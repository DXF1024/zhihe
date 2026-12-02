/* ================= 命令面板 ================= */
function paletteGroups() {
  const q = state.palette.q.trim().toLowerCase();
  const hit = (...vals) => !q || vals.some(v => String(v || '').toLowerCase().includes(q));
  const groups = [];

  const pages = [];
  NAV.forEach(g => g.items.forEach(it => {
    if (it.adminOnly && !isAdmin()) return;
    if (it.id==='kb' && !canAccessKb()) return;
    if (!hit(it.label, g.g)) return;
    pages.push({
      label: it.label, meta: g.g, icon: it.icon,
      run: () => {
        if (it.href) location.href = BASE + it.href;
        else if (it.external) openKb();
        else go(it.id);
      },
    });
  }));
  if (pages.length) groups.push({ g: '页面', items: pages.slice(0, 5) });

  const acts = [
    { label: '发一条需求', meta: '动作', icon: 'plus', run: () => openNeedForm() },
    { label: '生成我的数字名片', meta: '动作', icon: 'user', run: () => openCard() },
    { label: '打开知识库', meta: '动作', icon: 'book', run: () => openKb() },
    { label: '切换浅色 / 深色', meta: '动作', icon: 'moon', run: () => toggleTheme() },
    { label: '退出登录', meta: '动作', icon: 'logout', run: () => doLogout() },
  ].filter(it => hit(it.label));
  if (acts.length) groups.push({ g: '动作', items: acts.slice(0, 5) });

  const needs = state.needs
    .filter(n => hit(n.title, n.body, (n.tags || []).join(' '), n.author?.name))
    .slice(0, 5);
  if (needs.length) {
    groups.push({ g: '需求', items: needs.map(n => ({
      label: n.title,
      meta: `${needMeta(n.type)[0]} · ${n.author?.name || ''} · ${needStatusMeta(n.status)[0]}`,
      icon: 'spark',
      run: () => openNeed(n.id),
    })) });
  }

  const members = state.members
    .filter(m => hit(m.name, m.alias, m.role, m.company, m.industry, (m.tags || []).join(' ')))
    .slice(0, 5);
  if (members.length) {
    groups.push({ g: '成员', items: members.map(m => ({
      label: m.name,
      meta: m.role || m.company || '',
      icon: 'user',
      run: () => openMember(m.id),
    })) });
  }

  return groups;
}

function refreshPaletteResults() {
  const res = $('#pal-res');
  if (!res) return;
  const groups = paletteGroups();
  const flat = [];
  const html = groups.map(g => {
    const start = flat.length;
    flat.push(...g.items);
    return `<div class="pal-group">${g.g}</div>` + g.items.map((it, i) => {
      const idx = start + i;
      return `<button class="pal-item ${idx === state.palette.active ? 'act' : ''}" data-i="${idx}"
        onclick="runPaletteItem(${idx})" onmouseenter="paletteHover(${idx})">
        ${icon(it.icon || 'arrowR')}<span class="ti">${esc(it.label)}</span>
        ${it.meta ? `<span class="ty">${esc(it.meta)}</span>` : ''}</button>`;
    }).join('');
  }).join('');

  state.palette.items = flat;
  if (state.palette.active >= flat.length) state.palette.active = Math.max(0, flat.length - 1);
  const count = $('#pal-count');
  if (count) count.textContent = `共 ${flat.length} 项`;
  res.innerHTML = flat.length
    ? html
    : `<div class="pal-empty">没找到「${esc(state.palette.q)}」相关内容</div>`;
  res.querySelector('.pal-item.act')?.scrollIntoView({ block: 'nearest' });
}

function openPalette() {
  state.palette.open = true;
  state.palette.q = '';
  state.palette.active = 0;
  const root = $('#palette-root');
  if (!root) return;
  root.innerHTML = `<div class="palette-wrap" onclick="if(event.target===this)closePalette()">
    <div class="palette" role="dialog" aria-label="命令面板">
      <div class="pal-input">${icon('command')}
        <input id="pal-q" placeholder="搜索成员、需求、页面或命令…" autocomplete="off" spellcheck="false"
          oninput="onPaletteInput(this.value)" onkeydown="paletteKey(event)">
        <span class="kbd">esc</span></div>
      <div class="pal-res" id="pal-res"></div>
      <div class="pal-foot"><span>↑↓ 选择</span><span>↵ 打开</span><span>esc 关闭</span><span id="pal-count" style="margin-left:auto"></span><span>⌘K</span></div>
    </div>
  </div>`;
  refreshPaletteResults();
  setTimeout(() => $('#pal-q')?.focus(), 30);
}

function closePalette() {
  state.palette.open = false;
  state.palette.q = '';
  state.palette.active = 0;
  state.palette.items = [];
  const root = $('#palette-root');
  if (root) root.innerHTML = '';
}

function togglePalette() {
  if (state.palette.open) closePalette();
  else openPalette();
}

function onPaletteInput(value) {
  state.palette.q = value;
  state.palette.active = 0;
  refreshPaletteResults();
}

function paletteHover(i) {
  if (state.palette.active === i) return;
  state.palette.active = i;
  $$('#pal-res .pal-item').forEach(el => el.classList.toggle('act', Number(el.dataset.i) === i));
}

function paletteKey(e) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    e.stopPropagation();
    const n = state.palette.items.length;
    if (!n) return;
    const dir = e.key === 'ArrowDown' ? 1 : -1;
    state.palette.active = (state.palette.active + dir + n) % n;
    $$('#pal-res .pal-item').forEach(el => el.classList.toggle('act', Number(el.dataset.i) === state.palette.active));
    $('#pal-res .pal-item.act')?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    runPaletteItem(state.palette.active);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closePalette();
  }
}

function runPaletteItem(i) {
  const item = state.palette.items[i];
  if (!item) return;
  closePalette();
  try { item.run(); } catch (err) { toast('操作失败：' + err.message, 'bad'); }
}

