/* Shared explicit agreement controls: never persist or preselect the checkbox. */
window.ZhiheLegal = (() => {
  let current = null;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  async function load() {
    const response = await fetch('/api/legal/current', {cache:'no-store', credentials:'same-origin'});
    if (!response.ok) throw new Error('条款暂时无法加载，请稍后刷新重试');
    current = await response.json();
    return current;
  }
  function markup(id, buttonId) {
    if (!current) return '<p class="legal-help" role="alert">条款暂时无法加载，请刷新后重试。</p>';
    const links = current.documents.map(d => `<a href="${esc(d.url)}" target="_blank" rel="noopener">《${esc(d.title)}》</a>`);
    return `<div class="legal-consent"><label for="${id}"><input id="${id}" type="checkbox" data-legal-button="${buttonId}" aria-describedby="${id}-help"><span>我已阅读并理解${links[0]}、${links[1]}和${links[2]}，同意上述条款，并遵守平台使用规则。</span></label><p class="legal-help" id="${id}-help">请特别关注资料可见范围、AI 数据处理与责任说明。条款可在新标签页阅读；此勾选不替代依法需要的单独授权。</p></div>`;
  }
  function payload(id) {
    if (!current || !document.getElementById(id)?.checked) throw new Error('请先阅读并勾选同意三份条款');
    return {legal_accepted:true, legal_version:current.version};
  }
  document.addEventListener('change', event => {
    const box = event.target;
    if (!box.matches('input[data-legal-button]')) return;
    const button = document.getElementById(box.dataset.legalButton);
    if (button) button.disabled = !box.checked;
  });
  return {load, markup, payload};
})();
