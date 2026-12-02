/* ================= 认证 ================= */

const IDENTITIES = ['程序员', '老板·创业者', '产品·设计', '运营·市场', '投资人', '学生·学习者', '自由职业', '手艺人', '其他'];
const PROVIDES = ['技术开发', '流量投放', '内容创作', '供应链', '场地资源', '融资对接', '行业人脉', 'AI 工具'];
const NEEDS = ['找技术合伙人', '找渠道', '找内容供给', '找客户', '找投资', '学习 AI', '找场地'];
let loginCaptcha = { id: '', image: '' };

const isSuperadmin = () => state.auth.user?.role === 'superadmin';
const isAdmin = () => ['admin','superadmin'].includes(state.auth.user?.role);
const myMemberId = () => state.auth.user?.member_id || '';
const meInList = () => state.auth.member || state.members.find(m => m.id === myMemberId());

async function ensureAdminModules() {
  if (!isAdmin()) return;
  for (const entry of document.querySelectorAll('script[data-admin-src]')) {
    if (!entry.loading) {
      entry.loading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = entry.dataset.adminSrc;
        script.onload = resolve;
        script.onerror = () => { script.remove(); entry.loading = null; reject(new Error('功能加载失败，请刷新重试')); };
        document.head.appendChild(script);
      });
    }
    await entry.loading;
  }
}

async function checkAuth() {
  try {
    const d = await api('/auth/me');
    state.auth.canExportCard = !!d.can_export_card;
    state.auth.canAccessKb = !!d.can_access_kb;
    state.auth.user = d.user;
    await ensureAdminModules();
    state.auth.member = d.member;
    state.auth.needCount = d.need_count || 0;
    state.auth.checked = true;
    return true;
  } catch {
    state.auth.user = null;
    state.auth.member = null;
    state.auth.checked = true;
    return false;
  }
}

/** 退出登录 / 换账号时清掉「跟当前的人绑定」的页面状态，避免上一个人的回答、草稿留在界面上。 */
function resetUserScopedState() {
  accountGeneration++;
  state.announcements = [];
  state.announcementError = "";
  state.claimsMine = [];
  if (typeof stopCheckinPoll === 'function') stopCheckinPoll();
  state.checkin = {loaded:false,loading:false,sessions:[],events:[],session:null,detail:null,q:'',error:'',busy:false,selectedEvent:'',startsAt:'',timer:null,autoRefresh:true,mode:'existing',newTitle:'',newDate:''};
  state.life = {loaded:false,loading:false,question:'',answer:'',sources:[],safety:false,error:'',seconds:0,chapters:[],daily:null,asked:false,chapter:null,chapterLoading:false};
  state.transcripts = {loaded:false,loading:false,groups:[],q:'',path:'',title:'',body:'',error:''};
  if ($('#overlays')) $('#overlays').replaceChildren();
  for (const key of ['tea-ingest','tea-report']) localStorage.removeItem(key);
  state.members = [];
  state.needs = [];
  state.notifications = { items: [], unread: 0, open: false, loading: false };
  state.selectedMember = null;
  state.filter = 'all';
  state.query = '';
  state.ask = { question: '', answer: '', sources: [], loading: false, error: '', seconds: 0 };
  state.match = { needId: null, data: null, loading: false, intros: [] };
  state.editor = {
    loaded: false, groups: [], items: [], q: '', path: '', title: '', body: '', mtime: '',
    dirty: false, loading: false, saving: false, rebuilding: false,
    error: '', conflict: false, url: '', lastRebuild: null,
    versions: [], versionsLoading: false, showVersions: false, diff: null, restoring: false,
  };
  state.ingest.box = [];
  state.ingest.current = null;
  state.ingest.forceBatches = [];
  state.ingest.text = '';
  state.ingest.fileName = '';
  state.ingest.summary = '';
  state.report.result = null;
  try { saveIngest(); saveReport(); } catch {}
}

async function enterApp(payload) {
  resetUserScopedState();
  state.auth.canExportCard = !!payload.can_export_card;
  state.auth.canAccessKb = !!payload.can_access_kb;
  state.auth.user = payload.user;
  await ensureAdminModules();
  state.auth.member = payload.member;
  state.auth.needCount = payload.need_count || 0;
  state.auth.checked = true;
  state.auth.error = '';
  hideAuthScreen();
  await loadWorkspace();
  // 登录后立刻拉一次通知，否则总览页要等点了别的页面才出现红点
  await loadNotifications();
  ensureNotifPolling();
  const noticeParams=new URLSearchParams(location.search);
  if(noticeParams.get("need"))openNeed(noticeParams.get("need"));
  else if(noticeParams.get("member"))openMember(noticeParams.get("member"));
}

function ensureNotifPolling() {
  if (state.notifTimer) return;
  state.notifTimer = setInterval(() => {
    if (!document.hidden && state.auth.user) {loadNotifications();refreshKbAccess();}
  }, 60000);
}

async function loadWorkspace() {
  state.ready = false;
  render();
  try {
    const [members, needs, myClaims] = await Promise.all([
      api('/members'), api('/needs'), api('/needs/claims/mine').catch(() => []),
    ]);
    state.members = members;
    state.needs = needs;
    state.claimsMine = Array.isArray(myClaims) ? myClaims : [];
    await loadAnnouncements();
    state.error = null;
    const pendingAlerts = state.claimsMine.filter(c => c.status === 'accepted' && !c.seen_at).length;
    if (pendingAlerts) toast(`你有 ${pendingAlerts} 条对接申请已被采纳`);
  } catch (e) {
    state.error = e.message;
  }
  state.ready = true;
  render();
}

function hideAuthScreen() {
  const el = $('#auth-screen');
  if (el) { el.hidden = true; el.innerHTML = ''; }
  document.body.classList.remove('auth-mode');
}

function showAuthScreen(msg = '') {
  resetUserScopedState();
  state.auth.user = null;
  state.auth.member = null;
  state.ready = false;
  if (msg) state.auth.error = msg;
  document.body.classList.add('auth-mode');
  renderAuthScreen();
}

function setAuthMode(mode) {
  state.auth.mode = mode;
  state.auth.error = '';
  state.auth.draft = { provides: [], needs: [] };
  renderAuthScreen();
}

function togglePick(el, key) {
  el.classList.toggle('on');
  const v = el.dataset.v;
  const arr = state.auth.draft[key];
  const i = arr.indexOf(v);
  if (i >= 0) arr.splice(i, 1);
  else arr.push(v);
}

function authError(text) {
  state.auth.error = text;
  const box = $('#auth-err');
  if (box) { box.textContent = text; box.classList.add('show'); }
}

async function refreshLoginCaptcha() {
  loginCaptcha = { id: '', image: '' };
  const image = $('#lg-captcha-image');
  const button = $('#lg-captcha-refresh');
  if (button) button.disabled = true;
  try {
    const data = await api('/auth/captcha');
    loginCaptcha = { id: data.id, image: data.image };
    if (image) image.src = data.image;
  } catch (err) {
    authError(err.message || '验证码加载失败，请稍后重试');
  } finally {
    if (button) button.disabled = false;
  }
}

/* 登录后回到原来想看的页面。
 * 主要给数字名片分享链接用：未登录打开 /card?m=xxx 会先到登录页，
 * 登录成功后再跳回名片。只接受站内根路径，避免被拿去做跳转钓鱼。
 */
function nextTarget() {
  const raw = new URLSearchParams(location.search).get('next') || '';
  if (!raw) return '';
  // 只接受同源路径：/\evil.com 在浏览器里等于 //evil.com，必须用 URL 解析挡掉
  try {
    const u = new URL(raw, location.origin);
    if (u.origin !== location.origin) return '';
    if (!u.pathname.startsWith('/')) return '';
    const target = u.pathname + u.search + u.hash;
    return BASE && !target.startsWith(BASE + '/') && target !== BASE ? BASE + target : target;
  } catch {
    return '';
  }
}

function goNext() {
  const target = nextTarget();
  if (!target) return false;
  location.replace(target);
  return true;
}

async function doLogin(e) {
  e.preventDefault();
  if (state.auth.busy) return;
  let agreement;
  try { agreement = ZhiheLegal.payload('auth-legal'); } catch(err) { authError(err.message); return; }
  const username = $('#lg-user').value.trim();
  const password = $('#lg-pass').value;
  const captchaCode = $('#lg-captcha').value.trim();
  if (!username || !password || !captchaCode) { authError('账号、密码和验证码都要填'); return; }
  if (!loginCaptcha.id) { authError('验证码尚未加载，请换一张重试'); return; }

  const btn = $('#auth-submit');
  state.auth.busy = true;
  btn.disabled = true;
  btn.textContent = '登录中…';
  try {
    await enterApp(await api('/auth/login', { method: 'POST', body: {
      username, password, captcha_id: loginCaptcha.id, captcha_code: captchaCode, ...agreement,
    } }));
    if (goNext()) return;
    toast(`欢迎回来，${state.auth.member?.name || username}`);
  } catch (err) {
    authError(err.message || '登录失败');
    const captchaInput = $('#lg-captcha');
    if (captchaInput) captchaInput.value = '';
    await refreshLoginCaptcha();
    btn.disabled = !$('#auth-legal')?.checked;
    btn.textContent = '登录';
  } finally {
    state.auth.busy = false;
  }
}

async function doRegister(e) {
  e.preventDefault();
  if (state.auth.busy) return;
  let agreement;
  try { agreement = ZhiheLegal.payload('auth-legal'); } catch(err) { authError(err.message); return; }

  const name = $('#rg-name').value.trim();
  const username = $('#rg-user').value.trim();
  const password = $('#rg-pass').value;
  const password2 = $('#rg-pass2').value;

  if (!name) { authError('请填写姓名，社区里大家用真名'); return; }
  if (password !== password2) { authError('两次输入的密码不一样'); return; }
  if (password.length < 8) { authError('密码至少 8 位'); return; }

  const btn = $('#auth-submit');
  state.auth.busy = true;
  btn.disabled = true;
  btn.textContent = '创建中…';
  try {
    await enterApp(await api('/auth/register', {
      method: 'POST',
      body: {
        username, password, name, invite_code: $('#rg-invite').value.trim(),
        ...agreement,
        role: $('#rg-role').value,
        bio: $('#rg-bio').value.trim(),
        provides: state.auth.draft.provides,
        needs: state.auth.draft.needs,
      },
    }));
    if (goNext()) return;
    toast('账号已创建，欢迎加入');
  } catch (err) {
    authError(err.message || '注册失败');
    btn.disabled = !$('#auth-legal')?.checked;
    btn.textContent = '创建账号';
  } finally {
    state.auth.busy = false;
  }
}

async function doReset(e) {
  e.preventDefault();
  if (state.auth.busy) return;
  const token = $('#rs-token').value.trim();
  const password = $('#rs-pass').value;
  const password2 = $('#rs-pass2').value;

  if (!token) { authError('请填写管理员给你的重置令牌'); return; }
  if (password.length < 8) { authError('密码至少 8 位'); return; }
  if (password !== password2) { authError('两次输入的密码不一样'); return; }

  const btn = $('#auth-submit');
  state.auth.busy = true;
  btn.disabled = true;
  btn.textContent = '提交中…';
  try {
    const r = await api('/auth/reset-password', { method: 'POST', body: { token, password } });
    state.auth.mode = 'login';
    state.auth.error = '';
    renderAuthScreen();
    toast(`密码已重置，${r.username} 可以用新密码登录了`);
  } catch (err) {
    authError(err.message || '重置失败');
    btn.disabled = false;
    btn.textContent = '设置新密码';
  } finally {
    state.auth.busy = false;
  }
}

async function doLogout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch {}
  resetUserScopedState();
  state.view = 'home';
  state.ingest.box = [];
  state.ingest.current = null;
  state.ingest.text = '';
  state.report.result = null;
  // 退出后回到登录页签，否则会停在注册表单上；顺手把 URL 上的 next 清掉，
  // 免得下次登录又被带回刚才那个页面。
  state.auth.mode = 'login';
  state.auth.draft = { provides: [], needs: [] };
  saveIngest();
  saveReport();
  try { history.replaceState(null, '', BASE + '/'); } catch {}
  showAuthScreen('');
  toast('已退出登录');
}

function renderAuthScreen() {
  const el = $('#auth-screen');
  if (!el) return;
  el.hidden = false;
  const mode = state.auth.mode;
  const err = state.auth.error;

  const brand = `
    <aside class="auth-brand">
      <div class="auth-logo">
        <div class="mark">${BRAND_MARK}</div>
        <div><div class="nm">知合</div><div class="sub">AI 私域知识中枢</div></div>
      </div>
      <h2>让知识找到人，<br>让人找到彼此。</h2>
      <p>录音转写、AI 整理、词条双链、需求撮合——这套东西只为一件事：让一次见面产生的价值，不止维持一个下午。</p>
      <ul class="auth-points">
        <li>每场活动的分享都会被整理成可检索的词条</li>
        <li>你填的「能提供 / 正在找」直接参与撮合</li>
        <li>知识库资料按授权开放，获授权后可查看相关内容</li>
      </ul>
    </aside>`;

  const tabs = `
    <div class="auth-tabs">
      <button class="${mode === 'login' ? 'on' : ''}" onclick="setAuthMode('login')">登录</button>
      <button class="${mode === 'register' ? 'on' : ''}" onclick="setAuthMode('register')">注册</button>
    </div>`;

  const loginForm = `
    <form class="auth-form" onsubmit="doLogin(event)" novalidate>
      <div class="auth-field">
        <label for="lg-user">账号</label>
        <input id="lg-user" autocomplete="username" placeholder="注册时填的账号" autofocus>
      </div>
      <div class="auth-field">
        <label for="lg-pass">密码</label>
        <input id="lg-pass" type="password" autocomplete="current-password" placeholder="••••••">
      </div>
      <div class="auth-field">
        <label for="lg-captcha">安全验证码</label>
        <div class="auth-captcha-row">
          <input id="lg-captcha" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="输入图中 4 位字符">
          <img id="lg-captcha-image" class="auth-captcha-image" alt="四位安全验证码">
          <button id="lg-captcha-refresh" class="auth-captcha-refresh" type="button" onclick="refreshLoginCaptcha()">换一张</button>
        </div>
      </div>
      <div class="auth-err ${err ? 'show' : ''}" id="auth-err">${esc(err)}</div>
      ${ZhiheLegal.markup('auth-legal','auth-submit')}
      <button class="auth-submit" id="auth-submit" type="submit" disabled>登录</button>
    </form>
    <div class="auth-foot">
      <button type="button" class="auth-link" onclick="setAuthMode('reset')">忘记密码？用管理员给的重置令牌</button>
    </div>`;

  const registerForm = `
    <form class="auth-form" onsubmit="doRegister(event)" novalidate><label for="rg-invite">一次性邀请码</label><input class="inp" id="rg-invite" maxlength="200" autocomplete="off" required>
      <div class="auth-row">
        <div class="auth-field">
          <label for="rg-name">姓名</label>
          <input id="rg-name" maxlength="20" placeholder="社区里用真名" autofocus>
        </div>
        <div class="auth-field">
          <label for="rg-role">身份 <span class="opt">选填</span></label>
          <select id="rg-role">
            <option value="">— 先不选 —</option>
            ${IDENTITIES.map(x => `<option value="${x}">${x}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="auth-row">
        <div class="auth-field">
          <label for="rg-user">账号</label>
          <input id="rg-user" maxlength="40" autocomplete="username" placeholder="字母数字，3 位以上">
        </div>
        <div class="auth-field">
          <label for="rg-pass">密码</label>
          <input id="rg-pass" type="password" autocomplete="new-password" placeholder="至少 8 位">
        </div>
      </div>
      <div class="auth-field">
        <label for="rg-pass2">确认密码</label>
        <input id="rg-pass2" type="password" autocomplete="new-password" placeholder="再输一次">
      </div>
      <div class="auth-field">
        <label for="rg-bio">一句话介绍 <span class="opt">选填</span></label>
        <textarea id="rg-bio" rows="2" maxlength="200" placeholder="你在做什么、现在最想推进什么"></textarea>
      </div>
      <div class="auth-field">
        <label>能提供什么 <span class="opt">选填，参与撮合</span></label>
        <div class="tag-picker">
          ${PROVIDES.map(x => `<button type="button" class="chip" data-v="${x}" onclick="togglePick(this,'provides')">${x}</button>`).join('')}
        </div>
      </div>
      <div class="auth-field">
        <label>正在找什么 <span class="opt">选填，参与撮合</span></label>
        <div class="tag-picker">
          ${NEEDS.map(x => `<button type="button" class="chip" data-v="${x}" onclick="togglePick(this,'needs')">${x}</button>`).join('')}
        </div>
      </div>
      <div class="auth-err ${err ? 'show' : ''}" id="auth-err">${esc(err)}</div>
      ${ZhiheLegal.markup('auth-legal','auth-submit')}
      <button class="auth-submit" id="auth-submit" type="submit" disabled>创建账号</button>
    </form>
    <div class="auth-foot">
      注册后可以用「我的档案」继续补充资料，随时可改。<br>
      如果提示姓名已被建档，说明管理员已经录过你 —— 请让对方帮你开通账号。
    </div>`;

  const resetForm = `
    <form class="auth-form" onsubmit="doReset(event)" novalidate>
      <div class="auth-field">
        <label for="rs-token">重置令牌</label>
        <input id="rs-token" autocomplete="one-time-code" autofocus placeholder="管理员给你的那串字符">
      </div>
      <div class="auth-field">
        <label for="rs-pass">新密码</label>
        <input id="rs-pass" type="password" autocomplete="new-password" placeholder="至少 8 位">
      </div>
      <div class="auth-field">
        <label for="rs-pass2">确认新密码</label>
        <input id="rs-pass2" type="password" autocomplete="new-password" placeholder="再输一次">
      </div>
      <div class="auth-err ${err ? 'show' : ''}" id="auth-err">${esc(err)}</div>
      <button class="auth-submit" id="auth-submit" type="submit">设置新密码</button>
      <button type="button" class="auth-link" onclick="setAuthMode('login')">返回登录</button>
    </form>
    <div class="auth-foot">
      令牌 24 小时内有效、只能用一次。设置成功后，该账号在其他设备上的登录会立即失效。
    </div>`;

  el.innerHTML = `
    <div class="auth-wrap">
      ${brand}
      <div class="auth-panel">
        <h1>${mode === 'reset' ? '重置密码' : mode === 'login' ? '欢迎回来' : '加入知合'}</h1>
        <p class="lead">${mode === 'reset'
          ? '找管理员要一个一次性令牌，贴进来设置新密码。'
          : mode === 'login'
            ? '登录后可以发需求、查看成员基本档案；知识库需另行授权。'
            : '填完这几项，你就成了社区里一个能被找到的人。'}</p>
        ${mode === 'reset' ? '' : tabs}
        ${mode === 'reset' ? resetForm : mode === 'login' ? loginForm : registerForm}
      </div>
    </div>`;
  if (mode === 'login') refreshLoginCaptcha();
}

