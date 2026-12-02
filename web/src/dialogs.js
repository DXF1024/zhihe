/* ================= 弹层 ================= */
function closeOverlay() { $('#overlays').innerHTML = ''; }

function openNeedForm(need) {
  const me = meInList();
  if (!need && !myMemberId()) {
    toast('账号还没绑定档案，先去「我的档案」填一下', 'bad');
    go('profile');
    return;
  }

  const editing = !!need;
  const curType = need?.type || 'seek';
  const author = need?.author || me;
  const types = [['seek', '求资源'], ['offer', '给资源'], ['partner', '找搭子'], ['idea', '项目想法']];
  const statusValue = need?.status || 'open';
  const statusOptions = [['open', '进行中'], ['closed', '已关闭']];
  if (['matched','done'].includes(statusValue)) statusOptions.push([statusValue, statusValue === 'done' ? '已完成（当前状态）' : '已匹配（当前状态）']);
  if (editing && !statusOptions.some(([k]) => k === statusValue)) {
    statusOptions.unshift([statusValue, needStatusMeta(statusValue)[0]]);
  }

  $('#overlays').innerHTML = `<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal" role="dialog" aria-label="${editing ? '编辑需求' : '发布需求'}">
      <div class="sheet-hd"><div><h2>${editing ? '编辑需求' : '发一条需求'}</h2><p class="drawer-sub">${editing ? '改完保存，对接申请和撮合记录都会保留。' : '写清你要什么，系统会算出最可能帮上忙的人。'}</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon('x')}</button></div>
      <div class="sheet-bd">
        <div class="field"><label>类型</label>
          <div class="chips" id="needType">
            ${types.map(([k, l]) =>
              `<button class="chip ${k === curType ? 'on' : ''}" data-v="${k}" onclick="pickType(this)">${l}</button>`).join('')}
          </div>
        </div>
        <div class="field"><label>一句话说清</label>
          <input class="inp" id="needTitle" value="${esc(need?.title || '')}" placeholder="例如：想找做过 AI 短剧分镜的人聊聊" maxlength="60">
        </div>
        <div class="field"><label>详细描述 <span class="opt">可选</span></label>
          <textarea class="inp" id="needBody" rows="4" placeholder="背景、你已经试过什么、希望对方提供什么…">${esc(need?.body || '')}</textarea>
        </div>
        <div class="field"><label>标签 <span class="opt">逗号分隔，用于撮合</span></label>
          <input class="inp" id="needTags" value="${esc((need?.tags || []).join(', '))}" placeholder="短剧, 分镜, 内容生产">
        </div>
        ${editing ? `<div class="field"><label>状态</label>
          <select class="inp" id="needStatus">
            ${statusOptions.map(([k, l]) => `<option value="${k}" ${k === statusValue ? 'selected' : ''}>${l}${k === 'matched' ? '（由对接采纳产生）' : ''}</option>`).join('')}
          </select>
        </div>` : ''}
        <div class="field"><label>发起人</label>
          <div class="row" style="gap:9px;padding:9px 12px;border:1px solid var(--line);border-radius:9px;background:var(--surface-2)">
            ${av(author || {}, 24)}
            <span class="fs-12">${esc(author?.name || '')}</span>
            <span class="fs-11 faint" style="margin-left:auto">${editing ? '发布人不会改变' : '以当前登录身份发布'}</span>
          </div>
        </div>
      </div>
      <div class="sheet-ft"><button class="btn btn-ghost" onclick="closeOverlay()">取消</button>
        <button class="btn btn-primary" onclick="submitNeed(${editing ? `'${need.id}'` : ''})">${icon('check')}${editing ? '保存' : '发布'}</button></div>
    </div>
  </div>`;
  setTimeout(() => $('#needTitle')?.focus(), 80);
}

function pickType(el) {
  $$('#needType .chip').forEach(c => c.classList.toggle('on', c === el));
}

async function syncNeeds() {
  state.needs = await api('/needs');
  state.auth.needCount = state.needs.filter(n => n.author?.id === myMemberId()).length;
  render();
}

async function submitNeed(needId) {
  const type = $('#needType .chip.on')?.dataset.v || 'seek';
  const title = $('#needTitle').value.trim();
  if (!title) { toast('先写一句话说清楚', 'bad'); return; }
  const tags = $('#needTags').value.split(/[,，、]/).map(s => s.trim()).filter(Boolean);
  const payload = { type, title, body: $('#needBody').value.trim(), tags };
  const status = $('#needStatus')?.value;
  if (status) payload.status = status;

  try {
    if (needId) await api('/needs/' + encodeURIComponent(needId), { method: 'PATCH', body: payload });
    else await api('/needs', { method: 'POST', body: payload });
    closeOverlay();
    await syncNeeds();
    toast(needId ? '已保存' : '已发布');
    if (needId) {
      const fresh = await api('/needs/' + encodeURIComponent(needId));
      renderNeedModal(fresh);
    }
  } catch (e) {
    toast((needId ? '保存失败：' : '发布失败：') + e.message, 'bad');
  }
}

async function refreshNeed(id) {
  await syncNeeds();
  return api('/needs/' + encodeURIComponent(id));
}

async function openNeed(id) {
  const cached = state.needs.find(x => x.id === id);
  if (cached) renderNeedModal(cached);
  try {
    const fresh = await api('/needs/' + encodeURIComponent(id));
    renderNeedModal(fresh);
  } catch (e) {
    if (!cached) toast('加载失败：' + e.message, 'bad');
  }
}

function renderNeedModal(n) {
  const [label, cls] = needMeta(n.type);
  const [sLabel, sCls] = needStatusMeta(n.status);
  const isAuthor = n.author?.id === myMemberId();
  const manager = isAdmin() || isAuthor;
  const claims = Array.isArray(n.claims) ? n.claims : [];

  const claimItem = c => {
    const m = c.member || {};
    const selected = n.selected_claim_id === c.id;
    const st = selected ? ['已选定', 'b-person']
      : { review: ['待管理员初审', 'b-event'], pending: ['待处理', 'b-event'], accepted: ['已采纳', 'b-person'], declined: ['已婉拒', 'b-gray'] }[c.status]
      || ['待处理', 'b-gray'];
    return `<div class="claim-item ${c.status}">
      <div class="claim-hd">${av(m, 28)}
        <div class="claim-who"><b>${esc(m.name || '未知成员')}</b><span>${esc(m.role || '')}</span></div>
        <span class="badge ${st[1]}">${st[0]}</span></div>
      ${c.message ? `<p class="claim-msg">${esc(c.message)}</p>` : ''}
      ${c.status === 'accepted' && m.contact ? `<div class="claim-contact">
        <span>联系方式</span><b class="mono">${esc(m.contact)}</b>
        <button class="link-btn" onclick='copyContact(${jsq(m.contact)})'>复制</button>
        <button class="link-btn" onclick="reportUnreachable(${jsq(n.id)},${jsq(m.id)},${jsq(m.name || '')})">打不通？</button>
      </div>` : ''}
      ${c.status === 'accepted' && isAuthor && ['open','matched'].includes(n.status) ? `<button class="btn btn-primary btn-sm" onclick="consentContact(${jsq(n.id)},${jsq(c.id)},true)">同意并申请交换联系方式</button><button class="btn btn-ghost btn-sm" onclick="consentContact(${jsq(n.id)},${jsq(c.id)},false)">撤回同意</button>` : ''}
      <div class="claim-ft"><span class="fs-11 faint">${fmtDate(c.created_at)}</span>
        ${c.status === 'pending' ? `<button class="btn btn-ghost btn-sm" onclick="decideClaim(${jsq(n.id)},${jsq(c.id)},'declined')">婉拒</button>
          <button class="btn btn-primary btn-sm" onclick="decideClaim(${jsq(n.id)},${jsq(c.id)},'accepted')">${icon('check')}采纳</button>` : ''}
        ${c.status === 'accepted' && !selected && n.status !== 'done' ? `<button class="btn btn-primary btn-sm" onclick="selectClaim(${jsq(n.id)},${jsq(c.id)},${jsq(m.name || '')})">${icon('check')}选定合作</button>` : ''}
        ${c.status === 'accepted' ? `<button class="btn btn-ghost btn-sm" onclick="decideClaim(${jsq(n.id)},${jsq(c.id)},'pending')">撤销采纳</button>` : ''}
        ${c.status === 'declined' ? `<button class="btn btn-ghost btn-sm" onclick="decideClaim(${jsq(n.id)},${jsq(c.id)},'pending')">恢复待定</button>` : ''}
      </div>
    </div>`;
  };

  const claimsHtml = manager ? `<div class="need-claims">
    <div class="need-claims-hd">${icon('user')}想对接的人<span>${claims.filter(c => c.status !== 'declined').length} 位</span></div>
    ${claims.length ? claims.map(claimItem).join('') : `<p class="claim-empty">还没有人申请对接。可以先把需求发到群里，或者等管理员撮合。</p>`}
  </div>` : '';

  // 管理员在撮合看板点的「已介绍」：作者能看到介绍明细，其他成员只看到数量
  const intros = Array.isArray(n.intros) ? n.intros : [];
  const introCount = n.intro_count || intros.length;
  const introItem = it => `<div class="claim-item accepted">
    <div class="claim-hd">${av({ name: it.member_name, color: it.member_color }, 28)}
      <div class="claim-who"><b>${esc(it.member_name || '未知成员')}</b><span>${esc(it.member_role || '')}</span></div>
      <span class="badge b-person">已介绍</span></div>
    ${it.note ? `<p class="claim-msg">${esc(it.note)}</p>` : ''}
    <div class="claim-ft"><span class="fs-11 faint">${fmtDate(it.created_at)}</span>
      <button class="btn btn-ghost btn-sm" onclick="openCard(${jsq(it.member_id)})">${icon('user')}查看名片</button></div>
  </div>`;
  const introHtml = introCount
    ? (manager
        ? `<div class="need-claims"><div class="need-claims-hd">${icon('check')}已为你介绍<span>${introCount} 位</span></div>${intros.map(introItem).join('')}</div>`
        : `<div class="claim-state ok">${icon('check')}管理员已经把这条需求介绍给了 ${introCount} 位成员，稍后会有人联系你。</div>`)
    : '';

  const selectedClaim = claims.find(c => c.id === n.selected_claim_id);
  const outcomeHtml = manager ? `<div class="need-outcome"><button class="btn btn-primary btn-sm" onclick="openOutcome(${jsq(n.id)})">${n.status === 'done' ? '补充合作反馈' : '标记已完成（反馈选填）'}</button><p>${esc(n.outcome_note || '')}</p></div>` : n.selected_claim_id && n.selected_claim_id === n.my_claim_id ? `<button class="btn btn-primary btn-sm" onclick="openOutcome(${jsq(n.id)},true)">提交合作反馈（选填）</button>` : '';

  const mine = n.my_claim || '';
  // 管理员也是社区成员，同样可以「我来对接」；只有需求作者本人不能申请自己的需求
  const claimBox = !isAuthor ? `<div class="need-claim-box">
    ${mine === 'accepted' ? `<div class="claim-state ok">${icon('check')}作者已经采纳了你的对接申请。
      ${n.author_contact
        ? `对方的联系方式：<b class="mono">${esc(n.author_contact)}</b>
           <button class="link-btn" onclick='copyContact(${jsq(n.author_contact)})'>复制</button>
           <button class="link-btn" onclick="reportUnreachable(${jsq(n.id)},${jsq(n.author?.id || '')},${jsq(n.author?.name || '')})">打不通？</button>`
        : `联系方式尚未批准开放。`}</div>` : ''}
    ${mine === 'review' ? '<div class="claim-state">等待管理员初审</div>' : ''}
    ${mine === 'pending' ? `<div class="claim-state">你的对接申请还在等作者确认。<button class="link-btn" onclick="withdrawClaim('${n.id}')">撤回申请</button></div>` : ''}
    ${mine === 'declined' ? `<div class="claim-state muted">这次没被采纳。如果还有能帮上的地方，可以补充说明再申请一次。</div>` : ''}
    ${mine === 'accepted' && ['open','matched'].includes(n.status) ? `<button class="btn btn-primary btn-sm" onclick="consentContact(${jsq(n.id)},${jsq(n.my_claim_id)},true)">同意并申请交换联系方式</button><button class="btn btn-ghost btn-sm" onclick="consentContact(${jsq(n.id)},${jsq(n.my_claim_id)},false)">撤回同意</button>` : n.status === 'open'
      ? `<label class="fs-11 faint" for="claimMsg">说一句你能帮上什么 <span class="opt">可选，最多 300 字</span></label>
        <textarea class="inp" id="claimMsg" rows="3" maxlength="300" placeholder="例如：我做过类似的项目，可以分享一份工作清单"></textarea>
        <div class="row" style="justify-content:flex-end;margin-top:8px">
          <button class="btn btn-primary btn-sm" onclick="claimNeed('${n.id}')">${icon('send')}${mine ? '重新申请对接' : '我来对接'}</button>
        </div>`
      : `<div class="claim-state muted">这条需求${n.status === 'done' ? '已经完成' : n.status === 'matched' ? '已经有人接下了' : '已经关闭'}，暂时不能再申请对接。</div>`}
  </div>` : '';

  const foot = manager
    ? `<button class="btn btn-ghost btn-danger" onclick="askDeleteNeed('${n.id}')">${icon('trash')}删除</button>
       <button class="btn btn-ghost" onclick="editNeed('${n.id}')">${icon('edit')}编辑</button>
       ${isAdmin()
         ? `<button class="btn btn-primary" onclick="openMatchFor(${jsq(n.id)})">${icon('link')}找可能帮上忙的人</button>`
         : `<button class="btn btn-ghost" onclick="closeOverlay()">关闭</button>`}`
    : `<button class="btn btn-ghost" onclick="closeOverlay();openMember(${jsq(n.author?.id || '')})">${icon('user')}看看他是谁</button>
       <button class="btn btn-ghost" onclick="closeOverlay()">关闭</button>`;

  $('#overlays').innerHTML = `<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal" role="dialog" aria-label="需求详情">
      <div class="sheet-hd"><div>
        <div class="row" style="gap:6px"><span class="badge ${cls}">${label}</span><span class="badge ${sCls}">${sLabel}</span></div>
        <h2 style="margin-top:8px">${esc(n.title)}</h2></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon('x')}</button></div>
      <div class="sheet-bd">
        <div class="row" style="gap:9px;margin-bottom:16px">${av(n.author, 32)}
          <div><div style="font-weight:650">${esc(n.author?.name || '')}</div><div class="fs-11 faint">${esc(n.author?.role || '')}</div></div>
          <span class="fs-11 faint" style="margin-left:auto">${fmtDate(n.created_at)}</span></div>
        <p style="font-size:13.5px;line-height:1.9;color:var(--ink-2);white-space:pre-wrap">${esc(n.body || '（没有更多描述）')}</p>
        ${(n.tags || []).length ? `<div class="tags" style="margin-top:14px">${n.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
        ${outcomeHtml}
        ${(n.feedback || []).map(f => `<p>${esc(f.name || '参与方')}：${esc(f.note || f.kind)}</p>`).join('')}
        ${claimsHtml}
        ${introHtml}
        ${claimBox}
      </div>
      <div class="sheet-ft">${foot}</div>
    </div>
  </div>`;
}

async function claimNeed(id) {
  const message = ($('#claimMsg')?.value || '').trim();
  try {
    await api('/needs/' + encodeURIComponent(id) + '/claim', { method: 'POST', body: { message } });
    toast('已提交，等待管理员初审');
    renderNeedModal(await refreshNeed(id));
  } catch (e) {
    toast('提交失败：' + e.message, 'bad');
  }
}

async function withdrawClaim(id) {
  try {
    await api('/needs/' + encodeURIComponent(id) + '/claim', { method: 'DELETE' });
    toast('已撤回申请');
    renderNeedModal(await refreshNeed(id));
  } catch (e) {
    toast('撤回失败：' + e.message, 'bad');
  }
}

async function selectClaim(needId, claimId, name) {
  if (!confirm(`选定「${name}」为合作方？\n选定后其他人不能再申请，但联系方式仍须双方同意和管理员批准。`)) return;
  try {
    await api('/needs/' + encodeURIComponent(needId) + '/select', { method: 'POST', body: { claim_id: claimId } });
    toast('已选定合作方');
    await openNeed(needId);
    loadNotifications();
  } catch (e) { toast(e.message, 'bad'); }
}

function openOutcome(needId, feedbackOnly=false) {
  $('#overlays').innerHTML = `<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal" role="dialog" aria-label="记录合作结果">
      <div class="sheet-hd"><div><h2>记录合作结果</h2>
        <p class="drawer-sub">可直接完成，反馈选填，仅参与方及管理员可见。</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon('x')}</button></div>
      <div class="sheet-bd">
        <label class="fs-11 faint" for="oc-type">合作形式</label>
        <select class="inp" id="oc-type">
          <option>项目合作</option><option>顾问咨询</option><option>采购/供应</option>
          <option>引荐/介绍</option><option>其他</option>
        </select>
        <label class="fs-11 faint" for="oc-desc" style="margin-top:14px;display:block">项目介绍</label>
        <textarea class="inp" id="oc-desc" rows="6" maxlength="3000" placeholder="简单写一下合作内容、结果、值得记录的经验（可不填）。"></textarea>
        ${state.overlayError ? `<p class="fs-11" style="color:var(--red)">${esc(state.overlayError)}</p>` : ''}
      </div>
      <div class="sheet-ft"><button class="btn btn-ghost" onclick="closeOverlay()">取消</button>
        <button class="btn btn-primary" onclick="submitOutcome(${jsq(needId)})">${icon('check')}${feedbackOnly ? '提交反馈' : '标记完成'}</button></div>
    </div></div>`;
}

async function submitOutcome(needId) {
  const type = $('#oc-type')?.value || '项目合作';
  const desc = ($('#oc-desc')?.value || '').trim();

  state.overlayError = '';
  try {
    const d = await api('/needs/' + encodeURIComponent(needId) + '/outcome', {
      method: 'POST', body: { cooperation_type: type, description: desc },
    });
    closeOverlay();
    toast('合作记录已保存');
    await openNeed(needId);
    loadNotifications();
  } catch (e) { toast(e.message, 'bad'); }
}

function copyContact(text) {
  navigator.clipboard?.writeText(text).then(() => toast('联系方式已复制'), () => prompt('复制联系方式', text));
}

async function reportUnreachable(needId, targetId, targetName) {
  const note = prompt(`反馈「${targetName || '对方'}」的联系方式打不通，管理员会去提醒 TA：\n可以补一句情况（选填）`, '');
  if (note === null) return;
  try {
    await api('/needs/' + encodeURIComponent(needId) + '/contact-feedback', {
      method: 'POST', body: { target_member_id: targetId, note },
    });
    toast('已反馈给管理员');
  } catch (e) { toast(e.message, 'bad'); }
}

function openCase(path) {
  if (!path) return;
  location.href = KB_BASE + '/' + String(path).replace(/\.md$/, '');
}

async function decideClaim(needId, claimId, status) {
  try {
    const fresh = await api(`/needs/${encodeURIComponent(needId)}/claims/${encodeURIComponent(claimId)}`, {
      method: 'PATCH', body: { status },
    });
    toast(status === 'accepted' ? '已采纳，需求自动标记为已匹配' : status === 'declined' ? '已婉拒' : '已恢复待定');
    await syncNeeds();
    renderNeedModal(fresh);
  } catch (e) {
    toast('操作失败：' + e.message, 'bad');
  }
}

function editNeed(id) {
  const n = state.needs.find(x => x.id === id);
  if (!n) { toast('这条需求已经不在了', 'bad'); return; }
  openNeedForm(n);
}

function askDeleteNeed(id) {
  const n = state.needs.find(x => x.id === id);
  if (!n) return;
  $('#overlays').innerHTML = `<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal sheet-sm" role="dialog" aria-label="删除需求">
      <div class="sheet-hd"><div><h2>删除这条需求？</h2>
        <p class="drawer-sub">「${esc(n.title)}」以及它的对接申请、撮合记录都会一并删除，无法恢复。</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon('x')}</button></div>
      <div class="sheet-ft"><button class="btn btn-ghost" onclick="openNeed(${jsq(n.id)})">再想想</button>
        <button class="btn btn-danger" onclick="removeNeed('${n.id}')">${icon('trash')}确认删除</button></div>
    </div>
  </div>`;
}

async function removeNeed(id) {
  try {
    await api('/needs/' + encodeURIComponent(id), { method: 'DELETE' });
    closeOverlay();
    await syncNeeds();
    toast('已删除');
  } catch (e) {
    toast('删除失败：' + e.message, 'bad');
  }
}

function openMember(id) {
  const m = state.members.find(x => x.id === id);
  if (!m) return;
  const block = (title, arr) => (arr || []).length
    ? `<div class="pc-section"><div class="pc-k">${title}</div>${arr.map(x => `<div class="pc-li">${esc(x)}</div>`).join('')}</div>` : '';
  $('#overlays').innerHTML = `<div class="overlay" onclick="if(event.target===this)closeOverlay()">
    <div class="sheet-modal" role="dialog">
      <div class="sheet-hd"><div class="drawer-id">${av(m, 44)}
        <div><h2>${esc(m.name)}</h2><div class="drawer-sub">${esc(m.role || '')}${m.alias ? ' · ' + esc(m.alias) : ''}</div></div></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeOverlay()">${icon('x')}</button></div>
      <div class="sheet-bd">
        ${m.bio ? `<p style="font-size:13px;line-height:1.85;color:var(--ink-2)">${esc(m.bio)}</p>` : ''}
        ${block('可提供', m.provides)}
        ${block('正在找', m.needs)}
        ${block('参与场次', m.events)}
        ${(m.tags || []).length ? `<div class="pc-section"><div class="pc-k">标签</div><div class="tags">${m.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div></div>` : ''}
        ${m.source_path ? `<div class="source-note">${icon('file')}来自知识库：${esc(m.source_path)}</div>` : ''}
      </div>
      <div class="sheet-ft">
        <button class="btn btn-ghost" onclick="openCard(${jsq(m.id)})">${icon('user')}数字名片</button>
        <button class="btn btn-ghost" onclick="closeOverlay();openKb()">${icon('book')}在知识库查看档案</button>
      </div>
    </div>
  </div>`;
}

function closeCard() { closeOverlay(); }

/**
 * 数字名片：在社区页内以弹层展示，不再新开标签页。
 * 分享链接/二维码仍然指向 /card 独立页（给收到链接的人看）。
 */
async function openCard(memberId) {
  if (!window.CardCore) {
    toast('名片组件没加载出来，刷新页面再试', 'bad');
    return;
  }
  let self = !memberId;
  let m = null;
  if (self) {
    m = meInList();
    if (!m) {
      toast('账号还没绑定成员档案，先在「我的档案」填一下', 'bad');
      go('profile');
      return;
    }
  } else {
    m = state.members.find(x => x.id === memberId) || null;
    if (!m) {
      try {
        m = await api('/members/' + encodeURIComponent(memberId));
      } catch (e) {
        toast(e.message || '这份名片打不开', 'bad');
        return;
      }
    }
    self = m.id === myMemberId();
  }

  const url = location.origin + BASE + '/card?m=' + encodeURIComponent(m.id);
  const qrUrl = CardCore.qr(url);

  $('#overlays').innerHTML = `<div class="overlay" onclick="if(event.target===this)closeCard()">
    <div class="sheet-modal card-sheet" role="dialog" aria-label="数字名片">
      <div class="sheet-hd"><div><h2>${self ? '我的数字名片' : '成员数字名片'}</h2>
        <p class="drawer-sub">下载成图片，或复制链接发给成员——对方登录社区才能打开。</p></div>
        <button class="icon-btn" style="margin-left:auto" onclick="closeCard()">${icon('x')}</button></div>
      <div class="sheet-bd card-sheet-bd"><div id="card-sheet-root"></div></div>
      <div class="sheet-ft card-sheet-ft">
        <button class="btn btn-primary" id="card-dl">${icon('download')}下载图片</button>
        <button class="btn btn-ghost" id="card-cp">${icon('link')}复制链接</button>
        <button class="btn btn-ghost" onclick="closeCard()">返回社区</button>
      </div>
    </div>
  </div>`;

  $('#card-sheet-root').innerHTML = CardCore.html(m, self, qrUrl);

  const dl = $('#card-dl');
  dl.hidden = !state.auth.canExportCard;
  dl.addEventListener('click', async () => {
    dl.disabled = true;
    dl.textContent = '正在生成…';
    try {
      const authorized = await api('/members/' + encodeURIComponent(m.id) + '/export', {method: 'POST'});
      await CardCore.download(authorized, qrUrl);
      toast('名片图片已下载');
    } catch (e) {
      toast('生成失败：' + e.message, 'bad');
    } finally {
      dl.disabled = false;
      dl.innerHTML = icon('download') + '下载图片';
    }
  });

  const cp = $('#card-cp');
  cp.addEventListener('click', async () => {
    const mode = await CardCore.copy(url);
    if (mode === 'prompt') {
      toast('浏览器不让自动复制，已弹出链接，请手动复制', 'bad');
      return;
    }
    const old = cp.innerHTML;
    cp.innerHTML = icon('check') + '已复制';
    toast('链接已复制，发给成员即可');
    setTimeout(() => { cp.innerHTML = old; }, 1600);
  });
}

/** 从需求跳到撮合看板。只有管理员能看撮合，普通成员给个明确说法而不是死链。 */
function openMatchFor(id) {
  closeOverlay();
  if (!isAdmin()) {
    toast('撮合看板只对管理员开放。需要对接可以找管理员，或者直接翻成员档案', 'bad');
    go('members');
    return;
  }
  state.view = 'match';
  state.match.needId = id;
  state.match.data = null;
  render();
  ensureMatch(id);
}

