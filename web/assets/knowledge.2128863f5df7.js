const ASK_SAMPLES=["\u8C01\u662F\u505A AI \u77ED\u5267\u7684\uFF1F","\u793E\u533A\u6210\u5458\u90FD\u6765\u81EA\u54EA\u4E9B\u884C\u4E1A\uFF1F","\u793E\u533A\u91CC\u6709\u54EA\u4E9B\u53EF\u5BF9\u63A5\u7684\u8D44\u6E90\uFF1F","AI \u4EA4\u4ED8\u6A21\u5F0F\u53D1\u751F\u4E86\u4EC0\u4E48\u53D8\u5316\uFF1F"];function viewAsk(){const st=state.ask;return`<div class="page-head-row">
    <div><h1 class="h1">\u95EE\u77E5\u8BC6\u5E93</h1>
      <p class="page-sub">\u6839\u636E\u4F60\u6709\u6743\u8BBF\u95EE\u7684\u793E\u533A\u8D44\u6599\u56DE\u7B54\uFF0C\u5E76\u63D0\u4F9B\u6765\u6E90\u3002\u8D44\u6599\u4E0D\u8DB3\u65F6\u4F1A\u660E\u786E\u8BF4\u660E\u3002</p></div>
    <span class="badge b-person" style="margin-left:auto">\u4EC5\u6210\u5458\u53EF\u7528 \xB7 \u4E0D\u7F16\u9020</span>
  </div>

  <div class="ask-grid">
    <section class="card">
      <div class="card-hd"><h3>\u4F60\u7684\u95EE\u9898</h3>
        <div class="right"><span class="fs-11 faint">\u68C0\u7D22\u77E5\u8BC6\u5E93 top 6 \u7247\u6BB5</span></div></div>
      <div class="card-bd">
        <div class="field">
          <textarea class="inp ask-input" id="ask-q" rows="3" maxlength="500"
            placeholder="\u4F8B\u5982\uFF1A\u8C01\u662F\u505A AI \u77ED\u5267\u7684\uFF1F" onkeydown="askKeydown(event)">${esc(st.question)}</textarea>
          <div class="field-hint">Enter \u53D1\u9001\uFF0CShift + Enter \u6362\u884C\u3002\u56DE\u7B54\u91CC\u7684 [\u6765\u6E90 N] \u5BF9\u5E94\u4E0B\u65B9\u539F\u6587\u3002</div>
        </div>
        <div class="ask-samples">
          ${ASK_SAMPLES.map(q=>`<button class="chip" onclick="askSample(this.dataset.q)" data-q="${esc(q)}">${esc(q)}</button>`).join("")}
        </div>
        <button class="btn btn-primary btn-block" onclick="askKb()" ${st.loading?"disabled":""}>
          ${icon("spark")}${st.loading?"\u68C0\u7D22\u5E76\u601D\u8003\u4E2D\u2026":"\u63D0\u95EE"}
        </button>
        ${st.error?`<div class="raw-banner" style="margin-top:12px"><div class="txt"><b>\u5931\u8D25</b>\uFF1A${esc(st.error)}</div></div>`:""}
      </div>
    </section>

    <section class="card ask-answer-card">
      <div class="card-hd"><h3>\u56DE\u7B54</h3>
        <div class="right">${st.answer&&!st.loading?`<span class="fs-11 faint">${st.seconds?st.seconds+"s":""}</span>`:""}</div></div>
      <div class="card-bd">
        ${st.loading?`<div class="ask-loading">${icon("clock")}<div>\u6B63\u5728\u68C0\u7D22\u77E5\u8BC6\u5E93\u5E76\u7EC4\u7EC7\u56DE\u7B54\u2026</div></div>`:st.answer?`<div class="ask-answer md">${citationHtml(st.answer,st.sources)}</div>
               ${st.sources.length?`<div class="ask-src-head">${icon("book")}\u547D\u4E2D\u7684\u539F\u6587 <span>${st.sources.length} \u6761</span></div>
               <div class="ask-sources">${st.sources.map((s,i)=>`
                 <a class="ask-source" href="${esc(s.anchor||s.url)}" target="_blank" rel="noopener">
                   <span class="ask-source-no">${s.n||i+1}</span>
                   <span class="ask-source-main"><b>${esc(s.title)}</b>
                     ${s.heading?`<em class="ask-src-heading">${esc(s.heading)}</em>`:""}
                     <small>${esc(s.quote||s.snippet||"")}</small></span>
                   <span class="ask-source-score">${s.score}</span>
                 </a>`).join("")}</div>`:'<div class="ask-no-src">\u8FD9\u6B21\u6CA1\u6709\u547D\u4E2D\u4EFB\u4F55\u539F\u6587\uFF0C\u56DE\u7B54\u53EA\u662F\u63D0\u793A\u4FE1\u606F\u3002</div>'}`:`<div class="empty" style="padding:56px 20px">${icon("spark")}
                 <div>\u95EE\u4E00\u4E2A\u77E5\u8BC6\u5E93\u91CC\u771F\u5B9E\u5B58\u5728\u7684\u4EBA\u548C\u4E8B\u3002<br>\u7B54\u4E0D\u4E0A\u6765\u65F6\uFF0C\u5B83\u4F1A\u8BF4\u300C\u6CA1\u6709\u627E\u5230\u300D\uFF0C\u800C\u4E0D\u662F\u786C\u7F16\u3002</div></div>`}
      </div>
    </section>
  </div>`}function askSample(q){state.ask.question=q,renderPage();const el=$("#ask-q");el&&(el.focus(),el.setSelectionRange(el.value.length,el.value.length))}function citationHtml(text,sources){const html=mdToHtml(text);return sources.length?html.replace(/\[来源\s*(\d+)\]/g,(m,n)=>{const s=sources[Number(n)-1];return s?`<a class="cite" href="${esc(s.anchor||s.url)}" target="_blank" rel="noopener"
      title="${esc(s.title)}${s.heading?" \u203A "+esc(s.heading):""}">${m}</a>`:m}):html}function askKeydown(e){e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&(e.preventDefault(),askKb())}async function askKb(){const st=state.ask,q=($("#ask-q")?.value||st.question||"").trim();if(q.length<2){toast("\u95EE\u9898\u592A\u77ED\uFF0C\u81F3\u5C11\u5199\u4E24\u4E2A\u5B57","bad");return}st.question=q,st.loading=!0,st.error="",st.answer="",st.sources=[],renderPage();try{const d=await api("/ask",{method:"POST",body:{question:q,top_k:6}});st.answer=d.answer||"",st.sources=d.sources||[],st.seconds=d.seconds||0}catch(e){st.error=e.message}finally{st.loading=!1,renderPage(),st.error||setTimeout(()=>$("#ask-q")?.focus(),30)}}const stripFrontmatter=md=>String(md||"").replace(/^---\s*\n[\s\S]*?\n---\s*\n/,"");function transcriptGroups(){return(state.transcripts.groups||[]).filter(g=>String(g.dir||"").startsWith("raw/"))}function transcriptItems(){return transcriptGroups().flatMap(g=>g.items||[])}function viewTranscripts(){const st=state.transcripts;return st.loaded?`<div class="page-head-row">
    <div><h1 class="h1">\u8F6C\u5199\u539F\u6587</h1>
      <p class="page-sub">\u8FD9\u91CC\u662F vault \u7684 raw \u5C42\uFF1A\u9ED8\u8BA4\u4EC5\u7BA1\u7406\u5458\u53EF\u89C1\uFF0C\u6388\u6743\u540E\u6210\u5458\u4E5F\u53EF\u8BBF\u95EE\u3002\u9700\u8981\u52D8\u8BEF\u70B9\u300C\u53BB\u7F16\u8F91\u300D\uFF0C\u4FDD\u5B58\u4F1A\u7559 .bak \u548C\u7248\u672C\u5386\u53F2\u3002</p></div>
    <span class="badge b-gray" style="margin-left:auto">${transcriptItems().length} \u4EFD\u8F6C\u5199</span>
  </div>
  <div class="entry-editor">
    <aside class="card entry-side">
      <div class="entry-search">${icon("search")}
        <input class="inp" id="tr-q" placeholder="\u641C\u7D22\u8F6C\u5199\u2026" value="${esc(st.q)}" oninput="onTranscriptSearch(this.value)">
      </div>
      <div class="entry-list">${transcriptListHtml()}</div>
    </aside>
    <section class="card entry-main">
      ${st.path?`
        <div class="entry-bar">
          <div class="entry-id"><b>${esc(st.title)}</b>
            <span class="mono">${esc(st.path)} \xB7 ${st.body.length} \u5B57</span></div>
          <div class="entry-actions">
            <button class="btn btn-ghost btn-sm" onclick="editTranscript()">${icon("edit")}\u53BB\u7F16\u8F91</button>
            <button class="btn btn-ghost btn-sm" onclick="reloadTranscript()">${icon("refresh")}\u91CD\u65B0\u8F7D\u5165</button>
          </div>
        </div>
        <div class="preview-pane md" style="padding:26px 30px">${mdToHtml(stripFrontmatter(st.body))}</div>`:`<div class="empty" style="padding:80px 20px">${icon("file")}<div>\u5DE6\u8FB9\u9009\u4E00\u4EFD\u8F6C\u5199\u67E5\u770B\u3002</div></div>`}
    </section>
  </div>`:`<div class="page-head-row"><div><h1 class="h1">\u8F6C\u5199\u539F\u6587</h1>
      <p class="page-sub">\u539F\u59CB\u5C42\u8F6C\u5199\uFF0C\u53EA\u5BF9\u7BA1\u7406\u5458\u53EF\u89C1\uFF1B\u539F\u6587\u9ED8\u8BA4\u4EC5\u7BA1\u7406\u5458\u53EF\u89C1\uFF0C\u6388\u6743\u540E\u6210\u5458\u4E5F\u53EF\u8BBF\u95EE\u3002</p></div></div>
      <section class="card"><div class="empty">${icon("clock")}<div>${st.error?"\u52A0\u8F7D\u5931\u8D25\uFF1A"+esc(st.error):"\u8BFB\u53D6\u8F6C\u5199\u5217\u8868\u2026"}</div></div></section>`}function transcriptListHtml(){const st=state.transcripts,q=(st.q||"").trim().toLowerCase(),hit=x=>!q||(x.title+x.path).toLowerCase().includes(q),groups=transcriptGroups().map(g=>({...g,items:(g.items||[]).filter(hit)})).filter(g=>g.items.length);return groups.length?groups.map(g=>`<div class="entry-group">
    <div class="entry-group-hd">${esc(g.label)}<i>${g.items.length}</i></div>
    ${g.items.map(x=>`<button class="entry-item ${x.path===st.path?"on":""}" data-path="${esc(x.path)}"
      onclick="openTranscript(this.dataset.path)">
      <span class="entry-item-title">${esc(x.title)}</span>
      <span class="entry-item-meta">${x.chars} \u5B57</span>
    </button>`).join("")}
  </div>`).join(""):`<div class="pal-empty">${q?"\u6CA1\u6709\u5339\u914D\u7684\u8F6C\u5199":"\u8FD8\u6CA1\u6709\u8F6C\u5199"}</div>`}function onTranscriptSearch(v){state.transcripts.q=v;const box=$("#tr-q");box&&(box.closest(".entry-side").querySelector(".entry-list").innerHTML=transcriptListHtml())}async function ensureTranscripts(){const st=state.transcripts;if(!st.loaded){try{const d=await api("/wiki/tree");st.groups=d.groups||[],st.loaded=!0}catch(e){st.error=e.message}state.view==="transcripts"&&renderPage()}}async function openTranscript(path){const st=state.transcripts;if(path){st.path=path,st.error="",renderPage();try{const d=await api("/wiki/entry?path="+encodeURIComponent(path));st.title=d.title,st.body=d.body||""}catch(e){st.error=e.message}state.view==="transcripts"&&renderPage()}}async function reloadTranscript(){state.transcripts.path&&await openTranscript(state.transcripts.path)}function editTranscript(){const path=state.transcripts.path;path&&(go("editor"),openEditorEntry(path))}
