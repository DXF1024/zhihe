function toggleProfileChip(el){el.classList.toggle("on")}function _merged(options,current){const out=[...options];return(current||[]).forEach(v=>{v&&!out.includes(v)&&out.push(v)}),out}function viewProfile(){const u=state.auth.user||{},m=state.auth.member||{},mine=state.needs.filter(n=>n.author?.id===myMemberId()),provOpts=_merged(PROVIDES,m.provides),needOpts=_merged(NEEDS,m.needs),roleOpts=_merged(IDENTITIES,m.role?[m.role]:[]),editedLabels=(Array.isArray(m.user_edited)?m.user_edited:[]).map(k=>({name:"\u59D3\u540D",alias:"\u522B\u540D",role:"\u8EAB\u4EFD",industry:"\u884C\u4E1A",company:"\u516C\u53F8",bio:"\u4E00\u53E5\u8BDD\u4ECB\u7ECD",tags:"\u6807\u7B7E",provides:"\u80FD\u63D0\u4F9B",needs:"\u6B63\u5728\u627E",events:"\u6D3B\u52A8\u8BB0\u5F55"})[k]||k),chips=(opts,current,boxId)=>opts.map(x=>`<button type="button" class="chip ${(current||[]).includes(x)?"on":""}" data-v="${esc(x)}"
       onclick="toggleProfileChip(this)">${esc(x)}</button>`).join(""),previewLines=[["\u884C\u4E1A",m.industry],["\u516C\u53F8",m.company]].filter(([,v])=>v);return`<div class="page-head-row">
    <div><h1 class="h1">\u6211\u7684\u6863\u6848</h1>
      <p class="page-sub">\u522B\u4EBA\u5728\u6210\u5458\u5217\u8868\u91CC\u770B\u5230\u7684\u5C31\u662F\u8FD9\u4E00\u9875\u3002\u586B\u5F97\u8D8A\u5177\u4F53\uFF0C\u64AE\u5408\u8D8A\u51C6\u3002</p></div>
    <button class="btn btn-primary" style="margin-left:auto" onclick="openCard()">${icon("user")}\u751F\u6210\u6570\u5B57\u540D\u7247</button>
  </div>

  <p class="page-sub"><a href="${BASE}/legal/confirm">\u670D\u52A1\u6761\u6B3E\u3001\u9690\u79C1\u6761\u6B3E\u3001\u58F0\u660E\u6761\u6B3E\u4E0E\u6211\u7684\u786E\u8BA4\u8BB0\u5F55</a></p>
  <div class="profile-grid">
    <section class="card">
      <div class="card-hd"><h3>\u57FA\u672C\u8D44\u6599</h3>
        <div class="right"><span class="fs-11 faint">\u4FDD\u5B58\u540E\u5199\u56DE\u77E5\u8BC6\u5E93\u5E76\u81EA\u52A8\u91CD\u5EFA</span></div></div>
      <div class="card-bd" style="display:flex;flex-direction:column;gap:14px">
        ${editedLabels.length?`<div class="profile-edited">
          <span>\u4F60\u624B\u5DE5\u6539\u8FC7\uFF1A${editedLabels.map(esc).join("\u3001")}\u3002\u8FD9\u4E9B\u5B57\u6BB5\u4EE5\u4F60\u586B\u7684\u4E3A\u51C6\uFF0CAI \u5165\u5E93\u4E0D\u4F1A\u8986\u76D6\uFF0C\u5E76\u4E14\u5DF2\u7ECF\u5199\u56DE\u77E5\u8BC6\u5E93\u3002</span>
          ${isAdmin()?'<button type="button" class="btn btn-ghost btn-sm" onclick="restoreProfile()">\u7528 AI \u6574\u7406\u7248\u8986\u76D6</button>':""}
        </div>`:""}
        <div class="auth-row">
          <div class="field"><label>\u59D3\u540D</label>
            <input class="inp" id="pf-name" maxlength="20" value="${esc(m.name||"")}" placeholder="\u771F\u540D"></div>
          <div class="field"><label>\u522B\u540D / \u6635\u79F0 <span class="opt">\u9009\u586B</span></label>
            <input class="inp" id="pf-alias" maxlength="40" value="${esc(m.alias||"")}" placeholder="\u522B\u4EBA\u600E\u4E48\u79F0\u547C\u4F60"></div>
        </div>

        <div class="auth-row">
          <div class="field"><label>\u8EAB\u4EFD</label>
            <select class="inp" id="pf-role">
              <option value="">\u2014 \u672A\u586B \u2014</option>
              ${roleOpts.map(x=>`<option value="${esc(x)}" ${m.role===x?"selected":""}>${esc(x)}</option>`).join("")}
            </select>
          </div>
          <div class="field"><label>\u884C\u4E1A <span class="opt">\u9009\u586B</span></label>
            <input class="inp" id="pf-industry" maxlength="60" value="${esc(m.industry||"")}" placeholder="\u4F8B\u5982\uFF1A\u77ED\u89C6\u9891 / \u4F01\u4E1A\u670D\u52A1"></div>
        </div>

        <div class="field"><label>\u516C\u53F8 / \u56E2\u961F <span class="opt">\u9009\u586B</span></label>
          <input class="inp" id="pf-company" maxlength="60" value="${esc(m.company||"")}" placeholder="\u516C\u53F8\u540D\uFF0C\u6216\u300C\u4E00\u4EBA\u516C\u53F8\u300D"></div>

        <div class="field"><label>\u4E00\u53E5\u8BDD\u4ECB\u7ECD</label>
          <textarea class="inp" id="pf-bio" rows="3" maxlength="600"
            placeholder="\u4F60\u5728\u505A\u4EC0\u4E48\u3001\u505A\u5230\u4E86\u54EA\u4E00\u6B65\u3001\u73B0\u5728\u6700\u60F3\u63A8\u8FDB\u4EC0\u4E48\u3002\u64AE\u5408\u65F6\u4F1A\u8BFB\u8FD9\u6BB5\u8BDD\u3002">${esc(m.bio||"")}</textarea>
          <div class="field-hint">\u5EFA\u8BAE\u5199\u5177\u4F53\uFF1A\u505A\u7684\u4EA7\u54C1\u3001\u624B\u4E0A\u7684\u8D44\u6E90\u3001\u5361\u5728\u54EA\u3002</div>
        </div>

        <div class="field"><label>\u80FD\u63D0\u4F9B\u4EC0\u4E48</label>
          <div class="tag-picker" id="pf-provides">${chips(provOpts,m.provides)}</div>
          <div class="field-hint">\u522B\u4EBA\u53D1\u9700\u6C42\u65F6\uFF0C\u7CFB\u7EDF\u4F1A\u6309\u8FD9\u4E9B\u6807\u7B7E\u627E\u51FA\u6700\u53EF\u80FD\u5E2E\u4E0A\u5FD9\u7684\u4EBA\u3002</div>
        </div>

        <div class="field"><label>\u6B63\u5728\u627E\u4EC0\u4E48</label>
          <div class="tag-picker" id="pf-needs">${chips(needOpts,m.needs)}</div>
        </div>

        <div class="field"><label>\u6807\u7B7E <span class="opt">\u9009\u586B\uFF0C\u9017\u53F7\u5206\u9694</span></label>
          <input class="inp" id="pf-tags" value="${esc((m.tags||[]).join(", "))}" placeholder="\u77ED\u5267, \u5206\u955C, \u51FA\u6D77">
        </div>

        <div class="auth-row">
          <div class="field"><label>\u8054\u7CFB\u65B9\u5F0F <span class="opt">\u9009\u586B</span></label>
            <input class="inp" id="pf-contact" maxlength="60" value="${esc(m.contact||"")}" placeholder="\u5FAE\u4FE1 / \u624B\u673A">
            <div class="field-hint">\u53EA\u5728\u4F60\u7684\u6863\u6848\u8BE6\u60C5\u91CC\u51FA\u73B0\uFF0C\u4E0D\u8FDB\u6210\u5458\u5217\u8868\u3002</div>
          </div>
          <div class="field"><label>\u53EF\u89C1\u6027</label>
            <select class="inp" id="pf-visibility">
              <option value="public" ${m.visibility!=="private"?"selected":""}>\u516C\u5F00 \u2014\u2014 \u51FA\u73B0\u5728\u6210\u5458\u5217\u8868</option>
              <option value="private" ${m.visibility==="private"?"selected":""}>\u79C1\u5BC6 \u2014\u2014 \u53EA\u6709\u7BA1\u7406\u5458\u53EF\u89C1</option>
            </select>
          </div>
        </div>

        <div class="profile-actions">
          <button class="btn btn-primary" onclick="saveProfile(this)">${icon("check")}\u4FDD\u5B58\u6863\u6848</button>
          <button class="btn btn-ghost" onclick="renderPage()">\u653E\u5F03\u4FEE\u6539</button>
          <span class="save-state" id="pf-state"></span>
        </div>
      </div>
    </section>

    <aside style="display:flex;flex-direction:column;gap:16px">
      <section class="card profile-card-preview">
        <div class="pv-head">
          ${av(m.name?m:{name:u.username,color:"#2E6B56"},44)}
          <div style="min-width:0">
            <div class="pv-name">${esc(m.name||u.username||"")}</div>
            <div class="pv-role">${esc(m.role||"\u8EAB\u4EFD\u672A\u586B")}${m.alias?` \xB7 ${esc(m.alias)}`:""}</div>
          </div>
        </div>
        ${m.bio||previewLines.length||(m.provides||[]).length||(m.needs||[]).length?`<div class="pv-body">
              ${m.bio?`<div style="font-size:12.5px;line-height:1.9;color:var(--ink-2);margin-bottom:12px">${esc(m.bio)}</div>`:""}
              ${previewLines.map(([k,v])=>`<div class="pv-line"><b>${k}</b><span>${esc(v)}</span></div>`).join("")}
              ${(m.provides||[]).length?`<div class="pv-line" style="align-items:flex-start"><b>\u80FD\u63D0\u4F9B</b>
                <span class="tags" style="gap:5px">${m.provides.map(t=>`<span class="tag">${esc(t)}</span>`).join("")}</span></div>`:""}
              ${(m.needs||[]).length?`<div class="pv-line" style="align-items:flex-start"><b>\u5728\u627E</b>
                <span class="tags" style="gap:5px">${m.needs.map(t=>`<span class="tag">${esc(t)}</span>`).join("")}</span></div>`:""}
            </div>`:'<div class="pv-empty">\u586B\u5199\u6863\u6848\u540E\u53EF\u4EE5\u5728\u8FD9\u91CC\u9884\u89C8\u3002<br>\u7BA1\u7406\u5458\u5BA1\u6838\u901A\u8FC7\u540E\uFF0C\u516C\u5F00\u8D44\u6599\u4F1A\u5C55\u793A\u5728\u6210\u5458\u5217\u8868\u91CC\u3002</div>'}
      </section>

      <section class="card">
        <div class="card-hd"><h3>\u8D26\u53F7</h3></div>
        <div class="card-bd" style="display:flex;flex-direction:column;gap:9px">
          <div class="pv-line"><b>\u8D26\u53F7</b><span style="font-family:var(--mono);font-size:11.5px">${esc(u.username||"")}</span></div>
          <div class="pv-line"><b>\u89D2\u8272</b><span>${isAdmin()?'<span class="role-pill">\u7BA1\u7406\u5458</span>':"\u666E\u901A\u6210\u5458"}</span></div>
          <div class="pv-line"><b>\u6CE8\u518C</b><span>${fmtDate(u.created_at)}</span></div>
          <div class="pv-line"><b>\u4E0A\u6B21\u767B\u5F55</b><span>${u.last_login_at?esc(u.last_login_at.slice(0,16)):"\u2014"}</span></div>
          <div class="pv-line"><b>\u9700\u6C42</b><span>\u53D1\u8FC7 ${mine.length} \u6761</span></div>
        </div>
        <div class="card-bd" style="border-top:1px solid var(--line);display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-ghost btn-sm" onclick="openChangePassword()">\u4FEE\u6539\u5BC6\u7801</button>
          <button class="btn btn-ghost btn-sm" onclick="openCard()">${icon("user")}\u6570\u5B57\u540D\u7247</button>
          <button class="btn btn-ghost btn-sm" onclick="go('needs')">${icon("spark")}\u6211\u7684\u9700\u6C42</button>
          ${isAdmin()?`<button class="btn btn-ghost btn-sm" onclick="location.href='${BASE}/admin'">${icon("shield")}\u7BA1\u7406\u53F0</button>`:""}
        </div>
      </section>
    </aside>
  </div>`}function openChangePassword(){const dialog=document.createElement("dialog");dialog.style.cssText="max-width:420px;width:90%;padding:24px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink)",dialog.innerHTML='<form><h2>\u4FEE\u6539\u5BC6\u7801</h2><p>\u4FEE\u6539\u540E\u6240\u6709\u8BBE\u5907\u9700\u91CD\u65B0\u767B\u5F55\u3002</p><label>\u5F53\u524D\u5BC6\u7801<input name="current" type="password" autocomplete="current-password" required maxlength="64"></label><label>\u65B0\u5BC6\u7801<input name="next" type="password" autocomplete="new-password" required minlength="8" maxlength="64"></label><label>\u518D\u6B21\u8F93\u5165\u65B0\u5BC6\u7801<input name="confirm" type="password" autocomplete="new-password" required minlength="8" maxlength="64"></label><p role="status"></p><button type="submit" class="btn btn-primary">\u786E\u8BA4\u4FEE\u6539</button> <button type="button" class="btn btn-ghost">\u53D6\u6D88</button></form>',dialog.querySelectorAll("label").forEach(e=>e.style.cssText="display:grid;gap:6px;margin:14px 0"),dialog.querySelector("[type=button]").onclick=()=>dialog.close(),dialog.onclose=()=>dialog.remove(),dialog.querySelector("form").onsubmit=async e=>{e.preventDefault();const f=e.target,msg=f.querySelector("[role=status]"),btn=f.querySelector("[type=submit]");if(f.elements.next.value!==f.elements.confirm.value){msg.textContent="\u4E24\u6B21\u65B0\u5BC6\u7801\u4E0D\u4E00\u81F4";return}btn.disabled=!0;try{await api("/auth/change-password",{method:"POST",body:{current_password:f.elements.current.value,new_password:f.elements.next.value}}),dialog.close(),location.href=BASE+"/"}catch(err){msg.textContent=err.message,btn.disabled=!1}},document.body.append(dialog),dialog.showModal()}async function saveProfile(btn){const st=$("#pf-state"),name=$("#pf-name").value.trim();if(!name){st&&(st.textContent="\u59D3\u540D\u4E0D\u80FD\u4E3A\u7A7A",st.className="save-state bad"),toast("\u59D3\u540D\u4E0D\u80FD\u4E3A\u7A7A","bad");return}const body={name,alias:$("#pf-alias").value.trim(),role:$("#pf-role").value,industry:$("#pf-industry").value.trim(),company:$("#pf-company").value.trim(),bio:$("#pf-bio").value.trim(),contact:$("#pf-contact").value.trim(),visibility:$("#pf-visibility").value,tags:$("#pf-tags").value.split(/[,，、]/).map(s=>s.trim()).filter(Boolean),provides:[...document.querySelectorAll("#pf-provides .chip.on")].map(c=>c.dataset.v),needs:[...document.querySelectorAll("#pf-needs .chip.on")].map(c=>c.dataset.v)};btn&&(btn.disabled=!0),st&&(st.textContent="\u4FDD\u5B58\u4E2D\u2026",st.className="save-state");try{const d=await api("/auth/profile",{method:"PATCH",body});state.auth.member=d.member,state.auth.canExportCard=!!d.can_export_card,state.auth.canAccessKb=!!d.can_access_kb,state.auth.user=d.user,state.auth.needCount=d.need_count||0;const i=state.members.findIndex(x=>x.id===d.member.id);i>=0?state.members[i]=d.member:state.members.push(d.member),renderPage();const st2=$("#pf-state"),vault=d.vault||{};st2&&(st2.textContent=d.review?"\u5F85\u7BA1\u7406\u5458\u5BA1\u6838":vault.synced?"\u5DF2\u4FDD\u5B58\uFF0C\u5DF2\u5199\u56DE\u77E5\u8BC6\u5E93\uFF0C\u6B63\u5728\u91CD\u5EFA":"\u5DF2\u4FDD\u5B58",st2.className="save-state ok"),toast(d.review?"\u5DF2\u63D0\u4EA4\u4FEE\u6539\uFF0C\u7B49\u5F85\u7BA1\u7406\u5458\u5BA1\u6838":vault.synced?"\u6863\u6848\u5DF2\u4FDD\u5B58\uFF0C\u5DF2\u5199\u56DE\u77E5\u8BC6\u5E93\u5E76\u5F00\u59CB\u91CD\u5EFA":"\u6863\u6848\u5DF2\u4FDD\u5B58")}catch(e){st&&(st.textContent="\u4FDD\u5B58\u5931\u8D25\uFF1A"+e.message,st.className="save-state bad"),toast("\u4FDD\u5B58\u5931\u8D25\uFF1A"+e.message,"bad"),btn&&(btn.disabled=!1)}}async function restoreProfile(){const m=state.auth.member||{};if(m.id&&confirm("\u4F1A\u7528\u77E5\u8BC6\u5E93\uFF08AI \u4ECE\u8F6C\u5199\u6574\u7406\u7684\u7248\u672C\uFF09\u8986\u76D6\u4F60\u624B\u5DE5\u586B\u5199\u7684\u5B57\u6BB5\uFF0C\u4F60\u7684\u4FEE\u6539\u4F1A\u4E22\u5931\u3002\u786E\u5B9A\uFF1F"))try{const d=await api("/members/"+encodeURIComponent(m.id)+"/restore",{method:"POST"});state.auth.member=d;const i=state.members.findIndex(x=>x.id===d.id);i>=0?state.members[i]=d:state.members.push(d),renderPage(),toast("\u5DF2\u7528\u77E5\u8BC6\u5E93\u91CC\u7684 AI \u6574\u7406\u7248\u8986\u76D6\u6863\u6848")}catch(e){toast("\u6062\u590D\u5931\u8D25\uFF1A"+e.message,"bad")}}
