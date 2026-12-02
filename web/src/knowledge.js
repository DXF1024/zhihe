/* ================= 问知识库 ================= */

const ASK_SAMPLES = [
  '谁是做 AI 短剧的？',
  '社区成员都来自哪些行业？',
  '社区里有哪些可对接的资源？',
  'AI 交付模式发生了什么变化？',
];

function viewAsk() {
  const st = state.ask;
  return `<div class="page-head-row">
    <div><h1 class="h1">问知识库</h1>
      <p class="page-sub">根据你有权访问的社区资料回答，并提供来源。资料不足时会明确说明。</p></div>
    <span class="badge b-person" style="margin-left:auto">仅成员可用 · 不编造</span>
  </div>

  <div class="ask-grid">
    <section class="card">
      <div class="card-hd"><h3>你的问题</h3>
        <div class="right"><span class="fs-11 faint">检索知识库 top 6 片段</span></div></div>
      <div class="card-bd">
        <div class="field">
          <textarea class="inp ask-input" id="ask-q" rows="3" maxlength="500"
            placeholder="例如：谁是做 AI 短剧的？" onkeydown="askKeydown(event)">${esc(st.question)}</textarea>
          <div class="field-hint">Enter 发送，Shift + Enter 换行。回答里的 [来源 N] 对应下方原文。</div>
        </div>
        <div class="ask-samples">
          ${ASK_SAMPLES.map(q => `<button class="chip" onclick="askSample(this.dataset.q)" data-q="${esc(q)}">${esc(q)}</button>`).join('')}
        </div>
        <button class="btn btn-primary btn-block" onclick="askKb()" ${st.loading ? 'disabled' : ''}>
          ${icon('spark')}${st.loading ? '检索并思考中…' : '提问'}
        </button>
        ${st.error ? `<div class="raw-banner" style="margin-top:12px"><div class="txt"><b>失败</b>：${esc(st.error)}</div></div>` : ''}
      </div>
    </section>

    <section class="card ask-answer-card">
      <div class="card-hd"><h3>回答</h3>
        <div class="right">${st.answer && !st.loading
          ? `<span class="fs-11 faint">${st.seconds ? st.seconds + 's' : ''}</span>`
          : ''}</div></div>
      <div class="card-bd">
        ${st.loading
          ? `<div class="ask-loading">${icon('clock')}<div>正在检索知识库并组织回答…</div></div>`
          : st.answer
            ? `<div class="ask-answer md">${citationHtml(st.answer, st.sources)}</div>
               ${st.sources.length ? `<div class="ask-src-head">${icon('book')}命中的原文 <span>${st.sources.length} 条</span></div>
               <div class="ask-sources">${st.sources.map((s, i) => `
                 <a class="ask-source" href="${esc(s.anchor || s.url)}" target="_blank" rel="noopener">
                   <span class="ask-source-no">${s.n || i + 1}</span>
                   <span class="ask-source-main"><b>${esc(s.title)}</b>
                     ${s.heading ? `<em class="ask-src-heading">${esc(s.heading)}</em>` : ''}
                     <small>${esc(s.quote || s.snippet || '')}</small></span>
                   <span class="ask-source-score">${s.score}</span>
                 </a>`).join('')}</div>`
               : `<div class="ask-no-src">这次没有命中任何原文，回答只是提示信息。</div>`}`
            : `<div class="empty" style="padding:56px 20px">${icon('spark')}
                 <div>问一个知识库里真实存在的人和事。<br>答不上来时，它会说「没有找到」，而不是硬编。</div></div>`}
      </div>
    </section>
  </div>`;
}

function askSample(q) {
  state.ask.question = q;
  renderPage();
  const el = $('#ask-q');
  if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}

/** 把回答里的 [来源 N] 变成可点的深链，点开直达原文那一句。 */
function citationHtml(text, sources) {
  const html = mdToHtml(text);
  if (!sources.length) return html;
  return html.replace(/\[来源\s*(\d+)\]/g, (m, n) => {
    const s = sources[Number(n) - 1];
    if (!s) return m;
    return `<a class="cite" href="${esc(s.anchor || s.url)}" target="_blank" rel="noopener"
      title="${esc(s.title)}${s.heading ? ' › ' + esc(s.heading) : ''}">${m}</a>`;
  });
}

function askKeydown(e) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    askKb();
  }
}

async function askKb() {
  const st = state.ask;
  const q = ($('#ask-q')?.value || st.question || '').trim();
  if (q.length < 2) { toast('问题太短，至少写两个字', 'bad'); return; }
  st.question = q;
  st.loading = true;
  st.error = '';
  st.answer = '';
  st.sources = [];
  renderPage();
  try {
    const d = await api('/ask', { method: 'POST', body: { question: q, top_k: 6 } });
    st.answer = d.answer || '';
    st.sources = d.sources || [];
    st.seconds = d.seconds || 0;
  } catch (e) {
    st.error = e.message;
  } finally {
    st.loading = false;
    renderPage();
    if (!st.error) setTimeout(() => $('#ask-q')?.focus(), 30);
  }
}

/* ================= 词条编辑 ================= */

const stripFrontmatter = md => String(md || '').replace(/^---\s*\n[\s\S]*?\n---\s*\n/, '');

/* ================= 视图：转写原文（仅管理员，只读查看） ================= */
function transcriptGroups() {
  return (state.transcripts.groups || []).filter(g => String(g.dir || '').startsWith('raw/'));
}

function transcriptItems() {
  return transcriptGroups().flatMap(g => g.items || []);
}

function viewTranscripts() {
  const st = state.transcripts;
  if (!st.loaded) {
    return `<div class="page-head-row"><div><h1 class="h1">转写原文</h1>
      <p class="page-sub">原始层转写，只对管理员可见；原文默认仅管理员可见，授权后成员也可访问。</p></div></div>
      <section class="card"><div class="empty">${icon('clock')}<div>${st.error ? '加载失败：' + esc(st.error) : '读取转写列表…'}</div></div></section>`;
  }
  const items = transcriptItems();
  return `<div class="page-head-row">
    <div><h1 class="h1">转写原文</h1>
      <p class="page-sub">这里是 vault 的 raw 层：默认仅管理员可见，授权后成员也可访问。需要勘误点「去编辑」，保存会留 .bak 和版本历史。</p></div>
    <span class="badge b-gray" style="margin-left:auto">${items.length} 份转写</span>
  </div>
  <div class="entry-editor">
    <aside class="card entry-side">
      <div class="entry-search">${icon('search')}
        <input class="inp" id="tr-q" placeholder="搜索转写…" value="${esc(st.q)}" oninput="onTranscriptSearch(this.value)">
      </div>
      <div class="entry-list">${transcriptListHtml()}</div>
    </aside>
    <section class="card entry-main">
      ${st.path ? `
        <div class="entry-bar">
          <div class="entry-id"><b>${esc(st.title)}</b>
            <span class="mono">${esc(st.path)} · ${st.body.length} 字</span></div>
          <div class="entry-actions">
            <button class="btn btn-ghost btn-sm" onclick="editTranscript()">${icon('edit')}去编辑</button>
            <button class="btn btn-ghost btn-sm" onclick="reloadTranscript()">${icon('refresh')}重新载入</button>
          </div>
        </div>
        <div class="preview-pane md" style="padding:26px 30px">${mdToHtml(stripFrontmatter(st.body))}</div>`
        : `<div class="empty" style="padding:80px 20px">${icon('file')}<div>左边选一份转写查看。</div></div>`}
    </section>
  </div>`;
}

function transcriptListHtml() {
  const st = state.transcripts;
  const q = (st.q || '').trim().toLowerCase();
  const hit = x => !q || (x.title + x.path).toLowerCase().includes(q);
  const groups = transcriptGroups()
    .map(g => ({ ...g, items: (g.items || []).filter(hit) }))
    .filter(g => g.items.length);
  if (!groups.length) return `<div class="pal-empty">${q ? '没有匹配的转写' : '还没有转写'}</div>`;
  return groups.map(g => `<div class="entry-group">
    <div class="entry-group-hd">${esc(g.label)}<i>${g.items.length}</i></div>
    ${g.items.map(x => `<button class="entry-item ${x.path === st.path ? 'on' : ''}" data-path="${esc(x.path)}"
      onclick="openTranscript(this.dataset.path)">
      <span class="entry-item-title">${esc(x.title)}</span>
      <span class="entry-item-meta">${x.chars} 字</span>
    </button>`).join('')}
  </div>`).join('');
}

function onTranscriptSearch(v) {
  state.transcripts.q = v;
  const box = $('#tr-q');
  if (box) box.closest('.entry-side').querySelector('.entry-list').innerHTML = transcriptListHtml();
}

async function ensureTranscripts() {
  const st = state.transcripts;
  if (st.loaded) return;
  try {
    const d = await api('/wiki/tree');
    st.groups = d.groups || [];
    st.loaded = true;
  } catch (e) {
    st.error = e.message;
  }
  if (state.view === 'transcripts') renderPage();
}

async function openTranscript(path) {
  const st = state.transcripts;
  if (!path) return;
  st.path = path;
  st.error = '';
  renderPage();
  try {
    const d = await api('/wiki/entry?path=' + encodeURIComponent(path));
    st.title = d.title;
    st.body = d.body || '';
  } catch (e) {
    st.error = e.message;
  }
  if (state.view === 'transcripts') renderPage();
}

async function reloadTranscript() {
  if (state.transcripts.path) await openTranscript(state.transcripts.path);
}

function editTranscript() {
  const path = state.transcripts.path;
  if (!path) return;
  go('editor');
  openEditorEntry(path);
}

