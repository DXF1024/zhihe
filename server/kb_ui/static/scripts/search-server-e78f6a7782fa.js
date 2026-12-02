// Server-side search. Never preload document bodies or preview every match.
document.addEventListener('nav', () => {
  for (const root of document.querySelectorAll('.search')) {
    const button = root.querySelector('.search-button');
    const dialog = root.querySelector('.search-container');
    const input = root.querySelector('.search-bar');
    const layout = root.querySelector('.search-layout');
    if (!button || !dialog || !input || !layout || root.dataset.bound) continue;
    root.dataset.bound = 'true';
    layout.removeAttribute('data-preview');
    const results = document.createElement('div');
    results.className = 'results-container';
    results.style.width = '100%';
    results.setAttribute('role', 'listbox');
    results.setAttribute('aria-label', 'Search results');
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.style.padding = '1rem';
    layout.replaceChildren(results);
    let timer, controller, generation = 0;
    const clear = () => {
      generation++;
      clearTimeout(timer);
      controller?.abort();
      results.replaceChildren();
    };
    const close = () => {
      clear(); input.value = '';
      dialog.classList.remove('active');
      button.setAttribute('aria-expanded', 'false');
      button.focus();
    };
    const open = () => {
      dialog.classList.add('active');
      button.setAttribute('aria-expanded', 'true');
      layout.classList.add('display-results');
      status.textContent = '输入至少两个字搜索资料，点击结果阅读全文。';
      results.replaceChildren(status);
      input.focus();
    };
    button.addEventListener('click', open);
    dialog.addEventListener('click', e => { if(e.target === dialog) close(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && dialog.classList.contains('active')) close();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); }
    });
    input.addEventListener('input', () => {
      clear();
      const query = input.value.trim(), current = generation;
      if(query.length < 2 || query.length > 100) {
        status.textContent = '请输入 2–100 个字符。'; results.replaceChildren(status); return;
      }
      timer = setTimeout(async () => {
        controller = new AbortController();
        status.textContent = '搜索中…'; results.replaceChildren(status);
        try {
          const response = await fetch('/kb/search?q='+encodeURIComponent(query), {
            credentials:'same-origin', cache:'no-store', signal:controller.signal,
            headers:{Accept:'application/json'}
          });
          if(!response.ok) throw new Error(response.status === 429 ? '搜索太频繁，请稍后再试。' : '无法搜索，请检查登录状态或资料权限。');
          const data = await response.json();
          if(current !== generation) return;
          results.replaceChildren();
          for(const item of data.items) {
            const link = document.createElement('a');
            link.className = 'result-card';
            link.href = item.url;
            const heading = document.createElement('h3');
            heading.textContent = item.title;
            link.append(heading); results.append(link);
          }
          if(!data.items.length || data.limited) {
            status.textContent = data.limited ? '最多显示 20 条，请细化搜索词。' : '未找到可查看的匹配资料。';
            results.append(status);
          }
        } catch(error) {
          if(current !== generation || error.name === 'AbortError') return;
          status.textContent = error.message; results.replaceChildren(status);
        }
      }, 300);
    });
    input.addEventListener('keydown', e => {
      if(e.key === 'ArrowDown') {e.preventDefault();results.querySelector('a')?.focus();}
      if(e.key === 'Enter') results.querySelector('a')?.click();
    });
    results.addEventListener('keydown', e => {
      if(!['ArrowDown','ArrowUp'].includes(e.key))return;
      e.preventDefault();
      const links=[...results.querySelectorAll('a')], i=links.indexOf(document.activeElement);
      links[Math.max(0,Math.min(links.length-1,i+(e.key==='ArrowDown'?1:-1)))]?.focus();
    });
  }
});
