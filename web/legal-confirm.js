(() => {
  const error = document.getElementById('legal-error');
  const button = document.getElementById('legal-submit');
  let busy = false;
  function destination() {
    try {
      const url = new URL(new URLSearchParams(location.search).get('next') || '/', location.origin);
      if (url.origin === location.origin && !url.pathname.startsWith('/legal/confirm')) return url.pathname + url.search + url.hash;
    } catch {}
    return '/';
  }
  document.getElementById('legal-form').addEventListener('submit', async event => {
    event.preventDefault(); if (busy) return;
    try {
      const body = ZhiheLegal.payload('existing-legal');
      busy = true; button.disabled = true; error.textContent = '';
      const response = await fetch('/api/legal/accept', {method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const data = await response.json();
      if (response.status === 401) { location.replace('/?next=' + encodeURIComponent(destination())); return; }
      if (!response.ok) throw new Error(data.detail || '确认失败，请稍后再试');
      location.replace(destination());
    } catch(e) { error.textContent = e.message; busy = false; button.disabled = !document.getElementById('existing-legal')?.checked; }
  });
  document.getElementById('legal-exit').addEventListener('click', async () => {
    if (busy) return; busy = true;
    try {
      const response = await fetch('/api/auth/logout',{method:'POST',credentials:'same-origin'});
      if (!response.ok) throw new Error('退出失败，请稍后重试');
      location.replace('/');
    } catch(e) { error.textContent = e.message; busy = false; }
  });
  (async () => {
    try {
      await ZhiheLegal.load();
      document.getElementById('legal-control').innerHTML = ZhiheLegal.markup('existing-legal','legal-submit');
      const response = await fetch('/api/legal/receipt',{credentials:'same-origin',cache:'no-store'});
      if (!response.ok) return;
      const data = await response.json();const container = document.getElementById('legal-receipts');
      container.textContent = '我的确认记录';
      for (const item of data.items) {
        const row = document.createElement('p');row.textContent = `版本 ${item.label} · ${new Date(item.accepted_at).toLocaleString()} `;
        for(const [slug,label] of [['service','服务'],['privacy','隐私'],['disclaimer','声明']]) {
          const link = document.createElement('a');link.href = '/legal/'+slug+'?version='+encodeURIComponent(item.version);link.textContent = label+'条款 ';link.target='_blank';link.rel='noopener';row.append(link);
        }
        container.append(row);
      }
    } catch(e) { error.textContent = e.message; }
  })();
})();
