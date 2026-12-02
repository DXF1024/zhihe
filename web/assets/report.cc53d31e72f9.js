const TONES=[["wechat","\u516C\u4F17\u53F7\u63A8\u6587","\u6B63\u5F0F\u53EF\u53D1\u5E03\uFF0C\u5E26\u5C0F\u6807\u9898\u4E0E\u91D1\u53E5"],["moments","\u670B\u53CB\u5708\u77ED\u6587","300 \u5B57\u5DE6\u53F3\uFF0C\u9002\u5408\u914D\u4E5D\u5BAB\u683C"],["memo","\u5185\u90E8\u7EAA\u8981","\u6761\u76EE\u5F0F\uFF0C\u65B9\u4FBF\u7BA1\u7406\u5458\u5B58\u6863"]];function mdToHtml(md){const lines=String(md||"").replace(/\r\n/g,`
`).split(`
`);let html="",list=null,buf=[],quote=[];const inline=s=>esc(s).replace(/`([^`]+)`/g,"<code>$1</code>").replace(/\*\*([^*]+)\*\*/g,"<strong>$1</strong>").replace(/(^|[^*])\*([^*\n]+)\*/g,"$1<em>$2</em>"),flushPara=()=>{if(!buf.length)return;const only=buf.length===1?/^\*\*([^*]+)\*\*$/.exec(buf[0]):null;only&&only[1].length<=40&&!/[。！？；]$/.test(only[1])?html+=`<h2>${inline(only[1])}</h2>`:html+=`<p>${inline(buf.join(" "))}</p>`,buf=[]},flushList=()=>{list&&(html+=`</${list}>`,list=null)},flushQuote=()=>{quote.length&&(html+=`<blockquote>${quote.map(inline).join("<br>")}</blockquote>`,quote=[])},flushAll=()=>{flushPara(),flushList(),flushQuote()};for(const raw of lines){const t=raw.trim();if(!t){flushAll();continue}let m;if(m=t.match(/^(#{1,4})\s+(.*)$/)){flushAll();const lv=m[1].length===1?2:Math.min(m[1].length,5);html+=`<h${lv}>${inline(m[2])}</h${lv}>`;continue}if(/^([-*_])\1{2,}$/.test(t)){flushAll(),html+="<hr>";continue}if(m=t.match(/^>\s?(.*)$/)){flushPara(),flushList(),quote.push(m[1]);continue}if(m=t.match(/^[-*+]\s+(.*)$/)){flushPara(),flushQuote(),list!=="ul"&&(flushList(),html+="<ul>",list="ul"),html+=`<li>${inline(m[1])}</li>`;continue}if(m=t.match(/^\d+[.)]\s+(.*)$/)){flushPara(),flushQuote(),list!=="ol"&&(flushList(),html+="<ol>",list="ol"),html+=`<li>${inline(m[1])}</li>`;continue}flushList(),flushQuote(),buf.push(t)}return flushAll(),html}function viewReport(){const st=state.report,r=st.result,ev=st.events.find(e=>e.file===st.event),toneLabel=(TONES.find(t=>t[0]===st.tone)||TONES[0])[1],skeleton=`<div class="article">
    <div class="sk" style="width:78%;height:26px"></div>
    <div class="sk" style="width:42%;height:11px;margin-top:16px"></div>
    <div class="sk" style="width:100%;margin-top:20px"></div><div class="sk" style="width:96%"></div>
    <div class="sk" style="width:88%"></div>
    <div class="sk" style="width:54%;height:18px;margin-top:24px"></div>
    <div class="sk" style="width:100%"></div><div class="sk" style="width:94%"></div>
    <div class="sk" style="width:100%;height:56px;margin-top:22px"></div>
    <div class="sk" style="width:92%"></div><div class="sk" style="width:74%"></div>
  </div>`,notes=r&&r.notes||[],quotes=r&&r.quotes||[],metaLine=r&&r.event?[r.event.date,(r.event.location||"").split("\xB7")[0].split("\uFF0C")[0],`\u5230\u573A ${r.event.attendees} \u4EBA`].filter(Boolean).map(esc).join("\u3000\xB7\u3000"):"";return`<div class="page-head-row"><div><h1 class="h1">\u6218\u62A5\u751F\u6210</h1>
    <p class="page-sub">\u6D3B\u52A8\u7ED3\u675F\u4E24\u5C0F\u65F6\u5185\u53D1\u51FA\u53BB\u7684\u590D\u76D8\uFF0C\u6BD4\u4E00\u5468\u540E\u7684\u603B\u7ED3\u66F4\u6709\u4F20\u64AD\u529B\u3002</p></div></div>

  <div class="report-grid">
    <section class="card">
      <div class="card-hd"><h3>\u751F\u6210\u8BBE\u7F6E</h3>
        ${ev?`<div class="right"><span class="fs-11 faint">${ev.attendees} \u4F4D\u53C2\u4F1A\u8005</span></div>`:""}</div>
      <div class="card-bd">
        <div class="field"><label>\u6570\u636E\u6765\u6E90 <span class="opt">${(st.sources||[]).length} \u4E2A\u6765\u6E90</span></label>
          <select class="inp" onchange="setReportSource(this.value)">
            ${(()=>{const sources=st.sources||[];if(!sources.length)return'<option value="">\u8FD8\u6CA1\u6709\u53EF\u7528\u7684\u6D3B\u52A8\u6216\u8F6C\u5199</option>';const fmt=s=>{if(s.kind==="event"){const t=String(s.title||"").replace(/^\d{4}-\d{2}-\d{2}\s*/,"");return`${s.date?s.date+" ":""}${t}${s.attendees?`\uFF08${s.attendees} \u4F4D\u53C2\u4F1A\u8005\uFF09`:""}`}return`\u4EC5\u8F6C\u5199 \xB7 ${s.title}${s.speakers&&s.speakers.length?"\uFF1A"+s.speakers.join("\u3001"):""}`},events=sources.filter(s=>s.kind==="event"),trans=sources.filter(s=>s.kind!=="event");return(events.length?`<optgroup label="\u6D3B\u52A8\u7EAA\u8981\uFF08\u63A8\u8350\uFF09">${events.map(s=>`<option value="${esc(s.value)}" ${st.source===s.value?"selected":""}>${esc(fmt(s))}</option>`).join("")}</optgroup>`:"")+(trans.length?`<optgroup label="\u53EA\u6709\u8F6C\u5199\u7684\u573A\u6B21">${trans.map(s=>`<option value="${esc(s.value)}" ${st.source===s.value?"selected":""}>${esc(fmt(s))}</option>`).join("")}</optgroup>`:"")})()}
          </select>
          <div class="field-hint">${(()=>{const sel=(st.sources||[]).find(s=>s.value===st.source);return sel?sel.kind==="event"?`\u6D3B\u52A8\u7EAA\u8981\u7EA6 ${Math.round((sel.chars||0)/1e3)}k \u5B57\uFF0C\u52A0\u4E0A\u53C2\u4F1A\u8005\u6863\u6848\u4E0E\u9700\u6C42\uFF1B\u7D20\u6750\u4E0D\u8DB3\u65F6\u53EF\u52FE\u9009\u6982\u5FF5\u8BCD\u6761\u3002`:`\u8FD9\u4E00\u5929\u6709 ${sel.files||0} \u6BB5\u8F6C\u5199\u3001\u7EA6 ${Math.round((sel.chars||0)/1e3)}k \u5B57\u3002\u9002\u5408\u6D3B\u52A8\u7EAA\u8981\u8FD8\u6CA1\u6574\u7406\u51FA\u6765\u7684\u60C5\u51B5\u3002`:"\u9009\u4E00\u4E2A\u6570\u636E\u6765\u6E90"})()}</div>
        </div>

        <div class="field"><label>\u9644\u5E26\u7D20\u6750</label>
          <label class="chk"><input type="checkbox" ${st.includeNeeds?"checked":""} onchange="toggleReportFlag('includeNeeds', this.checked)"> \u9700\u6C42\u5927\u5385\u91CC\u8FD8\u6CA1\u88AB\u63A5\u4F4F\u7684\u9700\u6C42</label>
          <label class="chk"><input type="checkbox" ${st.includeConcepts?"checked":""} onchange="toggleReportFlag('includeConcepts', this.checked)"> \u7D20\u6750\u91CC\u63D0\u5230\u7684\u6982\u5FF5\u8BCD\u6761\uFF08\u4F1A\u591A\u82B1\u4E00\u70B9 token\uFF09</label>
        </div>

        <div class="field"><label>\u6587\u4F53</label>
          <div class="tone-list">
            ${TONES.map(([k,t,d])=>`<div class="tone ${st.tone===k?"on":""}" onclick="setReportTone('${k}')">
              <div class="rk"></div><div><b>${t}</b><span>${d}</span></div></div>`).join("")}
          </div>
        </div>

        <button class="btn btn-primary btn-block" onclick="genReport()" ${st.loading||!(st.sources||[]).length?"disabled":""}>
          ${icon("spark")}${st.loading?`\u6B63\u5728\u751F\u6210 ${st.elapsed}s`:"\u751F\u6210\u672C\u671F\u6218\u62A5"}
        </button>

        ${st.error?`<div class="raw-banner" style="margin-top:12px"><div class="txt"><b>\u5931\u8D25</b>\uFF1A${esc(st.error)}</div></div>`:""}

        <div class="hint mt-8">
          \u8BFB\u53D6\u6D3B\u52A8\u7EAA\u8981\u3001\u53C2\u4F1A\u8005\u6863\u6848\u4E0E\u9700\u6C42\u5927\u5385\uFF0C\u7EA6 8\u201320 \u79D2\u3002<br>
          \u751F\u6210\u540E\u5148\u9884\u89C8\u3001\u590D\u5236\uFF1B\u786E\u8BA4\u65E0\u8BEF\u518D\u70B9\u300C\u5B58\u8FDB\u77E5\u8BC6\u5E93\u300D\uFF0C\u4F1A\u5199\u5165 wiki/04-reports \u5E76\u91CD\u5EFA\u7AD9\u70B9\u3002
        </div>
      </div>
    </section>

    <section class="card report-preview">
      <div class="rp-head">
        <span>\u9884\u89C8 \xB7 ${toneLabel}</span>
        ${st.loading?`<span style="margin-left:auto;color:var(--muted)">${icon("clock")}\u751F\u6210\u4E2D\u2026</span>`:r?`<span class="ok">${icon("check")}\u5DF2\u751F\u6210</span>`:""}
      </div>

      ${st.loading?skeleton:r?`<div class="article" id="report-article">
            ${st.tone==="moments"?"":`<h1>${esc(r.title)}</h1>`}
            ${st.tone!=="moments"&&metaLine?`<div class="art-meta">${metaLine}</div>`:""}
            ${mdToHtml(r.body)}
            <div class="art-foot">\u672C\u6587\u7531 AI \u4ECE\u6D3B\u52A8\u7EAA\u8981\u4E0E\u53C2\u4F1A\u8005\u6863\u6848\u805A\u5408\u751F\u6210${r.event?`\uFF0C\u6765\u6E90\uFF1A${esc(r.event.title)} \u5F55\u97F3\u8F6C\u5199`:""}\u3002
\u6240\u6709\u91D1\u989D\u3001\u8BA2\u5355\u91CF\u3001\u56E2\u961F\u89C4\u6A21\u5747\u4E3A\u4E0E\u4F1A\u8005\u5F53\u573A\u81EA\u8FF0\uFF0C\u672A\u7ECF\u7B2C\u4E09\u65B9\u6838\u5B9E\uFF0C\u53D1\u5E03\u524D\u8BF7\u4EBA\u5DE5\u786E\u8BA4\u3002</div>
          </div>

          ${notes.length||quotes.length?`<div class="rp-check">
            <div class="rp-check-hd">${icon("check")}\u53D1\u5E03\u524D\u6838\u5BF9
              <span class="fs-11 faint">${notes.length} \u6761\u5F85\u6838\u5B9E \xB7 ${quotes.length} \u5904\u5F15\u7528</span></div>
            <div class="rp-check-bd">
              ${notes.map(n=>`<div class="rp-note">${esc(n)}</div>`).join("")}
              ${quotes.map(q=>`<div class="rp-quote">\u300C${esc(q.text)}\u300D<span class="fs-11 faint">\u2014\u2014 ${esc(q.from||"\u672A\u5177\u540D")}</span></div>`).join("")}
            </div>
          </div>`:""}

          <div class="card-bd" style="border-top:1px solid var(--line);">
            ${st.archive?`<div class="report-archive">
              ${icon("check")}\u5DF2\u5F52\u6863\uFF1A<a href="${esc(st.archive.url)}">${esc(st.archive.title)}</a>
              <span>${st.rebuilding?"\u6B63\u5728\u91CD\u5EFA\u77E5\u8BC6\u5E93\u2026":"\u77E5\u8BC6\u5E93\u91CC\u5DF2\u53EF\u8BBF\u95EE"}</span>
            </div>`:""}
            ${st.archiveError?`<div class="raw-banner" style="margin-bottom:12px"><div class="txt"><b>\u5F52\u6863\u5931\u8D25</b>\uFF1A${esc(st.archiveError)}</div></div>`:""}
            <div style="display:flex;gap:9px;flex-wrap:wrap;align-items:center">
              <div class="gen-meta" style="border:0;padding:0;margin:0">
                <span>${r.words} \u5B57</span><span>\xB7</span><span>\u8017\u65F6 ${r.seconds}s</span>
                ${r.stats?`<span>\xB7</span><span>\u7D20\u6750 ${r.stats.briefs} \u4F4D\u53C2\u4F1A\u8005 + ${r.stats.needs} \u6761\u9700\u6C42</span>`:""}
              </div>
              <div class="row" style="margin-left:auto;flex-wrap:wrap">
                <button class="btn btn-ghost btn-sm" onclick="downloadReport()">${icon("download")}\u4E0B\u8F7D .md</button>
                <button class="btn btn-ghost btn-sm" onclick="copyReportMd()">${icon("copy")}Markdown</button>
                <button class="btn btn-ghost btn-sm" onclick="copyReportRich()">${icon("copy")}\u590D\u5236\u5168\u6587</button>
                <button class="btn btn-primary btn-sm" onclick="archiveReport()"
                  ${st.archiving||st.rebuilding||st.archive?"disabled":""}>
                  ${icon("book")}${st.archiving?"\u6B63\u5728\u5199\u5165\u2026":st.rebuilding?"\u91CD\u5EFA\u4E2D\u2026":st.archive?"\u5DF2\u5F52\u6863":"\u5B58\u8FDB\u77E5\u8BC6\u5E93"}
                </button>
              </div>
            </div>
          </div>`:`<div class="empty" style="padding:90px 20px">${icon("file")}<div>\u9009\u4E00\u4E2A\u6D3B\u52A8\u3001\u4E00\u79CD\u6587\u4F53\uFF0C\u751F\u6210\u4E00\u7BC7\u53EF\u4EE5\u76F4\u63A5\u53D1\u5E03\u7684\u6218\u62A5\u3002<br>\u91D1\u53E5\u3001\u89C2\u70B9\u3001\u6570\u5B57\u90FD\u4F1A\u4ECE\u77E5\u8BC6\u5E93\u91CC\u62BD\u53D6\uFF0C\u4E0D\u4F1A\u7F16\u9020\u3002</div></div>`}
    </section>
  </div>`}async function ensureReport(force=!1){const st=state.report;if(!(st.loaded&&!force)){try{const d=await api("/report/events");if(st.events=d.events||[],st.sources=d.sources||[],st.tones=d.tones||{},st.loaded=!0,st.sources.some(s=>s.value===st.source)){const sel=st.sources.find(s=>s.value===st.source);st.event=sel&&sel.kind==="event"?sel.file:""}else{const oldSource=st.source||st.event,first=st.sources.find(s=>s.kind==="event")||st.sources[0];st.source=first?first.value:"",st.event=first&&first.kind==="event"?first.file:"",st.result=null,st.archive=null,st.archiveError="",oldSource&&st.source&&toast("\u539F\u6765\u7684\u6570\u636E\u6E90\u5DF2\u7ECF\u4E0D\u5728\u77E5\u8BC6\u5E93\uFF0C\u5DF2\u5207\u5230\u73B0\u6709\u7684\u6700\u8FD1\u4E00\u6863")}saveReport()}catch(e){st.error=e.message}state.view==="report"&&renderPage()}}function setReportSource(v){const st=state.report;st.source=v;const sel=(st.sources||[]).find(s=>s.value===v);st.event=sel&&sel.kind==="event"?sel.file:"",st.result=null,st.error=null,st.archive=null,st.archiveError="",st.rebuilding=!1,saveReport(),renderPage()}function setReportEvent(v){setReportSource("event:"+v)}function toggleReportFlag(key,checked){state.report[key]=!!checked,saveReport()}function setReportTone(k){state.report.tone=k,state.report.result=null,state.report.error=null,state.report.archive=null,state.report.archiveError="",state.report.rebuilding=!1,saveReport(),renderPage()}let reportTimer=null;async function genReport(){const st=state.report;if(!st.source||!(st.sources||[]).some(s=>s.value===st.source)){if(await ensureReport(!0),!(st.sources||[]).length){toast("\u77E5\u8BC6\u5E93\u91CC\u8FD8\u6CA1\u6709\u6D3B\u52A8\u7EAA\u8981\uFF0C\u4E5F\u6CA1\u6709\u53EF\u7528\u7684\u8F6C\u5199","bad");return}if(!st.source){toast("\u5148\u9009\u4E00\u4E2A\u6570\u636E\u6765\u6E90","bad");return}toast("\u539F\u6765\u7684\u6570\u636E\u6E90\u4E0D\u5728\u4E86\uFF0C\u5DF2\u5207\u5230\u73B0\u6709\u7684\u6700\u8FD1\u4E00\u6863\uFF0C\u8BF7\u786E\u8BA4\u540E\u518D\u751F\u6210")}st.loading=!0,st.error=null,st.result=null,st.elapsed=0,st.startedAt=Date.now();const payload={source:st.source||(st.event?"event:"+st.event:""),tone:st.tone,include_needs:st.includeNeeds!==!1,include_concepts:!!st.includeConcepts};st.archive=null,st.archiveError="",st.rebuilding=!1,renderPage(),clearInterval(reportTimer),reportTimer=setInterval(()=>{st.elapsed=Math.round((Date.now()-st.startedAt)/1e3);const btn=document.querySelector(".report-grid .btn-block");btn&&(btn.innerHTML=`${icon("spark")}\u6B63\u5728\u751F\u6210 ${st.elapsed}s`)},1e3);try{const r=await api("/report/generate",{method:"POST",body:payload});st.result=r,saveReport(),toast(`\u751F\u6210\u5B8C\u6210\uFF0C${r.words} \u5B57`)}catch(e){st.error=e.message,toast("\u751F\u6210\u5931\u8D25\uFF1A"+e.message,"bad"),(e.message||"").includes("\u627E\u4E0D\u5230\u8FD9\u4E2A\u6D3B\u52A8")&&(await ensureReport(!0),st.error="")}finally{clearInterval(reportTimer),st.loading=!1,renderPage()}}async function archiveReport(){const st=state.report,r=st.result;if(!(!r||st.archiving||st.rebuilding||st.archive)){st.archiving=!0,st.archiveError="",renderPage();try{const sel=(st.sources||[]).find(s2=>s2.value===st.source)||{},d=await api("/report/save",{method:"POST",body:{event:st.event,title:r.title,body:r.body,tone:st.tone,date:sel.date||"",source:st.source}});st.archive=d,st.archiving=!1,st.rebuilding=!0,renderPage(),toast("\u5DF2\u5199\u5165\u77E5\u8BC6\u5E93\uFF0C\u6B63\u5728\u91CD\u5EFA\u7AD9\u70B9\u2026");try{await api("/ingest/rebuild",{method:"POST"})}catch{}const s=await waitRebuild();st.rebuilding=!1,s&&s.error?(st.archiveError="\u6587\u4EF6\u5DF2\u5199\u5165\uFF0C\u4F46\u7AD9\u70B9\u91CD\u5EFA\u5931\u8D25\uFF1A"+s.error,toast("\u91CD\u5EFA\u5931\u8D25\uFF0C\u6587\u4EF6\u5DF2\u4FDD\u5B58","bad")):s?toast("\u6218\u62A5\u5DF2\u5F52\u6863\uFF0C\u77E5\u8BC6\u5E93\u91CC\u53EF\u4EE5\u770B\u4E86"):st.archiveError="\u6587\u4EF6\u5DF2\u5199\u5165\uFF0C\u91CD\u5EFA\u4ECD\u5728\u540E\u53F0\u8FDB\u884C\uFF0C\u7A0D\u540E\u5237\u65B0\u77E5\u8BC6\u5E93\u67E5\u770B",renderPage()}catch(e){st.archiving=!1,st.archiveError=e.message,renderPage(),toast("\u5F52\u6863\u5931\u8D25\uFF1A"+e.message,"bad")}}}function copyText(text){navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(text).catch(()=>fallbackCopy(text)):fallbackCopy(text)}function fallbackCopy(text){const ta=document.createElement("textarea");ta.value=text,ta.style.cssText="position:fixed;top:-1000px",document.body.appendChild(ta),ta.select();try{document.execCommand("copy")}catch{}ta.remove()}async function copyReportRich(){const el=$("#report-article");if(!el){toast("\u8FD8\u6CA1\u6709\u751F\u6210\u5185\u5BB9","bad");return}try{await navigator.clipboard.write([new ClipboardItem({"text/html":new Blob([el.innerHTML],{type:"text/html"}),"text/plain":new Blob([el.innerText],{type:"text/plain"})})]),toast("\u5DF2\u590D\u5236\uFF0C\u53EF\u76F4\u63A5\u7C98\u5230\u516C\u4F17\u53F7\u540E\u53F0");return}catch{}try{const range=document.createRange();range.selectNodeContents(el);const sel=window.getSelection();sel.removeAllRanges(),sel.addRange(range);const ok=document.execCommand("copy");if(sel.removeAllRanges(),ok){toast("\u5DF2\u590D\u5236\uFF0C\u53EF\u76F4\u63A5\u7C98\u5230\u516C\u4F17\u53F7\u540E\u53F0");return}}catch{}copyText(el.innerText),toast("\u5DF2\u590D\u5236\u4E3A\u7EAF\u6587\u672C")}function reportMarkdown(){const r=state.report.result;if(!r)return"";const meta=r.event?[`> ${r.event.date}\u3000${r.event.location||""}\u3000\u5230\u573A ${r.event.attendees} \u4EBA`,""].join(`
`):"";return`# ${r.title}

${meta}${r.body}
`}function copyReportMd(){const md=reportMarkdown();if(!md){toast("\u8FD8\u6CA1\u6709\u751F\u6210\u5185\u5BB9","bad");return}copyText(md),toast("\u5DF2\u590D\u5236 Markdown \u539F\u6587")}function downloadReport(){const r=state.report.result;if(!r){toast("\u8FD8\u6CA1\u6709\u751F\u6210\u5185\u5BB9","bad");return}const md=reportMarkdown(),blob=new Blob([md],{type:"text/markdown;charset=utf-8"}),a=document.createElement("a"),safe=`${r.event?r.event.date+" ":""}${r.title}`.replace(/[\\/:*?"<>|]/g,"_").slice(0,60);a.href=URL.createObjectURL(blob),a.download=`${safe}.md`,a.style.display="none",document.body.appendChild(a),a.click(),a.remove(),setTimeout(()=>URL.revokeObjectURL(a.href),3e3),toast("\u5DF2\u4E0B\u8F7D")}
