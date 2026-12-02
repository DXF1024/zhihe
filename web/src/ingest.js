/* ================= 视图：知识入库 ================= */
function viewIngest() {
  const st = state.ingest;
  const configured = st.configured;

  return `
  <div class="page-head-row">
    <div><h1 class="h1">知识入库</h1><p class="page-sub">保存原文 → AI 整理 → 审核来源、写入位置与差异 → 发布词条。</p></div>
    <span class="badge ${configured ? 'b-person' : 'b-red'}" style="margin-left:auto">
      ${configured ? '● 智能服务可用' : '● 智能服务暂不可用'}
    </span>
  </div>

  ${st.rebuilding ? `<div class="raw-banner" style="margin-bottom:16px">
    <div class="txt"><b>正在重建知识库</b>：词条已写入知识库，站点正在重新生成，约需 1–2 分钟。
    完成后会自动提示，期间可以去别的页面。</div>
  </div>` : ''}

  <div class="ingest-grid">
    <section class="card">
      <div class="card-hd"><h3>① 上传转写文件</h3>
        <div class="right"><span class="fs-11 faint">.md / .txt</span></div></div>
      <div class="card-bd">
        <label class="upload-box" id="upload-box"
               ondragover="event.preventDefault();this.classList.add('on')"
               ondragleave="this.classList.remove('on')"
               ondrop="onTranscriptDrop(event)">
          ${icon('upload')}
          <div class="upload-title">把转写文件拖进来，或 <b>点这里选择文件</b></div>
          <div class="upload-sub">支持 .md / .txt（500KB 内）。点击保存或整理后，原文件与原文会保存在服务器。</div>
          <input type="file" id="ingest-file" accept=".md,.txt,.markdown,text/markdown,text/plain" hidden onchange="onTranscriptFile(this)">
        </label>
        ${st.fileName ? `<div class="upload-file">${icon('file')}
          <span class="name">${esc(st.fileName)}</span>
          <i>${st.text.length} 字</i>
          <button class="btn btn-ghost btn-sm" onclick="clearIngestFile()">移除</button>
        </div>` : ''}
        <div class="ingest-row">
          <div class="field"><label>材料标题</label><input class="inp" value="${esc(st.sourceTitle)}" placeholder="例如：社区成员的项目介绍" oninput="state.ingest.sourceTitle=this.value"></div>
          <div class="field"><label>原文归档分类</label><select class="inp" onchange="state.ingest.kind=this.value"><option value="transcript" ${st.kind==='transcript'?'selected':''}>转写原文 · raw/01-transcripts</option><option value="note" ${st.kind==='note'?'selected':''}>手记 / 补充说明 · raw/05-manual-notes</option></select></div>
        </div>
        <div class="field"><label>材料发生日期（选填，不等于导入时间）</label><input class="inp" type="date" value="${esc(st.occurredOn)}" oninput="state.ingest.occurredOn=this.value"></div>
        <div class="ingest-row">
          <div class="field"><label>关联活动（选填，留空为无关联活动）</label><input class="inp" value="${esc(st.event)}" placeholder="例如：春季创作交流会" oninput="state.ingest.event=this.value"></div>
          <div class="field"><label>发言人</label><input class="inp" value="${esc(st.speaker)}" placeholder="留空则从转写里判断" oninput="state.ingest.speaker=this.value"></div>
        </div>
        <div class="field"><label>环节 / 主题 <span class="opt">选填，同一场同一个人会有多个环节</span></label>
          <input class="inp" value="${esc(st.segment)}" placeholder="例如：自我介绍 / 项目洽谈 / 圆桌讨论" oninput="state.ingest.segment=this.value">
          <div class="field-hint">每次导入独立归档，不会按姓名或日期合并、覆盖原文。</div>
        </div>
        <div class="field"><label>转写文本 <span class="opt">${st.text.length} 字</span></label>
          <textarea class="inp" rows="8" placeholder="上传文件会自动填到这里；也可以直接粘贴转写文本…" oninput="state.ingest.text=this.value;this.parentElement.querySelector('.opt').textContent=this.value.length+' 字';saveIngestSoon()">${esc(st.text)}</textarea>
        </div>
        <button class="btn btn-ghost btn-block" onclick="saveSourceOnly()" ${st.loading ? 'disabled' : ''}>仅保存原始材料</button>
        <button class="btn btn-primary btn-block" onclick="runExtract()" ${st.loading ? 'disabled' : ''}>
          ${icon('spark')}${st.loading ? '正在整理资料…' : '保存原文并开始 AI 整理'}
        </button>
        ${!configured ? `<div class="hint mt-8">智能服务暂不可用，请联系管理员。</div>` : ''}
        ${st.error ? `<div class="raw-banner" style="margin-top:12px"><div class="txt"><b>失败</b>：${esc(st.error)}</div></div>` : ''}
      </div>
    </section>

    <section class="card">
      <div class="card-hd"><h3>② 处理台</h3><div class="right"><span class="badge b-gray">智能整理</span></div></div>
      <div class="card-bd">
        ${st.current && st.current.drafts.length
          ? `<div class="fs-12 muted" style="line-height:1.8;margin-bottom:10px">${esc(st.current.speaker || '未指定发言人')} · ${esc(st.current.event || '无关联活动')}${st.current.segment ? ' · ' + esc(st.current.segment) : ''}</div>
             <div class="fs-12 muted" style="line-height:1.8;margin-bottom:14px">${esc(st.summary)}</div>
             <div class="steps">${st.current.drafts.map((d, i) => `<div class="step done"><div class="sd">${icon('check')}</div><span>${esc(d.title)}　<span class="fs-11 faint">${esc(d.path)}</span></span></div>`).join('')}</div>
             <div class="hint mt-8">已经放进草稿箱，可以继续上传下一个人的转写，最后一起写入知识库。</div>`
          : `<div class="console-empty" style="height:300px">整理完成后，这里会显示<br>整理出的词条草稿与目标位置</div>`}
      </div>
    </section>
  </div>

  ${(st.box || []).length ? `<section class="card drafts">
    <div class="card-hd"><h3>③ 草稿箱</h3>
      <div class="right"><span class="fs-11 faint">${st.box.length} 组 · ${st.box.reduce((n, g) => n + g.drafts.length, 0)} 条</span>
        <button class="btn btn-ghost btn-sm" onclick="publishBox(true)" ${st.rebuilding ? 'disabled' : ''}>预演全部</button>
        <button class="btn btn-primary btn-sm" onclick="publishBox(false)" ${st.rebuilding ? 'disabled' : ''}>
          ${st.rebuilding ? '写入并重建中…' : `${icon('check')}全部写入知识库`}
        </button></div></div>
    <div class="card-bd" style="padding:10px 20px;border-bottom:1px solid var(--line)">
      <div class="hint">
        每份材料一组草稿，可攒多组后一起写入。<b>预演</b>只检查会写哪些文件、有没有被安全保护拦下；
        <b>全部写入</b>会写进知识库并自动重建，原来那份自动备份成 <code>.md.bak</code>。
        原文和草稿保存在服务器，刷新后可恢复。勾选需要发布的词条，并审核目标位置与修改差异；未勾选项继续保留。
      </div>
    </div>
    <div class="draft-list">
      ${st.box.map(g => `<div class="draft">
        <div class="draft-main">
          <div class="draft-top">
            <span class="badge b-person">${esc(g.speaker || '未指定发言人')}</span>
            <span class="badge b-gray">${esc(g.event || '无关联活动')}${g.segment ? ' · ' + esc(g.segment) : ''}</span>
            <span class="draft-title">${g.drafts.length} 条草稿</span>
            <span class="fs-11 faint" style="margin-left:auto">${g.createdAt ? new Date(g.createdAt).toLocaleString('zh-CN', { hour12: false }) : ''}</span>
          </div>
          <div class="hint">${g.raw_path ? '原文已归档：'+esc(g.raw_path) : '旧草稿缺少来源，请补交原文重新整理'}</div>
          ${g.drafts.map((d,i) => `<div class="draft-path">
            <label><input type="checkbox" ${d.selected!==false?'checked':''} onchange="editIngestDraft('${g.id}',${i},'selected',this.checked)"> ${esc(d.title)}</label>
            <select class="inp" onchange="moveIngestDraft('${g.id}',${i},this.value)">${Object.entries(INGEST_DESTINATIONS).map(([dir,label])=>`<option value="${dir}" ${d.path.startsWith(dir+'/')?'selected':''}>${label}</option>`).join('')}</select>
            <input class="inp" value="${esc(d.path.split('/').pop())}" aria-label="目标文件名" onchange="renameIngestDraft('${g.id}',${i},this.value)">
            <button class="btn btn-ghost btn-sm" onclick="previewIngestDraft('${g.id}',${i})">审核修改差异</button>
            <details><summary>编辑拟写入正文</summary><textarea class="inp" rows="12" onchange="editIngestDraft('${g.id}',${i},'body',this.value)">${esc(d.body)}</textarea></details>
          </div>`).join('')}
          <div class="row" style="gap:8px;margin-top:10px">
            <button class="btn btn-ghost btn-sm" onclick="publishBox(false, '${g.id}')" ${st.rebuilding ? 'disabled' : ''}>写入这组</button>
            <button class="btn btn-ghost btn-sm" onclick="removeDraftGroup('${g.id}')">暂时收起</button>
          </div>
        </div>
      </div>`).join('')}
    </div>
  </section>` : ''}
  <section class="card"><div class="card-hd"><h3>已保存的原始材料</h3></div><div class="card-bd">
  ${(st.sources||[]).map(src=>`<div class="draft-path">${esc(src.title)} · ${esc(src.event||'无关联活动')} · ${esc(({saved:'原文已保存',draft:'待审核草稿',published:'已发布'})[src.state]||src.state)}
    <button class="btn btn-ghost btn-sm" onclick="restoreIngestSource('${src.id}')">打开材料 / 恢复草稿</button>
    <a class="btn btn-ghost btn-sm" href="${API}/ingest/sources/${src.id}/original">下载原文件</a></div>`).join('') || '暂无已保存材料'}
  </div></section>`;
}

/* ---------------- 上传转写文件（只在浏览器里读，不上传服务器） ---------------- */

const INGEST_FILE_RE = /\.(md|markdown|txt)$/i;
const DATE_NAME_RE = /^(\d{4}-\d{2}-\d{2})[-_ ]?(.+)$/;

function onTranscriptDrop(e) {
  e.preventDefault();
  const box = $('#upload-box');
  if (box) box.classList.remove('on');
  const file = e.dataTransfer?.files?.[0];
  if (file) readTranscriptFile(file);
}

function onTranscriptFile(input) {
  const file = input?.files?.[0];
  if (file) readTranscriptFile(file);
  if (input) input.value = '';   // 允许重复选同一个文件
}

async function readTranscriptFile(file) {
  if (file.size > 500000) { toast("文件不能超过 500KB", "bad"); return; }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte);
  const originalBase64 = btoa(binary);
  if (!INGEST_FILE_RE.test(file.name)) {
    toast('只支持 .md / .txt 的转写文件', 'bad');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const st = state.ingest;
    const raw = String(reader.result || '');
    // 去掉开头的 YAML frontmatter（那是元数据，不是转写正文），顺便读出发言人/活动
    const fm = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
    let text = raw;
    let metaSpeaker = '', metaEvent = '';
    if (fm) {
      text = raw.slice(fm[0].length);
      const key = k => {
        const m = new RegExp('^' + k + ':\\s*(.+)$', 'm').exec(fm[1]);
        return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
      };
      metaSpeaker = key('speaker') || key('发言人') || '';
      metaEvent = key('event') || key('活动') || '';
    }
    st.originalBase64 = originalBase64;
    st.sourceId = "";
    st.sourceTitle = file.name.replace(INGEST_FILE_RE, "");
    st.text = text;
    st.fileName = file.name;
    st.material = '';                 // 不再依赖库里的素材
    const guess = guessFromFileName(file.name);
    st.speaker = metaSpeaker || guess.speaker || '';
    st.event = metaEvent || '';
    st.occurredOn = guess.date || '';
    saveIngest();
    renderPage();
    toast(`已读入 ${file.name}（${st.text.length} 字）`);
  };
  reader.onerror = () => toast('读取文件失败，换个编码试试', 'bad');
  reader.readAsText(file, 'utf-8');
}

/** 从 YYYY-MM-DD-发言人.md 格式的文件名提取日期和发言人 */
function guessFromFileName(name) {
  const stem = name.replace(INGEST_FILE_RE, '');
  const m = DATE_NAME_RE.exec(stem);
  if (!m) return {};
  const out = { date: m[1] };
  const who = m[2].trim();
  if (who && !who.includes('待确认')) out.speaker = who;
  return out;
}

function clearIngestFile() {
  const st = state.ingest;
  st.fileName = '';
  st.sourceId = ''; st.originalBase64 = '';
  st.text = '';
  saveIngest();
  renderPage();
}

/** 发布成功、离开入库页后清空输入区（活动/发言人保留，方便连续入库同一场）。 */
function clearIngestInputs() {
  const st = state.ingest;
  st.text = '';
  st.fileName = '';
  st.material = '';
  st.summary = '';
}

async function ensureIngest() {
  if (state.ingest.configured !== null) return;
  try {
    const s = await api('/ingest/status');
    state.ingest.configured = s.configured;
    state.ingest.materials = s.materials || [];
    await refreshIngestSources();
    for (const src of state.ingest.sources.filter(x=>x.state==='draft')) {
      const record=await api('/ingest/sources/'+src.id);
      addSourceGroup(record);
    }
  } catch (e) {
    state.ingest.configured = false;
    state.ingest.error = e.message;
  }
  if (state.view === 'ingest') renderPage();
}

const INGEST_DESTINATIONS = {'wiki/02-people':'人物档案','wiki/03-concepts':'概念词条','wiki/01-events':'活动纪要','wiki/04-entities':'项目 / 实体'};
async function refreshIngestSources() {
  state.ingest.sources=(await api('/ingest/sources')).items;
}
function addSourceGroup(src) {
  const group={id:'g-'+src.id, source_id:src.id, raw_path:src.raw_path, event:src.event, speaker:src.speaker, drafts:src.drafts||[], createdAt:Date.parse(src.created_at)};
  state.ingest.box=(state.ingest.box||[]).filter(g=>g.source_id!==src.id);
  if(group.drafts.length) state.ingest.box.push(group);
  return group;
}
async function restoreIngestSource(id) {
  try {
    const src=await api('/ingest/sources/'+id), st=state.ingest;
    st.sourceId=id; st.text=src.text; st.sourceTitle=src.title; st.event=src.event;
    st.speaker=src.speaker; st.kind=src.kind; st.occurredOn=src.occurred_on;
    st.fileName=src.filename; st.originalBase64='';
    addSourceGroup(src); saveIngest(); renderPage();
  } catch(e) {toast(e.message,'bad');}
}
async function persistIngestSource() {
  const st=state.ingest;
  if(st.sourceId) {
    const previous=await api('/ingest/sources/'+st.sourceId);
    if(previous.text===st.text && previous.title===st.sourceTitle && previous.event===st.event && previous.speaker===st.speaker && previous.kind===st.kind && previous.occurred_on===st.occurredOn) return previous;
  }
  const src=await api('/ingest/sources',{method:'POST',body:{text:st.text,title:st.sourceTitle||st.segment,event:st.event,speaker:st.speaker,kind:st.kind,occurred_on:st.occurredOn,filename:st.fileName,original_base64:st.originalBase64}});
  st.sourceId=src.id; st.sourceTitle=src.title;
  await refreshIngestSources();
  return src;
}
async function saveSourceOnly() {
  const st=state.ingest; st.loading=true;
  try {await persistIngestSource();toast('原文已保存，可在下方重新打开');}
  catch(e){toast(e.message,'bad');}
  st.loading=false;renderPage();
}
async function runExtract() {
  const st=state.ingest;
  if(!st.text.trim()){toast('先上传文件或粘贴文本','bad');return;}
  st.loading=true;st.error=null;renderPage();
  try {
    const src=await persistIngestSource();
    const res=await api('/ingest/extract',{method:'POST',body:{source_id:src.id}});
    const group=addSourceGroup({...src,drafts:res.drafts});
    st.current=group;st.summary=res.summary||'';
    st.text='';st.fileName='';st.originalBase64='';st.sourceId='';st.event='';st.speaker='';st.sourceTitle='';st.segment='';st.occurredOn='';
    await refreshIngestSources();saveIngest();toast('原文与草稿已保存，请审核写入位置');
  } catch(e){st.error=e.message+'；已保存材料可在下方重新打开';toast('整理未完成','bad');}
  st.loading=false;renderPage();
}
async function persistDraftGroup(g) {
  if(g.source_id) {
    const drafts=JSON.parse(JSON.stringify(g.drafts));
    g._save=(g._save||Promise.resolve()).catch(()=>{}).then(()=>api('/ingest/sources/'+g.source_id+'/drafts',{method:'PUT',body:{drafts}}));
    await g._save;
  }
  saveIngest();
}
async function editIngestDraft(id,i,key,value) {
  const g=state.ingest.box.find(g=>g.id===id);g.drafts[i][key]=value;
  try{await persistDraftGroup(g);}catch(e){toast('草稿保存失败：'+e.message,'bad');}
}
async function changeIngestPath(g,i,path) {
  const d=g.drafts[i]; d.path=path; d.base_hash=null; d.selected=false;
  await persistDraftGroup(g);renderPage();
  toast('目标已更改，请审核差异后重新勾选');
}
async function moveIngestDraft(id,i,dir) {
  const g=state.ingest.box.find(g=>g.id===id);
  try{await changeIngestPath(g,i,dir+'/'+g.drafts[i].path.split('/').pop());}catch(e){toast(e.message,'bad');}
}
async function renameIngestDraft(id,i,name) {
  if(!name.endsWith('.md')||/[\\/]/.test(name)){toast('请输入 .md 文件名，不包含目录','bad');return;}
  const g=state.ingest.box.find(g=>g.id===id);
  try{await changeIngestPath(g,i,g.drafts[i].path.split('/').slice(0,-1).join('/')+'/'+name);}catch(e){toast(e.message,'bad');}
}
async function previewIngestDraft(id,i) {
  const g=state.ingest.box.find(g=>g.id===id), d=g.drafts[i];
  try {
    const r=await api('/ingest/preview',{method:'POST',body:{drafts:[d]}});
    state.ingest.review={id,i,hash:r.items[0].base_hash};
    $('#overlays').innerHTML=`<div class="overlay"><div class="sheet-modal" role="dialog" aria-label="审核修改差异"><div class="sheet-hd"><div><h2>审核修改差异</h2><p>${esc(d.path)}</p></div><button class="btn btn-ghost" onclick="closeOverlay()">关闭</button></div><div class="sheet-bd"><p class="hint">减号是删除内容，加号是新增内容。确认目标和正文后，再勾选发布。</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:55vh;overflow:auto">${esc(r.items[0].diff||'内容没有变化')}</pre><button class="btn btn-primary" onclick="acceptIngestReview()">确认此版本差异</button></div></div></div>`;
  }catch(e){toast(e.message,'bad');}
}

async function acceptIngestReview() {
  const r=state.ingest.review, g=state.ingest.box.find(g=>g.id===r.id);
  g.drafts[r.i].base_hash=r.hash;
  try{await persistDraftGroup(g);closeOverlay();toast('已确认差异');}catch(e){toast(e.message,'bad');}
}

function removeDraftGroup(id) {
  state.ingest.box = (state.ingest.box || []).filter(g => g.id !== id);
  saveIngest();
  renderPage();
  toast('已从草稿箱移除');
}

function boxBatches(ids) {
  const groups = (state.ingest.box || []).filter(g => !ids || ids.includes(g.id));
  return groups.map(g => ({
    source_id: g.source_id || '', drafts: g.drafts.filter(d=>d.selected!==false), transcript: g.transcript || '', event: g.event || '',
    speaker: g.speaker || '', segment: g.segment || '',
  }));
}

async function publishBox(dryRun, gid = '') {
  const st = state.ingest;
  const ids = gid ? [gid] : null;
  const groups = (st.box || []).filter(g => !ids || ids.includes(g.id));
  if (!groups.length || !groups.some(g => g.drafts.length)) {
    toast('草稿箱是空的', 'bad');
    return;
  }

  try {
    for (const g of groups) {
      if (g.drafts.some(d=>d.selected!==false && d.base_hash===null)) throw new Error('修改目标后，请先审核差异');
      await persistDraftGroup(g);
    }
    const r = await api('/ingest/publish', {
      method: 'POST',
      body: { batches: boxBatches(ids), dry_run: dryRun, force: false },
    });

    if (dryRun) {
      showPublishResult(r, true);
      return;
    }

    // 写成功的组移出草稿箱；被安全保护拦下的组留在箱里，可以一键强制覆盖
    const parts = r.batches || [];
    const keep = [];
    st.forceBatches = [];
    groups.forEach((g, i) => {
      const part = parts[i] || { blocked: 0, failed: 0, results: [] };
      if (!part.blocked && !part.failed) return;   // 全写成功才移出草稿箱
      keep.push(g);
      const blockedDrafts = g.drafts.filter(d =>
        (part.results || []).some(x => x.path === d.path && x.action === 'blocked'));
      if (blockedDrafts.length) {
        st.forceBatches.push({
          source_id: g.source_id, event: g.event, speaker: g.speaker, segment: g.segment,
          transcript: g.transcript || '', drafts: blockedDrafts,
        });
      }
    });
    st.box = (st.box || []).filter(g => !groups.includes(g) || keep.includes(g));
    for(const g of groups.filter(g=>g.source_id)) addSourceGroup(await api('/ingest/sources/'+g.source_id));
    await refreshIngestSources();
    saveIngest();

    if (r.failed) toast(`${r.failed} 个文件没写成功，已留在草稿箱`, 'bad');
    if (r.written === 0) {
      showPublishResult(r, false);
      return;
    }

    st.rebuilding = true;
    st.rebuildStarted = Date.now();
    renderPage();
    toast(`已写入 ${r.written} 个文件，正在后台重建知识库…`);
    await api('/ingest/rebuild', { method: 'POST' });
    pollRebuild(r);
  } catch (e) {
    st.rebuilding = false;
    st.error = e.message;
    renderPage();
    toast('写入失败：' + e.message, 'bad');
  }
}

/** 强制覆盖被拦下的草稿：确认过内容没丢再点。 */
async function forcePublishBlocked() {
  const st = state.ingest;
  const batches = (st.forceBatches || []).filter(b => b.drafts && b.drafts.length);
  closeOverlay();
  if (!batches.length) return;
  try {
    const r = await api('/ingest/publish', { method: 'POST', body: { batches, force: true } });
    st.forceBatches = [];
    // 强制写成功后，把对应草稿从箱子里的组里摘掉
    const done = new Set((r.results || []).filter(x => x.written).map(x => x.path));
    st.box = (st.box || [])
      .map(g => ({ ...g, drafts: g.drafts.filter(d => !done.has(d.path)) }))
      .filter(g => g.drafts.length);
    saveIngest();
    if (r.written === 0) {
      showPublishResult(r, false);
      return;
    }
    st.rebuilding = true;
    st.rebuildStarted = Date.now();
    renderPage();
    toast(`已强制覆盖 ${r.written} 个文件，正在重建知识库…`);
    await api('/ingest/rebuild', { method: 'POST' });
    pollRebuild(r);
  } catch (e) {
    st.rebuilding = false;
    renderPage();
    toast('强制覆盖失败：' + e.message, 'bad');
  }
}

async function pollRebuild(publishResult) {
  const st = state.ingest;
  for (let i = 0; i < 150; i++) {
    await new Promise(r => setTimeout(r, 2000));
    try {
      const s = await api('/ingest/rebuild/status');
      if (!s.running && !s.pending) {
        st.rebuilding = false;
        st.current = null;
        st.summary = '';
        // 已经写进知识库，输入区清空；草稿箱里只剩被拦下的组
        clearIngestInputs();
        saveIngest();
        // 重建时会把 vault 的人物页同步进 members 表，这里重新拉一次，成员列表立刻能看到新人
        try { await loadWorkspace(); } catch {}
        renderPage();
        if (s.error) {
          toast('重建失败：' + s.error.slice(0, 120), 'bad');
        } else {
          showPublishResult(publishResult, false, s);
        }
        return;
      }
    } catch {}
  }
  st.rebuilding = false;
  renderPage();
  toast('重建仍在后台进行，稍后刷新知识库看看', 'bad');
}

/** 战报归档、词条编辑共用：触发重建后轮询到结束。 */
async function waitRebuild(maxTicks = 150) {
  for (let i = 0; i < maxTicks; i++) {
    await new Promise(r => setTimeout(r, 2000));
    try {
      const s = await api('/ingest/rebuild/status');
      if (!s.running) return s;
    } catch {}
  }
  return null;
}

function showPublishResult(r, isDryRun, rebuild) {
  const rows = r.results.map(x => {
    const blocked = x.action === 'blocked';
    const failed = x.action === 'error' || x.action === 'invalid';
    const icon24 = (blocked || failed) ? '⚠' : '✓';
    const color = (blocked || failed) ? 'var(--red)' : 'var(--ok)';
    const note = (blocked || failed) ? (x.reason || '没有写入')
      : x.action === 'new' ? '新建文件' : '覆盖已有文件（已备份 .md.bak）';
    return `<div style="display:flex;gap:9px;padding:9px 0;border-bottom:1px solid var(--line);align-items:flex-start">
      <span style="color:${color};font-weight:700;flex:none">${icon24}</span>
      <div style="min-width:0">
        <div class="fs-12" style="font-family:var(--mono);word-break:break-all">${esc(x.path)}</div>
        <div class="fs-11 faint" style="margin-top:2px">${esc(note)}</div>
      </div>
    </div>`;
  }).join('');

  const actionText = (a) => a === 'updated' ? '（同一环节勘误，已覆盖旧版，旧版在 .md.bak）'
    : a === 'appended' ? '（已追加到同一份文件末尾）'
    : a === 'unchanged' ? '（内容没变）' : a === 'new' ? '（新建）' : '';
  const rawParts = (r.batches || [])
    .filter(p => p && p.raw_path)
    .map(p => `<div class="source-note" style="margin-top:8px">${icon('file')}原始转写：${esc(p.raw_path)}${actionText(p.raw_action)}</div>`)
    .join('');
  const rawBlock = rawParts || (r.raw_path
    ? `<div class="source-note" style="margin-top:14px">${icon('file')}原始转写：${esc(r.raw_path)}${actionText(r.raw_action)}</div>`
    : '');

  const head = isDryRun ? '预演结果' : (r.written ? '写入完成' : '没有写入任何文件');
  const failed = r.failed || 0;
  const sub = isDryRun
    ? '这是预演，不会改动任何文件。确认无误后再点「全部写入知识库」。'
    : (r.written
      ? `写入 ${r.written} 个${r.blocked ? `，${r.blocked} 个被安全保护拦下` : ''}${failed ? `，${failed} 个写失败` : ''}（见下方 ⚠）。`
      : '下面这些条目没有写入成功，草稿仍在草稿箱里。');

  $('#overlays').innerHTML = `<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal" role="dialog">
      <div class="sheet-hd"><div><h2>${head}</h2><p class="drawer-sub">${sub}</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon('x')}</button></div>
      <div class="sheet-bd">
        ${rows}
        ${rawBlock}
        ${rebuild ? `<div class="source-note" style="margin-top:14px">${icon('check')}知识库已重建：${rebuild.html} 个页面，耗时 ${rebuild.seconds}s</div>` : ''}
        ${!isDryRun && r.blocked ? `<div class="source-note" style="margin-top:14px">${icon('shield')}
          被拦下的页面：AI 生成的内容比原文件短 20% 以上，系统怕丢了原有章节。确认没丢可以点下面「强制覆盖」。</div>` : ''}
      </div>
      <div class="sheet-ft">
        ${!isDryRun && r.blocked ? `<button class="btn btn-primary" onclick="forcePublishBlocked()">强制覆盖 ${r.blocked} 个</button>` : ''}
        ${r.written && rebuild ? `<button class="btn btn-primary" onclick="closeOverlay();openKb()">${icon('book')}去知识库看看</button>` : ''}
        <button class="btn btn-ghost" style="margin-left:auto" onclick="closeOverlay()">关闭</button>
      </div>
    </div>
  </div>`;
}

