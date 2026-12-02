function closeOverlay(){$("#overlays").innerHTML=""}function openNeedForm(need){const me=meInList();if(!need&&!myMemberId()){toast("\u8D26\u53F7\u8FD8\u6CA1\u7ED1\u5B9A\u6863\u6848\uFF0C\u5148\u53BB\u300C\u6211\u7684\u6863\u6848\u300D\u586B\u4E00\u4E0B","bad"),go("profile");return}const editing=!!need,curType=need?.type||"seek",author=need?.author||me,types=[["seek","\u6C42\u8D44\u6E90"],["offer","\u7ED9\u8D44\u6E90"],["partner","\u627E\u642D\u5B50"],["idea","\u9879\u76EE\u60F3\u6CD5"]],statusValue=need?.status||"open",statusOptions=[["open","\u8FDB\u884C\u4E2D"],["closed","\u5DF2\u5173\u95ED"]];["matched","done"].includes(statusValue)&&statusOptions.push([statusValue,statusValue==="done"?"\u5DF2\u5B8C\u6210\uFF08\u5F53\u524D\u72B6\u6001\uFF09":"\u5DF2\u5339\u914D\uFF08\u5F53\u524D\u72B6\u6001\uFF09"]),editing&&!statusOptions.some(([k])=>k===statusValue)&&statusOptions.unshift([statusValue,needStatusMeta(statusValue)[0]]),$("#overlays").innerHTML=`<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal" role="dialog" aria-label="${editing?"\u7F16\u8F91\u9700\u6C42":"\u53D1\u5E03\u9700\u6C42"}">
      <div class="sheet-hd"><div><h2>${editing?"\u7F16\u8F91\u9700\u6C42":"\u53D1\u4E00\u6761\u9700\u6C42"}</h2><p class="drawer-sub">${editing?"\u6539\u5B8C\u4FDD\u5B58\uFF0C\u5BF9\u63A5\u7533\u8BF7\u548C\u64AE\u5408\u8BB0\u5F55\u90FD\u4F1A\u4FDD\u7559\u3002":"\u5199\u6E05\u4F60\u8981\u4EC0\u4E48\uFF0C\u7CFB\u7EDF\u4F1A\u7B97\u51FA\u6700\u53EF\u80FD\u5E2E\u4E0A\u5FD9\u7684\u4EBA\u3002"}</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon("x")}</button></div>
      <div class="sheet-bd">
        <div class="field"><label>\u7C7B\u578B</label>
          <div class="chips" id="needType">
            ${types.map(([k,l])=>`<button class="chip ${k===curType?"on":""}" data-v="${k}" onclick="pickType(this)">${l}</button>`).join("")}
          </div>
        </div>
        <div class="field"><label>\u4E00\u53E5\u8BDD\u8BF4\u6E05</label>
          <input class="inp" id="needTitle" value="${esc(need?.title||"")}" placeholder="\u4F8B\u5982\uFF1A\u60F3\u627E\u505A\u8FC7 AI \u77ED\u5267\u5206\u955C\u7684\u4EBA\u804A\u804A" maxlength="60">
        </div>
        <div class="field"><label>\u8BE6\u7EC6\u63CF\u8FF0 <span class="opt">\u53EF\u9009</span></label>
          <textarea class="inp" id="needBody" rows="4" placeholder="\u80CC\u666F\u3001\u4F60\u5DF2\u7ECF\u8BD5\u8FC7\u4EC0\u4E48\u3001\u5E0C\u671B\u5BF9\u65B9\u63D0\u4F9B\u4EC0\u4E48\u2026">${esc(need?.body||"")}</textarea>
        </div>
        <div class="field"><label>\u6807\u7B7E <span class="opt">\u9017\u53F7\u5206\u9694\uFF0C\u7528\u4E8E\u64AE\u5408</span></label>
          <input class="inp" id="needTags" value="${esc((need?.tags||[]).join(", "))}" placeholder="\u77ED\u5267, \u5206\u955C, \u5185\u5BB9\u751F\u4EA7">
        </div>
        ${editing?`<div class="field"><label>\u72B6\u6001</label>
          <select class="inp" id="needStatus">
            ${statusOptions.map(([k,l])=>`<option value="${k}" ${k===statusValue?"selected":""}>${l}${k==="matched"?"\uFF08\u7531\u5BF9\u63A5\u91C7\u7EB3\u4EA7\u751F\uFF09":""}</option>`).join("")}
          </select>
        </div>`:""}
        <div class="field"><label>\u53D1\u8D77\u4EBA</label>
          <div class="row" style="gap:9px;padding:9px 12px;border:1px solid var(--line);border-radius:9px;background:var(--surface-2)">
            ${av(author||{},24)}
            <span class="fs-12">${esc(author?.name||"")}</span>
            <span class="fs-11 faint" style="margin-left:auto">${editing?"\u53D1\u5E03\u4EBA\u4E0D\u4F1A\u6539\u53D8":"\u4EE5\u5F53\u524D\u767B\u5F55\u8EAB\u4EFD\u53D1\u5E03"}</span>
          </div>
        </div>
      </div>
      <div class="sheet-ft"><button class="btn btn-ghost" onclick="closeOverlay()">\u53D6\u6D88</button>
        <button class="btn btn-primary" onclick="submitNeed(${editing?`'${need.id}'`:""})">${icon("check")}${editing?"\u4FDD\u5B58":"\u53D1\u5E03"}</button></div>
    </div>
  </div>`,setTimeout(()=>$("#needTitle")?.focus(),80)}function pickType(el){$$("#needType .chip").forEach(c=>c.classList.toggle("on",c===el))}async function syncNeeds(){state.needs=await api("/needs"),state.auth.needCount=state.needs.filter(n=>n.author?.id===myMemberId()).length,render()}async function submitNeed(needId){const type=$("#needType .chip.on")?.dataset.v||"seek",title=$("#needTitle").value.trim();if(!title){toast("\u5148\u5199\u4E00\u53E5\u8BDD\u8BF4\u6E05\u695A","bad");return}const tags=$("#needTags").value.split(/[,，、]/).map(s=>s.trim()).filter(Boolean),payload={type,title,body:$("#needBody").value.trim(),tags},status=$("#needStatus")?.value;status&&(payload.status=status);try{if(needId?await api("/needs/"+encodeURIComponent(needId),{method:"PATCH",body:payload}):await api("/needs",{method:"POST",body:payload}),closeOverlay(),await syncNeeds(),toast(needId?"\u5DF2\u4FDD\u5B58":"\u5DF2\u53D1\u5E03"),needId){const fresh=await api("/needs/"+encodeURIComponent(needId));renderNeedModal(fresh)}}catch(e){toast((needId?"\u4FDD\u5B58\u5931\u8D25\uFF1A":"\u53D1\u5E03\u5931\u8D25\uFF1A")+e.message,"bad")}}async function refreshNeed(id){return await syncNeeds(),api("/needs/"+encodeURIComponent(id))}async function openNeed(id){const cached=state.needs.find(x=>x.id===id);cached&&renderNeedModal(cached);try{const fresh=await api("/needs/"+encodeURIComponent(id));renderNeedModal(fresh)}catch(e){cached||toast("\u52A0\u8F7D\u5931\u8D25\uFF1A"+e.message,"bad")}}function renderNeedModal(n){const[label,cls]=needMeta(n.type),[sLabel,sCls]=needStatusMeta(n.status),isAuthor=n.author?.id===myMemberId(),manager=isAdmin()||isAuthor,claims=Array.isArray(n.claims)?n.claims:[],claimItem=c=>{const m=c.member||{},selected=n.selected_claim_id===c.id,st=selected?["\u5DF2\u9009\u5B9A","b-person"]:{review:["\u5F85\u7BA1\u7406\u5458\u521D\u5BA1","b-event"],pending:["\u5F85\u5904\u7406","b-event"],accepted:["\u5DF2\u91C7\u7EB3","b-person"],declined:["\u5DF2\u5A49\u62D2","b-gray"]}[c.status]||["\u5F85\u5904\u7406","b-gray"];return`<div class="claim-item ${c.status}">
      <div class="claim-hd">${av(m,28)}
        <div class="claim-who"><b>${esc(m.name||"\u672A\u77E5\u6210\u5458")}</b><span>${esc(m.role||"")}</span></div>
        <span class="badge ${st[1]}">${st[0]}</span></div>
      ${c.message?`<p class="claim-msg">${esc(c.message)}</p>`:""}
      ${c.status==="accepted"&&m.contact?`<div class="claim-contact">
        <span>\u8054\u7CFB\u65B9\u5F0F</span><b class="mono">${esc(m.contact)}</b>
        <button class="link-btn" onclick='copyContact(${jsq(m.contact)})'>\u590D\u5236</button>
        <button class="link-btn" onclick="reportUnreachable(${jsq(n.id)},${jsq(m.id)},${jsq(m.name||"")})">\u6253\u4E0D\u901A\uFF1F</button>
      </div>`:""}
      ${c.status==="accepted"&&isAuthor&&["open","matched"].includes(n.status)?`<button class="btn btn-primary btn-sm" onclick="consentContact(${jsq(n.id)},${jsq(c.id)},true)">\u540C\u610F\u5E76\u7533\u8BF7\u4EA4\u6362\u8054\u7CFB\u65B9\u5F0F</button><button class="btn btn-ghost btn-sm" onclick="consentContact(${jsq(n.id)},${jsq(c.id)},false)">\u64A4\u56DE\u540C\u610F</button>`:""}
      <div class="claim-ft"><span class="fs-11 faint">${fmtDate(c.created_at)}</span>
        ${c.status==="pending"?`<button class="btn btn-ghost btn-sm" onclick="decideClaim(${jsq(n.id)},${jsq(c.id)},'declined')">\u5A49\u62D2</button>
          <button class="btn btn-primary btn-sm" onclick="decideClaim(${jsq(n.id)},${jsq(c.id)},'accepted')">${icon("check")}\u91C7\u7EB3</button>`:""}
        ${c.status==="accepted"&&!selected&&n.status!=="done"?`<button class="btn btn-primary btn-sm" onclick="selectClaim(${jsq(n.id)},${jsq(c.id)},${jsq(m.name||"")})">${icon("check")}\u9009\u5B9A\u5408\u4F5C</button>`:""}
        ${c.status==="accepted"?`<button class="btn btn-ghost btn-sm" onclick="decideClaim(${jsq(n.id)},${jsq(c.id)},'pending')">\u64A4\u9500\u91C7\u7EB3</button>`:""}
        ${c.status==="declined"?`<button class="btn btn-ghost btn-sm" onclick="decideClaim(${jsq(n.id)},${jsq(c.id)},'pending')">\u6062\u590D\u5F85\u5B9A</button>`:""}
      </div>
    </div>`},claimsHtml=manager?`<div class="need-claims">
    <div class="need-claims-hd">${icon("user")}\u60F3\u5BF9\u63A5\u7684\u4EBA<span>${claims.filter(c=>c.status!=="declined").length} \u4F4D</span></div>
    ${claims.length?claims.map(claimItem).join(""):'<p class="claim-empty">\u8FD8\u6CA1\u6709\u4EBA\u7533\u8BF7\u5BF9\u63A5\u3002\u53EF\u4EE5\u5148\u628A\u9700\u6C42\u53D1\u5230\u7FA4\u91CC\uFF0C\u6216\u8005\u7B49\u7BA1\u7406\u5458\u64AE\u5408\u3002</p>'}
  </div>`:"",intros=Array.isArray(n.intros)?n.intros:[],introCount=n.intro_count||intros.length,introItem=it=>`<div class="claim-item accepted">
    <div class="claim-hd">${av({name:it.member_name,color:it.member_color},28)}
      <div class="claim-who"><b>${esc(it.member_name||"\u672A\u77E5\u6210\u5458")}</b><span>${esc(it.member_role||"")}</span></div>
      <span class="badge b-person">\u5DF2\u4ECB\u7ECD</span></div>
    ${it.note?`<p class="claim-msg">${esc(it.note)}</p>`:""}
    <div class="claim-ft"><span class="fs-11 faint">${fmtDate(it.created_at)}</span>
      <button class="btn btn-ghost btn-sm" onclick="openCard(${jsq(it.member_id)})">${icon("user")}\u67E5\u770B\u540D\u7247</button></div>
  </div>`,introHtml=introCount?manager?`<div class="need-claims"><div class="need-claims-hd">${icon("check")}\u5DF2\u4E3A\u4F60\u4ECB\u7ECD<span>${introCount} \u4F4D</span></div>${intros.map(introItem).join("")}</div>`:`<div class="claim-state ok">${icon("check")}\u7BA1\u7406\u5458\u5DF2\u7ECF\u628A\u8FD9\u6761\u9700\u6C42\u4ECB\u7ECD\u7ED9\u4E86 ${introCount} \u4F4D\u6210\u5458\uFF0C\u7A0D\u540E\u4F1A\u6709\u4EBA\u8054\u7CFB\u4F60\u3002</div>`:"",selectedClaim=claims.find(c=>c.id===n.selected_claim_id),outcomeHtml=manager?`<div class="need-outcome"><button class="btn btn-primary btn-sm" onclick="openOutcome(${jsq(n.id)})">${n.status==="done"?"\u8865\u5145\u5408\u4F5C\u53CD\u9988":"\u6807\u8BB0\u5DF2\u5B8C\u6210\uFF08\u53CD\u9988\u9009\u586B\uFF09"}</button><p>${esc(n.outcome_note||"")}</p></div>`:n.selected_claim_id&&n.selected_claim_id===n.my_claim_id?`<button class="btn btn-primary btn-sm" onclick="openOutcome(${jsq(n.id)},true)">\u63D0\u4EA4\u5408\u4F5C\u53CD\u9988\uFF08\u9009\u586B\uFF09</button>`:"",mine=n.my_claim||"",claimBox=isAuthor?"":`<div class="need-claim-box">
    ${mine==="accepted"?`<div class="claim-state ok">${icon("check")}\u4F5C\u8005\u5DF2\u7ECF\u91C7\u7EB3\u4E86\u4F60\u7684\u5BF9\u63A5\u7533\u8BF7\u3002
      ${n.author_contact?`\u5BF9\u65B9\u7684\u8054\u7CFB\u65B9\u5F0F\uFF1A<b class="mono">${esc(n.author_contact)}</b>
           <button class="link-btn" onclick='copyContact(${jsq(n.author_contact)})'>\u590D\u5236</button>
           <button class="link-btn" onclick="reportUnreachable(${jsq(n.id)},${jsq(n.author?.id||"")},${jsq(n.author?.name||"")})">\u6253\u4E0D\u901A\uFF1F</button>`:"\u8054\u7CFB\u65B9\u5F0F\u5C1A\u672A\u6279\u51C6\u5F00\u653E\u3002"}</div>`:""}
    ${mine==="review"?'<div class="claim-state">\u7B49\u5F85\u7BA1\u7406\u5458\u521D\u5BA1</div>':""}
    ${mine==="pending"?`<div class="claim-state">\u4F60\u7684\u5BF9\u63A5\u7533\u8BF7\u8FD8\u5728\u7B49\u4F5C\u8005\u786E\u8BA4\u3002<button class="link-btn" onclick="withdrawClaim('${n.id}')">\u64A4\u56DE\u7533\u8BF7</button></div>`:""}
    ${mine==="declined"?'<div class="claim-state muted">\u8FD9\u6B21\u6CA1\u88AB\u91C7\u7EB3\u3002\u5982\u679C\u8FD8\u6709\u80FD\u5E2E\u4E0A\u7684\u5730\u65B9\uFF0C\u53EF\u4EE5\u8865\u5145\u8BF4\u660E\u518D\u7533\u8BF7\u4E00\u6B21\u3002</div>':""}
    ${mine==="accepted"&&["open","matched"].includes(n.status)?`<button class="btn btn-primary btn-sm" onclick="consentContact(${jsq(n.id)},${jsq(n.my_claim_id)},true)">\u540C\u610F\u5E76\u7533\u8BF7\u4EA4\u6362\u8054\u7CFB\u65B9\u5F0F</button><button class="btn btn-ghost btn-sm" onclick="consentContact(${jsq(n.id)},${jsq(n.my_claim_id)},false)">\u64A4\u56DE\u540C\u610F</button>`:n.status==="open"?`<label class="fs-11 faint" for="claimMsg">\u8BF4\u4E00\u53E5\u4F60\u80FD\u5E2E\u4E0A\u4EC0\u4E48 <span class="opt">\u53EF\u9009\uFF0C\u6700\u591A 300 \u5B57</span></label>
        <textarea class="inp" id="claimMsg" rows="3" maxlength="300" placeholder="\u4F8B\u5982\uFF1A\u6211\u505A\u8FC7\u7C7B\u4F3C\u7684\u9879\u76EE\uFF0C\u53EF\u4EE5\u5206\u4EAB\u4E00\u4EFD\u5DE5\u4F5C\u6E05\u5355"></textarea>
        <div class="row" style="justify-content:flex-end;margin-top:8px">
          <button class="btn btn-primary btn-sm" onclick="claimNeed('${n.id}')">${icon("send")}${mine?"\u91CD\u65B0\u7533\u8BF7\u5BF9\u63A5":"\u6211\u6765\u5BF9\u63A5"}</button>
        </div>`:`<div class="claim-state muted">\u8FD9\u6761\u9700\u6C42${n.status==="done"?"\u5DF2\u7ECF\u5B8C\u6210":n.status==="matched"?"\u5DF2\u7ECF\u6709\u4EBA\u63A5\u4E0B\u4E86":"\u5DF2\u7ECF\u5173\u95ED"}\uFF0C\u6682\u65F6\u4E0D\u80FD\u518D\u7533\u8BF7\u5BF9\u63A5\u3002</div>`}
  </div>`,foot=manager?`<button class="btn btn-ghost btn-danger" onclick="askDeleteNeed('${n.id}')">${icon("trash")}\u5220\u9664</button>
       <button class="btn btn-ghost" onclick="editNeed('${n.id}')">${icon("edit")}\u7F16\u8F91</button>
       ${isAdmin()?`<button class="btn btn-primary" onclick="openMatchFor(${jsq(n.id)})">${icon("link")}\u627E\u53EF\u80FD\u5E2E\u4E0A\u5FD9\u7684\u4EBA</button>`:'<button class="btn btn-ghost" onclick="closeOverlay()">\u5173\u95ED</button>'}`:`<button class="btn btn-ghost" onclick="closeOverlay();openMember(${jsq(n.author?.id||"")})">${icon("user")}\u770B\u770B\u4ED6\u662F\u8C01</button>
       <button class="btn btn-ghost" onclick="closeOverlay()">\u5173\u95ED</button>`;$("#overlays").innerHTML=`<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal" role="dialog" aria-label="\u9700\u6C42\u8BE6\u60C5">
      <div class="sheet-hd"><div>
        <div class="row" style="gap:6px"><span class="badge ${cls}">${label}</span><span class="badge ${sCls}">${sLabel}</span></div>
        <h2 style="margin-top:8px">${esc(n.title)}</h2></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon("x")}</button></div>
      <div class="sheet-bd">
        <div class="row" style="gap:9px;margin-bottom:16px">${av(n.author,32)}
          <div><div style="font-weight:650">${esc(n.author?.name||"")}</div><div class="fs-11 faint">${esc(n.author?.role||"")}</div></div>
          <span class="fs-11 faint" style="margin-left:auto">${fmtDate(n.created_at)}</span></div>
        <p style="font-size:13.5px;line-height:1.9;color:var(--ink-2);white-space:pre-wrap">${esc(n.body||"\uFF08\u6CA1\u6709\u66F4\u591A\u63CF\u8FF0\uFF09")}</p>
        ${(n.tags||[]).length?`<div class="tags" style="margin-top:14px">${n.tags.map(t=>`<span class="tag">${esc(t)}</span>`).join("")}</div>`:""}
        ${outcomeHtml}
        ${(n.feedback||[]).map(f=>`<p>${esc(f.name||"\u53C2\u4E0E\u65B9")}\uFF1A${esc(f.note||f.kind)}</p>`).join("")}
        ${claimsHtml}
        ${introHtml}
        ${claimBox}
      </div>
      <div class="sheet-ft">${foot}</div>
    </div>
  </div>`}async function claimNeed(id){const message=($("#claimMsg")?.value||"").trim();try{await api("/needs/"+encodeURIComponent(id)+"/claim",{method:"POST",body:{message}}),toast("\u5DF2\u63D0\u4EA4\uFF0C\u7B49\u5F85\u7BA1\u7406\u5458\u521D\u5BA1"),renderNeedModal(await refreshNeed(id))}catch(e){toast("\u63D0\u4EA4\u5931\u8D25\uFF1A"+e.message,"bad")}}async function withdrawClaim(id){try{await api("/needs/"+encodeURIComponent(id)+"/claim",{method:"DELETE"}),toast("\u5DF2\u64A4\u56DE\u7533\u8BF7"),renderNeedModal(await refreshNeed(id))}catch(e){toast("\u64A4\u56DE\u5931\u8D25\uFF1A"+e.message,"bad")}}async function selectClaim(needId,claimId,name){if(confirm(`\u9009\u5B9A\u300C${name}\u300D\u4E3A\u5408\u4F5C\u65B9\uFF1F
\u9009\u5B9A\u540E\u5176\u4ED6\u4EBA\u4E0D\u80FD\u518D\u7533\u8BF7\uFF0C\u4F46\u8054\u7CFB\u65B9\u5F0F\u4ECD\u987B\u53CC\u65B9\u540C\u610F\u548C\u7BA1\u7406\u5458\u6279\u51C6\u3002`))try{await api("/needs/"+encodeURIComponent(needId)+"/select",{method:"POST",body:{claim_id:claimId}}),toast("\u5DF2\u9009\u5B9A\u5408\u4F5C\u65B9"),await openNeed(needId),loadNotifications()}catch(e){toast(e.message,"bad")}}function openOutcome(needId,feedbackOnly=!1){$("#overlays").innerHTML=`<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal" role="dialog" aria-label="\u8BB0\u5F55\u5408\u4F5C\u7ED3\u679C">
      <div class="sheet-hd"><div><h2>\u8BB0\u5F55\u5408\u4F5C\u7ED3\u679C</h2>
        <p class="drawer-sub">\u53EF\u76F4\u63A5\u5B8C\u6210\uFF0C\u53CD\u9988\u9009\u586B\uFF0C\u4EC5\u53C2\u4E0E\u65B9\u53CA\u7BA1\u7406\u5458\u53EF\u89C1\u3002</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon("x")}</button></div>
      <div class="sheet-bd">
        <label class="fs-11 faint" for="oc-type">\u5408\u4F5C\u5F62\u5F0F</label>
        <select class="inp" id="oc-type">
          <option>\u9879\u76EE\u5408\u4F5C</option><option>\u987E\u95EE\u54A8\u8BE2</option><option>\u91C7\u8D2D/\u4F9B\u5E94</option>
          <option>\u5F15\u8350/\u4ECB\u7ECD</option><option>\u5176\u4ED6</option>
        </select>
        <label class="fs-11 faint" for="oc-desc" style="margin-top:14px;display:block">\u9879\u76EE\u4ECB\u7ECD</label>
        <textarea class="inp" id="oc-desc" rows="6" maxlength="3000" placeholder="\u7B80\u5355\u5199\u4E00\u4E0B\u5408\u4F5C\u5185\u5BB9\u3001\u7ED3\u679C\u3001\u503C\u5F97\u8BB0\u5F55\u7684\u7ECF\u9A8C\uFF08\u53EF\u4E0D\u586B\uFF09\u3002"></textarea>
        ${state.overlayError?`<p class="fs-11" style="color:var(--red)">${esc(state.overlayError)}</p>`:""}
      </div>
      <div class="sheet-ft"><button class="btn btn-ghost" onclick="closeOverlay()">\u53D6\u6D88</button>
        <button class="btn btn-primary" onclick="submitOutcome(${jsq(needId)})">${icon("check")}${feedbackOnly?"\u63D0\u4EA4\u53CD\u9988":"\u6807\u8BB0\u5B8C\u6210"}</button></div>
    </div></div>`}async function submitOutcome(needId){const type=$("#oc-type")?.value||"\u9879\u76EE\u5408\u4F5C",desc=($("#oc-desc")?.value||"").trim();state.overlayError="";try{const d=await api("/needs/"+encodeURIComponent(needId)+"/outcome",{method:"POST",body:{cooperation_type:type,description:desc}});closeOverlay(),toast("\u5408\u4F5C\u8BB0\u5F55\u5DF2\u4FDD\u5B58"),await openNeed(needId),loadNotifications()}catch(e){toast(e.message,"bad")}}function copyContact(text){navigator.clipboard?.writeText(text).then(()=>toast("\u8054\u7CFB\u65B9\u5F0F\u5DF2\u590D\u5236"),()=>prompt("\u590D\u5236\u8054\u7CFB\u65B9\u5F0F",text))}async function reportUnreachable(needId,targetId,targetName){const note=prompt(`\u53CD\u9988\u300C${targetName||"\u5BF9\u65B9"}\u300D\u7684\u8054\u7CFB\u65B9\u5F0F\u6253\u4E0D\u901A\uFF0C\u7BA1\u7406\u5458\u4F1A\u53BB\u63D0\u9192 TA\uFF1A
\u53EF\u4EE5\u8865\u4E00\u53E5\u60C5\u51B5\uFF08\u9009\u586B\uFF09`,"");if(note!==null)try{await api("/needs/"+encodeURIComponent(needId)+"/contact-feedback",{method:"POST",body:{target_member_id:targetId,note}}),toast("\u5DF2\u53CD\u9988\u7ED9\u7BA1\u7406\u5458")}catch(e){toast(e.message,"bad")}}function openCase(path){path&&(location.href=KB_BASE+"/"+String(path).replace(/\.md$/,""))}async function decideClaim(needId,claimId,status){try{const fresh=await api(`/needs/${encodeURIComponent(needId)}/claims/${encodeURIComponent(claimId)}`,{method:"PATCH",body:{status}});toast(status==="accepted"?"\u5DF2\u91C7\u7EB3\uFF0C\u9700\u6C42\u81EA\u52A8\u6807\u8BB0\u4E3A\u5DF2\u5339\u914D":status==="declined"?"\u5DF2\u5A49\u62D2":"\u5DF2\u6062\u590D\u5F85\u5B9A"),await syncNeeds(),renderNeedModal(fresh)}catch(e){toast("\u64CD\u4F5C\u5931\u8D25\uFF1A"+e.message,"bad")}}function editNeed(id){const n=state.needs.find(x=>x.id===id);if(!n){toast("\u8FD9\u6761\u9700\u6C42\u5DF2\u7ECF\u4E0D\u5728\u4E86","bad");return}openNeedForm(n)}function askDeleteNeed(id){const n=state.needs.find(x=>x.id===id);n&&($("#overlays").innerHTML=`<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal sheet-sm" role="dialog" aria-label="\u5220\u9664\u9700\u6C42">
      <div class="sheet-hd"><div><h2>\u5220\u9664\u8FD9\u6761\u9700\u6C42\uFF1F</h2>
        <p class="drawer-sub">\u300C${esc(n.title)}\u300D\u4EE5\u53CA\u5B83\u7684\u5BF9\u63A5\u7533\u8BF7\u3001\u64AE\u5408\u8BB0\u5F55\u90FD\u4F1A\u4E00\u5E76\u5220\u9664\uFF0C\u65E0\u6CD5\u6062\u590D\u3002</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon("x")}</button></div>
      <div class="sheet-ft"><button class="btn btn-ghost" onclick="openNeed(${jsq(n.id)})">\u518D\u60F3\u60F3</button>
        <button class="btn btn-danger" onclick="removeNeed('${n.id}')">${icon("trash")}\u786E\u8BA4\u5220\u9664</button></div>
    </div>
  </div>`)}async function removeNeed(id){try{await api("/needs/"+encodeURIComponent(id),{method:"DELETE"}),closeOverlay(),await syncNeeds(),toast("\u5DF2\u5220\u9664")}catch(e){toast("\u5220\u9664\u5931\u8D25\uFF1A"+e.message,"bad")}}function openMember(id){const m=state.members.find(x=>x.id===id);if(!m)return;const block=(title,arr)=>(arr||[]).length?`<div class="pc-section"><div class="pc-k">${title}</div>${arr.map(x=>`<div class="pc-li">${esc(x)}</div>`).join("")}</div>`:"";$("#overlays").innerHTML=`<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal" role="dialog">
      <div class="sheet-hd"><div class="drawer-id">${av(m,44)}
        <div><h2>${esc(m.name)}</h2><div class="drawer-sub">${esc(m.role||"")}${m.alias?" \xB7 "+esc(m.alias):""}</div></div></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon("x")}</button></div>
      <div class="sheet-bd">
        ${m.bio?`<p style="font-size:13px;line-height:1.85;color:var(--ink-2)">${esc(m.bio)}</p>`:""}
        ${block("\u53EF\u63D0\u4F9B",m.provides)}
        ${block("\u6B63\u5728\u627E",m.needs)}
        ${block("\u53C2\u4E0E\u573A\u6B21",m.events)}
        ${(m.tags||[]).length?`<div class="pc-section"><div class="pc-k">\u6807\u7B7E</div><div class="tags">${m.tags.map(t=>`<span class="tag">${esc(t)}</span>`).join("")}</div></div>`:""}
        ${m.source_path?`<div class="source-note">${icon("file")}\u6765\u81EA\u77E5\u8BC6\u5E93\uFF1A${esc(m.source_path)}</div>`:""}
      </div>
      <div class="sheet-ft">
        <button class="btn btn-ghost" onclick="openCard(${jsq(m.id)})">${icon("user")}\u6570\u5B57\u540D\u7247</button>
        <button class="btn btn-ghost" onclick="closeOverlay();openKb()">${icon("book")}\u5728\u77E5\u8BC6\u5E93\u67E5\u770B\u6863\u6848</button>
      </div>
    </div>
  </div>`}function closeCard(){closeOverlay()}async function openCard(memberId){if(!window.CardCore){toast("\u540D\u7247\u7EC4\u4EF6\u6CA1\u52A0\u8F7D\u51FA\u6765\uFF0C\u5237\u65B0\u9875\u9762\u518D\u8BD5","bad");return}let self=!memberId,m=null;if(self){if(m=meInList(),!m){toast("\u8D26\u53F7\u8FD8\u6CA1\u7ED1\u5B9A\u6210\u5458\u6863\u6848\uFF0C\u5148\u5728\u300C\u6211\u7684\u6863\u6848\u300D\u586B\u4E00\u4E0B","bad"),go("profile");return}}else{if(m=state.members.find(x=>x.id===memberId)||null,!m)try{m=await api("/members/"+encodeURIComponent(memberId))}catch(e){toast(e.message||"\u8FD9\u4EFD\u540D\u7247\u6253\u4E0D\u5F00","bad");return}self=m.id===myMemberId()}const url=location.origin+BASE+"/card?m="+encodeURIComponent(m.id),qrUrl=CardCore.qr(url);$("#overlays").innerHTML=`<div class="overlay" onclick="if(event.target===this)closeCard()">
    <div class="sheet-modal card-sheet" role="dialog" aria-label="\u6570\u5B57\u540D\u7247">
      <div class="sheet-hd"><div><h2>${self?"\u6211\u7684\u6570\u5B57\u540D\u7247":"\u6210\u5458\u6570\u5B57\u540D\u7247"}</h2>
        <p class="drawer-sub">\u4E0B\u8F7D\u6210\u56FE\u7247\uFF0C\u6216\u590D\u5236\u94FE\u63A5\u53D1\u7ED9\u6210\u5458\u2014\u2014\u5BF9\u65B9\u767B\u5F55\u793E\u533A\u624D\u80FD\u6253\u5F00\u3002</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeCard()">${icon("x")}</button></div>
      <div class="sheet-bd card-sheet-bd"><div id="card-sheet-root"></div></div>
      <div class="sheet-ft card-sheet-ft">
        <button class="btn btn-primary" id="card-dl">${icon("download")}\u4E0B\u8F7D\u56FE\u7247</button>
        <button class="btn btn-ghost" id="card-cp">${icon("link")}\u590D\u5236\u94FE\u63A5</button>
        <button class="btn btn-ghost" onclick="closeCard()">\u8FD4\u56DE\u793E\u533A</button>
      </div>
    </div>
  </div>`,$("#card-sheet-root").innerHTML=CardCore.html(m,self,qrUrl);const dl=$("#card-dl");dl.hidden=!state.auth.canExportCard,dl.addEventListener("click",async()=>{dl.disabled=!0,dl.textContent="\u6B63\u5728\u751F\u6210\u2026";try{const authorized=await api("/members/"+encodeURIComponent(m.id)+"/export",{method:"POST"});await CardCore.download(authorized,qrUrl),toast("\u540D\u7247\u56FE\u7247\u5DF2\u4E0B\u8F7D")}catch(e){toast("\u751F\u6210\u5931\u8D25\uFF1A"+e.message,"bad")}finally{dl.disabled=!1,dl.innerHTML=icon("download")+"\u4E0B\u8F7D\u56FE\u7247"}});const cp=$("#card-cp");cp.addEventListener("click",async()=>{if(await CardCore.copy(url)==="prompt"){toast("\u6D4F\u89C8\u5668\u4E0D\u8BA9\u81EA\u52A8\u590D\u5236\uFF0C\u5DF2\u5F39\u51FA\u94FE\u63A5\uFF0C\u8BF7\u624B\u52A8\u590D\u5236","bad");return}const old=cp.innerHTML;cp.innerHTML=icon("check")+"\u5DF2\u590D\u5236",toast("\u94FE\u63A5\u5DF2\u590D\u5236\uFF0C\u53D1\u7ED9\u6210\u5458\u5373\u53EF"),setTimeout(()=>{cp.innerHTML=old},1600)})}function openMatchFor(id){if(closeOverlay(),!isAdmin()){toast("\u64AE\u5408\u770B\u677F\u53EA\u5BF9\u7BA1\u7406\u5458\u5F00\u653E\u3002\u9700\u8981\u5BF9\u63A5\u53EF\u4EE5\u627E\u7BA1\u7406\u5458\uFF0C\u6216\u8005\u76F4\u63A5\u7FFB\u6210\u5458\u6863\u6848","bad"),go("members");return}state.view="match",state.match.needId=id,state.match.data=null,render(),ensureMatch(id)}
