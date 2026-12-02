function needStage(status){return status==="open"?"open":status==="matched"?"matched":"closed"}function viewHome(){const open=state.needs.filter(n=>needStage(n.status)!=="closed"),closed=state.needs.filter(n=>needStage(n.status)==="closed"),countType=(list,t)=>list.filter(x=>x.type===t).length,byType=["seek","offer","partner","idea"].map(t=>({t,label:needMeta(t)[0],n:countType(state.needs,t),open:countType(open,t),closed:countType(closed,t)})),recent=open.slice(0,4);return`
  <section class="hero" style="grid-template-columns:1fr">
    <div class="hero-copy">
      <div class="eyebrow"><i></i>${(()=>{const me=meInList();return me?`\u6B22\u8FCE\u56DE\u6765\uFF0C${esc(me.name)}`:`${state.members.length} \u4F4D\u6210\u5458 \xB7 ${open.length} \u6761\u9700\u6C42\u5728\u6D41\u8F6C`})()}</div>
      <h1 class="display">\u8BA9\u77E5\u8BC6\u627E\u5230\u4EBA\uFF0C<br>\u8BA9\u4EBA\u627E\u5230\u5F7C\u6B64\u3002</h1>
      <p class="lede">\u5728\u8FD9\u91CC\u627E\u6210\u5458\u3001\u53D1\u9700\u6C42\u3001\u8DDF\u8FDB\u5408\u4F5C\u3002${canAccessKb()?"\u6253\u5F00\u77E5\u8BC6\u5E93\uFF0C\u53EF\u4EE5\u67E5\u9605\u5DF2\u83B7\u6388\u6743\u7684\u6D3B\u52A8\u7EAA\u8981\u3001\u4EBA\u7269\u6863\u6848\u548C\u6982\u5FF5\u8BCD\u6761\u3002":"\u5982\u9700\u67E5\u9605\u793E\u533A\u77E5\u8BC6\u5E93\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u5F00\u901A\u8D44\u6599\u6743\u9650\u3002"}</p>
      <div class="hero-actions">
        <button class="btn btn-primary" onclick="openNeedForm()">${icon("plus")}\u53D1\u4E00\u6761\u9700\u6C42</button>
        ${isAdmin()?`<button class="btn btn-ghost" onclick="go('match')">${icon("link")}\u770B\u64AE\u5408</button>`:`<button class="btn btn-ghost" onclick="go('members')">${icon("users")}\u627E\u6210\u5458</button>`}
      </div>
    </div>
  </section>

  ${salonAnnouncements()}
  <section class="stat-strip">
    <div class="stat"><div class="stat-k">\u793E\u533A\u6210\u5458</div><div class="stat-v">${state.members.length}<small>\u4F4D</small></div><div class="stat-d">\u5DF2\u5EFA\u6863</div></div>
    <div class="stat"><div class="stat-k">\u9700\u6C42\u603B\u6570</div><div class="stat-v">${state.needs.length}<small>\u6761</small></div><div class="stat-d up">${open.length} \u6761\u8FDB\u884C\u4E2D${closed.length?` \xB7 ${closed.length} \u6761\u5DF2\u7ED3\u675F`:""}</div></div>
    <div class="stat"><div class="stat-k">\u6C42\u8D44\u6E90</div><div class="stat-v">${byType[0].open}<small>\u6761</small></div><div class="stat-d">${byType[0].closed?`\u8FDB\u884C\u4E2D\uFF1B\u53E6\u6709 ${byType[0].closed} \u6761\u5DF2\u7ED3\u675F`:"\u8FDB\u884C\u4E2D"}</div></div>
    <div class="stat"><div class="stat-k">\u53EF\u63D0\u4F9B</div><div class="stat-v">${byType[1].open}<small>\u6761</small></div><div class="stat-d">${byType[1].closed?`\u8FDB\u884C\u4E2D\uFF1B\u53E6\u6709 ${byType[1].closed} \u6761\u5DF2\u7ED3\u675F`:"\u8FDB\u884C\u4E2D"}</div></div>
  </section>

  <div class="home-grid">
    <section class="card">
      <div class="section-head"><h2>\u8FDB\u884C\u4E2D\u7684\u9700\u6C42</h2><span class="cnt">${open.length}</span><button class="link" onclick="go('needs')">\u53BB\u5927\u5385 ${icon("arrowR")}</button></div>
      ${recent.length?`<div class="note-list">${recent.map(n=>{const[label,cls]=needMeta(n.type);return`<div class="note-row" onclick="openNeed(${jsq(n.id)})">
          <div class="note-main">
            <div class="note-title"><span class="badge ${cls}">${label}</span>${esc(n.title)}</div>
            <div class="note-ex">${esc((n.body||"").slice(0,90))}</div>
            <div class="note-meta"><span>${esc(n.author?.name||"")}</span><span class="dot-div"></span><span>${fmtDate(n.created_at)}</span></div>
          </div>
          <div class="note-arrow">${icon("arrowR")}</div>
        </div>`}).join("")}</div>`:`<div class="empty">${icon("spark")}<div>${closed.length?`\u73B0\u5728\u6CA1\u6709\u8FDB\u884C\u4E2D\u7684\u9700\u6C42\u3002<br>\u5DF2\u7ED3\u675F\u7684 ${closed.length} \u6761\u5728\u9700\u6C42\u5927\u5385\u300C\u5DF2\u7ED3\u675F\u300D\u91CC\u3002
           <div style="margin-top:14px"><button class="btn btn-ghost btn-sm" onclick="go('needs');setNeedTab('closed')">\u53BB\u770B\u5DF2\u7ED3\u675F\u7684\u9700\u6C42 ${icon("arrowR")}</button></div>`:"\u8FD8\u6CA1\u6709\u9700\u6C42\u3002<br>\u53D1\u7B2C\u4E00\u6761\uFF0C\u770B\u770B\u8C01\u4F1A\u63A5\u3002"}</div></div>`}
    </section>

    <div class="home-side">
      <section class="card">
        <div class="section-head"><h2>\u9700\u6C42\u6784\u6210</h2><span class="fs-11 faint">\u542B\u5DF2\u7ED3\u675F</span></div>
        <div class="card-bd">
          ${byType.map(b=>`<div style="margin-bottom:14px">
            <div class="row" style="justify-content:space-between;margin-bottom:5px"><span class="fs-12">${b.label}</span><span class="fs-11 faint">${b.n}</span></div>
            <div class="meter"><i style="width:${state.needs.length?b.n/state.needs.length*100:0}%"></i></div>
          </div>`).join("")}
        </div>
      </section>
      ${canAccessKb()?`<section class="card">
        <div class="section-head"><h2>\u77E5\u8BC6\u5E93</h2></div>
        <div class="card-bd">
          <p class="sub" style="margin-bottom:12px">\u5F55\u97F3\u8F6C\u5199\u3001\u4EBA\u7269\u6863\u6848\u3001\u6982\u5FF5\u8BCD\u6761\uFF0C\u5168\u90E8\u4EE5 Markdown \u5B58\u5728\u672C\u9879\u76EE\u7684\u77E5\u8BC6\u5E93\u91CC\u3002</p>
          <button class="btn btn-ghost btn-block" onclick="openKb()">${icon("graph")}\u8FDB\u5165\u77E5\u8BC6\u5E93\u4E0E\u56FE\u8C31</button>
        </div>
      </section>`:""}
    </div>
  </div>`}function viewNeeds(){const tabs=[["all","\u5168\u90E8"],["seek","\u6C42\u8D44\u6E90"],["offer","\u7ED9\u8D44\u6E90"],["partner","\u627E\u642D\u5B50"],["idea","\u9879\u76EE\u60F3\u6CD5"]],tab=state.needTab,stages=[["open","\u62DB\u52DF\u4E2D"],["matched","\u8DDF\u8FDB\u4E2D"],["closed","\u5DF2\u7ED3\u675F"]];let list=state.needs.filter(n=>needStage(n.status)===tab);if(state.filter!=="all"&&(list=list.filter(n=>n.type===state.filter)),state.query){const q=state.query.toLowerCase();list=list.filter(n=>(n.title+n.body+(n.tags||[]).join("")).toLowerCase().includes(q))}return`
  <div class="page-head-row">
    <div><h1 class="h1">\u9700\u6C42\u5927\u5385</h1><p class="page-sub">\u8C01\u7F3A\u4EC0\u4E48\u3001\u8C01\u80FD\u7ED9\u4EC0\u4E48\uFF0C\u5199\u4E0B\u6765\u5C31\u4F1A\u6709\u4EBA\u770B\u89C1\u3002\u6BCF\u6761\u9700\u6C42\u90FD\u80FD\u7B97\u51FA\u6700\u53EF\u80FD\u5E2E\u4E0A\u5FD9\u7684\u4EBA\u3002</p></div>
    <button class="btn btn-primary" onclick="openNeedForm()">${icon("plus")}\u53D1\u4E00\u6761\u9700\u6C42</button>
  </div>
  <div class="tabs">
    ${stages.map(([value,label])=>{const count=state.needs.filter(n=>needStage(n.status)===value).length;return`<button class="${tab===value?"on":""}" onclick="setNeedTab('${value}')">${label}${count?" "+count:""}</button>`}).join("")}
  </div>
  <div class="tabs">${tabs.map(([k,label])=>`<button class="${state.filter===k?"on":""}" onclick="setFilter('${k}')">${label}</button>`).join("")}</div>
  ${list.length?`<div class="need-grid">${list.map(needCard).join("")}</div>`:`<section class="card"><div class="empty">${icon("spark")}<div>\u5F53\u524D\u5206\u7C7B\u4E0B\u6CA1\u6709\u7B26\u5408\u6761\u4EF6\u7684\u9700\u6C42\u3002</div></div></section>`}`}function setNeedTab(k){state.needTab=["open","matched","closed"].includes(k)?k:"open",renderPage()}function acceptedAlerts(){return(state.claimsMine||[]).filter(c=>c.status==="accepted"&&!c.seen_at)}function claimAlertBanner(){const list=acceptedAlerts();return list.length?`<section class="alert-banner">${list.map(c=>`
    <div class="alert-item">
      <span class="alert-icon">${icon("check")}</span>
      <div class="alert-main">
        <b>\u4F60\u7684\u5BF9\u63A5\u7533\u8BF7\u5DF2\u88AB\u91C7\u7EB3</b>
        <span>\u300C${esc(c.need?.title||"")}\u300D\xB7 \u53D1\u5E03\u4EBA ${esc(c.need?.author?.name||"")}\uFF0C\u6253\u5F00\u9700\u6C42\u53EF\u67E5\u770B\u8FDB\u5EA6\uFF0C\u5E76\u6309\u63D0\u793A\u7533\u8BF7\u4EA4\u6362\u8054\u7CFB\u65B9\u5F0F</span>
      </div>
      <button class="btn btn-ghost btn-sm" onclick="ackClaim('${c.id}')">\u77E5\u9053\u4E86</button>
      <button class="btn btn-primary btn-sm" onclick="openNeed(${jsq(c.need?.id||"")})">\u53BB\u770B\u9700\u6C42</button>
    </div>`).join("")}</section>`:""}async function ackClaim(id){try{await api("/needs/claims/"+encodeURIComponent(id)+"/seen",{method:"PATCH"})}catch(e){toast("\u6807\u8BB0\u5931\u8D25\uFF1A"+e.message,"bad");return}const c=state.claimsMine.find(x=>x.id===id);c&&(c.seen_at=new Date().toISOString()),renderPage()}function needCard(n){const[label,cls]=needMeta(n.type),[sLabel,sCls]=needStatusMeta(n.status);return`<article class="card need-card" onclick="openNeed(${jsq(n.id)})">
    <div class="need-top"><span class="badge ${cls}">${label}</span>
      ${n.status&&n.status!=="open"?`<span class="badge ${sCls}">${sLabel}</span>`:""}
      ${n.my_claim==="accepted"?'<span class="badge b-person">\u4F60\u5DF2\u88AB\u91C7\u7EB3</span>':n.my_claim==="pending"?'<span class="badge b-gray">\u5BF9\u63A5\u5F85\u5904\u7406</span>':n.my_claim==="declined"?'<span class="badge b-gray">\u672A\u901A\u8FC7</span>':""}
      ${n.claim_count?`<span class="claim-count">${n.claim_count} \u4EBA\u60F3\u63A5</span>`:""}
      <span class="time">${fmtDate(n.created_at)}</span></div>
    <h3>${esc(n.title)}</h3>
    <p class="need-desc">${esc(n.body||"")}</p>
    ${(n.tags||[]).length?`<div class="tags need-tags">${n.tags.map(t=>`<span class="tag">${esc(t)}</span>`).join("")}</div>`:""}
    <div class="need-foot">
      <div class="need-author">${av(n.author,22)}<b>${esc(n.author?.name||"")}</b><span>${esc(n.author?.role||"")}</span></div>
      <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="event.stopPropagation();openMatchFor(${jsq(n.id)})">${icon("link")}\u627E\u4EBA</button>
    </div>
  </article>`}function viewMembers(){const q=state.query.toLowerCase(),list=q?state.members.filter(m=>(m.name+m.alias+m.role+(m.tags||[]).join("")).toLowerCase().includes(q)):state.members;return`
  <div class="page-head-row">
    <div><h1 class="h1">\u6210\u5458</h1><p class="page-sub">\u4ECE ${state.members.length} \u4EFD\u4EBA\u7269\u6863\u6848\u91CC\u627E\u4EBA\u3002\u8EAB\u4EFD\u3001\u8D44\u6E90\u3001\u53C2\u4E0E\u7684\u573A\u6B21\u90FD\u5728\u8FD9\u91CC\u3002</p></div>
  </div>
  <div class="card" style="margin-bottom:16px">
    <div class="toolbar" style="border-bottom:0">
      <div class="grow">${icon("search")}<input class="inp" id="memberSearch" placeholder="\u641C\u59D3\u540D\u3001\u522B\u540D\u3001\u8EAB\u4EFD\u2026" value="${esc(state.query)}" oninput="onSearch(this.value)"></div>
      <span class="fs-11 faint">${list.length} / ${state.members.length}</span>
    </div>
  </div>
  ${list.length?`<div class="need-grid">${list.map(m=>`
    <article class="card need-card" onclick="openMember(${jsq(m.id)})">
      <div class="row" style="gap:11px;margin-bottom:10px">
        ${av(m,40)}
        <div style="min-width:0">
          <div style="font-size:14.5px;font-weight:650">${esc(m.name)}${m.alias?`<span class="fs-11 faint" style="font-weight:400;margin-left:6px">${esc(m.alias)}</span>`:""}</div>
          <div class="fs-11 faint" style="margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.role||"")}</div>
        </div>
      </div>
      ${m.bio?`<p class="need-desc" style="-webkit-line-clamp:3">${esc(m.bio)}</p>`:""}
      <div class="need-foot">
        <div class="tags">${(m.tags||[]).slice(0,3).map(t=>`<span class="tag">${esc(t)}</span>`).join("")}</div>
        <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="event.stopPropagation();openCard(${jsq(m.id)})">${icon("user")}\u540D\u7247</button>
        <span class="fs-11 faint">${(m.events||[]).length} \u573A</span>
      </div>
    </article>`).join("")}</div>`:`<section class="card"><div class="empty">${icon("users")}<div>\u6CA1\u6709\u5339\u914D\u7684\u6210\u5458\u3002</div></div></section>`}`}function viewMatch(){if(state.match.loading||!state.match.data)return`<div class="page-head-row"><div><h1 class="h1">\u64AE\u5408\u770B\u677F</h1>
      <p class="page-sub">\u6309\u9700\u6C42\u6807\u7B7E\u4E0E\u6863\u6848\u4FE1\u606F\u7684\u91CD\u5408\u5EA6\u7B97\u5206\uFF0C\u5217\u51FA\u6700\u8BE5\u88AB\u4ECB\u7ECD\u7684\u4EBA\u3002</p></div></div>
      <section class="card"><div class="empty">${icon("clock")}<div>${state.needs.length?"\u7B97\u5206\u4E2D\u2026":"\u8FD8\u6CA1\u6709\u9700\u6C42\uFF0C\u5148\u53BB\u5927\u5385\u53D1\u4E00\u6761\u3002"}</div></div></section>`;const{need,candidates}=state.match.data;return`
  <div class="page-head-row">
    <div><h1 class="h1">\u64AE\u5408\u770B\u677F</h1><p class="page-sub">\u6309\u9700\u6C42\u6807\u7B7E\u4E0E\u6863\u6848\u4FE1\u606F\u7684\u91CD\u5408\u5EA6\u7B97\u5206\uFF0C\u5217\u51FA\u6700\u8BE5\u88AB\u4ECB\u7ECD\u7684\u4EBA\u3002</p></div>
    <select class="inp" style="width:auto;min-width:280px;margin-left:auto" onchange="setMatchNeed(this.value)">
      ${state.needs.map(n=>`<option value="${n.id}" ${n.id===need.id?"selected":""}>${esc(n.title)}</option>`).join("")}
    </select>
  </div>

  <section class="card" style="margin-bottom:16px">
    <div class="card-bd tight">
      <div class="row" style="gap:8px;margin-bottom:6px"><span class="badge ${needMeta(need.type)[1]}">${needMeta(need.type)[0]}</span>
        <b style="font-size:14px">${esc(need.title)}</b></div>
      <div class="tags">${(need.tags||[]).map(t=>`<span class="tag">${esc(t)}</span>`).join("")||'<span class="fs-11 faint">\u6CA1\u6709\u6807\u7B7E\uFF0C\u64AE\u5408\u7CBE\u5EA6\u4F1A\u4F4E</span>'}</div>
    </div>
  </section>

  ${candidates.length?`<div class="match-grid">${candidates.map(c=>{const introduced=c.intro_status==="introduced";return`<article class="card mcard ${introduced?"is-introduced":""}">
      <div class="mcard-top">
        <div class="mcard-pair">${av(c.member,36)}
          <div style="min-width:0"><div class="nm">${esc(c.member.name)}</div>
            <div class="ids">${esc(c.member.role||"")}</div></div>
        </div>
        <div class="score">${c.score}<small>\u5339\u914D\u5EA6</small></div>
      </div>
      <div class="mcard-why">${c.reasons.length?c.reasons.map(r=>`<b>\xB7</b> ${esc(r)}`).join("<br>"):"\u4FE1\u606F\u91CD\u53E0\u8F83\u5C11\uFF0C\u53EF\u4EE5\u4EBA\u5DE5\u770B\u4E00\u773C"}</div>
      <div class="mcard-foot">
        <button class="btn btn-ghost btn-sm" onclick="openMember(${jsq(c.member.id)})">\u770B\u6863\u6848</button>
        ${introduced?`<button class="btn btn-ghost btn-sm intro-done" disabled>${icon("check")}\u5DF2\u4ECB\u7ECD \xB7 ${fmtDate(c.intro_at)}</button>`:`<button class="btn btn-primary btn-sm" onclick="askIntro(${jsq(need.id)},${jsq(c.member.id)})">${icon("check")}\u5DF2\u4ECB\u7ECD</button>`}
      </div>
    </article>`}).join("")}</div>`:`<section class="card"><div class="empty">${icon("link")}<div>\u6CA1\u7B97\u51FA\u5408\u9002\u7684\u5019\u9009\u4EBA\u3002<br>\u7ED9\u9700\u6C42\u8865\u51E0\u4E2A\u5177\u4F53\u6807\u7B7E\u518D\u8BD5\u3002</div></div></section>`}

  ${introsHtml()}`}function introsHtml(){const list=state.match.intros||[];return list.length?`<section class="card" style="margin-top:16px">
    <div class="section-head"><h2>\u5DF2\u4ECB\u7ECD\u8BB0\u5F55</h2><span class="cnt">${list.length}</span>
      <span class="fs-11 faint" style="margin-left:auto">\u6700\u8FD1 ${list.length} \u6761</span></div>
    <div class="intro-list">
      ${list.map(x=>`<div class="intro-row">
        <span class="intro-dot">${icon("check")}</span>
        <div class="intro-main">
          <div class="intro-line"><b>${esc(x.member_name||"\u5DF2\u5220\u9664\u7684\u6863\u6848")}</b>
            <span class="intro-arrow">\u2192</span>
            <button class="intro-need" onclick="openNeed(${jsq(x.need_id||"")})">${esc(x.need_title||"\u9700\u6C42\u5DF2\u5220\u9664")}</button>
          </div>
          <div class="intro-meta">${fmtDate(x.created_at)}${x.note?" \xB7 "+esc(x.note):""}${x.score?" \xB7 \u5339\u914D\u5EA6 "+x.score:""}</div>
        </div>
      </div>`).join("")}
    </div>
  </section>`:`<section class="card" style="margin-top:16px">
      <div class="section-head"><h2>\u5DF2\u4ECB\u7ECD\u8BB0\u5F55</h2><span class="cnt">0</span></div>
      <div class="empty" style="padding:38px 20px">${icon("check")}<div>\u8FD8\u6CA1\u6709\u8BB0\u5F55\u3002\u70B9\u5019\u9009\u4EBA\u5361\u7247\u4E0A\u7684\u300C\u5DF2\u4ECB\u7ECD\u300D\uFF0C\u8FD9\u91CC\u4F1A\u7559\u4E0B\u75D5\u8FF9\u3002</div></div>
    </section>`}async function ensureMatch(needId){if(!state.needs.length)return;const id=needId||state.match.needId||state.needs[0].id;state.match.needId=id,state.match.loading=!0,renderPage();try{state.match.data=await api("/match/"+id);try{state.match.intros=await api("/match/intros?limit=20")}catch{}}catch(e){toast("\u64AE\u5408\u5931\u8D25\uFF1A"+e.message,"bad"),state.match.data=null}state.match.loading=!1,state.view==="match"&&renderPage()}function setMatchNeed(id){state.match.data=null,ensureMatch(id)}function askIntro(needId,memberId){const name=(state.match.data?.candidates||[]).find(x=>x.member.id===memberId)?.member?.name||"\u8FD9\u4F4D\u6210\u5458";$("#overlays").innerHTML=`<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal" role="dialog" aria-label="\u6807\u8BB0\u5DF2\u4ECB\u7ECD">
      <div class="sheet-hd"><div><h2>\u6807\u8BB0\u300C\u5DF2\u4ECB\u7ECD\u300D</h2>
        <p class="drawer-sub">\u628A ${esc(name)} \u4ECB\u7ECD\u7ED9\u8FD9\u6761\u9700\u6C42\u3002\u8FD9\u6761\u8BB0\u5F55\u4F1A\u51FA\u73B0\u5728\u9700\u6C42\u8BE6\u60C5\u91CC\uFF0C\u4F5C\u8005\u80FD\u770B\u5230\u3002</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon("x")}</button></div>
      <div class="sheet-bd">
        <div class="field"><label>\u5907\u6CE8 <span class="opt">\u53EF\u9009\uFF0C\u4F5C\u8005\u80FD\u770B\u5230</span></label>
          <textarea class="inp" id="introNote" rows="3" maxlength="200" placeholder="\u4F8B\u5982\uFF1A\u5DF2\u62C9\u7FA4\uFF0C\u8BA9\u4ED6\u76F4\u63A5\u8054\u7CFB\u4F60"></textarea></div>
      </div>
      <div class="sheet-ft">
        <button class="btn btn-ghost" onclick="closeOverlay()">\u53D6\u6D88</button>
        <button class="btn btn-primary" onclick="markIntro(${jsq(needId)},${jsq(memberId)}, document.querySelector('#introNote').value)">${icon("check")}\u786E\u8BA4\u5DF2\u4ECB\u7ECD</button>
      </div>
    </div>
  </div>`}async function markIntro(needId,memberId,note=""){try{const d=await api(`/match/${needId}/intro`,{method:"POST",body:{member_id:memberId,note}});closeOverlay();const data=state.match.data;if(data&&data.need?.id===needId){const c=data.candidates.find(x=>x.member.id===memberId);c&&(c.intro_status="introduced",c.intro_at=d.created_at||"",c.intro_note=d.note||"")}toast(`\u5DF2\u8BB0\u5F55\uFF1A\u628A ${d.member_name||"\u8FD9\u4F4D\u6210\u5458"} \u4ECB\u7ECD\u7ED9\u8FD9\u6761\u9700\u6C42`);try{state.match.intros=await api("/match/intros?limit=20")}catch{}state.view==="match"&&renderPage()}catch(e){toast("\u8BB0\u5F55\u5931\u8D25\uFF1A"+e.message,"bad")}}
