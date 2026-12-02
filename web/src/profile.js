/* ================= 我的档案 ================= */

function toggleProfileChip(el) {
  el.classList.toggle('on');
}

function _merged(options, current) {
  const out = [...options];
  (current || []).forEach(v => { if (v && !out.includes(v)) out.push(v); });
  return out;
}

function viewProfile() {
  const u = state.auth.user || {};
  const m = state.auth.member || {};
  const mine = state.needs.filter(n => n.author?.id === myMemberId());
  const provOpts = _merged(PROVIDES, m.provides);
  const needOpts = _merged(NEEDS, m.needs);
  const roleOpts = _merged(IDENTITIES, m.role ? [m.role] : []);
  const editedLabels = (Array.isArray(m.user_edited) ? m.user_edited : []).map(k => ({
    name: '姓名', alias: '别名', role: '身份', industry: '行业', company: '公司',
    bio: '一句话介绍', tags: '标签', provides: '能提供', needs: '正在找', events: '活动记录',
  }[k] || k));

  const chips = (opts, current, boxId) => opts.map(x =>
    `<button type="button" class="chip ${(current || []).includes(x) ? 'on' : ''}" data-v="${esc(x)}"
       onclick="toggleProfileChip(this)">${esc(x)}</button>`).join('');

  const previewLines = [
    ['行业', m.industry], ['公司', m.company],
  ].filter(([, v]) => v);

  return `<div class="page-head-row">
    <div><h1 class="h1">我的档案</h1>
      <p class="page-sub">别人在成员列表里看到的就是这一页。填得越具体，撮合越准。</p></div>
    <button class="btn btn-primary" style="margin-left:auto" onclick="openCard()">${icon('user')}生成数字名片</button>
  </div>

  <p class="page-sub"><a href="${BASE}/legal/confirm">服务条款、隐私条款、声明条款与我的确认记录</a></p>
  <div class="profile-grid">
    <section class="card">
      <div class="card-hd"><h3>基本资料</h3>
        <div class="right"><span class="fs-11 faint">保存后写回知识库并自动重建</span></div></div>
      <div class="card-bd" style="display:flex;flex-direction:column;gap:14px">
        ${editedLabels.length ? `<div class="profile-edited">
          <span>你手工改过：${editedLabels.map(esc).join('、')}。这些字段以你填的为准，AI 入库不会覆盖，并且已经写回知识库。</span>
          ${isAdmin() ? '<button type="button" class="btn btn-ghost btn-sm" onclick="restoreProfile()">用 AI 整理版覆盖</button>' : ''}
        </div>` : ''}
        <div class="auth-row">
          <div class="field"><label>姓名</label>
            <input class="inp" id="pf-name" maxlength="20" value="${esc(m.name || '')}" placeholder="真名"></div>
          <div class="field"><label>别名 / 昵称 <span class="opt">选填</span></label>
            <input class="inp" id="pf-alias" maxlength="40" value="${esc(m.alias || '')}" placeholder="别人怎么称呼你"></div>
        </div>

        <div class="auth-row">
          <div class="field"><label>身份</label>
            <select class="inp" id="pf-role">
              <option value="">— 未填 —</option>
              ${roleOpts.map(x => `<option value="${esc(x)}" ${m.role === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>行业 <span class="opt">选填</span></label>
            <input class="inp" id="pf-industry" maxlength="60" value="${esc(m.industry || '')}" placeholder="例如：短视频 / 企业服务"></div>
        </div>

        <div class="field"><label>公司 / 团队 <span class="opt">选填</span></label>
          <input class="inp" id="pf-company" maxlength="60" value="${esc(m.company || '')}" placeholder="公司名，或「一人公司」"></div>

        <div class="field"><label>一句话介绍</label>
          <textarea class="inp" id="pf-bio" rows="3" maxlength="600"
            placeholder="你在做什么、做到了哪一步、现在最想推进什么。撮合时会读这段话。">${esc(m.bio || '')}</textarea>
          <div class="field-hint">建议写具体：做的产品、手上的资源、卡在哪。</div>
        </div>

        <div class="field"><label>能提供什么</label>
          <div class="tag-picker" id="pf-provides">${chips(provOpts, m.provides)}</div>
          <div class="field-hint">别人发需求时，系统会按这些标签找出最可能帮上忙的人。</div>
        </div>

        <div class="field"><label>正在找什么</label>
          <div class="tag-picker" id="pf-needs">${chips(needOpts, m.needs)}</div>
        </div>

        <div class="field"><label>标签 <span class="opt">选填，逗号分隔</span></label>
          <input class="inp" id="pf-tags" value="${esc((m.tags || []).join(', '))}" placeholder="短剧, 分镜, 出海">
        </div>

        <div class="auth-row">
          <div class="field"><label>联系方式 <span class="opt">选填</span></label>
            <input class="inp" id="pf-contact" maxlength="60" value="${esc(m.contact || '')}" placeholder="微信 / 手机">
            <div class="field-hint">只在你的档案详情里出现，不进成员列表。</div>
          </div>
          <div class="field"><label>可见性</label>
            <select class="inp" id="pf-visibility">
              <option value="public" ${m.visibility !== 'private' ? 'selected' : ''}>公开 —— 出现在成员列表</option>
              <option value="private" ${m.visibility === 'private' ? 'selected' : ''}>私密 —— 只有管理员可见</option>
            </select>
          </div>
        </div>

        <div class="profile-actions">
          <button class="btn btn-primary" onclick="saveProfile(this)">${icon('check')}保存档案</button>
          <button class="btn btn-ghost" onclick="renderPage()">放弃修改</button>
          <span class="save-state" id="pf-state"></span>
        </div>
      </div>
    </section>

    <aside style="display:flex;flex-direction:column;gap:16px">
      <section class="card profile-card-preview">
        <div class="pv-head">
          ${av(m.name ? m : { name: u.username, color: '#2E6B56' }, 44)}
          <div style="min-width:0">
            <div class="pv-name">${esc(m.name || u.username || '')}</div>
            <div class="pv-role">${esc(m.role || '身份未填')}${m.alias ? ` · ${esc(m.alias)}` : ''}</div>
          </div>
        </div>
        ${(m.bio || previewLines.length || (m.provides || []).length || (m.needs || []).length)
          ? `<div class="pv-body">
              ${m.bio ? `<div style="font-size:12.5px;line-height:1.9;color:var(--ink-2);margin-bottom:12px">${esc(m.bio)}</div>` : ''}
              ${previewLines.map(([k, v]) => `<div class="pv-line"><b>${k}</b><span>${esc(v)}</span></div>`).join('')}
              ${(m.provides || []).length ? `<div class="pv-line" style="align-items:flex-start"><b>能提供</b>
                <span class="tags" style="gap:5px">${m.provides.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</span></div>` : ''}
              ${(m.needs || []).length ? `<div class="pv-line" style="align-items:flex-start"><b>在找</b>
                <span class="tags" style="gap:5px">${m.needs.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</span></div>` : ''}
            </div>`
          : `<div class="pv-empty">填写档案后可以在这里预览。<br>管理员审核通过后，公开资料会展示在成员列表里。</div>`}
      </section>

      <section class="card">
        <div class="card-hd"><h3>账号</h3></div>
        <div class="card-bd" style="display:flex;flex-direction:column;gap:9px">
          <div class="pv-line"><b>账号</b><span style="font-family:var(--mono);font-size:11.5px">${esc(u.username || '')}</span></div>
          <div class="pv-line"><b>角色</b><span>${isAdmin() ? '<span class="role-pill">管理员</span>' : '普通成员'}</span></div>
          <div class="pv-line"><b>注册</b><span>${fmtDate(u.created_at)}</span></div>
          <div class="pv-line"><b>上次登录</b><span>${u.last_login_at ? esc(u.last_login_at.slice(0, 16)) : '—'}</span></div>
          <div class="pv-line"><b>需求</b><span>发过 ${mine.length} 条</span></div>
        </div>
        <div class="card-bd" style="border-top:1px solid var(--line);display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-ghost btn-sm" onclick="openChangePassword()">修改密码</button>
          <button class="btn btn-ghost btn-sm" onclick="openCard()">${icon('user')}数字名片</button>
          <button class="btn btn-ghost btn-sm" onclick="go('needs')">${icon('spark')}我的需求</button>
          ${isAdmin() ? `<button class="btn btn-ghost btn-sm" onclick="location.href='${BASE}/admin'">${icon('shield')}管理台</button>` : ''}
        </div>
      </section>
    </aside>
  </div>`;
}

function openChangePassword(){
  const dialog=document.createElement('dialog');dialog.style.cssText='max-width:420px;width:90%;padding:24px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink)';
  dialog.innerHTML='<form><h2>修改密码</h2><p>修改后所有设备需重新登录。</p><label>当前密码<input name="current" type="password" autocomplete="current-password" required maxlength="64"></label><label>新密码<input name="next" type="password" autocomplete="new-password" required minlength="8" maxlength="64"></label><label>再次输入新密码<input name="confirm" type="password" autocomplete="new-password" required minlength="8" maxlength="64"></label><p role="status"></p><button type="submit" class="btn btn-primary">确认修改</button> <button type="button" class="btn btn-ghost">取消</button></form>';
  dialog.querySelectorAll('label').forEach(e=>e.style.cssText='display:grid;gap:6px;margin:14px 0');
  dialog.querySelector('[type=button]').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
  dialog.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=e.target,msg=f.querySelector('[role=status]'),btn=f.querySelector('[type=submit]');
    if(f.elements.next.value!==f.elements.confirm.value){msg.textContent='两次新密码不一致';return;}
    btn.disabled=true;try{await api('/auth/change-password',{method:'POST',body:{current_password:f.elements.current.value,new_password:f.elements.next.value}});dialog.close();location.href=BASE+'/';}catch(err){msg.textContent=err.message;btn.disabled=false;}
  };document.body.append(dialog);dialog.showModal();
}

async function saveProfile(btn) {
  const st = $('#pf-state');
  const name = $('#pf-name').value.trim();
  if (!name) {
    if (st) { st.textContent = '姓名不能为空'; st.className = 'save-state bad'; }
    toast('姓名不能为空', 'bad');
    return;
  }

  const body = {
    name,
    alias: $('#pf-alias').value.trim(),
    role: $('#pf-role').value,
    industry: $('#pf-industry').value.trim(),
    company: $('#pf-company').value.trim(),
    bio: $('#pf-bio').value.trim(),
    contact: $('#pf-contact').value.trim(),
    visibility: $('#pf-visibility').value,
    tags: $('#pf-tags').value.split(/[,，、]/).map(s => s.trim()).filter(Boolean),
    provides: [...document.querySelectorAll('#pf-provides .chip.on')].map(c => c.dataset.v),
    needs: [...document.querySelectorAll('#pf-needs .chip.on')].map(c => c.dataset.v),
  };

  if (btn) { btn.disabled = true; }
  if (st) { st.textContent = '保存中…'; st.className = 'save-state'; }
  try {
    const d = await api('/auth/profile', { method: 'PATCH', body });
    state.auth.member = d.member;
    state.auth.canExportCard = !!d.can_export_card;
    state.auth.canAccessKb = !!d.can_access_kb;
    state.auth.user = d.user;
    state.auth.needCount = d.need_count || 0;
    const i = state.members.findIndex(x => x.id === d.member.id);
    if (i >= 0) state.members[i] = d.member;
    else state.members.push(d.member);
    renderPage();
    // renderPage 会把表单整块重绘，重绘后再把提示写回去
    const st2 = $('#pf-state');
    const vault = d.vault || {};
    if (st2) {
      st2.textContent = d.review ? '待管理员审核' : vault.synced ? '已保存，已写回知识库，正在重建' : '已保存';
      st2.className = 'save-state ok';
    }
    toast(d.review ? '已提交修改，等待管理员审核' : vault.synced ? '档案已保存，已写回知识库并开始重建' : '档案已保存');
  } catch (e) {
    if (st) { st.textContent = '保存失败：' + e.message; st.className = 'save-state bad'; }
    toast('保存失败：' + e.message, 'bad');
    if (btn) btn.disabled = false;
  }
}

async function restoreProfile() {
  const m = state.auth.member || {};
  if (!m.id) return;
  if (!confirm('会用知识库（AI 从转写整理的版本）覆盖你手工填写的字段，你的修改会丢失。确定？')) return;
  try {
    const d = await api('/members/' + encodeURIComponent(m.id) + '/restore', { method: 'POST' });
    state.auth.member = d;
    const i = state.members.findIndex(x => x.id === d.id);
    if (i >= 0) state.members[i] = d;
    else state.members.push(d);
    renderPage();
    toast('已用知识库里的 AI 整理版覆盖档案');
  } catch (e) {
    toast('恢复失败：' + e.message, 'bad');
  }
}

