const LIFE_EXAMPLES=["\u6BCF\u5929\u901A\u52E4\u4E24\u5C0F\u65F6\uFF0C\u503C\u4E0D\u503C\uFF1F","\u670B\u53CB\u8BA9\u6211\u66FF\u4ED6\u505A\u62C5\u4FDD\uFF0C\u7B7E\u4E0D\u7B7E\uFF1F","\u8BE5\u4E0D\u8BE5\u88F8\u8F9E\u53BB\u521B\u4E1A\uFF1F"];async function ensureLife(){const st=state.life;if(!st.loaded){st.loading=!0,st.error="";try{const[ch,daily]=await Promise.all([api("/life/chapters"),api("/life/daily")]);st.chapters=ch.chapters||[],st.daily=daily,st.loaded=!0}catch(e){st.error=e.message}st.loading=!1,state.view==="life"&&renderPage()}}function setLifeQuestion(q){state.life.question=q||"";const box=$("#life-q");box&&(box.value=state.life.question,box.focus())}async function reloadLifeDaily(){try{state.life.daily=await api("/life/random"),renderPage()}catch(e){toast(e.message,"bad")}}async function askLife(){const st=state.life,q=($("#life-q")?.value||st.question||"").trim();if(q.length<2)return toast("\u5148\u5199\u4E00\u4E2A\u95EE\u9898","bad");st.question=q,st.asked=!0,st.loading=!0,st.answer="",st.sources=[],st.safety=!1,st.error="",renderPage();try{const d=await api("/life/ask",{method:"POST",body:{question:q}});st.answer=d.answer||"",st.sources=d.sources||[],st.safety=!!d.safety,st.seconds=d.seconds||0}catch(e){st.error=e.message}st.loading=!1,state.view==="life"&&renderPage()}async function openLifeChapter(id){const st=state.life;st.chapterLoading=!0,renderPage();try{st.chapter=await api("/life/chapters/"+encodeURIComponent(id))}catch(e){toast(e.message,"bad"),st.chapter=null}st.chapterLoading=!1,renderPage()}function viewLife(){const st=state.life;if(!st.loaded)return`<div class="page-head-row"><div><h1 class="h1">\u4EBA\u751F\u51B3\u7B56</h1>
      <p class="page-sub">\u5148\u7B97\u8D26\uFF0C\u518D\u51B3\u5B9A\u3002</p></div></div>
      <section class="card"><div class="empty">${icon("clock")}<div>${st.error?"\u52A0\u8F7D\u5931\u8D25\uFF1A"+esc(st.error):"\u6B63\u5728\u7FFB\u4E66\u2026"}</div></div></section>`;const daily=st.daily?.question||LIFE_EXAMPLES[0],sources=st.sources.length?st.sources.map(s=>`<div class="life-source">
      <div class="life-source-hd"><b>${esc(s.heading)}</b><span>${esc(s.item_title)}</span></div>
      <p>${esc(s.quote)}</p>
    </div>`).join(""):"",answer=st.answer?`<section class="card life-answer">
      ${st.safety?`<div class="life-safe">${icon("shield")}\u8FD9\u662F\u5B89\u5168\u63D0\u793A\uFF0C\u4E0D\u6309\u4E66\u7B97\u8D26</div>`:""}
      <div class="md">${mdToHtml(st.answer)}</div>
      ${sources?`<h3 class="life-sub">\u4F9D\u636E</h3><div class="life-sources">${sources}</div>`:""}
      ${st.safety?"":'<p class="life-disclaimer">\u4EE5\u4E0A\u53EA\u662F\u6309\u300A\u9AD8\u6027\u4EF7\u6BD4\u4EBA\u751F\u6307\u5357\u300B\u7B97\u8D26\uFF0C\u4E0D\u6784\u6210\u533B\u7597\u3001\u6CD5\u5F8B\u6216\u6295\u8D44\u5EFA\u8BAE\u3002</p>'}
    </section>`:"",chapters=st.chapters.map(c=>`<button class="life-chapter" onclick="openLifeChapter(${jsq(c.id)})">
      <span class="life-ch-num">\u7B2C ${c.num} \u7AE0</span>
      <b>${esc(c.title)}</b><i>${c.items} \u6761</i>
    </button>`).join(""),chapterModal=st.chapter?`<div class="overlay" onclick="if(event.target===this)closeLifeChapter()">
    <div class="sheet-modal life-chapter-modal" role="dialog" aria-label="\u7AE0\u8282">
      <div class="sheet-hd"><div><div class="fs-11 faint">\u7B2C ${st.chapter.num} \u7AE0</div>
        <h2>${esc(st.chapter.title)}</h2></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeLifeChapter()">${icon("x")}</button></div>
      <div class="sheet-bd md life-chapter-body">${mdToHtml(st.chapter.body)}</div>
    </div></div>`:"";return`<div class="life-hero">
    <div>
      <div class="life-kicker">\u9AD8\u6027\u4EF7\u6BD4\u4EBA\u751F\u6307\u5357 \xB7 \u7B97\u8D26\u7248</div>
      <h1 class="h1">\u4EBA\u751F\u51B3\u7B56</h1>
      <p class="page-sub">\u8BE5\u4E0D\u8BE5\u505A\u3001\u503C\u4E0D\u503C\u3001\u600E\u4E48\u9009\u3002\u5148\u67E5\u4E66\uFF0C\u518D\u6309\u4E66\u91CC\u7684\u7B97\u6CD5\u56DE\u7B54\uFF0C\u6BCF\u6761\u90FD\u6807\u7B2C\u51E0\u7AE0\u7B2C\u51E0\u6761\u3002</p>
    </div>
    <div class="life-daily card">
      <div class="life-daily-hd">${icon("spark")}\u4ECA\u65E5\u4E00\u95EE</div>
      <p>${esc(daily)}</p>
      <div class="row" style="gap:8px;justify-content:flex-end">
        <button class="btn btn-ghost btn-sm" onclick="reloadLifeDaily()">\u6362\u4E00\u4E2A</button>
        <button class="btn btn-primary btn-sm" onclick="setLifeQuestion(${jsq(daily)});askLife()">\u95EE\u95EE\u770B</button>
      </div>
    </div>
  </div>

  <section class="card life-ask">
    <div class="life-examples">${LIFE_EXAMPLES.map(q=>`<button class="life-chip" onclick="setLifeQuestion(${jsq(q)})">${esc(q)}</button>`).join("")}</div>
    <textarea class="inp" id="life-q" rows="3" maxlength="500"
      placeholder="\u628A\u4F60\u7684\u7EA0\u7ED3\u5199\u5177\u4F53\u4E00\u70B9\uFF0C\u4F8B\u5982\uFF1A\u6BCF\u5929\u901A\u52E4\u4E24\u5C0F\u65F6\uFF0C\u623F\u79DF\u4FBF\u5B9C 1500\uFF0C\u503C\u4E0D\u503C\uFF1F">${esc(st.question)}</textarea>
    <div class="row" style="justify-content:flex-end;margin-top:10px">
      <button class="btn btn-primary" onclick="askLife()" ${st.loading?"disabled":""}>
        ${st.loading?"\u7FFB\u4E66\u4E2D\u2026":`${icon("spark")}\u7B97\u4E00\u7B97`}</button>
    </div>
    ${st.error?`<p class="fs-11" style="color:var(--red)">${esc(st.error)}</p>`:""}
  </section>

  ${st.loading?`<section class="card life-loading"><div class="empty">${icon("clock")}<div>\u6B63\u5728\u5BF9\u7167\u4E66\u91CC\u7684\u6761\u76EE\u2026</div></div></section>`:answer}

  <section class="card life-chapters">
    <div class="section-head"><h2>\u7FFB\u4E66</h2><span class="cnt">${st.chapters.length} \u7AE0</span></div>
    <div class="life-chapter-grid">${chapters}</div>
    <p class="life-attribution">\u5185\u5BB9\u6765\u81EA <a href="https://github.com/eternity4719/HowToLiveBetter" target="_blank" rel="noopener">\u300A\u9AD8\u6027\u4EF7\u6BD4\u4EBA\u751F\u6307\u5357\u300B</a>\uFF08CC BY 4.0\uFF09\uFF0C\u672C\u5DE5\u5177\u72EC\u7ACB\u4E8E\u77E5\u8BC6\u5E93\u3002</p>
  </section>
  ${chapterModal}`}function closeLifeChapter(){state.life.chapter=null,renderPage()}document.addEventListener("keydown",e=>{e.key==="Escape"&&state.life.chapter&&closeLifeChapter()});function viewEditor(){const st=state.editor;return st.loaded?`<div class="page-head-row">
    <div><h1 class="h1">\u8BCD\u6761\u7F16\u8F91</h1>
      <p class="page-sub">\u6539\u7684\u662F vault \u91CC\u7684\u6E90\u6587\u4EF6\uFF1A\u4FDD\u5B58\u524D\u81EA\u52A8\u5907\u4EFD .md.bak\uFF0C\u4FDD\u5B58\u540E\u91CD\u5EFA\u77E5\u8BC6\u5E93\uFF0C\u7EA6 1\u20132 \u5206\u949F\u3002\u77E5\u8BC6\u5E93\u6BCF\u9875\u53F3\u4E0B\u89D2\u4E5F\u6709\u300C\u7F16\u8F91\u672C\u9875\u300D\u3002</p></div>
    <span class="badge b-person" style="margin-left:auto">${st.items.length} \u4E2A\u53EF\u7F16\u8F91\u8BCD\u6761</span>
  </div>

  ${st.rebuilding?`<div class="raw-banner" style="margin-bottom:16px">
    <div class="txt"><b>\u6B63\u5728\u91CD\u5EFA\u77E5\u8BC6\u5E93</b>\uFF1A\u8BCD\u6761\u5DF2\u5199\u5165\u77E5\u8BC6\u5E93\uFF0C\u7AD9\u70B9\u6B63\u5728\u91CD\u65B0\u751F\u6210\u3002
    \u5B8C\u6210\u540E\u8FD9\u91CC\u4F1A\u81EA\u52A8\u51FA\u73B0\u300C\u6253\u5F00\u8BCD\u6761\u300D\u94FE\u63A5\u3002</div></div>`:""}

  ${st.error?`<div class="raw-banner" style="margin-bottom:16px"><div class="txt"><b>\u4FDD\u5B58\u5931\u8D25</b>\uFF1A${esc(st.error)}
    ${st.conflict?'<button class="btn btn-ghost btn-sm" style="margin-left:10px" onclick="reloadEditorEntry()">\u91CD\u65B0\u8F7D\u5165</button>':""}
  </div></div>`:""}

  <div class="entry-editor">
    <aside class="card entry-side">
      <div class="entry-search">${icon("search")}
        <input class="inp" id="entry-q" placeholder="\u641C\u7D22\u8BCD\u6761\u2026" value="${esc(st.q)}" oninput="onEntrySearch(this.value)">
      </div>
      <div class="entry-list" id="entry-list">${entryListHtml()}</div>
    </aside>

    <section class="card entry-main">
      ${st.path?`
        <div class="entry-bar">
          <div class="entry-id">
            <b>${esc(st.title)}</b>
            <span class="mono">${esc(st.path)} \xB7 <i id="entry-chars">${st.body.length}</i> \u5B57</span>
          </div>
          <div class="entry-actions">
            <span class="entry-state ${st.dirty?"dirty":"saved"}" id="entry-dirty">${st.dirty?"\u672A\u4FDD\u5B58":st.lastRebuild?"\u5DF2\u53D1\u5E03":"\u5DF2\u4FDD\u5B58"}</span>
            <button class="btn btn-ghost btn-sm" onclick="toggleVersions()">${icon("clock")}\u7248\u672C${st.versions.length?` (${st.versions.length})`:""}</button>
            <a class="btn btn-ghost btn-sm" href="${esc(st.url)}" title="\u5728\u5F53\u524D\u6807\u7B7E\u9875\u6253\u5F00\u77E5\u8BC6\u5E93\u9875\u9762">${icon("external")}\u6253\u5F00</a>
            <button class="btn btn-primary btn-sm" id="entry-save" onclick="saveEditor()" ${st.saving||st.rebuilding?"disabled":""}>
              ${st.saving?"\u4FDD\u5B58\u4E2D\u2026":st.rebuilding?"\u91CD\u5EFA\u4E2D\u2026":`${icon("check")}\u4FDD\u5B58\u5E76\u91CD\u5EFA`}
            </button>
          </div>
        </div>
        ${st.lastRebuild?`<div class="entry-ok">${icon("check")}\u5DF2\u91CD\u5EFA ${st.lastRebuild.html||""} \u4E2A\u9875\u9762\uFF0C\u8017\u65F6 ${st.lastRebuild.seconds||"?"}s
          <a href="${esc(st.url)}">\u53BB\u77E5\u8BC6\u5E93\u770B\u770B</a></div>`:""}
        ${historyHtml()}
        <div class="entry-split">
          <div class="entry-col">
            <div class="entry-col-hd">Markdown</div>
            <textarea class="editor-pane" id="entry-body" spellcheck="false"
              oninput="onEditorInput(this.value)">${esc(st.body)}</textarea>
          </div>
          <div class="entry-col entry-preview-col">
            <div class="entry-col-hd">\u9884\u89C8 <span>\u4E0D\u542B frontmatter</span></div>
            <div class="preview-pane md" id="entry-preview">${mdToHtml(stripFrontmatter(st.body))}</div>
          </div>
        </div>
        ${diffHtml()}`:`<div class="empty" style="padding:80px 20px">${icon("edit")}<div>\u5DE6\u8FB9\u9009\u4E00\u4E2A\u8BCD\u6761\u5F00\u59CB\u7F16\u8F91\u3002</div></div>`}
    </section>
  </div>`:`<div class="page-head-row"><div><h1 class="h1">\u8BCD\u6761\u7F16\u8F91</h1>
      <p class="page-sub">\u76F4\u63A5\u4FEE\u6539\u77E5\u8BC6\u5E93\u91CC\u7684\u8BCD\u6761\uFF0C\u4FDD\u5B58\u540E\u81EA\u52A8\u91CD\u5EFA\u7AD9\u70B9\u3002</p></div></div>
      <section class="card"><div class="empty">${icon("clock")}<div>${st.error?"\u52A0\u8F7D\u5931\u8D25\uFF1A"+esc(st.error):"\u8BFB\u53D6\u8BCD\u6761\u5217\u8868\u2026"}</div></div></section>`}function entryListHtml(){const st=state.editor,q=st.q.trim().toLowerCase(),hit=x=>!q||(x.title+x.path).toLowerCase().includes(q),groups=(st.groups||[]).map(g=>({label:g.label,dir:g.dir,items:(g.items||[]).filter(hit)})).filter(g=>g.items.length);return groups.length?groups.map(g=>`<div class="entry-group">
    <div class="entry-group-hd">${esc(g.label)}<i>${g.items.length}</i></div>
    ${g.items.map(x=>`<button class="entry-item ${x.path===st.path?"on":""}" data-path="${esc(x.path)}"
      onclick="openEditorEntry(this.dataset.path)">
      <span class="entry-item-title">${esc(x.title)}</span>
      <span class="entry-item-meta">${x.chars} \u5B57</span>
    </button>`).join("")}
  </div>`).join(""):`<div class="pal-empty">${q?"\u6CA1\u6709\u5339\u914D\u7684\u8BCD\u6761":"\u8FD8\u6CA1\u6709\u53EF\u7F16\u8F91\u7684\u8BCD\u6761"}</div>`}function onEntrySearch(v){state.editor.q=v;const box=$("#entry-list");box&&(box.innerHTML=entryListHtml())}async function ensureEditor(){const st=state.editor;if(!st.loaded){try{const d=await api("/wiki/tree");st.groups=d.groups||[],st.items=st.groups.flatMap(g=>g.items||[]),st.loaded=!0;const want=new URLSearchParams(location.search).get("path")||"";want&&!st.items.some(x=>x.path===want)&&toast("\u8FD9\u4E00\u9875\u4E0D\u652F\u6301\u7F51\u9875\u7F16\u8F91\uFF1A\u4EBA\u7269\u8D70\u6863\u6848\u3001\u6218\u62A5\u8D70\u6218\u62A5\u9875\u3001\u7D22\u5F15\u548C raw \u662F\u81EA\u52A8\u751F\u6210\u7684","bad");const target=want&&st.items.some(x=>x.path===want)?want:st.items[0]?.path||"";target&&!st.path&&await openEditorEntry(target,!0)}catch(e){st.error=e.message}state.view==="editor"&&renderPage()}}async function openEditorEntry(path,silent=!1){const st=state.editor;if(path&&!(st.dirty&&!silent&&!confirm("\u5F53\u524D\u8BCD\u6761\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539\uFF0C\u786E\u5B9A\u4E22\u5F03\u5E76\u5207\u6362\uFF1F"))){st.loading=!0,st.error="",st.conflict=!1,silent||renderPage();try{const d=await api("/wiki/entry?path="+encodeURIComponent(path));st.path=d.path,st.title=d.title,st.body=d.body||"",st.mtime=d.mtime,st.url=d.url,st.dirty=!1,st.lastRebuild=null,st.diff=null;try{const vs=await api("/wiki/versions?path="+encodeURIComponent(d.path));st.versions=vs.items||[]}catch{st.versions=[]}syncEditorUrl()}catch(e){st.error=e.message}st.loading=!1,state.view==="editor"&&renderPage()}}function syncEditorUrl(){if(!(state.view!=="editor"||!state.editor.path))try{history.replaceState(null,"",BASE+"/editor?path="+encodeURIComponent(state.editor.path))}catch{}}function onEditorInput(v){const st=state.editor;st.body=v,st.dirty=!0;const prev=$("#entry-preview");prev&&(prev.innerHTML=mdToHtml(stripFrontmatter(v)));const chars=$("#entry-chars");chars&&(chars.textContent=v.length);const badge=$("#entry-dirty");badge&&(badge.textContent="\u672A\u4FDD\u5B58",badge.className="entry-state dirty")}async function reloadEditorEntry(){const st=state.editor;st.dirty=!1,await openEditorEntry(st.path,!0)}async function saveEditor(){const st=state.editor;if(!st.path||st.saving)return;st.saving=!0,st.error="",st.conflict=!1;const btn=$("#entry-save");btn&&(btn.disabled=!0,btn.textContent="\u4FDD\u5B58\u4E2D\u2026");try{const d=await api("/wiki/entry",{method:"POST",body:{path:st.path,body:st.body,mtime:st.mtime}});await finishEditorSave(d,"\u8BCD\u6761\u5DF2\u4FDD\u5B58\uFF0C\u6B63\u5728\u91CD\u5EFA\u77E5\u8BC6\u5E93\u2026")}catch(e){st.saving=!1,st.error=e.message,st.conflict=e.status===409,renderPage(),toast("\u4FDD\u5B58\u5931\u8D25\uFF1A"+e.message,"bad")}}const fmtStamp=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s||"");return m?`${m[2]}-${m[3]} ${m[4]}:${m[5]}`:s||""};function historyHtml(){const st=state.editor;if(!st.showVersions)return"";const rows=st.versions.length?st.versions.map(v=>`<div class="ver-row">
        <span class="ver-no">#${v.id}</span>
        <span class="ver-time">${esc(fmtStamp(v.saved_at))}</span>
        <span class="ver-meta">${v.chars} \u5B57${v.saved_by?" \xB7 "+esc(v.saved_by):""}</span>
        <span class="ver-acts">
          <button class="btn btn-ghost btn-sm" onclick="loadVersionDiff(${v.id})">\u5BF9\u6BD4</button>
          <button class="btn btn-ghost btn-sm" onclick="restoreVersion(${v.id})">\u6062\u590D</button>
        </span>
      </div>`).join(""):`<div class="pal-empty">${st.versionsLoading?"\u8BFB\u53D6\u4E2D\u2026":"\u8FD8\u6CA1\u6709\u5386\u53F2\u7248\u672C\uFF0C\u4FDD\u5B58\u4E00\u6B21\u5C31\u4F1A\u7559\u4E0B\u7B2C\u4E00\u6761"}</div>`;return`<div class="entry-history">
    <div class="entry-history-hd"><b>\u7248\u672C\u5386\u53F2</b>
      <span class="fs-11 faint">\u4FDD\u5B58\u65F6\u81EA\u52A8\u8BB0\u5F55\uFF0C\u6BCF\u4E2A\u8BCD\u6761\u4FDD\u7559\u6700\u8FD1 20 \u7248</span>
      <button class="icon-btn" style="margin-left:auto" onclick="toggleVersions()">${icon("x")}</button>
    </div>
    ${rows}
  </div>`}function diffHtml(){const d=state.editor.diff;if(!d)return"";const lines=d.rows.map(r=>`<div class="diff-line ${r.t==="+"?"add":r.t==="-"?"del":""}">
      <span class="diff-sign">${r.t}</span><span class="diff-text">${esc(r.text)||"&nbsp;"}</span></div>`).join("");return`<div class="entry-diff">
    <div class="entry-history-hd"><b>#${d.against} \u2194 \u5F53\u524D\u6587\u4EF6</b>
      <span class="fs-11 faint">${esc(fmtStamp(d.against_saved_at))} \u7684\u7248\u672C</span>
      <span class="diff-stat"><i class="add">+${d.added}</i><i class="del">\u2212${d.removed}</i></span>
      <button class="icon-btn" style="margin-left:auto" onclick="closeDiff()">${icon("x")}</button>
    </div>
    <div class="diff-body">${lines}</div>
    ${d.truncated?'<div class="diff-note">\u5DEE\u5F02\u592A\u957F\uFF0C\u53EA\u663E\u793A\u524D 800 \u884C</div>':""}
  </div>`}async function toggleVersions(){const st=state.editor;st.showVersions=!st.showVersions,st.showVersions?await loadVersions():renderPage()}async function loadVersions(silent=!1){const st=state.editor;if(st.path){st.versionsLoading=!0,silent||renderPage();try{const d=await api("/wiki/versions?path="+encodeURIComponent(st.path));st.versions=d.items||[]}catch(e){st.versions=[],silent||(st.error=e.message)}st.versionsLoading=!1,state.view==="editor"&&renderPage()}}async function loadVersionDiff(id){const st=state.editor;if(st.path)try{st.diff=await api(`/wiki/diff?path=${encodeURIComponent(st.path)}&against=${id}`),renderPage()}catch(e){toast(e.message||"\u5BF9\u6BD4\u5931\u8D25","bad")}}function closeDiff(){state.editor.diff=null,renderPage()}async function restoreVersion(id){const st=state.editor;if(!(!st.path||st.restoring)&&!(st.dirty&&!confirm("\u5F53\u524D\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539\uFF0C\u6062\u590D\u4F1A\u8986\u76D6\u5B83\u4EEC\uFF0C\u7EE7\u7EED\uFF1F"))&&confirm(`\u628A #${id} \u8FD9\u7248\u6062\u590D\u4E3A\u5F53\u524D\u5185\u5BB9\uFF1F\u6062\u590D\u540E\u4F1A\u81EA\u52A8\u91CD\u5EFA\u77E5\u8BC6\u5E93\uFF0C\u5E76\u7559\u4E0B\u4E00\u6761\u65B0\u7684\u5386\u53F2\u8BB0\u5F55\u3002`)){st.restoring=!0;try{const d=await api("/wiki/entry/restore",{method:"POST",body:{path:st.path,version_id:id,mtime:st.mtime}});st.restoring=!1,st.diff=null,await finishEditorSave(d,`\u5DF2\u6062\u590D\u5230 #${id}\uFF0C\u6B63\u5728\u91CD\u5EFA\u77E5\u8BC6\u5E93\u2026`)}catch(e){st.restoring=!1,st.error=e.message,st.conflict=e.status===409,renderPage(),toast("\u6062\u590D\u5931\u8D25\uFF1A"+e.message,"bad")}}}async function finishEditorSave(d,message){const st=state.editor;st.mtime=d.mtime,st.title=d.title,st.url=d.url,st.dirty=!1,st.saving=!1,st.rebuilding=!0,st.lastRebuild=null,st.versions=[],renderPage(),toast(message||"\u8BCD\u6761\u5DF2\u4FDD\u5B58\uFF0C\u6B63\u5728\u91CD\u5EFA\u77E5\u8BC6\u5E93\u2026");try{await api("/ingest/rebuild",{method:"POST"})}catch{}const s=await waitRebuild();st.rebuilding=!1,s&&s.error?(st.error="\u91CD\u5EFA\u5931\u8D25\uFF1A"+s.error,toast("\u91CD\u5EFA\u5931\u8D25\uFF0C\u7A0D\u540E\u91CD\u8BD5","bad")):s?(st.lastRebuild=s,toast("\u77E5\u8BC6\u5E93\u5DF2\u66F4\u65B0")):(st.error="\u91CD\u5EFA\u4ECD\u5728\u540E\u53F0\u8FDB\u884C\uFF0C\u7A0D\u540E\u5237\u65B0\u77E5\u8BC6\u5E93\u67E5\u770B",toast("\u91CD\u5EFA\u4ECD\u5728\u540E\u53F0\u8FDB\u884C","bad")),st.showVersions&&await loadVersions(!0),state.view==="editor"&&renderPage()}
