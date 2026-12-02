import { i18n } from "../i18n"
import { FullSlug, getFileExtension, joinSegments, pathToRoot } from "../util/path"
import { CSSResourceToStyleElement, JSResourceToScriptElement } from "../util/resources"
import { googleFontHref, googleFontSubsetHref } from "../util/theme"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { unescapeHTML } from "../util/escape"

export default (() => {
  // 知识库挂在与社区同一个站点的 /kb 下，但 Quartz 本身没有回社区的入口，
  // 全局图谱也只支持 Ctrl+G。这里注入一组常驻浮动按钮补上这两件事，
  // 再加一个「编辑本页」：跳回社区的词条编辑器，直接改这篇文章的源 Markdown。
  // vaultPath 由构建时按页注入（fileData.relativePath），避免从 URL 反推文件名
  // （kb_url 会小写、空格转连字符，反推不回来）。
  const GRAPH_ENTRY_SCRIPT = (vaultPath: string) => `
(function(){
  var VAULT_PATH=${JSON.stringify(vaultPath || "")};
  // 这些目录不开放网页编辑：人物（走档案/成员）、战报（生成物）、索引（构建展开）、raw 的录音/幻灯片/剪藏/手记（01-transcripts 可勘误）
  var EDIT_HIDE=['wiki/02-people/','wiki/04-reports/','wiki/00-index/','raw/02-audio/','raw/03-slides/','raw/04-clippings/','raw/05-manual-notes/'];
  function editHref(){
    if(!VAULT_PATH || !/\\.md$/.test(VAULT_PATH)) return '';
    // 目录页、404 页是构建时合成的，没有对应的 vault 文件
    if(/(^|\\/)index\\.md$/.test(VAULT_PATH) || VAULT_PATH==='404.md') return '';
    for(var i=0;i<EDIT_HIDE.length;i++){ if(VAULT_PATH.indexOf(EDIT_HIDE[i])===0) return ''; }
    var p=location.pathname, j=p.indexOf('/kb/');
    var base=j>=0?p.slice(0,j):'';
    return base+'/editor?path='+encodeURIComponent(VAULT_PATH);
  }
  var GRAPH_ICON='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="2.4"/><circle cx="18" cy="7.5" r="2.4"/><circle cx="12" cy="18" r="2.4"/><path d="M8.2 6.4 15.7 7.2M7.4 8.2 10.9 15.8M16.6 9.6 13.1 15.7"/></svg>';
  var BACK_ICON='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5m0 0 6-6m-6 6 6 6"/></svg>';
  function mount(){
    if(document.getElementById('kb-float')) return;
    var wrap=document.createElement('div');
    wrap.id='kb-float';

    var back=document.createElement('a');
    back.className='kb-float-btn kb-float-back';
    back.href='/';
    back.innerHTML=BACK_ICON+'<span>返回社区</span>';
    // Quartz 的 SPA 会拦截同源 <a> 点击，把应用首页抓进自己的壳里，
    // 导致浮动按钮残留但应用没初始化。必须强制整页跳转。
    back.onclick=function(e){
      e.preventDefault();
      window.location.href='/';
      return false;
    };

    var graph=document.createElement('button');
    graph.type='button';
    graph.className='kb-float-btn kb-float-graph';
    graph.innerHTML=GRAPH_ICON+'<span>关系图谱</span>';
    graph.onclick=function(e){
      // 阻止冒泡：graph 在 document 上监听了 click，判定「点在容器外」会立刻关闭。
      // 加 active 后不能同步刷新——此时容器刚从 display:none 变成可见，
      // 尺寸还没完成 reflow，图谱会按小画布排布、挤成一团。等一帧再刷。
      e.stopPropagation();
      e.preventDefault();
      var outer=document.querySelector('.global-graph-outer');
      if(!outer) return;
      outer.classList.add('active');
      requestAnimationFrame(function(){
        setTimeout(function(){
          if(typeof window.__quartzRefreshGraph==='function'){
            try{ window.__quartzRefreshGraph({detail:{url:location.pathname}}); }catch(err){}
          }
        }, 80);
      });
      setTimeout(mountPanel, 700);
    };

    wrap.appendChild(back);

    // 「编辑本页」：直接跳社区的词条编辑器（未登录会先走登录并回跳）
    var href=editHref();
    if(href){
      var edit=document.createElement('a');
      edit.className='kb-float-btn kb-float-edit';
      edit.href=href;
      edit.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M13.5 6.5 17.5 10.5"/></svg><span>编辑本页</span>';
      // 同 back：Quartz 的 SPA 会拦截同源链接，必须强制整页跳转
      edit.onclick=function(e){
        e.preventDefault();
        window.location.href=href;
        return false;
      };
      wrap.appendChild(edit);
    }

    wrap.appendChild(graph);
    document.body.appendChild(wrap);
  }

  var refreshTimer=null;
  function scheduleRefresh(){
    clearTimeout(refreshTimer);
    refreshTimer=setTimeout(function(){
      if(typeof window.__quartzRefreshGraph==='function'){
        try{ window.__quartzRefreshGraph({detail:{url:location.pathname}}); }catch(err){}
      }
    }, 260);
  }

  function slider(label, key, val, min, max, step){
    return '<label class="kb-gp-row"><span class="kb-gp-k">'+label+'</span>'+
      '<input type="range" data-key="'+key+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+val+'">'+
      '<span class="kb-gp-v">'+val+'</span></label>';
  }

  function mountPanel(){
    var outer=document.querySelector('.global-graph-outer');
    if(!outer) return;
    if(document.getElementById('kb-graph-panel')) return;
    var box=outer.querySelector('.global-graph-container');
    if(!box) return;
    var cfg={};
    try{ cfg=JSON.parse(box.dataset.cfg||'{}'); }catch(err){}

    var p=document.createElement('div');
    p.id='kb-graph-panel';
    p.innerHTML='<div class="kb-gp-hd">图谱设置</div>'+
      slider('节点大小','scale',cfg.scale||1.1,0.5,2.5,0.1)+
      slider('连线长度','linkDistance',cfg.linkDistance||34,10,220,5)+
      slider('节点斥力','repelForce',cfg.repelForce||0.6,0.1,3,0.1)+
      slider('标签大小','fontSize',cfg.fontSize||0.6,0,1.5,0.05)+
      '<label class="kb-gp-row kb-gp-check"><input type="checkbox" data-key="showTags" '+(cfg.showTags?'checked':'')+'><span class="kb-gp-k">显示标签节点</span></label>';
    outer.appendChild(p);

    p.addEventListener('click', function(e){ e.stopPropagation(); });

    p.querySelectorAll('input[type=range]').forEach(function(inp){
      inp.oninput=function(){
        var c={};
        try{ c=JSON.parse(box.dataset.cfg||'{}'); }catch(err){}
        c[inp.dataset.key]=parseFloat(inp.value);
        box.dataset.cfg=JSON.stringify(c);
        var v=inp.parentElement.querySelector('.kb-gp-v');
        if(v) v.textContent=inp.value;
        scheduleRefresh();
      };
    });
    var chk=p.querySelector('input[type=checkbox]');
    if(chk){
      chk.onchange=function(){
        var c={};
        try{ c=JSON.parse(box.dataset.cfg||'{}'); }catch(err){}
        c.showTags=chk.checked;
        box.dataset.cfg=JSON.stringify(c);
        scheduleRefresh();
      };
    }
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',mount);
  else mount();
  document.addEventListener('nav',mount);
})();`

  const Head: QuartzComponent = ({
    cfg,
    fileData,
    externalResources,
    ctx,
  }: QuartzComponentProps) => {
    const titleSuffix = cfg.pageTitleSuffix ?? ""
    const title =
      (fileData.frontmatter?.title ?? i18n(cfg.locale).propertyDefaults.title) + titleSuffix
    const description =
      fileData.frontmatter?.socialDescription ??
      fileData.frontmatter?.description ??
      unescapeHTML(fileData.description?.trim() ?? i18n(cfg.locale).propertyDefaults.description)

    const { css, js, additionalHead } = externalResources

    const url = new URL(`https://${cfg.baseUrl ?? "example.com"}`)
    const path = url.pathname as FullSlug
    const baseDir = fileData.slug === "404" ? path : pathToRoot(fileData.slug!)
    const iconPath = joinSegments(baseDir, "static/icon.png")

    // Url of current page
    const socialUrl =
      fileData.slug === "404" ? url.toString() : joinSegments(url.toString(), fileData.slug!)

    const usesCustomOgImage = ctx.cfg.plugins.emitters.some((e) => e.name === "CustomOgImages")
    const ogImageDefaultPath = `https://${cfg.baseUrl}/static/og-image.png`

    // 当前页对应的 vault 源文件（相对路径），给「编辑本页」按钮用
    const vaultPath = String((fileData as { relativePath?: string }).relativePath ?? "").replace(
      /\\/g,
      "/",
    )

    const coreStylesheet = css[0]?.content
    const coreScript = js.find(
      (r) => r.loadTime === "beforeDOMReady" && r.contentType === "external",
    )

    return (
      <head>
        <title>{title}</title>
        <meta charSet="utf-8" />
        {coreStylesheet && <link rel="preload" href={coreStylesheet} as="style" />}
        {coreScript && coreScript.contentType === "external" && (
          <link rel="preload" href={coreScript.src} as="script" />
        )}
        {cfg.theme.cdnCaching && cfg.theme.fontOrigin === "googleFonts" && (
          <>
            <link rel="preconnect" href="https://fonts.googleapis.com" />
            <link rel="preconnect" href="https://fonts.gstatic.com" />
            <link rel="stylesheet" href={googleFontHref(cfg.theme)} />
            {cfg.theme.typography.title && (
              <link rel="stylesheet" href={googleFontSubsetHref(cfg.theme, cfg.pageTitle)} />
            )}
          </>
        )}
        <link rel="preconnect" href="https://cdnjs.cloudflare.com" crossOrigin="anonymous" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />

        <meta name="og:site_name" content={cfg.pageTitle}></meta>
        <meta property="og:title" content={title} />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={title} />
        <meta name="twitter:description" content={description} />
        <meta property="og:description" content={description} />
        <meta property="og:image:alt" content={description} />

        {!usesCustomOgImage && (
          <>
            <meta property="og:image" content={ogImageDefaultPath} />
            <meta property="og:image:url" content={ogImageDefaultPath} />
            <meta name="twitter:image" content={ogImageDefaultPath} />
            <meta
              property="og:image:type"
              content={`image/${getFileExtension(ogImageDefaultPath) ?? "png"}`}
            />
          </>
        )}

        {cfg.baseUrl && (
          <>
            <meta property="twitter:domain" content={cfg.baseUrl}></meta>
            <meta property="og:url" content={socialUrl}></meta>
            <meta property="twitter:url" content={socialUrl}></meta>
          </>
        )}

        <link rel="icon" href={iconPath} />
        <meta name="description" content={description} />
        <meta name="generator" content="Quartz" />

        {css.map((resource) => CSSResourceToStyleElement(resource, true))}
        {js
          .filter((resource) => resource.loadTime === "beforeDOMReady")
          .map((res) => JSResourceToScriptElement(res, true))}
        {additionalHead.map((resource) => {
          if (typeof resource === "function") {
            return resource(fileData)
          } else {
            return resource
          }
        })}
        <script dangerouslySetInnerHTML={{ __html: GRAPH_ENTRY_SCRIPT(vaultPath) }} />
      </head>
    )
  }

  return Head
}) satisfies QuartzComponentConstructor

