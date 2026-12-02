/* /card 独立页：给分享链接和二维码用。
 * 卡片结构、PNG 导出、复制链接都在 card-core.js 里，社区页的弹层复用同一套。
 */

// 子路径部署时（https://域名/zhihe/card）前端请求要带上前缀
const BASE = (() => {
  const dir = location.pathname.slice(0, location.pathname.lastIndexOf('/'));
  return dir === '/' ? '' : dir;
})();

const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const CARD = { member: null, me: null, isSelf: false, url: '', qr: '' };

function status(text, bad = false) {
  const el = $('#card-status');
  if (!el) return;
  el.textContent = text || '';
  el.style.color = bad ? 'var(--red)' : 'var(--muted)';
}

function emptyState(text) {
  $('#card-root').innerHTML = `<div class="card dc-empty">
    <div>${text}</div>
    <div style="margin-top:14px"><a class="btn btn-ghost btn-sm" href="./">返回社区</a></div>
  </div>`;
  $('#card-actions').hidden = true;
}

async function boot() {
  try {
    const res = await fetch(BASE + '/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
    if (res.status === 401) { location.replace(BASE + '/'); return; }
    if (!res.ok) throw new Error('读取登录状态失败');

    const prof = await res.json();
    CARD.me = prof.user;
    $('#btn-png').hidden = !prof.can_export_card;

    const target = new URLSearchParams(location.search).get('m') || '';
    const isSelf = !target || (prof.member && target === prof.member.id);
    let member = prof.member;

    if (target && !isSelf) {
      const r = await fetch(BASE + '/api/members/' + encodeURIComponent(target), {
        credentials: 'same-origin', cache: 'no-store',
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.detail || '这份名片不存在，或者没有权限查看');
      }
      member = await r.json();
    }

    CARD.member = member;
    CARD.isSelf = !!isSelf;
    if (!member) {
      emptyState('这个账号还没有绑定成员档案。先回社区完善「我的档案」，名片会自动生成。');
      return;
    }

    CARD.url = location.origin + BASE + '/card?m=' + encodeURIComponent(member.id);
    CARD.qr = CardCore.qr(CARD.url);

    $('#card-root').innerHTML = CardCore.html(member, CARD.isSelf, CARD.qr);
    $('#card-actions').hidden = false;
    $('#btn-profile').textContent = '返回社区';
    $('#btn-profile').href = './';
  } catch (e) {
    emptyState(esc(e.message || '名片加载失败'));
  }
}

$('#btn-png').addEventListener('click', async function () {
  if (!CARD.member) return;
  const btn = this;
  btn.disabled = true;
  status('正在生成图片…');
  try {
    const response = await fetch(BASE + '/api/members/' + encodeURIComponent(CARD.member.id) + '/export', {method: 'POST', credentials: 'same-origin'});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || '没有导出权限');
    await CardCore.download(data, CARD.qr);
    status('图片已下载');
  } catch (e) {
    status('生成失败：' + e.message, true);
  } finally {
    btn.disabled = false;
  }
});

$('#btn-copy').addEventListener('click', async function () {
  if (!CARD.url) return;
  const btn = this;
  const original = btn.textContent;
  const mode = await CardCore.copy(CARD.url);
  if (mode === 'prompt') {
    status('浏览器不让自动复制，已弹出链接，请手动复制', true);
    return;
  }
  btn.textContent = '已复制';
  status('链接已复制，发给成员即可');
  setTimeout(() => { btn.textContent = original; }, 1600);
});

boot();

