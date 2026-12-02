
(function(){
  var VAULT_PATH="index.md";
  // 这些目录不开放网页编辑：人物（走档案/成员）、战报（生成物）、索引（构建展开）、raw 的录音/幻灯片/剪藏/手记（01-transcripts 可勘误）
  var EDIT_HIDE=['wiki/02-people/','wiki/04-reports/','wiki/00-index/','raw/02-audio/','raw/03-slides/','raw/04-clippings/','raw/05-manual-notes/'];
  function editHref(){
    if(!VAULT_PATH || !/\.md$/.test(VAULT_PATH)) return '';
    // 目录页、404 页是构建时合成的，没有对应的 vault 文件
    if(/(^|\/)index\.md$/.test(VAULT_PATH) || VAULT_PATH==='404.md') return '';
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
})();