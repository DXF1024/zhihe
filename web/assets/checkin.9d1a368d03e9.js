function ensureCheckin(){state.checkin.loaded||loadCheckinList()}async function loadCheckinList(){const st=state.checkin;st.loading=!0,st.error="";try{const[ev,se]=await Promise.all([api("/checkin/events"),api("/checkin/sessions")]);st.events=ev.events||[],st.sessions=se.sessions||[],st.loaded=!0,!st.selectedEvent&&st.events.length&&(st.selectedEvent=st.events[0].event_key)}catch(e){st.error=e.message}st.loading=!1,state.view==="checkin"&&renderPage()}async function openCheckinSession(id){const st=state.checkin;st.busy=!0,st.error="";try{const d=await api("/checkin/sessions/"+encodeURIComponent(id));st.session=d.session,st.detail=d,d.session.status==="open"?startCheckinPoll():stopCheckinPoll()}catch(e){st.error=e.message}st.busy=!1,state.view==="checkin"&&renderPage()}function startCheckinPoll(){stopCheckinPoll(),state.checkin.autoRefresh&&state.checkin.session&&state.checkin.session.status==="open"&&(state.checkin.timer=setInterval(async()=>{if(state.view!=="checkin"||!state.checkin.session||state.checkin.autoRefresh===!1)return stopCheckinPoll();if(!document.hidden)try{const d=await api("/checkin/sessions/"+encodeURIComponent(state.checkin.session.id)),before=JSON.stringify((state.checkin.detail?.guests||[]).map(g=>[g.id,g.guest_name,g.status])),after=JSON.stringify((d.guests||[]).map(g=>[g.id,g.guest_name,g.status]));if(state.checkin.session=d.session,state.checkin.detail=d,d.session.status!=="open"&&stopCheckinPoll(),before!==after){const y=window.scrollY;renderPage(),requestAnimationFrame(()=>window.scrollTo(0,y))}}catch{}},3e4))}function toggleCheckinAuto(on){state.checkin.autoRefresh=!!on,on?startCheckinPoll():stopCheckinPoll()}function stopCheckinPoll(){const st=state.checkin;st.timer&&(clearInterval(st.timer),st.timer=null)}async function refreshCheckin(){if(!state.checkin.session)return loadCheckinList();await openCheckinSession(state.checkin.session.id)}function backCheckinList(){stopCheckinPoll(),state.checkin.session=null,state.checkin.detail=null,loadCheckinList()}function onCheckinEventChange(v){const st=state.checkin;v==="__new__"?(st.mode="new",st.selectedEvent="",st.newDate||(st.newDate=new Date().toISOString().slice(0,10))):(st.mode="existing",st.selectedEvent=v),renderPage()}async function createCheckinSession(){const st=state.checkin,isNew=st.mode==="new";if(isNew&&!(st.newTitle||"").trim())return toast("\u5148\u586B\u65B0\u6D3B\u52A8\u540D\u79F0","bad");if(!isNew&&!st.selectedEvent)return toast("\u5148\u9009\u4E00\u573A\u6D3B\u52A8","bad");st.busy=!0,st.error="",renderPage();try{const body={};isNew?(body.event_title=st.newTitle.trim(),body.event_date=st.newDate||new Date().toISOString().slice(0,10)):body.event_key=st.selectedEvent;const d=await api("/checkin/sessions",{method:"POST",body});st.newTitle="",await openCheckinSession(d.id),toast("\u7B7E\u5230\u5DF2\u521B\u5EFA\uFF0C\u628A\u4E8C\u7EF4\u7801\u6295\u5230\u5C4F\u5E55\u4E0A\u8BA9\u5927\u5BB6\u626B")}catch(e){st.error=e.message,toast(e.message,"bad")}st.busy=!1,state.view==="checkin"&&!st.session&&renderPage()}async function closeCheckinSession(){const s=state.checkin.session;if(s&&confirm("\u5173\u95ED\u540E\u5927\u5BB6\u4E0D\u80FD\u518D\u626B\u7801\u63D0\u4EA4\uFF0C\u786E\u5B9A\uFF1F"))try{await api("/checkin/sessions/"+s.id+"/close",{method:"POST",body:{}}),await refreshCheckin(),toast("\u7B7E\u5230\u5DF2\u5173\u95ED")}catch(e){toast(e.message,"bad")}}async function reopenCheckinSession(){if(!confirm("\u91CD\u65B0\u5F00\u653E\u4F1A\u751F\u6210\u65B0\u7684\u7B7E\u5230\u94FE\u63A5\uFF0C\u65E7\u4E8C\u7EF4\u7801\u5C06\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u5206\u4EAB\u3002\u786E\u5B9A\u7EE7\u7EED\uFF1F"))return;const s=state.checkin.session;if(s)try{await api("/checkin/sessions/"+s.id+"/reopen",{method:"POST",body:{}}),await refreshCheckin(),toast("\u5DF2\u91CD\u65B0\u5F00\u653E")}catch(e){toast(e.message,"bad")}}async function deleteCheckinSession(id){const st=state.checkin,s=st.sessions.find(x=>x.id===id),n=s&&s.stats.total||0,name=s?s.event_title:"\u8FD9\u573A\u7B7E\u5230";if(confirm(`\u5220\u9664\u300C${name}\u300D\uFF1F
${n} \u6761\u7B7E\u5230\u8BB0\u5F55\u4F1A\u4E00\u8D77\u5220\u9664\uFF0C\u4E0D\u53EF\u6062\u590D\u3002`))try{await api("/checkin/sessions/"+encodeURIComponent(id),{method:"DELETE"}),st.session&&st.session.id===id&&(stopCheckinPoll(),st.session=null,st.detail=null),await loadCheckinList(),toast("\u7B7E\u5230\u5DF2\u5220\u9664")}catch(e){toast(e.message,"bad")}}async function revokeCheckin(checkinId){if(confirm("\u628A\u8FD9\u540D\u7B7E\u5230\u8005\u4ECE\u540D\u5355\u91CC\u79FB\u9664\uFF1F"))try{await api("/checkin/"+encodeURIComponent(checkinId),{method:"PATCH",body:{status:"revoked"}}),await refreshCheckin()}catch(e){toast(e.message,"bad")}}function checkinUrl(){const s=state.checkin.session;return s?location.origin+BASE+"/checkin/"+s.token:""}function copyCheckinUrl(){const url=checkinUrl();url&&navigator.clipboard?.writeText(url).then(()=>toast("\u7B7E\u5230\u94FE\u63A5\u5DF2\u590D\u5236"),()=>prompt("\u590D\u5236\u94FE\u63A5",url))}function openCheckinFull(){$("#ck-full")?.classList.add("on")}function closeCheckinFull(){$("#ck-full")?.classList.remove("on")}document.addEventListener("keydown",e=>{e.key==="Escape"&&closeCheckinFull()});async function writebackCheckin(){const s=state.checkin.session;if(s&&confirm("\u628A\u7B7E\u5230\u540D\u5355\u5199\u56DE\u6D3B\u52A8\u9875 attendees\uFF1F\u4F1A\u91CD\u5EFA\u77E5\u8BC6\u5E93\uFF0C\u5E76\u7559 .md.bak\u3002"))try{const d=await api("/checkin/sessions/"+s.id+"/writeback",{method:"POST",body:{}});toast(`\u5DF2\u5199\u56DE\u6D3B\u52A8\u9875\uFF1A${d.attendees.length} \u4EBA`)}catch(e){toast(e.message,"bad")}}function checkinNameRows(){const rows=((state.checkin.detail||{guests:[]}).guests||[]).slice().reverse();return rows.length?rows.map(g=>`<div class="ck-row">
      <div class="ck-who"><b>${esc(g.guest_name)}</b><span>${esc(g.checked_at)}</span></div>
      <button class="btn btn-ghost btn-sm" onclick="revokeCheckin('${esc(g.id)}')">\u79FB\u9664</button>
    </div>`).join(""):'<div class="pal-empty">\u8FD8\u6CA1\u6709\u4EBA\u7B7E\u5230\uFF0C\u628A\u4E8C\u7EF4\u7801\u6295\u5230\u5C4F\u5E55\u4E0A\u7B49\u5927\u5BB6\u626B\u3002</div>'}function viewCheckin(){const st=state.checkin;if(!st.loaded)return`<div class="page-head-row"><div><h1 class="h1">\u7EBF\u4E0B\u7B7E\u5230</h1>
      <p class="page-sub">\u5C4F\u5E55\u4E0A\u653E\u4E8C\u7EF4\u7801\uFF0C\u5927\u5BB6\u626B\u7801\u586B\u59D3\u540D\u5373\u53EF\u3002</p></div></div>
      <section class="card"><div class="empty">${icon("clock")}<div>${st.error?"\u52A0\u8F7D\u5931\u8D25\uFF1A"+esc(st.error):"\u8BFB\u53D6\u7B7E\u5230\u6570\u636E\u2026"}</div></div></section>`;if(!st.session){const opts=st.events.map(e=>`<option value="${esc(e.event_key)}" ${e.event_key===st.selectedEvent?"selected":""}>${esc(e.date?e.date+" \xB7 ":"")}${esc(e.title)}</option>`).join("")+`<option value="__new__" ${st.mode==="new"?"selected":""}>\uFF0B \u65B0\u5EFA\u4E00\u573A\u6D3B\u52A8</option>`,cards=st.sessions.map(s2=>{const on=s2.status==="open";return`<div class="ck-session">
        <div class="ck-session-main"><b>${esc(s2.event_title)}</b>
          <span>${esc(s2.event_date||"")} \xB7 <span class="badge ${on?"b-person":"b-gray"}">${on?"\u8FDB\u884C\u4E2D":"\u5DF2\u5173\u95ED"}</span>
          \xB7 ${s2.stats.total||0} \u4EBA\u5DF2\u7B7E</span></div>
        <button class="btn btn-ghost btn-sm" onclick="openCheckinSession('${esc(s2.id)}')">\u6253\u5F00\u7B7E\u5230\u53F0</button>
        <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="deleteCheckinSession('${esc(s2.id)}')">\u5220\u9664</button>
      </div>`}).join("")||'<div class="pal-empty">\u8FD8\u6CA1\u6709\u7B7E\u5230\u573A\u6B21\uFF0C\u5148\u5728\u4E0B\u9762\u521B\u5EFA\u3002</div>';return`<div class="page-head-row"><div><h1 class="h1">\u7EBF\u4E0B\u7B7E\u5230</h1>
      <p class="page-sub">\u4F1A\u524D\u5EFA\u573A\u6B21 \u2192 \u628A\u4E8C\u7EF4\u7801\u6295\u5230\u7535\u8111\u5C4F\u5E55\u4E0A \u2192 \u5927\u5BB6\u7528\u5FAE\u4FE1\u626B\u7801\u586B\u59D3\u540D \u2192 \u7ED3\u675F\u5173\u95ED\u5E76\u5BFC\u51FA\u3002</p></div>
      <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="loadCheckinList()">${icon("refresh")}\u5237\u65B0</button></div>
      ${st.error?`<div class="raw-banner" style="margin-bottom:16px"><div class="txt">${esc(st.error)}</div></div>`:""}
      <section class="card" style="padding:22px 24px;margin-bottom:16px">
        <h3 style="margin:0 0 14px">\u65B0\u5EFA\u7B7E\u5230</h3>
        <div class="ck-form">
          <select class="inp" id="ck-event" onchange="onCheckinEventChange(this.value)">${opts}</select>
          ${st.mode==="new"?`
            <input class="inp" id="ck-new-title" placeholder="\u6D3B\u52A8\u540D\u79F0\uFF0C\u5982\uFF1A\u793E\u533A\u521B\u4F5C\u4EA4\u6D41\u4F1A"
              value="${esc(st.newTitle)}" oninput="state.checkin.newTitle=this.value">
            <input class="inp" type="date" id="ck-new-date" value="${esc(st.newDate||new Date().toISOString().slice(0,10))}"
              onchange="state.checkin.newDate=this.value" title="\u6D3B\u52A8\u65E5\u671F">
          `:""}
          <button class="btn btn-primary" onclick="createCheckinSession()" ${st.busy?"disabled":""}>${st.busy?"\u521B\u5EFA\u4E2D\u2026":st.mode==="new"?"\u65B0\u5EFA\u6D3B\u52A8\u5E76\u7B7E\u5230":"\u751F\u6210\u7B7E\u5230\u4E8C\u7EF4\u7801"}</button>
        </div>
        <p class="page-sub" style="margin:10px 0 0">\u626B\u7801\u540E\u53EA\u9700\u8981\u586B\u59D3\u540D\uFF1B\u4E0D\u767B\u5F55\u3001\u4E0D\u6536\u624B\u673A\u53F7\u3002</p>
      </section>
      <section class="card" style="padding:20px 24px">
        <h3 style="margin:0 0 14px">\u5386\u53F2\u573A\u6B21</h3>${cards}
      </section>`}const s=st.session,d=st.detail||{guests:[]},url=checkinUrl(),qr=typeof CardCore<"u"&&CardCore.qr?CardCore.qr(url):"";return`<div class="page-head-row">
    <div><h1 class="h1">${esc(s.event_title)}</h1>
      <p class="page-sub">${esc(s.event_date||"")} \xB7 ${s.status==="open"?"\u7B7E\u5230\u8FDB\u884C\u4E2D\uFF0C\u540D\u5355\u6BCF 6 \u79D2\u81EA\u52A8\u5237\u65B0":"\u5DF2\u5173\u95ED"} \xB7 \u521B\u5EFA\u4E8E ${esc(s.created_at)}</p></div>
    <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="backCheckinList()">\u2190 \u5168\u90E8\u573A\u6B21</button>
  </div>
  ${st.error?`<div class="raw-banner" style="margin-bottom:16px"><div class="txt">${esc(st.error)}</div></div>`:""}
  <div class="ck-board">
    <section class="card ck-qr" id="ck-print">
      <div class="ck-qr-hd">\u5FAE\u4FE1\u626B\u7801 \xB7 \u586B\u59D3\u540D\u7B7E\u5230</div>
      ${qr?`<img src="${qr}" alt="\u7B7E\u5230\u4E8C\u7EF4\u7801" class="ck-qr-img">`:'<div class="pal-empty">\u4E8C\u7EF4\u7801\u7EC4\u4EF6\u672A\u52A0\u8F7D</div>'}
      <div class="ck-qr-event">${esc(s.event_title)}</div><p class="sub">\u94FE\u63A5\u6709\u6548\u81F3 ${esc(s.expires_at||"\u8BF7\u91CD\u65B0\u5F00\u653E\u66F4\u65B0\u94FE\u63A5")}\uFF1B\u91CD\u65B0\u5F00\u653E\u540E\u9700\u91CD\u65B0\u5206\u4EAB\u4E8C\u7EF4\u7801\u3002</p>
      <div class="ck-qr-url mono">${esc(url)}</div>
      <div class="ck-qr-actions">
        <button class="btn btn-ghost btn-sm" onclick="copyCheckinUrl()">\u590D\u5236\u94FE\u63A5</button>
        <button class="btn btn-ghost btn-sm" onclick="openCheckinFull()">\u5168\u5C4F\u5C55\u793A</button>
        <button class="btn btn-ghost btn-sm" onclick="window.print()">\u6253\u5370</button>
      </div>
    </section>
    <section class="card ck-side">
      <div class="ck-total"><b>${s.stats.total||0}</b><span>\u4EBA\u5DF2\u7B7E\u5230</span></div>
      <div class="ck-actions">
        <label class="ck-auto"><input type="checkbox" ${st.autoRefresh?"checked":""}
          onchange="toggleCheckinAuto(this.checked)"> \u81EA\u52A8\u5237\u65B0\uFF0830 \u79D2\uFF09</label>
        <button class="btn btn-ghost btn-sm" onclick="refreshCheckin()">${icon("refresh")}\u5237\u65B0</button>
        ${s.status==="open"?'<button class="btn btn-ghost btn-sm" onclick="closeCheckinSession()">\u5173\u95ED\u7B7E\u5230</button>':'<button class="btn btn-ghost btn-sm" onclick="reopenCheckinSession()">\u91CD\u65B0\u5F00\u653E</button>'}
        <a class="btn btn-ghost btn-sm" href="${API}/checkin/export.csv?session_id=${encodeURIComponent(s.id)}" download>\u5BFC\u51FA CSV</a>
        <button class="btn btn-ghost btn-sm" onclick="writebackCheckin()">\u5199\u56DE\u6D3B\u52A8\u9875</button>
      </div>
      <div class="ck-members" style="margin-top:18px">${checkinNameRows()}</div>
    </section>
  </div>
  <div class="ck-full" id="ck-full" onclick="closeCheckinFull()">
    <div class="ck-full-inner" onclick="event.stopPropagation()">
      ${qr?`<img src="${qr}" alt="\u7B7E\u5230\u4E8C\u7EF4\u7801">`:""}
      <div class="ck-full-title">${esc(s.event_title)}</div>
      <div class="ck-full-tip">\u5FAE\u4FE1\u626B\u7801 \xB7 \u586B\u5199\u59D3\u540D\u5373\u53EF\u7B7E\u5230</div>
      <button class="btn btn-ghost btn-sm" onclick="closeCheckinFull()">\u9000\u51FA\u5168\u5C4F</button>
    </div>
  </div>`}
