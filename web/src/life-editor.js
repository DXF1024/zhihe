/* ================= 视图：人生决策（独立书库，不进知识库） ================= */
const LIFE_EXAMPLES = ['每天通勤两小时，值不值？', '朋友让我替他做担保，签不签？', '该不该裸辞去创业？'];

async function ensureLife() {
  const st = state.life;
  if (st.loaded) return;
  st.loading = true;
  st.error = '';
  try {
    const [ch, daily] = await Promise.all([api('/life/chapters'), api('/life/daily')]);
    st.chapters = ch.chapters || [];
    st.daily = daily;
    st.loaded = true;
  } catch (e) {
    st.error = e.message;
  }
  st.loading = false;
  if (state.view === 'life') renderPage();
}

function setLifeQuestion(q) {
  state.life.question = q || '';
  const box = $('#life-q');
  if (box) { box.value = state.life.question; box.focus(); }
}

async function reloadLifeDaily() {
  try {
    state.life.daily = await api('/life/random');
    renderPage();
  } catch (e) { toast(e.message, 'bad'); }
}

async function askLife() {
  const st = state.life;
  const q = ($('#life-q')?.value || st.question || '').trim();
  if (q.length < 2) return toast('先写一个问题', 'bad');
  st.question = q;
  st.asked = true;
  st.loading = true;
  st.answer = '';
  st.sources = [];
  st.safety = false;
  st.error = '';
  renderPage();
  try {
    const d = await api('/life/ask', { method: 'POST', body: { question: q } });
    st.answer = d.answer || '';
    st.sources = d.sources || [];
    st.safety = !!d.safety;
    st.seconds = d.seconds || 0;
  } catch (e) {
    st.error = e.message;
  }
  st.loading = false;
  if (state.view === 'life') renderPage();
}

async function openLifeChapter(id) {
  const st = state.life;
  st.chapterLoading = true;
  renderPage();
  try {
    st.chapter = await api('/life/chapters/' + encodeURIComponent(id));
  } catch (e) {
    toast(e.message, 'bad');
    st.chapter = null;
  }
  st.chapterLoading = false;
  renderPage();
}

function viewLife() {
  const st = state.life;
  if (!st.loaded) {
    return `<div class="page-head-row"><div><h1 class="h1">人生决策</h1>
      <p class="page-sub">先算账，再决定。</p></div></div>
      <section class="card"><div class="empty">${icon('clock')}<div>${st.error ? '加载失败：' + esc(st.error) : '正在翻书…'}</div></div></section>`;
  }
  const daily = st.daily?.question || LIFE_EXAMPLES[0];
  const sources = st.sources.length ? st.sources.map(s => `<div class="life-source">
      <div class="life-source-hd"><b>${esc(s.heading)}</b><span>${esc(s.item_title)}</span></div>
      <p>${esc(s.quote)}</p>
    </div>`).join('') : '';
  const answer = st.answer ? `<section class="card life-answer">
      ${st.safety ? `<div class="life-safe">${icon('shield')}这是安全提示，不按书算账</div>` : ''}
      <div class="md">${mdToHtml(st.answer)}</div>
      ${sources ? `<h3 class="life-sub">依据</h3><div class="life-sources">${sources}</div>` : ''}
      ${st.safety ? '' : `<p class="life-disclaimer">以上只是按《高性价比人生指南》算账，不构成医疗、法律或投资建议。</p>`}
    </section>` : '';
  const chapters = st.chapters.map(c => `<button class="life-chapter" onclick="openLifeChapter(${jsq(c.id)})">
      <span class="life-ch-num">第 ${c.num} 章</span>
      <b>${esc(c.title)}</b><i>${c.items} 条</i>
    </button>`).join('');
  const chapterModal = st.chapter ? `<div class="overlay" onclick="if(event.target===this)closeLifeChapter()">
    <div class="sheet-modal life-chapter-modal" role="dialog" aria-label="章节">
      <div class="sheet-hd"><div><div class="fs-11 faint">第 ${st.chapter.num} 章</div>
        <h2>${esc(st.chapter.title)}</h2></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeLifeChapter()">${icon('x')}</button></div>
      <div class="sheet-bd md life-chapter-body">${mdToHtml(st.chapter.body)}</div>
    </div></div>` : '';

  return `<div class="life-hero">
    <div>
      <div class="life-kicker">高性价比人生指南 · 算账版</div>
      <h1 class="h1">人生决策</h1>
      <p class="page-sub">该不该做、值不值、怎么选。先查书，再按书里的算法回答，每条都标第几章第几条。</p>
    </div>
    <div class="life-daily card">
      <div class="life-daily-hd">${icon('spark')}今日一问</div>
      <p>${esc(daily)}</p>
      <div class="row" style="gap:8px;justify-content:flex-end">
        <button class="btn btn-ghost btn-sm" onclick="reloadLifeDaily()">换一个</button>
        <button class="btn btn-primary btn-sm" onclick="setLifeQuestion(${jsq(daily)});askLife()">问问看</button>
      </div>
    </div>
  </div>

  <section class="card life-ask">
    <div class="life-examples">${LIFE_EXAMPLES.map(q => `<button class="life-chip" onclick="setLifeQuestion(${jsq(q)})">${esc(q)}</button>`).join('')}</div>
    <textarea class="inp" id="life-q" rows="3" maxlength="500"
      placeholder="把你的纠结写具体一点，例如：每天通勤两小时，房租便宜 1500，值不值？">${esc(st.question)}</textarea>
    <div class="row" style="justify-content:flex-end;margin-top:10px">
      <button class="btn btn-primary" onclick="askLife()" ${st.loading ? 'disabled' : ''}>
        ${st.loading ? '翻书中…' : `${icon('spark')}算一算`}</button>
    </div>
    ${st.error ? `<p class="fs-11" style="color:var(--red)">${esc(st.error)}</p>` : ''}
  </section>

  ${st.loading ? `<section class="card life-loading"><div class="empty">${icon('clock')}<div>正在对照书里的条目…</div></div></section>` : answer}

  <section class="card life-chapters">
    <div class="section-head"><h2>翻书</h2><span class="cnt">${st.chapters.length} 章</span></div>
    <div class="life-chapter-grid">${chapters}</div>
    <p class="life-attribution">内容来自 <a href="https://github.com/eternity4719/HowToLiveBetter" target="_blank" rel="noopener">《高性价比人生指南》</a>（CC BY 4.0），本工具独立于知识库。</p>
  </section>
  ${chapterModal}`;
}

function closeLifeChapter() {
  state.life.chapter = null;
  renderPage();
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && state.life.chapter) closeLifeChapter();
});

function viewEditor() {
  const st = state.editor;
  if (!st.loaded) {
    return `<div class="page-head-row"><div><h1 class="h1">词条编辑</h1>
      <p class="page-sub">直接修改知识库里的词条，保存后自动重建站点。</p></div></div>
      <section class="card"><div class="empty">${icon('clock')}<div>${st.error ? '加载失败：' + esc(st.error) : '读取词条列表…'}</div></div></section>`;
  }

  return `<div class="page-head-row">
    <div><h1 class="h1">词条编辑</h1>
      <p class="page-sub">改的是 vault 里的源文件：保存前自动备份 .md.bak，保存后重建知识库，约 1–2 分钟。知识库每页右下角也有「编辑本页」。</p></div>
    <span class="badge b-person" style="margin-left:auto">${st.items.length} 个可编辑词条</span>
  </div>

  ${st.rebuilding ? `<div class="raw-banner" style="margin-bottom:16px">
    <div class="txt"><b>正在重建知识库</b>：词条已写入知识库，站点正在重新生成。
    完成后这里会自动出现「打开词条」链接。</div></div>` : ''}

  ${st.error ? `<div class="raw-banner" style="margin-bottom:16px"><div class="txt"><b>保存失败</b>：${esc(st.error)}
    ${st.conflict ? `<button class="btn btn-ghost btn-sm" style="margin-left:10px" onclick="reloadEditorEntry()">重新载入</button>` : ''}
  </div></div>` : ''}

  <div class="entry-editor">
    <aside class="card entry-side">
      <div class="entry-search">${icon('search')}
        <input class="inp" id="entry-q" placeholder="搜索词条…" value="${esc(st.q)}" oninput="onEntrySearch(this.value)">
      </div>
      <div class="entry-list" id="entry-list">${entryListHtml()}</div>
    </aside>

    <section class="card entry-main">
      ${st.path ? `
        <div class="entry-bar">
          <div class="entry-id">
            <b>${esc(st.title)}</b>
            <span class="mono">${esc(st.path)} · <i id="entry-chars">${st.body.length}</i> 字</span>
          </div>
          <div class="entry-actions">
            <span class="entry-state ${st.dirty ? 'dirty' : 'saved'}" id="entry-dirty">${st.dirty ? '未保存' : (st.lastRebuild ? '已发布' : '已保存')}</span>
            <button class="btn btn-ghost btn-sm" onclick="toggleVersions()">${icon('clock')}版本${st.versions.length ? ` (${st.versions.length})` : ''}</button>
            <a class="btn btn-ghost btn-sm" href="${esc(st.url)}" title="在当前标签页打开知识库页面">${icon('external')}打开</a>
            <button class="btn btn-primary btn-sm" id="entry-save" onclick="saveEditor()" ${st.saving || st.rebuilding ? 'disabled' : ''}>
              ${st.saving ? '保存中…' : st.rebuilding ? '重建中…' : `${icon('check')}保存并重建`}
            </button>
          </div>
        </div>
        ${st.lastRebuild ? `<div class="entry-ok">${icon('check')}已重建 ${st.lastRebuild.html || ''} 个页面，耗时 ${st.lastRebuild.seconds || '?'}s
          <a href="${esc(st.url)}">去知识库看看</a></div>` : ''}
        ${historyHtml()}
        <div class="entry-split">
          <div class="entry-col">
            <div class="entry-col-hd">Markdown</div>
            <textarea class="editor-pane" id="entry-body" spellcheck="false"
              oninput="onEditorInput(this.value)">${esc(st.body)}</textarea>
          </div>
          <div class="entry-col entry-preview-col">
            <div class="entry-col-hd">预览 <span>不含 frontmatter</span></div>
            <div class="preview-pane md" id="entry-preview">${mdToHtml(stripFrontmatter(st.body))}</div>
          </div>
        </div>
        ${diffHtml()}`
        : `<div class="empty" style="padding:80px 20px">${icon('edit')}<div>左边选一个词条开始编辑。</div></div>`}
    </section>
  </div>`;
}

function entryListHtml() {
  const st = state.editor;
  const q = st.q.trim().toLowerCase();
  const hit = x => !q || (x.title + x.path).toLowerCase().includes(q);
  const groups = (st.groups || [])
    .map(g => ({ label: g.label, dir: g.dir, items: (g.items || []).filter(hit) }))
    .filter(g => g.items.length);
  if (!groups.length) {
    return `<div class="pal-empty">${q ? '没有匹配的词条' : '还没有可编辑的词条'}</div>`;
  }
  return groups.map(g => `<div class="entry-group">
    <div class="entry-group-hd">${esc(g.label)}<i>${g.items.length}</i></div>
    ${g.items.map(x => `<button class="entry-item ${x.path === st.path ? 'on' : ''}" data-path="${esc(x.path)}"
      onclick="openEditorEntry(this.dataset.path)">
      <span class="entry-item-title">${esc(x.title)}</span>
      <span class="entry-item-meta">${x.chars} 字</span>
    </button>`).join('')}
  </div>`).join('');
}

function onEntrySearch(v) {
  state.editor.q = v;
  const box = $('#entry-list');
  if (box) box.innerHTML = entryListHtml();
}

async function ensureEditor() {
  const st = state.editor;
  if (st.loaded) return;
  try {
    const d = await api('/wiki/tree');
    st.groups = d.groups || [];
    st.items = st.groups.flatMap(g => g.items || []);
    st.loaded = true;
    // 支持 /editor?path=wiki/03-concepts/xxx.md 直接打开某一页（知识库「编辑本页」会带上）
    const want = new URLSearchParams(location.search).get('path') || '';
    if (want && !st.items.some(x => x.path === want)) {
      toast('这一页不支持网页编辑：人物走档案、战报走战报页、索引和 raw 是自动生成的', 'bad');
    }
    const target = (want && st.items.some(x => x.path === want)) ? want : (st.items[0]?.path || '');
    if (target && !st.path) await openEditorEntry(target, true);
  } catch (e) {
    st.error = e.message;
  }
  if (state.view === 'editor') renderPage();
}

async function openEditorEntry(path, silent = false) {
  const st = state.editor;
  if (!path) return;
  if (st.dirty && !silent && !confirm('当前词条有未保存的修改，确定丢弃并切换？')) return;
  st.loading = true;
  st.error = '';
  st.conflict = false;
  if (!silent) renderPage();
  try {
    const d = await api('/wiki/entry?path=' + encodeURIComponent(path));
    st.path = d.path;
    st.title = d.title;
    st.body = d.body || '';
    st.mtime = d.mtime;
    st.url = d.url;
    st.dirty = false;
    st.lastRebuild = null;
    st.diff = null;
    try {
      const vs = await api('/wiki/versions?path=' + encodeURIComponent(d.path));
      st.versions = vs.items || [];
    } catch { st.versions = []; }
    syncEditorUrl();
  } catch (e) {
    st.error = e.message;
  }
  st.loading = false;
  if (state.view === 'editor') renderPage();
}

/** 地址栏跟着当前词条走：/editor?path=xxx，刷新和分享都能直达。 */
function syncEditorUrl() {
  if (state.view !== 'editor' || !state.editor.path) return;
  try {
    history.replaceState(null, '', BASE + '/editor?path=' + encodeURIComponent(state.editor.path));
  } catch {}
}

function onEditorInput(v) {
  const st = state.editor;
  st.body = v;
  st.dirty = true;
  const prev = $('#entry-preview');
  if (prev) prev.innerHTML = mdToHtml(stripFrontmatter(v));
  const chars = $('#entry-chars');
  if (chars) chars.textContent = v.length;
  const badge = $('#entry-dirty');
  if (badge) { badge.textContent = '未保存'; badge.className = 'entry-state dirty'; }
}

async function reloadEditorEntry() {
  const st = state.editor;
  st.dirty = false;
  await openEditorEntry(st.path, true);
}

async function saveEditor() {
  const st = state.editor;
  if (!st.path || st.saving) return;
  st.saving = true;
  st.error = '';
  st.conflict = false;
  const btn = $('#entry-save');
  if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }

  try {
    const d = await api('/wiki/entry', {
      method: 'POST',
      body: { path: st.path, body: st.body, mtime: st.mtime },
    });
    await finishEditorSave(d, '词条已保存，正在重建知识库…');
  } catch (e) {
    st.saving = false;
    st.error = e.message;
    st.conflict = e.status === 409;
    renderPage();
    toast('保存失败：' + e.message, 'bad');
  }
}

/* ---------------- 版本历史与对比 ---------------- */

const fmtStamp = s => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s || '');
  return m ? `${m[2]}-${m[3]} ${m[4]}:${m[5]}` : (s || '');
};

function historyHtml() {
  const st = state.editor;
  if (!st.showVersions) return '';
  const rows = st.versions.length
    ? st.versions.map(v => `<div class="ver-row">
        <span class="ver-no">#${v.id}</span>
        <span class="ver-time">${esc(fmtStamp(v.saved_at))}</span>
        <span class="ver-meta">${v.chars} 字${v.saved_by ? ' · ' + esc(v.saved_by) : ''}</span>
        <span class="ver-acts">
          <button class="btn btn-ghost btn-sm" onclick="loadVersionDiff(${v.id})">对比</button>
          <button class="btn btn-ghost btn-sm" onclick="restoreVersion(${v.id})">恢复</button>
        </span>
      </div>`).join('')
    : `<div class="pal-empty">${st.versionsLoading ? '读取中…' : '还没有历史版本，保存一次就会留下第一条'}</div>`;
  return `<div class="entry-history">
    <div class="entry-history-hd"><b>版本历史</b>
      <span class="fs-11 faint">保存时自动记录，每个词条保留最近 20 版</span>
      <button class="icon-btn" style="margin-left:auto" onclick="toggleVersions()">${icon('x')}</button>
    </div>
    ${rows}
  </div>`;
}

function diffHtml() {
  const d = state.editor.diff;
  if (!d) return '';
  const lines = d.rows.map(r => `<div class="diff-line ${r.t === '+' ? 'add' : r.t === '-' ? 'del' : ''}">
      <span class="diff-sign">${r.t}</span><span class="diff-text">${esc(r.text) || '&nbsp;'}</span></div>`).join('');
  return `<div class="entry-diff">
    <div class="entry-history-hd"><b>#${d.against} ↔ 当前文件</b>
      <span class="fs-11 faint">${esc(fmtStamp(d.against_saved_at))} 的版本</span>
      <span class="diff-stat"><i class="add">+${d.added}</i><i class="del">−${d.removed}</i></span>
      <button class="icon-btn" style="margin-left:auto" onclick="closeDiff()">${icon('x')}</button>
    </div>
    <div class="diff-body">${lines}</div>
    ${d.truncated ? '<div class="diff-note">差异太长，只显示前 800 行</div>' : ''}
  </div>`;
}

async function toggleVersions() {
  const st = state.editor;
  st.showVersions = !st.showVersions;
  if (st.showVersions) await loadVersions();
  else renderPage();
}

async function loadVersions(silent = false) {
  const st = state.editor;
  if (!st.path) return;
  st.versionsLoading = true;
  if (!silent) renderPage();
  try {
    const d = await api('/wiki/versions?path=' + encodeURIComponent(st.path));
    st.versions = d.items || [];
  } catch (e) {
    st.versions = [];
    if (!silent) st.error = e.message;
  }
  st.versionsLoading = false;
  if (state.view === 'editor') renderPage();
}

async function loadVersionDiff(id) {
  const st = state.editor;
  if (!st.path) return;
  try {
    st.diff = await api(`/wiki/diff?path=${encodeURIComponent(st.path)}&against=${id}`);
    renderPage();
  } catch (e) {
    toast(e.message || '对比失败', 'bad');
  }
}

function closeDiff() {
  state.editor.diff = null;
  renderPage();
}

async function restoreVersion(id) {
  const st = state.editor;
  if (!st.path || st.restoring) return;
  if (st.dirty && !confirm('当前有未保存的修改，恢复会覆盖它们，继续？')) return;
  if (!confirm(`把 #${id} 这版恢复为当前内容？恢复后会自动重建知识库，并留下一条新的历史记录。`)) return;

  st.restoring = true;
  try {
    const d = await api('/wiki/entry/restore', {
      method: 'POST',
      body: { path: st.path, version_id: id, mtime: st.mtime },
    });
    st.restoring = false;
    st.diff = null;
    await finishEditorSave(d, `已恢复到 #${id}，正在重建知识库…`);
  } catch (e) {
    st.restoring = false;
    st.error = e.message;
    st.conflict = e.status === 409;
    renderPage();
    toast('恢复失败：' + e.message, 'bad');
  }
}

async function finishEditorSave(d, message) {
  const st = state.editor;
  st.mtime = d.mtime;
  st.title = d.title;
  st.url = d.url;
  st.dirty = false;
  st.saving = false;
  st.rebuilding = true;
  st.lastRebuild = null;
  st.versions = [];        // 刚存了一版，下次展开历史时重新拉
  renderPage();
  toast(message || '词条已保存，正在重建知识库…');

  try { await api('/ingest/rebuild', { method: 'POST' }); } catch {}
  const s = await waitRebuild();
  st.rebuilding = false;
  if (s && s.error) {
    st.error = '重建失败：' + s.error;
    toast('重建失败，稍后重试', 'bad');
  } else if (s) {
    st.lastRebuild = s;
    toast('知识库已更新');
  } else {
    st.error = '重建仍在后台进行，稍后刷新知识库查看';
    toast('重建仍在后台进行', 'bad');
  }
  if (st.showVersions) await loadVersions(true);
  if (state.view === 'editor') renderPage();
}


