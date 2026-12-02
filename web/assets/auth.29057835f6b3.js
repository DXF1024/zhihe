const IDENTITIES=["\u7A0B\u5E8F\u5458","\u8001\u677F\xB7\u521B\u4E1A\u8005","\u4EA7\u54C1\xB7\u8BBE\u8BA1","\u8FD0\u8425\xB7\u5E02\u573A","\u6295\u8D44\u4EBA","\u5B66\u751F\xB7\u5B66\u4E60\u8005","\u81EA\u7531\u804C\u4E1A","\u624B\u827A\u4EBA","\u5176\u4ED6"],PROVIDES=["\u6280\u672F\u5F00\u53D1","\u6D41\u91CF\u6295\u653E","\u5185\u5BB9\u521B\u4F5C","\u4F9B\u5E94\u94FE","\u573A\u5730\u8D44\u6E90","\u878D\u8D44\u5BF9\u63A5","\u884C\u4E1A\u4EBA\u8109","AI \u5DE5\u5177"],NEEDS=["\u627E\u6280\u672F\u5408\u4F19\u4EBA","\u627E\u6E20\u9053","\u627E\u5185\u5BB9\u4F9B\u7ED9","\u627E\u5BA2\u6237","\u627E\u6295\u8D44","\u5B66\u4E60 AI","\u627E\u573A\u5730"];let loginCaptcha={id:"",image:""};const isSuperadmin=()=>state.auth.user?.role==="superadmin",isAdmin=()=>["admin","superadmin"].includes(state.auth.user?.role),myMemberId=()=>state.auth.user?.member_id||"",meInList=()=>state.auth.member||state.members.find(m=>m.id===myMemberId());async function ensureAdminModules(){if(isAdmin())for(const entry of document.querySelectorAll("script[data-admin-src]"))entry.loading||(entry.loading=new Promise((resolve,reject)=>{const script=document.createElement("script");script.src=entry.dataset.adminSrc,script.onload=resolve,script.onerror=()=>{script.remove(),entry.loading=null,reject(new Error("\u529F\u80FD\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u91CD\u8BD5"))},document.head.appendChild(script)})),await entry.loading}async function checkAuth(){try{const d=await api("/auth/me");return state.auth.canExportCard=!!d.can_export_card,state.auth.canAccessKb=!!d.can_access_kb,state.auth.user=d.user,await ensureAdminModules(),state.auth.member=d.member,state.auth.needCount=d.need_count||0,state.auth.checked=!0,!0}catch{return state.auth.user=null,state.auth.member=null,state.auth.checked=!0,!1}}function resetUserScopedState(){accountGeneration++,state.announcements=[],state.announcementError="",state.claimsMine=[],typeof stopCheckinPoll=="function"&&stopCheckinPoll(),state.checkin={loaded:!1,loading:!1,sessions:[],events:[],session:null,detail:null,q:"",error:"",busy:!1,selectedEvent:"",startsAt:"",timer:null,autoRefresh:!0,mode:"existing",newTitle:"",newDate:""},state.life={loaded:!1,loading:!1,question:"",answer:"",sources:[],safety:!1,error:"",seconds:0,chapters:[],daily:null,asked:!1,chapter:null,chapterLoading:!1},state.transcripts={loaded:!1,loading:!1,groups:[],q:"",path:"",title:"",body:"",error:""},$("#overlays")&&$("#overlays").replaceChildren();for(const key of["tea-ingest","tea-report"])localStorage.removeItem(key);state.members=[],state.needs=[],state.notifications={items:[],unread:0,open:!1,loading:!1},state.selectedMember=null,state.filter="all",state.query="",state.ask={question:"",answer:"",sources:[],loading:!1,error:"",seconds:0},state.match={needId:null,data:null,loading:!1,intros:[]},state.editor={loaded:!1,groups:[],items:[],q:"",path:"",title:"",body:"",mtime:"",dirty:!1,loading:!1,saving:!1,rebuilding:!1,error:"",conflict:!1,url:"",lastRebuild:null,versions:[],versionsLoading:!1,showVersions:!1,diff:null,restoring:!1},state.ingest.box=[],state.ingest.current=null,state.ingest.forceBatches=[],state.ingest.text="",state.ingest.fileName="",state.ingest.summary="",state.report.result=null;try{saveIngest(),saveReport()}catch{}}async function enterApp(payload){resetUserScopedState(),state.auth.canExportCard=!!payload.can_export_card,state.auth.canAccessKb=!!payload.can_access_kb,state.auth.user=payload.user,await ensureAdminModules(),state.auth.member=payload.member,state.auth.needCount=payload.need_count||0,state.auth.checked=!0,state.auth.error="",hideAuthScreen(),await loadWorkspace(),await loadNotifications(),ensureNotifPolling();const noticeParams=new URLSearchParams(location.search);noticeParams.get("need")?openNeed(noticeParams.get("need")):noticeParams.get("member")&&openMember(noticeParams.get("member"))}function ensureNotifPolling(){state.notifTimer||(state.notifTimer=setInterval(()=>{!document.hidden&&state.auth.user&&(loadNotifications(),refreshKbAccess())},6e4))}async function loadWorkspace(){state.ready=!1,render();try{const[members,needs,myClaims]=await Promise.all([api("/members"),api("/needs"),api("/needs/claims/mine").catch(()=>[])]);state.members=members,state.needs=needs,state.claimsMine=Array.isArray(myClaims)?myClaims:[],await loadAnnouncements(),state.error=null;const pendingAlerts=state.claimsMine.filter(c=>c.status==="accepted"&&!c.seen_at).length;pendingAlerts&&toast(`\u4F60\u6709 ${pendingAlerts} \u6761\u5BF9\u63A5\u7533\u8BF7\u5DF2\u88AB\u91C7\u7EB3`)}catch(e){state.error=e.message}state.ready=!0,render()}function hideAuthScreen(){const el=$("#auth-screen");el&&(el.hidden=!0,el.innerHTML=""),document.body.classList.remove("auth-mode")}function showAuthScreen(msg=""){resetUserScopedState(),state.auth.user=null,state.auth.member=null,state.ready=!1,msg&&(state.auth.error=msg),document.body.classList.add("auth-mode"),renderAuthScreen()}function setAuthMode(mode){state.auth.mode=mode,state.auth.error="",state.auth.draft={provides:[],needs:[]},renderAuthScreen()}function togglePick(el,key){el.classList.toggle("on");const v=el.dataset.v,arr=state.auth.draft[key],i=arr.indexOf(v);i>=0?arr.splice(i,1):arr.push(v)}function authError(text){state.auth.error=text;const box=$("#auth-err");box&&(box.textContent=text,box.classList.add("show"))}async function refreshLoginCaptcha(){loginCaptcha={id:"",image:""};const image=$("#lg-captcha-image"),button=$("#lg-captcha-refresh");button&&(button.disabled=!0);try{const data=await api("/auth/captcha");loginCaptcha={id:data.id,image:data.image},image&&(image.src=data.image)}catch(err){authError(err.message||"\u9A8C\u8BC1\u7801\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5")}finally{button&&(button.disabled=!1)}}function nextTarget(){const raw=new URLSearchParams(location.search).get("next")||"";if(!raw)return"";try{const u=new URL(raw,location.origin);if(u.origin!==location.origin||!u.pathname.startsWith("/"))return"";const target=u.pathname+u.search+u.hash;return BASE&&!target.startsWith(BASE+"/")&&target!==BASE?BASE+target:target}catch{return""}}function goNext(){const target=nextTarget();return target?(location.replace(target),!0):!1}async function doLogin(e){if(e.preventDefault(),state.auth.busy)return;let agreement;try{agreement=ZhiheLegal.payload("auth-legal")}catch(err){authError(err.message);return}const username=$("#lg-user").value.trim(),password=$("#lg-pass").value,captchaCode=$("#lg-captcha").value.trim();if(!username||!password||!captchaCode){authError("\u8D26\u53F7\u3001\u5BC6\u7801\u548C\u9A8C\u8BC1\u7801\u90FD\u8981\u586B");return}if(!loginCaptcha.id){authError("\u9A8C\u8BC1\u7801\u5C1A\u672A\u52A0\u8F7D\uFF0C\u8BF7\u6362\u4E00\u5F20\u91CD\u8BD5");return}const btn=$("#auth-submit");state.auth.busy=!0,btn.disabled=!0,btn.textContent="\u767B\u5F55\u4E2D\u2026";try{if(await enterApp(await api("/auth/login",{method:"POST",body:{username,password,captcha_id:loginCaptcha.id,captcha_code:captchaCode,...agreement}})),goNext())return;toast(`\u6B22\u8FCE\u56DE\u6765\uFF0C${state.auth.member?.name||username}`)}catch(err){authError(err.message||"\u767B\u5F55\u5931\u8D25");const captchaInput=$("#lg-captcha");captchaInput&&(captchaInput.value=""),await refreshLoginCaptcha(),btn.disabled=!$("#auth-legal")?.checked,btn.textContent="\u767B\u5F55"}finally{state.auth.busy=!1}}async function doRegister(e){if(e.preventDefault(),state.auth.busy)return;let agreement;try{agreement=ZhiheLegal.payload("auth-legal")}catch(err){authError(err.message);return}const name=$("#rg-name").value.trim(),username=$("#rg-user").value.trim(),password=$("#rg-pass").value,password2=$("#rg-pass2").value;if(!name){authError("\u8BF7\u586B\u5199\u59D3\u540D\uFF0C\u793E\u533A\u91CC\u5927\u5BB6\u7528\u771F\u540D");return}if(password!==password2){authError("\u4E24\u6B21\u8F93\u5165\u7684\u5BC6\u7801\u4E0D\u4E00\u6837");return}if(password.length<8){authError("\u5BC6\u7801\u81F3\u5C11 8 \u4F4D");return}const btn=$("#auth-submit");state.auth.busy=!0,btn.disabled=!0,btn.textContent="\u521B\u5EFA\u4E2D\u2026";try{if(await enterApp(await api("/auth/register",{method:"POST",body:{username,password,name,invite_code:$("#rg-invite").value.trim(),...agreement,role:$("#rg-role").value,bio:$("#rg-bio").value.trim(),provides:state.auth.draft.provides,needs:state.auth.draft.needs}})),goNext())return;toast("\u8D26\u53F7\u5DF2\u521B\u5EFA\uFF0C\u6B22\u8FCE\u52A0\u5165")}catch(err){authError(err.message||"\u6CE8\u518C\u5931\u8D25"),btn.disabled=!$("#auth-legal")?.checked,btn.textContent="\u521B\u5EFA\u8D26\u53F7"}finally{state.auth.busy=!1}}async function doReset(e){if(e.preventDefault(),state.auth.busy)return;const token=$("#rs-token").value.trim(),password=$("#rs-pass").value,password2=$("#rs-pass2").value;if(!token){authError("\u8BF7\u586B\u5199\u7BA1\u7406\u5458\u7ED9\u4F60\u7684\u91CD\u7F6E\u4EE4\u724C");return}if(password.length<8){authError("\u5BC6\u7801\u81F3\u5C11 8 \u4F4D");return}if(password!==password2){authError("\u4E24\u6B21\u8F93\u5165\u7684\u5BC6\u7801\u4E0D\u4E00\u6837");return}const btn=$("#auth-submit");state.auth.busy=!0,btn.disabled=!0,btn.textContent="\u63D0\u4EA4\u4E2D\u2026";try{const r=await api("/auth/reset-password",{method:"POST",body:{token,password}});state.auth.mode="login",state.auth.error="",renderAuthScreen(),toast(`\u5BC6\u7801\u5DF2\u91CD\u7F6E\uFF0C${r.username} \u53EF\u4EE5\u7528\u65B0\u5BC6\u7801\u767B\u5F55\u4E86`)}catch(err){authError(err.message||"\u91CD\u7F6E\u5931\u8D25"),btn.disabled=!1,btn.textContent="\u8BBE\u7F6E\u65B0\u5BC6\u7801"}finally{state.auth.busy=!1}}async function doLogout(){try{await api("/auth/logout",{method:"POST"})}catch{}resetUserScopedState(),state.view="home",state.ingest.box=[],state.ingest.current=null,state.ingest.text="",state.report.result=null,state.auth.mode="login",state.auth.draft={provides:[],needs:[]},saveIngest(),saveReport();try{history.replaceState(null,"",BASE+"/")}catch{}showAuthScreen(""),toast("\u5DF2\u9000\u51FA\u767B\u5F55")}function renderAuthScreen(){const el=$("#auth-screen");if(!el)return;el.hidden=!1;const mode=state.auth.mode,err=state.auth.error,brand=`
    <aside class="auth-brand">
      <div class="auth-logo">
        <div class="mark">${BRAND_MARK}</div>
        <div><div class="nm">\u77E5\u5408</div><div class="sub">AI \u79C1\u57DF\u77E5\u8BC6\u4E2D\u67A2</div></div>
      </div>
      <h2>\u8BA9\u77E5\u8BC6\u627E\u5230\u4EBA\uFF0C<br>\u8BA9\u4EBA\u627E\u5230\u5F7C\u6B64\u3002</h2>
      <p>\u5F55\u97F3\u8F6C\u5199\u3001AI \u6574\u7406\u3001\u8BCD\u6761\u53CC\u94FE\u3001\u9700\u6C42\u64AE\u5408\u2014\u2014\u8FD9\u5957\u4E1C\u897F\u53EA\u4E3A\u4E00\u4EF6\u4E8B\uFF1A\u8BA9\u4E00\u6B21\u89C1\u9762\u4EA7\u751F\u7684\u4EF7\u503C\uFF0C\u4E0D\u6B62\u7EF4\u6301\u4E00\u4E2A\u4E0B\u5348\u3002</p>
      <ul class="auth-points">
        <li>\u6BCF\u573A\u6D3B\u52A8\u7684\u5206\u4EAB\u90FD\u4F1A\u88AB\u6574\u7406\u6210\u53EF\u68C0\u7D22\u7684\u8BCD\u6761</li>
        <li>\u4F60\u586B\u7684\u300C\u80FD\u63D0\u4F9B / \u6B63\u5728\u627E\u300D\u76F4\u63A5\u53C2\u4E0E\u64AE\u5408</li>
        <li>\u77E5\u8BC6\u5E93\u8D44\u6599\u6309\u6388\u6743\u5F00\u653E\uFF0C\u83B7\u6388\u6743\u540E\u53EF\u67E5\u770B\u76F8\u5173\u5185\u5BB9</li>
      </ul>
    </aside>`,tabs=`
    <div class="auth-tabs">
      <button class="${mode==="login"?"on":""}" onclick="setAuthMode('login')">\u767B\u5F55</button>
      <button class="${mode==="register"?"on":""}" onclick="setAuthMode('register')">\u6CE8\u518C</button>
    </div>`,loginForm=`
    <form class="auth-form" onsubmit="doLogin(event)" novalidate>
      <div class="auth-field">
        <label for="lg-user">\u8D26\u53F7</label>
        <input id="lg-user" autocomplete="username" placeholder="\u6CE8\u518C\u65F6\u586B\u7684\u8D26\u53F7" autofocus>
      </div>
      <div class="auth-field">
        <label for="lg-pass">\u5BC6\u7801</label>
        <input id="lg-pass" type="password" autocomplete="current-password" placeholder="\u2022\u2022\u2022\u2022\u2022\u2022">
      </div>
      <div class="auth-field">
        <label for="lg-captcha">\u5B89\u5168\u9A8C\u8BC1\u7801</label>
        <div class="auth-captcha-row">
          <input id="lg-captcha" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="\u8F93\u5165\u56FE\u4E2D 4 \u4F4D\u5B57\u7B26">
          <img id="lg-captcha-image" class="auth-captcha-image" alt="\u56DB\u4F4D\u5B89\u5168\u9A8C\u8BC1\u7801">
          <button id="lg-captcha-refresh" class="auth-captcha-refresh" type="button" onclick="refreshLoginCaptcha()">\u6362\u4E00\u5F20</button>
        </div>
      </div>
      <div class="auth-err ${err?"show":""}" id="auth-err">${esc(err)}</div>
      ${ZhiheLegal.markup("auth-legal","auth-submit")}
      <button class="auth-submit" id="auth-submit" type="submit" disabled>\u767B\u5F55</button>
    </form>
    <div class="auth-foot">
      <button type="button" class="auth-link" onclick="setAuthMode('reset')">\u5FD8\u8BB0\u5BC6\u7801\uFF1F\u7528\u7BA1\u7406\u5458\u7ED9\u7684\u91CD\u7F6E\u4EE4\u724C</button>
    </div>`,registerForm=`
    <form class="auth-form" onsubmit="doRegister(event)" novalidate><label for="rg-invite">\u4E00\u6B21\u6027\u9080\u8BF7\u7801</label><input class="inp" id="rg-invite" maxlength="200" autocomplete="off" required>
      <div class="auth-row">
        <div class="auth-field">
          <label for="rg-name">\u59D3\u540D</label>
          <input id="rg-name" maxlength="20" placeholder="\u793E\u533A\u91CC\u7528\u771F\u540D" autofocus>
        </div>
        <div class="auth-field">
          <label for="rg-role">\u8EAB\u4EFD <span class="opt">\u9009\u586B</span></label>
          <select id="rg-role">
            <option value="">\u2014 \u5148\u4E0D\u9009 \u2014</option>
            ${IDENTITIES.map(x=>`<option value="${x}">${x}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="auth-row">
        <div class="auth-field">
          <label for="rg-user">\u8D26\u53F7</label>
          <input id="rg-user" maxlength="40" autocomplete="username" placeholder="\u5B57\u6BCD\u6570\u5B57\uFF0C3 \u4F4D\u4EE5\u4E0A">
        </div>
        <div class="auth-field">
          <label for="rg-pass">\u5BC6\u7801</label>
          <input id="rg-pass" type="password" autocomplete="new-password" placeholder="\u81F3\u5C11 8 \u4F4D">
        </div>
      </div>
      <div class="auth-field">
        <label for="rg-pass2">\u786E\u8BA4\u5BC6\u7801</label>
        <input id="rg-pass2" type="password" autocomplete="new-password" placeholder="\u518D\u8F93\u4E00\u6B21">
      </div>
      <div class="auth-field">
        <label for="rg-bio">\u4E00\u53E5\u8BDD\u4ECB\u7ECD <span class="opt">\u9009\u586B</span></label>
        <textarea id="rg-bio" rows="2" maxlength="200" placeholder="\u4F60\u5728\u505A\u4EC0\u4E48\u3001\u73B0\u5728\u6700\u60F3\u63A8\u8FDB\u4EC0\u4E48"></textarea>
      </div>
      <div class="auth-field">
        <label>\u80FD\u63D0\u4F9B\u4EC0\u4E48 <span class="opt">\u9009\u586B\uFF0C\u53C2\u4E0E\u64AE\u5408</span></label>
        <div class="tag-picker">
          ${PROVIDES.map(x=>`<button type="button" class="chip" data-v="${x}" onclick="togglePick(this,'provides')">${x}</button>`).join("")}
        </div>
      </div>
      <div class="auth-field">
        <label>\u6B63\u5728\u627E\u4EC0\u4E48 <span class="opt">\u9009\u586B\uFF0C\u53C2\u4E0E\u64AE\u5408</span></label>
        <div class="tag-picker">
          ${NEEDS.map(x=>`<button type="button" class="chip" data-v="${x}" onclick="togglePick(this,'needs')">${x}</button>`).join("")}
        </div>
      </div>
      <div class="auth-err ${err?"show":""}" id="auth-err">${esc(err)}</div>
      ${ZhiheLegal.markup("auth-legal","auth-submit")}
      <button class="auth-submit" id="auth-submit" type="submit" disabled>\u521B\u5EFA\u8D26\u53F7</button>
    </form>
    <div class="auth-foot">
      \u6CE8\u518C\u540E\u53EF\u4EE5\u7528\u300C\u6211\u7684\u6863\u6848\u300D\u7EE7\u7EED\u8865\u5145\u8D44\u6599\uFF0C\u968F\u65F6\u53EF\u6539\u3002<br>
      \u5982\u679C\u63D0\u793A\u59D3\u540D\u5DF2\u88AB\u5EFA\u6863\uFF0C\u8BF4\u660E\u7BA1\u7406\u5458\u5DF2\u7ECF\u5F55\u8FC7\u4F60 \u2014\u2014 \u8BF7\u8BA9\u5BF9\u65B9\u5E2E\u4F60\u5F00\u901A\u8D26\u53F7\u3002
    </div>`,resetForm=`
    <form class="auth-form" onsubmit="doReset(event)" novalidate>
      <div class="auth-field">
        <label for="rs-token">\u91CD\u7F6E\u4EE4\u724C</label>
        <input id="rs-token" autocomplete="one-time-code" autofocus placeholder="\u7BA1\u7406\u5458\u7ED9\u4F60\u7684\u90A3\u4E32\u5B57\u7B26">
      </div>
      <div class="auth-field">
        <label for="rs-pass">\u65B0\u5BC6\u7801</label>
        <input id="rs-pass" type="password" autocomplete="new-password" placeholder="\u81F3\u5C11 8 \u4F4D">
      </div>
      <div class="auth-field">
        <label for="rs-pass2">\u786E\u8BA4\u65B0\u5BC6\u7801</label>
        <input id="rs-pass2" type="password" autocomplete="new-password" placeholder="\u518D\u8F93\u4E00\u6B21">
      </div>
      <div class="auth-err ${err?"show":""}" id="auth-err">${esc(err)}</div>
      <button class="auth-submit" id="auth-submit" type="submit">\u8BBE\u7F6E\u65B0\u5BC6\u7801</button>
      <button type="button" class="auth-link" onclick="setAuthMode('login')">\u8FD4\u56DE\u767B\u5F55</button>
    </form>
    <div class="auth-foot">
      \u4EE4\u724C 24 \u5C0F\u65F6\u5185\u6709\u6548\u3001\u53EA\u80FD\u7528\u4E00\u6B21\u3002\u8BBE\u7F6E\u6210\u529F\u540E\uFF0C\u8BE5\u8D26\u53F7\u5728\u5176\u4ED6\u8BBE\u5907\u4E0A\u7684\u767B\u5F55\u4F1A\u7ACB\u5373\u5931\u6548\u3002
    </div>`;el.innerHTML=`
    <div class="auth-wrap">
      ${brand}
      <div class="auth-panel">
        <h1>${mode==="reset"?"\u91CD\u7F6E\u5BC6\u7801":mode==="login"?"\u6B22\u8FCE\u56DE\u6765":"\u52A0\u5165\u77E5\u5408"}</h1>
        <p class="lead">${mode==="reset"?"\u627E\u7BA1\u7406\u5458\u8981\u4E00\u4E2A\u4E00\u6B21\u6027\u4EE4\u724C\uFF0C\u8D34\u8FDB\u6765\u8BBE\u7F6E\u65B0\u5BC6\u7801\u3002":mode==="login"?"\u767B\u5F55\u540E\u53EF\u4EE5\u53D1\u9700\u6C42\u3001\u67E5\u770B\u6210\u5458\u57FA\u672C\u6863\u6848\uFF1B\u77E5\u8BC6\u5E93\u9700\u53E6\u884C\u6388\u6743\u3002":"\u586B\u5B8C\u8FD9\u51E0\u9879\uFF0C\u4F60\u5C31\u6210\u4E86\u793E\u533A\u91CC\u4E00\u4E2A\u80FD\u88AB\u627E\u5230\u7684\u4EBA\u3002"}</p>
        ${mode==="reset"?"":tabs}
        ${mode==="reset"?resetForm:mode==="login"?loginForm:registerForm}
      </div>
    </div>`,mode==="login"&&refreshLoginCaptcha()}
