"""按请求授权渲染资料；成员页面不复用含全库目录的 Quartz HTML。"""
import html
import json
from collections import defaultdict
from types import SimpleNamespace
import kb_queries as dv
import mimetypes
import re
import sys
from functools import lru_cache
from pathlib import Path
from urllib.parse import unquote, quote
import bleach
from markdown_it import MarkdownIt
from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
import access
import auth
import config
import db
import ratelimit

# A vault is not a general-purpose file server. Backups/config/database files
# remain inaccessible even if copied into it or the caller is an administrator.
READABLE_EXTENSIONS = {'.md', '.pptx', '.pdf', '.txt', '.docx', '.xlsx', '.csv',
                       '.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif',
                       '.mp3', '.m4a', '.wav', '.ogg', '.mp4', '.webm'}

MARKDOWN = MarkdownIt("commonmark", {"html": False, "linkify": False}).enable("table")
TAGS = {"p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "strong", "em", "s", "blockquote", "pre", "code", "a", "img", "table", "thead", "tbody", "tr", "th", "td"}


@lru_cache(maxsize=8)
def _slide_text(path: str, mtime: int, size: int):
    tools = str(Path(__file__).resolve().parent.parent / '_tools')
    if tools not in sys.path: sys.path.insert(0, tools)
    from extract_pptx import extract_slides, render_markdown as slides_markdown
    return slides_markdown(extract_slides(path), Path(path).stem, '')


def document_text(p: Path) -> str:
    if p.suffix.lower() == '.md': return p.read_text(encoding='utf-8', errors='replace')
    if p.suffix.lower() == '.pptx':
        stat = p.stat()
        return _slide_text(str(p), stat.st_mtime_ns, stat.st_size)
    return ''


def document_url(rel):
    if rel == '首页.md': return '/kb/index'
    return config.kb_url(rel[:-3] if rel.lower().endswith('.md') else rel)


def redact_contacts(text):
    """联系方式只从审批后的结构化接口交付，不从检索/渲染副本交付。"""
    text = re.sub(r'^#{1,6}\s*(?:联系方式|联系信息|Contact)\s*\n.*?(?=^#{1,6}\s|\Z)', '', text, flags=re.M|re.S|re.I)
    text = re.sub(r'^.*(?:联系方式|微信号|手机号|电话号码|wechat\s*[:：]|phone\s*[:：]).*$', '[联系方式需申请]', text, flags=re.M|re.I)
    with db.connection() as conn:
        contacts = [r['contact'] for r in conn.execute("SELECT contact FROM members WHERE contact<>'' AND contact IS NOT NULL")]
    for contact in sorted(contacts, key=len, reverse=True):
        text = text.replace(contact, '[联系方式需申请]')
        # 覆盖一个字段内「电话：xxx；微信：yyy」的独立标识。
        for token in re.split(r'[\s,，;；/|：:]+', contact):
            if len(token) >= 5: text = text.replace(token, '[联系方式需申请]')
    text = re.sub(r'(?<!\d)(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)', '[联系方式需申请]', text)
    text = re.sub(r'(?i)[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}', '[联系方式需申请]', text)
    text = re.sub(r'(?i)(?:微信|wechat|weixin|电话|手机)\s*[:：=]?\s*[a-z0-9][a-z0-9_+ -]{4,}', '[联系方式需申请]', text)
    return text

def render_markdown(text: str, visible: dict | None = None) -> str:
    text = text.replace("\r\n", "\n")
    text = re.sub(r"^---\s*\n.*?\n---\s*\n", "", text, count=1, flags=re.S)
    def overview(match):
        return query_table(match.group(1), visible or {})
    text = re.sub(r'^```dataview\s*\n(.*?)^```\s*$', overview, text, flags=re.M|re.S|re.I)
    def wikilink(m):
        target = m.group(1).split('#', 1)[0].removesuffix('.md')
        label = m.group(2) or Path(target).name
        resolved = resolve_link(target, visible or {})
        matches = [(resolved,visible[resolved])] if resolved else []
        if len(matches) != 1: return html.escape(label)
        return '[' + label.replace('[', '').replace(']', '') + '](' + config.kb_url(matches[0][1]['filePath'][:-3]) + ')'
    text = re.sub(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", wikilink, text)
    rendered = bleach.clean(MARKDOWN.render(text), tags=TAGS,
                        attributes={"a": ["href", "title"], "img": ["src", "alt", "title"]},
                        protocols={"https", "http"}, strip=True)
    # Deterministic heading IDs support the original Quartz TOC.
    used = set()
    def heading(m):
        label = html.unescape(re.sub('<[^>]+>', '', m.group(2)))
        base = re.sub(r'[^\w\s\-]', '', label.lower()).strip().replace(' ', '-') or 'section'
        ident = base
        n = 1
        while ident in used:
            ident = base+'-'+str(n); n += 1
        used.add(ident)
        return '<h'+m.group(1)+' id="'+html.escape(ident,quote=True)+'">'+m.group(2)+'</h'+m.group(1)+'>'
    return re.sub(r'<h([1-6])>(.*?)</h\1>', heading, rendered, flags=re.S)


def files():
    root = config.VAULT.resolve()
    for p in root.rglob("*"):
        rel = p.relative_to(root)
        if (p.is_file() and root in p.resolve().parents and not any(x.startswith(".") for x in rel.parts)
                and not any(x.lower() in {"templates", "backup", "backups", "node_modules", "__pycache__"} for x in rel.parts)
                and p.name not in {'AGENTS.md', '入库提示词.md'}
                and p.suffix.lower() in READABLE_EXTENSIONS):
            yield rel.as_posix(), p

def index(user):
    result = {}
    for rel, p in files():
        if p.suffix.lower() not in {'.md', '.pptx'} or not access.has(user, rel): continue
        text = document_text(p)
        if not auth.is_admin(user): text = redact_contacts(text)
        fm, offset = dv.parse_fm(text.replace('\r\n','\n'))
        key = unquote(document_url(rel).removeprefix("/kb/"))
        tags = fm.get('tags', [])
        if isinstance(tags, str): tags = [tags]
        result[key] = {"slug": key, "title": fm.get('title') or p.stem,
                       "filePath": rel, "content": text[offset:],
                       "metadata": fm, "links": [], "tags": tags}
    for item in result.values():
        for target in re.findall(r'\[\[([^\]|]+)(?:\|[^\]]+)?\]\]', item['content']):
            resolved = resolve_link(target.split('#')[0], result)
            if resolved and resolved not in item['links']: item['links'].append(resolved)
    return result


def public_index(user):
    """最小前端索引：只给 Quartz 导航、搜索标题和图谱关系。

    正文、frontmatter、联系方式、AI 检索文本都不能进入批量接口。
    单篇正文仍由 serve() 逐页鉴权返回。
    """
    data = index(user)
    return {
        key: {
            "slug": item.get("slug", key),
            "title": item["title"],
            "filePath": item["filePath"],
            "links": item.get("links", []),
            "tags": item.get("tags", []),
            "content": "",
        }
        for key, item in data.items()
    }


def search_documents(user, request):
    """Search on the server, returning at most 20 document links, never text."""
    query = request.query_params.get('q', '').strip()
    if not 2 <= len(query) <= 100:
        raise HTTPException(400, '请输入 2–100 个字符的搜索词')
    allowed, wait = ratelimit.hit('kb-search:'+user['id'],limit=60,window_seconds=60)
    if not allowed:
        access.audit(request,user,'knowledge_search','knowledge','denied','rate_limit')
        raise HTTPException(429,'搜索过于频繁，请稍后再试',headers={'Retry-After':str(wait)})
    words = query.casefold().split()
    matched = []
    for item in index(user).values():
        title = str(item['title'])
        haystack = (title+' '+item['content']).casefold()
        if all(word in haystack for word in words):
            matched.append((sum(word in title.casefold() for word in words),item))
    matched.sort(key=lambda pair:(-pair[0],pair[1]['title']))
    results = []
    for _, item in matched[:20]:
        # Check again before returning, including a concurrent revocation.
        if not access.has(user,item['filePath']): continue
        results.append({'title':item['title'],'url':document_url(item['filePath'])})
        access.audit(request,user,'search_match',item['filePath'])
    access.audit(request,user,'knowledge_search','knowledge',reason='returned='+str(len(results)))
    return {'items':results,'limited':len(matched)>20}

def serve(full_path: str, request: Request):
    user = auth.optional_user(request)
    if not user:
        # 浏览器页面回到现有登录流程；JSON 索引/API 客户端保留 401。
        if 'text/html' in request.headers.get('accept', ''):
            return RedirectResponse('/?next='+quote(request.url.path, safe=''), status_code=302,
                                    headers={'Cache-Control':'private, no-store'})
        raise HTTPException(401, "请先登录")
    rel_url = full_path.strip("/")
    if "\\" in rel_url or "\x00" in rel_url or any(x in (".", "..") for x in rel_url.split("/")):
        raise HTTPException(404, "资料不存在")
    headers = {"Cache-Control": "private, no-store", "Vary": "Cookie"}
    if rel_url == 'search':
        return JSONResponse(search_documents(user,request),headers=headers)
    if rel_url in ("static/contentIndex.json", "index.json"):
        data = public_index(user)
        access.audit(request, user, "navigation_index", "knowledge",reason='count='+str(len(data)))
        return JSONResponse(data, headers=headers)
    if rel_url.startswith('_assets/'):
        name = rel_url[len('_assets/'):]
        ui = Path(__file__).parent / 'kb_ui'
        if name not in json.loads((ui/'assets.json').read_text(encoding='utf-8')):
            raise HTTPException(404, "资源不存在")
        return FileResponse(ui/name, headers=headers)
    if not rel_url or rel_url in ("index", "index.html"):
        data = index(user)
        home = next((v for v in data.values() if v['filePath'].lower() == 'index.md'), None)
        if not home:
            home = next((v for v in data.values() if Path(v['filePath']).stem in {'首页', 'Home'}), None)
        access.audit(request, user, "knowledge_list", "knowledge")
        if home:
            access.require(user, request, home['filePath'])
            return HTMLResponse(page(home['title'], render_markdown(home['content'],data), data=data, meta=home.get('metadata')),headers=headers)
        links = "".join('<li><a class="internal" href="' + html.escape(document_url(v["filePath"]), quote=True) + '">' + html.escape(v["title"]) + '</a></li>' for v in data.values())
        empty = '<p>暂时没有可查看的资料，请联系管理员授权。</p>'
        return HTMLResponse(page("社区知识库", '<p>搜索和阅读已向你开放的社区资料。</p>'+('<ul>'+links+'</ul>' if links else empty), data=data),headers=headers)
    targets = []
    for rel, p in files():
        url = unquote(config.kb_url(rel[:-3] if p.suffix.lower() == ".md" else rel)).removeprefix("/kb/")
        aliases = [rel, url, url + '.html']
        if p.suffix.lower() == '.pptx':
            aliases.append(unquote(config.kb_url(rel[:-5]+'-slides')).removeprefix('/kb/'))
        if rel_url in aliases:
            targets.append((rel, p))
    exact = [item for item in targets if item[0] == rel_url]
    if exact: targets = exact
    if not targets:
        folder = rel_url.removesuffix('.html').removesuffix('/index').rstrip('/')+'/'
        data = index(user)
        children = [v for v in data.values() if unquote(document_url(v['filePath'])).removeprefix('/kb/').startswith(folder)]
        if children:
            access.audit(request,user,'knowledge_list',folder)
            body = '<ul>'+''.join('<li><a class="internal" href="'+html.escape(document_url(v['filePath']),quote=True)+'">'+html.escape(v['title'])+'</a></li>' for v in children)+'</ul>'
            return HTMLResponse(page(Path(folder.rstrip('/')).name,body,data=data,slug=folder+'index'),headers=headers)
    if len(targets) != 1: raise HTTPException(404, "资料不存在或地址不唯一")
    rel, p = targets[0]
    access.require(user, request, rel)
    allowed, wait = ratelimit.hit('kb-read:'+user['id'],limit=120,window_seconds=60)
    if not allowed:
        access.audit(request,user,'knowledge_read','knowledge','denied','rate_limit')
        raise HTTPException(429,'资料读取过于频繁，请稍后再试',headers={'Retry-After':str(wait)})
    if p.suffix.lower() in {'.md', '.pptx'} and request.query_params.get("download") != "1":
        text = document_text(p)
        if not auth.is_admin(user): text = redact_contacts(text)
        data = index(user)
        body = render_markdown(text, data)
        download = ""
        if access.has(user, rel, "export"):
            download = '<p><a href="?download=1">下载原文</a></p>'
        if access.has(user, rel, "edit"):
            download += '<p><a href="/editor?path=' + quote(rel, safe='') + '">打开词条编辑器</a></p>'
        meta, _ = dv.parse_fm(text.replace('\r\n','\n'))
        slug = unquote(document_url(rel).removeprefix('/kb/'))
        return HTMLResponse(page(meta.get('title') or p.stem, download + body, data=data, slug=slug, meta=meta), headers=headers)
    if p.suffix.lower() in {'.png','.jpg','.jpeg','.webp','.gif','.avif'} and request.query_params.get('download') != '1':
        return FileResponse(p, media_type=mimetypes.guess_type(p.name)[0],headers=headers)
    access.require(user, request, rel, "export")
    if p.suffix.lower() == '.md' and not auth.is_admin(user):
        from fastapi.responses import Response
        return Response(redact_contacts(document_text(p)), media_type='text/plain; charset=utf-8', headers={**headers, 'Content-Disposition': "attachment; filename*=UTF-8''"+quote(p.name, safe='')})
    return FileResponse(p, filename=p.name, media_type="application/octet-stream", headers=headers)

def resolve_link(target, visible):
    target = target.removesuffix('.md')
    exact = [k for k,v in visible.items() if v['filePath'].removesuffix('.md') == target]
    if len(exact) == 1: return exact[0]
    matches = [k for k,v in visible.items() if Path(v['filePath']).stem == target or target in v.get('metadata',{}).get('aliases',[])]
    return matches[0] if len(matches) == 1 else None


def query_table(query, visible):
    # Reject unsupported clauses rather than silently dropping filters.
    for line in query.strip().splitlines():
        if not re.fullmatch(r'\s*(?:(?:TABLE|LIST)\b.*|FROM\s+"[^"]+"|WHERE\s+\w+\s*(?:!=|=)\s*"[^"]*"|GROUP\s+BY\s+\w+|SORT\s+[\w.]+(?:\s+(?:ASC|DESC))?|LIMIT\s+\d+)\s*',line,re.I):
            return '（此查询语法暂不支持，请联系管理员调整。）'
    projection = SimpleNamespace(pages={},stem=defaultdict(list),alias=defaultdict(list),inlinks=defaultdict(set))
    for item in visible.values():
        rel = item['filePath']; stem = Path(rel).stem
        projection.pages[rel] = {'stem':stem,'dir':str(Path(rel).parent).replace('\\','/'),'fm':item.get('metadata',{}),'title':item['title']}
        projection.stem[dv.norm(stem)].append(rel)
    for item in visible.values():
        for link in item.get('links',[]):
            if link in visible: projection.inlinks[visible[link]['filePath']].add(item['filePath'])
    rendered = dv.render_dataview(projection,query)
    # Keep exact paths when duplicate document names exist.
    for rel, item in projection.pages.items():
        if len(projection.stem[dv.norm(item['stem'])]) == 1:
            rendered = rendered.replace('[['+item['stem']+']]', '[['+rel.removesuffix('.md')+'|'+item['title']+']]')
    return rendered


def page(title, body, *, data=None, slug='index', meta=None):
    data, meta = data or {}, meta or {}
    esc = lambda value: html.escape(str(value),quote=True)
    toc = []
    for level, ident, label in re.findall(r'<h([1-6]) id="([^"]+)">(.*?)</h\1>',body,re.S):
        label = re.sub('<[^>]+>', '', label)
        toc.append('<li class="depth-'+str(int(level)-1)+'"><a href="#'+ident+'">'+label+'</a></li>')
    toc_html = '<button class="toc-header" type="button"><h3>目录</h3></button><ul class="toc-content overflow">'+''.join(toc)+'</ul>'
    properties = ''.join('<div class="kb-property"><span>'+esc(k)+'</span><span>'+esc('、'.join(map(str,v)) if isinstance(v,list) else v)+'</span></div>' for k,v in meta.items() if k in {'description','tags','aliases','date','industry','role','type'})
    header = '<div class="popover-hint"><h1 class="article-title">'+esc(title)+'</h1>'+('<div class="kb-properties">'+properties+'</div>' if properties else '')+'</div>'
    back = ''.join('<li><a class="internal" href="'+esc(document_url(v['filePath']))+'">'+esc(v['title'])+'</a></li>' for v in data.values() if slug in v.get('links',[]))
    footer = '<section class="backlinks"><h3>反向链接</h3>'+('<ul>'+back+'</ul>' if back else '<p>暂无反向链接</p>')+'</section>'
    shell = (Path(__file__).parent/'kb_ui/shell.html').read_text(encoding='utf-8')
    values = {'TITLE':esc(title),'SLUG':esc(slug),'HEADER':header,'BODY':'<div class="markdown-preview-view markdown-rendered">'+body+'</div>','TOC':toc_html,'BACKLINKS':footer}
    # One substitution pass: document text containing placeholder syntax is inert.
    shell = re.sub(r'@@(TITLE|SLUG|HEADER|BODY|TOC|BACKLINKS)@@', lambda m:values[m.group(1)], shell)
    return shell.replace('</head>','<link rel="stylesheet" href="/knowledge.css"></head>').replace('</article>', '</article>'+footer)
