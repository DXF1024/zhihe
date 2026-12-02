'use strict';
window.mountSecurityPanel = function(onNavigate = () => {}) {
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tabs = {invitations:'邀请码',grants:'资料授权',profiles:'档案审核',claims:'对接审批',feedback:'合作反馈',audit:'访问审计'};
let active = 'invitations';
let loadEpoch=0;
const stale=()=>Object.assign(new Error('页面已切换'),{stale:true});
const SEC_ICONS={"shield": "<path d=\"M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z\"/><path d=\"m9 12 2 2 4-4\"/>", "users": "<circle cx=\"9\" cy=\"8\" r=\"3\"/><path d=\"M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M21 20a6 6 0 0 0-4-6\"/>", "lock": "<rect x=\"5\" y=\"10\" width=\"14\" height=\"11\" rx=\"2\"/><path d=\"M8 10V7a4 4 0 0 1 8 0v3M12 14v3\"/>", "history": "<path d=\"M3 11a9 9 0 1 1 2 7M3 4v7h7M12 7v5l3 2\"/>", "back": "<path d=\"m10 6-6 6 6 6M4 12h16\"/>", "arrow": "<path d=\"m14 6 6 6-6 6M4 12h16\"/>", "ticket": "<path d=\"M4 5h16v5a2 2 0 0 0 0 4v5H4v-5a2 2 0 0 0 0-4zM14 5v3m0 3v2m0 3v3\"/>", "file": "<path d=\"M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4\"/>", "chat": "<path d=\"M4 4h16v12H9l-5 4zM8 8h8M8 12h5\"/>", "moon": "<path d=\"M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z\"/>", "sun": "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M19 5l-1 1M6 18l-1 1\"/>"};
const secIcon=name=>`<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SEC_ICONS[name]||SEC_ICONS.shield}</svg>`;
const tabIcons={invitations:'ticket',grants:'lock',profiles:'file',claims:'users',feedback:'chat',audit:'history'};
const tabDescriptions={invitations:'邀请新的伙伴加入社区，每个邀请码仅限一人使用。',grants:'按成员和资料范围分配权限，清晰掌握谁可以访问什么。',profiles:'核对成员提交的档案更新，再同步到知识库。',claims:'审核合作对接与联系方式交换，尊重双方的选择。',feedback:'查看合作结束后的自愿反馈，沉淀连接的价值。',audit:'按账号、资源和动作查询访问记录。'};
function applySecurityTheme(theme){
  document.documentElement.dataset.theme=theme==='dark'?'dark':'light';
  document.documentElement.style.colorScheme=document.documentElement.dataset.theme;
  $('#theme-toggle').innerHTML=secIcon(theme==='dark'?'sun':'moon');
}
applySecurityTheme(document.documentElement.dataset.theme);
$('#theme-toggle').addEventListener('click',()=>{const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';applySecurityTheme(theme);try{localStorage.setItem('tea-theme',theme)}catch{}});
const themeListener=e=>{if(e.key==='tea-theme'||e.key===null)applySecurityTheme(e.newValue)};
window.addEventListener('storage',themeListener);
for(const el of document.querySelectorAll('[data-icon]'))el.innerHTML=secIcon(el.dataset.icon);
function emptyState(title,description){const e=document.createElement('div');e.className='sec-empty';e.innerHTML=secIcon(tabIcons[active])+`<b>${esc(title)}</b><p>${esc(description)}</p>`;$('#panel').append(e);}

async function api(path, method='GET', body) {
  const epoch=loadEpoch;
  const r = await fetch('/api/'+path,{method,credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  const d = await r.json(); if(epoch!==loadEpoch)throw stale(); if(!r.ok) throw Error(typeof d.detail==='string'?d.detail:Array.isArray(d.detail)?d.detail.map(e=>e.msg).join('；'):'操作失败'); return d;
}
function button(text, fn) { const b=document.createElement('button'); b.type='button'; b.className='btn btn-ghost btn-sm'; b.textContent=text; b.addEventListener('click',async()=>{b.disabled=true;try{await run(fn)}finally{b.disabled=false}}); return b; }
async function run(fn) { try { $('#status').textContent=''; await fn(); } catch(e) { if(!e.stale)$('#status').textContent=e.message; } }
function article(text) { const e=document.createElement('article'); const p=document.createElement('pre');p.textContent=text;e.append(p);$('#panel').append(e);return e; }
async function load(tab=active) {
  ++loadEpoch;
  active=tab;
  onNavigate(tab);
  $('#section-title').textContent=tabs[tab];
  $('#section-description').textContent=tabDescriptions[tab];
  $('#section-index').textContent=String(Object.keys(tabs).indexOf(tab)+1).padStart(2,'0')+' / 06';
  for(const b of document.querySelectorAll('#tabs button')) { b.classList.toggle('on',b.dataset.tab===tab); b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false'); }
  $('#panel').replaceChildren();$('#status').textContent='加载中…';
  if(tab==='invitations') {
    $('#panel').innerHTML=`<div class="invite-layout"><section class="invite-form"><div class="sec-card-eyebrow">INVITE A NEW MEMBER</div><h2>让新的连接，从这里开始</h2><p>生成专属邀请码，分享给你希望邀请的伙伴。</p><div class="invite-controls"><label for="hours">邀请码有效期<span class="input-unit"><input id="hours" type="number" min="1" max="8760" value="24">小时</span></label><span id="invite-action"></span></div><div class="invite-presets"><button data-hours="24">一天</button><button data-hours="168">一周</button><button data-hours="720">一个月</button></div><pre id="new-code" role="status" style="user-select:text"></pre><span id="copy-invite-action"></span><p>邀请码仅显示一次，请在生成后妥善保存。</p></section><section class="invite-guide"><h2>简单三步，加入社区</h2><ol><li><div>设置期限并生成邀请码<small>有效期内可使用，过期自动失效。</small></div></li><li><div>将邀请码分享给受邀伙伴<small>成员注册时需填写真实姓名。</small></div></li><li><div>注册成功后，按需开放资料<small>邀请码使用一次后即失效。</small></div></li></ol></section></div><div class="sec-record-heading"><h3>邀请记录</h3><span id="invite-count">正在加载</span></div>`;
    const generate=button('生成邀请码',async()=>{const d=await api('security/invitations','POST',{hours:Number($('#hours').value)});await load();if(active!=='invitations'||!$('#new-code'))return;$('#new-code').textContent='邀请码：'+d.code+'\n到期：'+d.expires_at;
      $('#copy-invite-action').append(button('复制邀请码',async()=>{
        try {await navigator.clipboard.writeText(d.code);$('#status').textContent='邀请码已复制';}
        catch {
          const input=document.createElement('textarea');input.value=d.code;input.style.position='fixed';input.style.opacity='0';document.body.append(input);input.select();
          let copied=false;try{copied=document.execCommand('copy')}catch{}finally{input.remove()}
          $('#status').textContent=copied?'邀请码已复制':'浏览器未允许复制，请选中上方邀请码手动复制。';
        }
      }));});generate.className='btn btn-primary';$('#invite-action').append(generate);
    for(const preset of document.querySelectorAll('[data-hours]'))preset.addEventListener('click',()=>{$('#hours').value=preset.dataset.hours});
    const invitations=(await api('security/invitations')).items;
    $('#invite-count').textContent=String(invitations.length).padStart(2,'0')+' 条记录';
    for(const i of invitations) {
      const expired=!i.used_at&&!i.revoked_at&&new Date(i.expires_at.replace(' ','T')).getTime()<Date.now();
      const status=i.used_at?'已使用':i.revoked_at?'已撤销':expired?'已过期':'待使用';
      const e=document.createElement('article');e.className='invitation-record';
      e.innerHTML=secIcon('ticket')+`<div class="record-info"><b>邀请码 · ${esc(i.id.slice(-8))}</b><small>到期时间 ${esc(i.expires_at)}</small></div><span class="badge ${status==='待使用'?'b-person':'b-gray'}">${status}</span>`;$('#panel').append(e);
      if(!i.used_at&&!i.revoked_at)e.append(button('撤销',async()=>{await api('security/invitations/'+i.id,'DELETE');await load();}));
    }
    if(!invitations.length)emptyState('还没有邀请记录','生成第一个邀请码，邀请你的社区伙伴。');
  } else if(tab==='grants') {
    const users=await api('admin/users?size=100');
    for(let page=2;page<=users.pages;page++)users.items.push(...(await api('admin/users?size=100&page='+page)).items); const resources=(await api('security/resources')).items;
    const list=Array.isArray(users)?users:(users.items||users.users||[]);
    const paths=[...new Set(resources.flatMap(p=>{const parts=p.split('/');return parts.slice(0,-1).map((_,i)=>parts.slice(0,i+1).join('/')).concat(p)}))].sort();
    const names={view:'查看',ai:'AI 问答',export:'下载导出'};
    const members=list.filter(u=>!['admin','superadmin'].includes(u.role));
    $('#panel').innerHTML=`<section id="grant-form"><h2>为成员开放资料</h2><p>先选择成员和范围，再核对实际授权内容。管理员已拥有全部权限，无需重复授权。</p><fieldset><legend>1 · 选择成员</legend><div class="users">${members.map(u=>`<label><input type="checkbox" name="uid" value="${esc(u.id)}">${esc(u.username)} ${esc(u.member?.name||'')}</label>`).join('')||'暂无可授权成员'}</div></fieldset><label>2 · 授权范围 <select id="scope"><option value="path">指定目录或文件</option><option value="all">整个知识库</option><option value="feature">名片导出功能</option></select></label><p id="scope-help"></p><fieldset id="path-picker"><legend>勾选目录或文件（可多选）</legend><input id="path-filter" type="search" placeholder="搜索目录或文件" aria-label="搜索资料"><div class="users">${paths.map(p=>`<label><input name="resource-choice" type="checkbox" value="${esc(p)}">${resources.includes(p)?'文件':'目录'} · ${esc(p)}</label>`).join('')}</div></fieldset><fieldset id="permission-picker"><legend>3 · 允许的操作</legend>${Object.entries(names).map(([v,t])=>`<label><input name="action" type="checkbox" value="${v}" ${v==='view'?'checked disabled':''}>${t}</label>`).join('')}</fieldset><label>到期时间（留空永久，服务器时间）<input id="expires" type="datetime-local"></label><div class="grant-preview"><h2>4 · 核对本次授权</h2><pre id="grant-summary" aria-live="polite"></pre></div><div id="grant-action"></div><p id="grant-feedback" role="status" aria-live="polite"></p><p>权限是叠加的，本次操作不会撤销已有授权。撤权无法回收已下载的副本。</p></section><section><h2>独立授权资料</h2><p>开启后，此文件不再继承全库或父目录权限，只接受针对该文件的直接授权。已有的直接授权仍有效；开启独立授权本身不会授权给任何成员。</p><label>选择文件 <select id="isolated-path"><option value="">请选择文件</option>${resources.map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select></label><p id="isolation-state"></p><div id="isolation-action"></div><p id="isolation-feedback" role="status" aria-live="polite"></p><h2>当前独立授权规则</h2><div id="isolation-list"></div></section><div class="sec-record-heading"><h3>已有授权</h3><span>同一成员权限取全部有效记录的并集；全库/目录不覆盖独立资料。可一键撤销该成员全部授权。</span></div><div id="grant-records"></div>`;
    const selected=name=>[...document.querySelectorAll(`[name=${name}]:checked`)].map(e=>e.value);
    const payload=()=>{const scope=$('#scope').value;return {user_ids:selected('uid'),scope,resource:scope==='feature'?'feature:card':'',resources:scope==='path'?selected('resource-choice'):[],actions:scope==='feature'?['export']:selected('action'),expires_at:$('#expires').value.replace('T',' ')+($('#expires').value?':00':'')}};
    const describe=d=>`成员：${d.user_ids.map(id=>members.find(u=>u.id===id)?.username||id).join('、')||'尚未选择'}\n范围：${d.scope==='all'?'整个知识库（包含以后新增资料，不包含独立授权资料）':d.scope==='feature'?'仅名片导出功能':d.resources.join('、')||'尚未选择资料'}\n操作：${d.actions.map(a=>names[a]).join('、')}\n到期：${d.expires_at||'永久'}`;
    function update(){const d=payload();$('#path-picker').hidden=d.scope!=='path';$('#permission-picker').hidden=d.scope==='feature';$('#scope-help').textContent=d.scope==='all'?'将开放整个知识库，包括未来新增资料；独立授权资料除外。':d.scope==='path'?'仅开放勾选的文件；勾选目录会包含其现有及未来新增文件，独立授权资料除外。':'仅开放名片导出，不包含知识库资料访问。';$('#grant-summary').textContent=describe(d);}
    $('#grant-form').addEventListener('change',update);update();
    $('#path-filter').addEventListener('input',e=>{for(const input of document.querySelectorAll('[name=resource-choice]'))input.parentElement.hidden=!input.value.toLowerCase().includes(e.target.value.toLowerCase());});
    function actionButton(label,host,feedback,fn){const b=document.createElement('button');b.type='button';b.className='btn btn-ghost btn-sm';b.textContent=label;b.onclick=async()=>{b.disabled=true;feedback.textContent='正在处理…';try{await fn();}catch(e){feedback.textContent=e.message;}finally{b.disabled=false;}};host.append(b);return b;}
    const grantFeedback=$('#grant-feedback');
    actionButton('确认并授予权限',$('#grant-action'),grantFeedback,async()=>{const d=payload();if(!d.user_ids.length)throw Error('请先选择至少一位成员。');if(d.scope==='path'&&!d.resources.length)throw Error('请勾选需要授权的目录或文件。');if(!window.confirm('请确认以下授权：\n\n'+describe(d))) {grantFeedback.textContent='已取消，未修改权限。';return;}await api('security/grants','POST',d);grantFeedback.textContent='授权已保存，成员现在可以按上述范围使用资料。';await renderGrants();});
    async function renderGrants(){const host=$('#grant-records');const grants=(await api('security/grants')).items;host.replaceChildren();if(!grants.length)host.textContent='暂无授权记录';for(const uid of [...new Set(grants.map(g=>g.user_id))])actionButton('撤销 '+(list.find(u=>u.id===uid)?.username||uid)+' 的全部资料/名片授权',host,grantFeedback,async()=>{if(!confirm('将撤销该成员所有资料及名片授权，确定继续？'))return;await api('security/member-grants/'+encodeURIComponent(uid),'DELETE');await renderGrants();grantFeedback.textContent='该成员所有资料与名片授权已撤销';});for(const g of grants){const e=document.createElement('article');const p=document.createElement('pre');p.textContent=`${list.find(u=>u.id===g.user_id)?.username||g.user_id} · ${g.scope==='all'?'整个知识库（独立授权资料除外）':g.scope==='feature'?'名片导出':g.resource}\n${JSON.parse(g.actions).map(a=>names[a]||(a==='edit'?'编辑（已停用，仅管理员可操作）':a)).join('、')} · 到期 ${g.expires_at||'永久'}`;e.append(p);host.append(e);actionButton('撤销授权',e,grantFeedback,async()=>{if(!window.confirm('确定撤销这条授权？其他有效授权仍会保留。'))return;await api('security/grants/'+g.id,'DELETE');grantFeedback.textContent='已撤销授权。';await renderGrants();});}}
    let rules=[];
    const isoFeedback=$('#isolation-feedback');
    function isoState(){const path=$('#isolated-path').value;const own=rules.some(r=>r.path===path);const parent=rules.some(r=>path.startsWith(r.path.replace(/\/$/,'')+'/'));$('#isolation-state').textContent=!path?'选择文件后可查看状态。':own?'当前状态：已开启独立授权。':parent?'当前状态：受上级目录独立授权规则保护；恢复本文件继承不会解除上级规则。':'当前状态：继承全库或父目录授权。';}
    async function renderRules(){rules=(await api('security/resource-rules')).items;const host=$('#isolation-list');host.replaceChildren();if(!rules.length)host.textContent='暂无独立授权资料';for(const r of rules){const row=document.createElement('article');const p=document.createElement('pre');p.textContent=r.path;row.append(p);host.append(row);actionButton('恢复此规则的继承',row,isoFeedback,()=>saveRule(r.path,false));}isoState();}
    async function saveRule(path,isolated){if(!path)throw Error('请先选择一个文件。');if(!isolated&&!window.confirm('恢复继承后，全库或父目录授权可能重新允许访问。确定继续？')){isoFeedback.textContent='已取消，规则未改变。';return;}await api('security/resource-rules','POST',{path,isolated});await renderRules();isoFeedback.textContent=isolated?'已开启独立授权：'+path+'。请在上方选择此文件，为需要访问的成员授权。':'已移除此规则：'+path+'。如仍有上级独立规则，仍受其保护。';}
    $('#isolated-path').addEventListener('change',isoState);
    actionButton('开启独立授权',$('#isolation-action'),isoFeedback,()=>saveRule($('#isolated-path').value,true));
    actionButton('恢复继承',$('#isolation-action'),isoFeedback,()=>saveRule($('#isolated-path').value,false));
    await renderRules();await renderGrants();
  } else if(tab==='profiles') {
    for(const p of (await api('security/profile-reviews')).items){const e=article(`${p.name} · ${p.created_at}\n${JSON.stringify(JSON.parse(p.payload),null,2)}`);for(const approve of [true,false])e.append(button(approve?'通过并更新档案':'拒绝',async()=>{const r=await api('security/profile-reviews/'+p.id,'POST',{approve});await load();if(r.vault && !r.vault.synced)$('#status').textContent='审核已完成，但知识库同步未成功，请检查后重试同步。';}));}
    for(const job of (await api('security/profile-sync')).items){const e=article(`${job.name||job.member_id} · 知识库同步待重试`);e.append(button('重试同步',async()=>{const r=await api('security/profile-sync/'+encodeURIComponent(job.member_id),'POST',{});await load();if(!r.synced)$('#status').textContent='同步仍未成功，请检查文件权限后重试';}));}
  } else if(tab==='claims') {
    const heading=document.createElement('div');$('#panel').append(heading);
    heading.append(button('待处理',()=>showClaims(false)),button('处理记录',()=>showClaims(true)));
    const listHost=document.createElement('div');$('#panel').append(listHost);
    async function showClaims(history){const rows=(await api('security/claims'+(history?'?history=true':''))).items;listHost.replaceChildren();
      if(!rows.length)listHost.textContent=history?'暂无处理记录':'暂无待处理申请';
      for(const c of rows){const e=document.createElement('article');const text=document.createElement('pre');
        const label={none:'未申请',pending:'待确认/待审核',approved:'已批准',rejected:'已拒绝',withdrawn:'已撤回'};
        text.textContent=`${c.title}\n申请人：${c.applicant_name} · 作者：${c.owner_name}\n${c.message||''}\n对接：${c.status} · 联系方式：${label[c.contact_status]||c.contact_status} · 作者${c.owner_consent?'已同意':'未同意'} / 申请人${c.applicant_consent?'已同意':'未同意'}`;e.append(text);listHost.append(e);
        if(!history){for(const approve of [true,false]){const btn=button(approve?'批准':'拒绝',async()=>{await api(`needs/${encodeURIComponent(c.need_id)}/claims/${encodeURIComponent(c.id)}/${!c.admin_approved?'review':'contact-review'}`,'POST',{approve});await showClaims(false);});if(approve&&c.admin_approved&&!(c.owner_consent&&c.applicant_consent)){btn.disabled=true;btn.title='等待双方分别确认同意';}e.append(btn);}}
      }
    }
    await showClaims(false);
  } else if(tab==='feedback') {
    for(const f of (await api('security/feedback')).items)article(`${f.title} · ${f.completed_at}\n${f.outcome_type||''}\n${f.outcome_note||'未提交反馈'}`);
  } else {
    $('#panel').innerHTML='<section><label>账号ID <input id="audit-user"></label><label>资源 <input id="audit-resource"></label><label>动作 <input id="audit-action"></label><span id="audit-go"></span></section><div id="events"></div>';
    let before=0;
    const fetchEvents=async(reset=false)=>{if(reset){before=0;$('#events').replaceChildren();}const q=new URLSearchParams({user_id:$('#audit-user').value,resource:$('#audit-resource').value,action:$('#audit-action').value,before:String(before)});const d=await api('security/audit?'+q);for(const e of d.items){const p=document.createElement('pre');p.textContent=`${e.id} ${e.created_at} ${e.user_id||'匿名'} ${e.action} ${e.resource} ${e.result} ${e.reason} ${e.ip}`;$('#events').append(p);before=e.id;} };
    $('#audit-go').append(button('查询',()=>fetchEvents(true)),button('加载更早',()=>fetchEvents()));await fetchEvents();
  }
  if(['profiles','claims','feedback'].includes(tab)&&!$('#panel').children.length)emptyState(tab==='feedback'?'暂无合作反馈':'目前没有待处理事项',tab==='feedback'?'成员提交合作反馈后，会展示在这里。':'新的申请会出现在这里，等待你审核。');
  $('#status').textContent='';
}
for(const [key,label] of Object.entries(tabs)){ const b=button(label,()=>load(key)); b.dataset.tab=key; b.className='nav-item';b.innerHTML=secIcon(tabIcons[key])+`<span>${label}</span>`; $('#tabs').append(b); }
return {open:tab=>run(()=>load(Object.hasOwn(tabs,tab)?tab:'invitations')), destroy:()=>{++loadEpoch;window.removeEventListener('storage',themeListener)}};
};
