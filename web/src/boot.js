/* ================= 启动 ================= */
async function boot() {
  document.documentElement.setAttribute('data-theme', state.theme);
  try { await ZhiheLegal.load(); } catch(e) { state.auth.error = e.message; }

  // 先问后端「我是谁」：cookie 有效就直接进，无效就出登录页。
  // 不依赖任何前端缓存，避免本地改个变量就绕过登录。
  const deepEditor = /\/editor$/.test(location.pathname);
  const authed = await checkAuth();
  if (!authed) {
    // 从知识库「编辑本页」跳过来、但没登录：先登录，成功后回到这个 URL
    if (deepEditor) {
      const target = location.pathname.slice(BASE.length) + location.search;
      location.replace(BASE + '/?next=' + encodeURIComponent(target));
      return;
    }
    showAuthScreen();
    return;
  }
  if (goNext()) return;     // 已登录且带着 next（比如从名片链接跳来的），直接回目标页
  hideAuthScreen();
  await loadWorkspace();
  await loadNotifications();
  ensureNotifPolling();
  const noticeParams=new URLSearchParams(location.search);
  if(noticeParams.get("need"))openNeed(noticeParams.get("need"));
  else if(noticeParams.get("member"))openMember(noticeParams.get("member"));
  if (deepEditor) go('editor');
}

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    togglePalette();
    return;
  }
  if (state.palette.open) return;    // 面板里有自己的按键处理，别让 / 和 Esc 再触发页面动作
  if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) {
    e.preventDefault();
    focusSearch();
  }
  if (e.key === 'Escape') closeOverlay();
});

boot();














