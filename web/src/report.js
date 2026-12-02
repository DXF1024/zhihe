/* ================= 战报生成 ================= */

const TONES = [
  ['wechat', '公众号推文', '正式可发布，带小标题与金句'],
  ['moments', '朋友圈短文', '300 字左右，适合配九宫格'],
  ['memo', '内部纪要', '条目式，方便管理员存档'],
];

/** 极简 markdown 渲染：只覆盖战报会用到的语法，够用且不引第三方库。 */
function mdToHtml(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  let html = '';
  let list = null;
  let buf = [];
  let quote = [];

  const inline = s => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');

  const flushPara = () => {
    if (!buf.length) return;
    // 模型偶尔用独占一行的 `**短句**` 代替 `## 小标题`，直接当段落会塌成一整片。
    // 满足「只有一个加粗片段 + 不超过 40 字 + 没有句末标点」就升级成小标题。
    const only = buf.length === 1 ? /^\*\*([^*]+)\*\*$/.exec(buf[0]) : null;
    if (only && only[1].length <= 40 && !/[。！？；]$/.test(only[1])) {
      html += `<h2>${inline(only[1])}</h2>`;
    } else {
      html += `<p>${inline(buf.join(' '))}</p>`;
    }
    buf = [];
  };
  const flushList = () => { if (list) { html += `</${list}>`; list = null; } };
  const flushQuote = () => {
    if (quote.length) { html += `<blockquote>${quote.map(inline).join('<br>')}</blockquote>`; quote = []; }
  };
  const flushAll = () => { flushPara(); flushList(); flushQuote(); };

  for (const raw of lines) {
    const t = raw.trim();
    if (!t) { flushAll(); continue; }

    let m;
    if ((m = t.match(/^(#{1,4})\s+(.*)$/))) {
      flushAll();
      // body 里不该出现一级标题（它在 title 字段），真出现了就降成 h2，避免一页两个 h1
      const lv = m[1].length === 1 ? 2 : Math.min(m[1].length, 5);
      html += `<h${lv}>${inline(m[2])}</h${lv}>`;
      continue;
    }
    if (/^([-*_])\1{2,}$/.test(t)) { flushAll(); html += '<hr>'; continue; }
    if ((m = t.match(/^>\s?(.*)$/))) {
      flushPara(); flushList();
      quote.push(m[1]);
      continue;
    }
    if ((m = t.match(/^[-*+]\s+(.*)$/))) {
      flushPara(); flushQuote();
      if (list !== 'ul') { flushList(); html += '<ul>'; list = 'ul'; }
      html += `<li>${inline(m[1])}</li>`;
      continue;
    }
    if ((m = t.match(/^\d+[.)]\s+(.*)$/))) {
      flushPara(); flushQuote();
      if (list !== 'ol') { flushList(); html += '<ol>'; list = 'ol'; }
      html += `<li>${inline(m[1])}</li>`;
      continue;
    }
    flushList(); flushQuote();
    buf.push(t);
  }
  flushAll();
  return html;
}

function viewReport() {
  const st = state.report;
  const r = st.result;
  const ev = st.events.find(e => e.file === st.event);
  const toneLabel = (TONES.find(t => t[0] === st.tone) || TONES[0])[1];

  const skeleton = `<div class="article">
    <div class="sk" style="width:78%;height:26px"></div>
    <div class="sk" style="width:42%;height:11px;margin-top:16px"></div>
    <div class="sk" style="width:100%;margin-top:20px"></div><div class="sk" style="width:96%"></div>
    <div class="sk" style="width:88%"></div>
    <div class="sk" style="width:54%;height:18px;margin-top:24px"></div>
    <div class="sk" style="width:100%"></div><div class="sk" style="width:94%"></div>
    <div class="sk" style="width:100%;height:56px;margin-top:22px"></div>
    <div class="sk" style="width:92%"></div><div class="sk" style="width:74%"></div>
  </div>`;

  const notes = (r && r.notes) || [];
  const quotes = (r && r.quotes) || [];
  const metaLine = r && r.event
    ? [r.event.date, (r.event.location || '').split('·')[0].split('，')[0], `到场 ${r.event.attendees} 人`]
        .filter(Boolean).map(esc).join('　·　')
    : '';

  return `<div class="page-head-row"><div><h1 class="h1">战报生成</h1>
    <p class="page-sub">活动结束两小时内发出去的复盘，比一周后的总结更有传播力。</p></div></div>

  <div class="report-grid">
    <section class="card">
      <div class="card-hd"><h3>生成设置</h3>
        ${ev ? `<div class="right"><span class="fs-11 faint">${ev.attendees} 位参会者</span></div>` : ''}</div>
      <div class="card-bd">
        <div class="field"><label>数据来源 <span class="opt">${(st.sources || []).length} 个来源</span></label>
          <select class="inp" onchange="setReportSource(this.value)">
            ${(() => {
              const sources = st.sources || [];
              if (!sources.length) return `<option value="">还没有可用的活动或转写</option>`;
              const fmt = (s) => {
                if (s.kind === 'event') {
                  const t = String(s.title || '').replace(/^\d{4}-\d{2}-\d{2}\s*/, '');
                  return `${s.date ? s.date + ' ' : ''}${t}${s.attendees ? `（${s.attendees} 位参会者）` : ''}`;
                }
                return `仅转写 · ${s.title}${s.speakers && s.speakers.length ? '：' + s.speakers.join('、') : ''}`;
              };
              const events = sources.filter(s => s.kind === 'event');
              const trans = sources.filter(s => s.kind !== 'event');
              return (events.length ? `<optgroup label="活动纪要（推荐）">${events.map(s => `<option value="${esc(s.value)}" ${st.source === s.value ? 'selected' : ''}>${esc(fmt(s))}</option>`).join('')}</optgroup>` : '')
                + (trans.length ? `<optgroup label="只有转写的场次">${trans.map(s => `<option value="${esc(s.value)}" ${st.source === s.value ? 'selected' : ''}>${esc(fmt(s))}</option>`).join('')}</optgroup>` : '');
            })()}
          </select>
          <div class="field-hint">${(() => {
            const sel = (st.sources || []).find(s => s.value === st.source);
            if (!sel) return '选一个数据来源';
            if (sel.kind === 'event') return `活动纪要约 ${Math.round((sel.chars || 0) / 1000)}k 字，加上参会者档案与需求；素材不足时可勾选概念词条。`;
            return `这一天有 ${sel.files || 0} 段转写、约 ${Math.round((sel.chars || 0) / 1000)}k 字。适合活动纪要还没整理出来的情况。`;
          })()}</div>
        </div>

        <div class="field"><label>附带素材</label>
          <label class="chk"><input type="checkbox" ${st.includeNeeds ? 'checked' : ''} onchange="toggleReportFlag('includeNeeds', this.checked)"> 需求大厅里还没被接住的需求</label>
          <label class="chk"><input type="checkbox" ${st.includeConcepts ? 'checked' : ''} onchange="toggleReportFlag('includeConcepts', this.checked)"> 素材里提到的概念词条（会多花一点 token）</label>
        </div>

        <div class="field"><label>文体</label>
          <div class="tone-list">
            ${TONES.map(([k, t, d]) => `<div class="tone ${st.tone === k ? 'on' : ''}" onclick="setReportTone('${k}')">
              <div class="rk"></div><div><b>${t}</b><span>${d}</span></div></div>`).join('')}
          </div>
        </div>

        <button class="btn btn-primary btn-block" onclick="genReport()" ${st.loading || !(st.sources || []).length ? 'disabled' : ''}>
          ${icon('spark')}${st.loading ? `正在生成 ${st.elapsed}s` : '生成本期战报'}
        </button>

        ${st.error ? `<div class="raw-banner" style="margin-top:12px"><div class="txt"><b>失败</b>：${esc(st.error)}</div></div>` : ''}

        <div class="hint mt-8">
          读取活动纪要、参会者档案与需求大厅，约 8–20 秒。<br>
          生成后先预览、复制；确认无误再点「存进知识库」，会写入 wiki/04-reports 并重建站点。
        </div>
      </div>
    </section>

    <section class="card report-preview">
      <div class="rp-head">
        <span>预览 · ${toneLabel}</span>
        ${st.loading ? `<span style="margin-left:auto;color:var(--muted)">${icon('clock')}生成中…</span>`
          : r ? `<span class="ok">${icon('check')}已生成</span>` : ''}
      </div>

      ${st.loading ? skeleton
        : r ? `<div class="article" id="report-article">
            ${st.tone === 'moments' ? '' : `<h1>${esc(r.title)}</h1>`}
            ${st.tone !== 'moments' && metaLine ? `<div class="art-meta">${metaLine}</div>` : ''}
            ${mdToHtml(r.body)}
            <div class="art-foot">本文由 AI 从活动纪要与参会者档案聚合生成${r.event ? `，来源：${esc(r.event.title)} 录音转写` : ''}。
所有金额、订单量、团队规模均为与会者当场自述，未经第三方核实，发布前请人工确认。</div>
          </div>

          ${(notes.length || quotes.length) ? `<div class="rp-check">
            <div class="rp-check-hd">${icon('check')}发布前核对
              <span class="fs-11 faint">${notes.length} 条待核实 · ${quotes.length} 处引用</span></div>
            <div class="rp-check-bd">
              ${notes.map(n => `<div class="rp-note">${esc(n)}</div>`).join('')}
              ${quotes.map(q => `<div class="rp-quote">「${esc(q.text)}」<span class="fs-11 faint">—— ${esc(q.from || '未具名')}</span></div>`).join('')}
            </div>
          </div>` : ''}

          <div class="card-bd" style="border-top:1px solid var(--line);">
            ${st.archive ? `<div class="report-archive">
              ${icon('check')}已归档：<a href="${esc(st.archive.url)}">${esc(st.archive.title)}</a>
              <span>${st.rebuilding ? '正在重建知识库…' : '知识库里已可访问'}</span>
            </div>` : ''}
            ${st.archiveError ? `<div class="raw-banner" style="margin-bottom:12px"><div class="txt"><b>归档失败</b>：${esc(st.archiveError)}</div></div>` : ''}
            <div style="display:flex;gap:9px;flex-wrap:wrap;align-items:center">
              <div class="gen-meta" style="border:0;padding:0;margin:0">
                <span>${r.words} 字</span><span>·</span><span>耗时 ${r.seconds}s</span>
                ${r.stats ? `<span>·</span><span>素材 ${r.stats.briefs} 位参会者 + ${r.stats.needs} 条需求</span>` : ''}
              </div>
              <div class="row" style="margin-left:auto;flex-wrap:wrap">
                <button class="btn btn-ghost btn-sm" onclick="downloadReport()">${icon('download')}下载 .md</button>
                <button class="btn btn-ghost btn-sm" onclick="copyReportMd()">${icon('copy')}Markdown</button>
                <button class="btn btn-ghost btn-sm" onclick="copyReportRich()">${icon('copy')}复制全文</button>
                <button class="btn btn-primary btn-sm" onclick="archiveReport()"
                  ${st.archiving || st.rebuilding || st.archive ? 'disabled' : ''}>
                  ${icon('book')}${st.archiving ? '正在写入…' : st.rebuilding ? '重建中…' : st.archive ? '已归档' : '存进知识库'}
                </button>
              </div>
            </div>
          </div>`
        : `<div class="empty" style="padding:90px 20px">${icon('file')}<div>选一个活动、一种文体，生成一篇可以直接发布的战报。<br>金句、观点、数字都会从知识库里抽取，不会编造。</div></div>`}
    </section>
  </div>`;
}

async function ensureReport(force = false) {
  const st = state.report;
  if (st.loaded && !force) return;
  try {
    const d = await api('/report/events');
    st.events = d.events || [];
    st.sources = d.sources || [];
    st.tones = d.tones || {};
    st.loaded = true;
    // localStorage 里可能还存着上一场活动的文件名（已改名/删除），
    // 或者选了「仅转写」的日期但转写被删；都要切到现存的数据源。
    const keep = st.sources.some(s => s.value === st.source);
    if (!keep) {
      const oldSource = st.source || st.event;
      const first = st.sources.find(s => s.kind === 'event') || st.sources[0];
      st.source = first ? first.value : '';
      st.event = first && first.kind === 'event' ? first.file : '';
      st.result = null;
      st.archive = null;
      st.archiveError = '';
      if (oldSource && st.source) toast('原来的数据源已经不在知识库，已切到现有的最近一档');
    } else {
      const sel = st.sources.find(s => s.value === st.source);
      st.event = sel && sel.kind === 'event' ? sel.file : '';
    }
    saveReport();
  } catch (e) {
    st.error = e.message;
  }
  if (state.view === 'report') renderPage();
}

function setReportSource(v) {
  const st = state.report;
  st.source = v;
  const sel = (st.sources || []).find(s => s.value === v);
  st.event = sel && sel.kind === 'event' ? sel.file : '';
  st.result = null;
  st.error = null;
  st.archive = null;
  st.archiveError = '';
  st.rebuilding = false;
  saveReport();
  renderPage();
}

function setReportEvent(v) {
  setReportSource('event:' + v);
}

function toggleReportFlag(key, checked) {
  state.report[key] = !!checked;
  saveReport();
}

function setReportTone(k) {
  state.report.tone = k;
  state.report.result = null;
  state.report.error = null;
  state.report.archive = null;
  state.report.archiveError = '';
  state.report.rebuilding = false;
  saveReport();
  renderPage();
}

let reportTimer = null;

async function genReport() {
  const st = state.report;
  // 活动可能刚被改名/删除：先确认选中的活动还在，不在就重新拉一次并切到现存活动
  if (!st.source || !(st.sources || []).some(s => s.value === st.source)) {
    await ensureReport(true);
    if (!(st.sources || []).length) {
      toast('知识库里还没有活动纪要，也没有可用的转写', 'bad');
      return;
    }
    if (!st.source) { toast('先选一个数据来源', 'bad'); return; }
    toast('原来的数据源不在了，已切到现有的最近一档，请确认后再生成');
  }

  st.loading = true;
  st.error = null;
  st.result = null;
  st.elapsed = 0;
  st.startedAt = Date.now();
  const payload = {
    source: st.source || (st.event ? 'event:' + st.event : ''),
    tone: st.tone,
    include_needs: st.includeNeeds !== false,
    include_concepts: !!st.includeConcepts,
  };
  st.archive = null;
  st.archiveError = '';
  st.rebuilding = false;
  renderPage();

  // 生成要十几秒，不给个跳动的秒数会以为卡死了。
  clearInterval(reportTimer);
  reportTimer = setInterval(() => {
    st.elapsed = Math.round((Date.now() - st.startedAt) / 1000);
    const btn = document.querySelector('.report-grid .btn-block');
    if (btn) btn.innerHTML = `${icon('spark')}正在生成 ${st.elapsed}s`;
  }, 1000);

  try {
    const r = await api('/report/generate', { method: 'POST', body: payload });
    st.result = r;
    saveReport();
    toast(`生成完成，${r.words} 字`);
  } catch (e) {
    st.error = e.message;
    toast('生成失败：' + e.message, 'bad');
    // 选中的活动刚被改名/删除：刷新列表并切到现存活动，避免一直 404
    if ((e.message || '').includes('找不到这个活动')) {
      await ensureReport(true);
      st.error = '';
    }
  } finally {
    clearInterval(reportTimer);
    st.loading = false;
    renderPage();
  }
}

async function archiveReport() {
  const st = state.report;
  const r = st.result;
  if (!r || st.archiving || st.rebuilding || st.archive) return;
  st.archiving = true;
  st.archiveError = '';
  renderPage();
  try {
    const sel = (st.sources || []).find(s => s.value === st.source) || {};
    const d = await api('/report/save', {
      method: 'POST',
      body: {
        event: st.event, title: r.title, body: r.body, tone: st.tone,
        date: sel.date || '', source: st.source,
      },
    });
    st.archive = d;
    st.archiving = false;
    st.rebuilding = true;
    renderPage();
    toast('已写入知识库，正在重建站点…');

    try { await api('/ingest/rebuild', { method: 'POST' }); } catch {}
    const s = await waitRebuild();
    st.rebuilding = false;
    if (s && s.error) {
      st.archiveError = '文件已写入，但站点重建失败：' + s.error;
      toast('重建失败，文件已保存', 'bad');
    } else if (s) {
      toast('战报已归档，知识库里可以看了');
    } else {
      st.archiveError = '文件已写入，重建仍在后台进行，稍后刷新知识库查看';
    }
    renderPage();
  } catch (e) {
    st.archiving = false;
    st.archiveError = e.message;
    renderPage();
    toast('归档失败：' + e.message, 'bad');
  }
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;top:-1000px';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch {}
  ta.remove();
}

/** 公众号后台只认富文本，粘纯文本会把小标题和金句全丢掉。 */
async function copyReportRich() {
  const el = $('#report-article');
  if (!el) { toast('还没有生成内容', 'bad'); return; }

  // 一层：异步剪贴板，带 text/html 才能保住小标题与引用块
  try {
    await navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([el.innerHTML], { type: 'text/html' }),
      'text/plain': new Blob([el.innerText], { type: 'text/plain' }),
    })]);
    toast('已复制，可直接粘到公众号后台');
    return;
  } catch {}

  // 二层：选中 + execCommand。老 API，但复制的是真实选区，格式一样保得住。
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    const ok = document.execCommand('copy');
    sel.removeAllRanges();
    if (ok) { toast('已复制，可直接粘到公众号后台'); return; }
  } catch {}

  // 三层：纯文本，格式丢了但至少内容在
  copyText(el.innerText);
  toast('已复制为纯文本');
}

function reportMarkdown() {
  const r = state.report.result;
  if (!r) return '';
  const meta = r.event ? [`> ${r.event.date}　${r.event.location || ''}　到场 ${r.event.attendees} 人`, ''].join('\n') : '';
  return `# ${r.title}\n\n${meta}${r.body}\n`;
}

function copyReportMd() {
  const md = reportMarkdown();
  if (!md) { toast('还没有生成内容', 'bad'); return; }
  copyText(md);
  toast('已复制 Markdown 原文');
}

function downloadReport() {
  const r = state.report.result;
  if (!r) { toast('还没有生成内容', 'bad'); return; }
  const md = reportMarkdown();
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  const safe = `${r.event ? r.event.date + ' ' : ''}${r.title}`.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
  a.href = URL.createObjectURL(blob);
  a.download = `${safe}.md`;
  // 必须挂进文档再点，游离节点的 click 在部分浏览器不会触发下载
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  toast('已下载');
}

