import asyncio
import logging
import secrets
import request_guard
import ratelimit
import json
import html
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

import auth
import bootstrap
import db
import legal_service as legal
from routers import legal_router
from routers import announcements, admin, ask, auth_router, checkin, ingest, life, match, members, needs, notifications, report, wiki, security

BASE_DIR = Path(__file__).parent.parent
WEB_DIR = BASE_DIR / "web"
PUBLIC_DIR = BASE_DIR / "public"


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    seeded = bootstrap.ensure_seed_accounts()
    if seeded:
        print("\n[首次启动] 已创建初始账号：")
        for line in seeded:
            print("  " + line)
        print("  管理员已使用配置的初始密码\n")
    yield


# 生产默认关闭交互式文档：/docs、/redoc、/openapi.json 会把全部接口暴露给公网。
# 本地调试需要时设 ENABLE_DOCS=1。
_DOCS_ON = os.getenv("ENABLE_DOCS", "").strip().lower() in ("1", "true", "yes", "on")
app = FastAPI(
    title="知合 · AI 私域知识中枢 API",
    version="0.2.0",
    lifespan=lifespan,
    docs_url="/docs" if _DOCS_ON else None,
    redoc_url="/redoc" if _DOCS_ON else None,
    openapi_url="/openapi.json" if _DOCS_ON else None,
)

# 同源部署不需要 CORS。只有把前端单独跑在别的端口时才设置 ALLOWED_ORIGINS。
_origins = [x.strip() for x in os.getenv("ALLOWED_ORIGINS", "").split(",") if x.strip()]
if _origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_origins,
        allow_credentials=True,     # cookie 会话必须开这个，且 origin 不能是 *
        allow_methods=["*"],
        allow_headers=["*"],
    )

app.include_router(auth_router.router)
app.include_router(legal_router.router)
app.include_router(admin.router)
app.include_router(announcements.router)
app.include_router(members.router)
app.include_router(needs.router)
app.include_router(match.router)
app.include_router(ingest.router)
app.include_router(report.router)
app.include_router(ask.router)
app.include_router(wiki.router)
app.include_router(checkin.router)
app.include_router(notifications.router)
app.include_router(life.router)
app.include_router(security.router)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """给所有响应补基础安全头。

    社区应用保留既有内联脚本；知识库只运行随代码发布的外部脚本。
    知识库正文禁止原始 HTML，且不开放 unsafe-inline / unsafe-eval。
    """
    import access
    from urllib.parse import urlsplit
    user = auth.optional_user(request)
    # Sharing the same budget across aliases stops bypassing the page limit via
    # editor/history endpoints. The process-local limiter matches this deployment.
    if user and request.method == 'GET' and request.url.path.startswith('/api/wiki/'):
        allowed, wait = ratelimit.hit('kb-read:'+user['id'],limit=120,window_seconds=60)
        if not allowed:
            access.audit(request,user,'knowledge_read',request.url.path,'denied','rate_limit')
            return JSONResponse({'detail':'资料读取过于频繁，请稍后再试'},status_code=429,
                                headers={'Retry-After':str(wait),'Cache-Control':'private, no-store'})
    if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        origin = request.headers.get("origin")
        if origin and urlsplit(origin).netloc != request.url.netloc:
            return JSONResponse({"detail": "不允许跨站写入请求"}, status_code=403)
        if request.headers.get("sec-fetch-site") == "cross-site":
            return JSONResponse({"detail": "不允许跨站写入请求"}, status_code=403)
        try:
            length = int(request.headers.get("content-length") or 0)
        except ValueError:
            return JSONResponse({"detail": "请求长度无效"}, status_code=400)
        if length < 0 or length > 2_000_000:
            return JSONResponse({"detail": "请求内容过大"}, status_code=413)
        chunks, received = [], 0
        async for chunk in request.stream():
            received += len(chunk)
            if received > 2_000_000:
                return JSONResponse({"detail": "请求内容过大"}, status_code=413)
            chunks.append(chunk)
        request._body = b"".join(chunks)
    trace_id = secrets.token_hex(8)
    request_guard.TRACE_ID.set(trace_id)
    try:
        # Existing sessions must also confirm new terms. Static resources and
        # legal/account recovery endpoints remain reachable without acceptance.
        path = request.url.path
        exempt = path in {'/api/health', '/api/auth/me', '/api/auth/login', '/api/auth/register',
                          '/api/auth/logout', '/api/auth/reset-password', '/api/auth/change-password'} or path.startswith('/api/legal/')
        protected_page = path in {'/', '/index.html', '/admin', '/admin.html', '/security', '/security.html', '/editor', '/card', '/card.html'} or path.startswith(('/kb', '/checkin/'))
        if user and not exempt and (path.startswith('/api/') or protected_page) and not legal.has_accepted(user):
            if protected_page:
                return RedirectResponse('/legal/confirm?next=' + quote(path + ('?' + request.url.query if request.url.query else ''), safe=''),
                                        status_code=303, headers={'Cache-Control': 'private, no-store'})
            return JSONResponse({'detail': '请先阅读并确认当前服务条款', 'code': 'LEGAL_CONSENT_REQUIRED'},
                                status_code=403, headers={'Cache-Control': 'private, no-store', 'X-Request-ID': trace_id})
        if request.method == 'POST' and request.url.path in request_guard.AI_PATHS:
            if not user:
                raise HTTPException(401, '请先登录')
            if request.url.path in request_guard.ADMIN_AI and not auth.is_admin(user):
                raise HTTPException(403, '需要管理员权限')
            with request_guard.admit(user['id']):
                resp = await call_next(request)
        else:
            if request.url.path.startswith('/api/checkin/token/') or request.url.path in ('/api/checkin/name','/api/checkin/self'):
                allowed, wait = ratelimit.hit('checkin-public:'+str(request.client.host if request.client else ''), 120, 60)
                if not allowed:
                    raise HTTPException(429, '访问过于频繁，请稍后重试', headers={'Retry-After': str(wait)})
            if user and request.method in {'POST','PUT','PATCH','DELETE'} and request.url.path.startswith(('/api/ingest','/api/wiki','/api/members','/api/checkin','/api/report')):
                allowed, wait = ratelimit.hit('content-write:'+user['id'], 60, 60)
                if not allowed:
                    raise HTTPException(429, '操作过于频繁，请稍后重试', headers={'Retry-After':str(wait)})
            resp = await call_next(request)
    except HTTPException as exc:
        resp = JSONResponse({'detail': exc.detail}, status_code=exc.status_code, headers=exc.headers)
    except Exception as exc:
        # Do not log bodies, tokens, exception messages or upstream responses.
        logging.getLogger('zhihe.errors').error('request_failed trace=%s type=%s',trace_id,type(exc).__name__)
        resp = JSONResponse({'detail':'服务暂时无法完成操作，请稍后重试'},status_code=500)
    if resp.status_code >= 500 and request.url.path.startswith('/api/'):
        logging.getLogger('zhihe.errors').error('request_error trace=%s status=%s',trace_id,resp.status_code)
        resp = JSONResponse({'detail':'服务暂时不可用，请联系管理员并提供追踪编号 '+trace_id,'request_id':trace_id},status_code=resp.status_code)
    resp.headers['X-Request-ID'] = trace_id
    if request.url.path.startswith("/api/") and request.url.path != "/api/health":
        resource = request.url.path
        if "/token/" in resource:
            resource = resource.split("/token/")[0] + "/token/[redacted]"
        if request.query_params.get("path"):
            resource += ":" + request.query_params["path"][:500]
        access.audit(request, user, request.method, resource,
                     "allowed" if resp.status_code < 400 else "denied", str(resp.status_code))
    if request.url.path.startswith(("/api/", "/kb", "/card", "/security", "/admin", "/legal")):
        resp.headers["Cache-Control"] = "private, no-store"
        resp.headers["Vary"] = "Cookie"
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "no-referrer")
    # Quartz 采用 PixiJS 官方 CSP 兼容实现，不需要 unsafe-eval。
    script_src = "script-src 'self' 'unsafe-inline'"
    if request.url.path.startswith("/kb"):
        script_src = "script-src 'self'; worker-src 'self' blob:"
    resp.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
        f"{script_src}; font-src 'self' data:; connect-src 'self'; "
        "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    )
    return resp


@app.get("/api/health")
def health(request: Request):
    """对外只报存活；本机运维检查（127.0.0.1）才带统计数字。"""
    is_local = bool(request.client and request.client.host in ("127.0.0.1", "::1"))
    if not is_local:
        return {"ok": True}
    conn = db.get_conn()
    try:
        stats = {
            "members": conn.execute("SELECT COUNT(*) c FROM members").fetchone()["c"],
            "needs": conn.execute("SELECT COUNT(*) c FROM needs").fetchone()["c"],
            "users": conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"],
        }
    finally:
        conn.close()
    return {"ok": True, "stats": stats}


# 知识库正文、索引和附件统一由后端执行当前用户权限。
@app.get("/kb")
def kb_root_redirect():
    return RedirectResponse(url="/kb/", status_code=307)


def _safe_public_file(rel: str) -> Path | None:
    """把 /kb/ 后面的路径解析成 public/ 内的真实文件；越界一律返回 None。

    不能只做字符串拼接：/kb/../server/.env 这种原始路径会把 .env、app.db 直接读出去。
    """
    rel = (rel or "").strip("/")
    if not rel:
        rel = "index.html"
    # 拒绝 .. 段、反斜杠、盘符、NUL：这些在任何平台上都不该出现在 KB 资源路径里
    if "\x00" in rel or "\\" in rel or rel.startswith("/") or re.match(r"^[A-Za-z]:", rel):
        return None
    if any(part in ("..", ".") for part in rel.split("/")):
        return None
    root = PUBLIC_DIR.resolve()
    for cand in (PUBLIC_DIR / rel, PUBLIC_DIR / f"{rel}.html", PUBLIC_DIR / rel / "index.html"):
        try:
            target = cand.resolve()
        except OSError:
            continue
        if root not in target.parents and target != root:
            continue
        if target.is_file():
            return target
    return None


@app.get("/kb/{full_path:path}")
def serve_kb(full_path: str, request: Request):
    import knowledge
    return knowledge.serve(full_path, request)


def _page_login(request: Request, path: str) -> RedirectResponse | None:
    user = auth.optional_user(request)
    if not user:
        return RedirectResponse(url=f"./?next={quote(path, safe='')}", status_code=302)
    if not auth.is_admin(user):
        raise HTTPException(403, "只有管理员能打开这个页面")
    return None


@app.get("/security")
@app.get("/security.html")
def security_page(request: Request):
    redirect = _page_login(request, "/security")
    if not redirect and not auth.is_superadmin(auth.optional_user(request)):
        raise HTTPException(403, "权限与安全仅限超级管理员")
    return redirect or FileResponse(WEB_DIR / "security.html")


@app.get("/admin.html")
@app.get("/admin")
def admin_page(request: Request):
    """管理台是独立页面（表格密度和社区端完全不同），走单独入口。"""
    redirect = _page_login(request, "/admin")
    if redirect:
        return redirect
    p = WEB_DIR / "admin.html"
    if not p.exists():
        raise HTTPException(404, "管理台还没建好")
    return FileResponse(p)


@app.get("/editor")
def editor_page(request: Request):
    """词条编辑是社区 SPA 的一个视图；给个干净 URL，知识库页面的「编辑本页」会跳过来。"""
    user = auth.optional_user(request)
    if user and not auth.is_admin(user):
        raise HTTPException(403, "词条编辑仅限管理员")
    redirect = None if user else RedirectResponse("/?next=/editor", status_code=302)
    if redirect:
        return redirect
    p = WEB_DIR / "index.html"
    if not p.exists():
        raise HTTPException(404, "前端还没建好")
    return FileResponse(p)


@app.get("/card.html")
def card_html_alias(request: Request):
    """静态目录里也有 card.html，绕开 /card 直接访问时必须回到有登录校验的入口。"""
    q = f"?{request.url.query}" if request.url.query else ""
    return RedirectResponse(url=f"./card{q}", status_code=302)


def _card_target(request: Request) -> str:
    """未登录时要记住的原始地址（含可能存在的子路径前缀），登录后回跳用。"""
    path = request.url.path                      # 根部署是 /card，子路径可能是 /zhihe/card
    base = path[: -len("/card")] if path.endswith("/card") else ""
    q = f"?{request.url.query}" if request.url.query else ""
    return f"{base}/card{q}"


def _card_member(request: Request, user: dict) -> dict | None:
    """名片页要展示的成员：?m= 指定的人，缺省是自己。私密档案对非本人/非管理员不返回。"""
    target = request.query_params.get("m") or user.get("member_id") or ""
    if not target:
        return None
    conn = db.get_conn()
    row = conn.execute("SELECT * FROM members WHERE id=?", (target,)).fetchone()
    conn.close()
    if not row:
        return None
    from routers.members import _filter
    m = _filter(row, user)
    is_self = user.get("member_id") == m["id"]
    if m.get("visibility") == "private" and not is_self and not auth.is_admin(user):
        return None
    if not is_self and not auth.is_admin(user):
        # 名片只展示身份信息，不把整行（含 contact）交给页面
        for key in ("contact", "user_edited", "source_path"):
            m.pop(key, None)
    return m


def _card_meta(member: dict | None) -> str:
    """分享到微信/钉钉时的预览信息（OG 标签）。没有成员也要给一份保底文案。"""
    if member:
        name = member.get("name") or "成员"
        title = f"{name} · 知合数字名片"
        bits = [member.get("role"), member.get("company"), member.get("industry")]
        desc = member.get("bio") or " · ".join(b for b in bits if b)
    else:
        title = "知合 · 数字名片"
        desc = "知合社区成员数字名片，登录后查看。"
    desc = " ".join(str(desc).split())[:120]
    e = html.escape
    return "\n".join([
        '<meta property="og:type" content="profile">',
        '<meta property="og:site_name" content="知合 · AI 私域知识中枢">',
        f'<meta property="og:title" content="{e(title)}">',
        f'<meta property="og:description" content="{e(desc)}">',
        f'<meta name="description" content="{e(desc)}">',
    ])


@app.get("/card")
def card_page(request: Request):
    """数字名片只对登录成员可见。未登录回登录页，并带上 next 让登录后跳回来。"""
    user = auth.optional_user(request)
    if not user:
        target = _card_target(request)
        return RedirectResponse(url=f"./?next={quote(target, safe='')}", status_code=302)

    p = WEB_DIR / "card.html"
    if not p.exists():
        raise HTTPException(404, "名片页还没建好")

    page = p.read_text(encoding="utf-8")
    member = _card_member(request, user)
    if member:
        name = html.escape(member.get("name") or "成员")
        page = page.replace("<title>知合 · 数字名片</title>",
                            f"<title>{name} · 知合数字名片</title>", 1)
    page = page.replace("</head>", _card_meta(member) + "\n</head>", 1)
    return HTMLResponse(page)


@app.get("/checkin/{token}")
def checkin_page(token: str):
    """线下签到页：独立轻页面，登录/签到走 /api/checkin/*。"""
    p = WEB_DIR / "checkin.html"
    if not p.exists():
        raise HTTPException(404, "签到页还没建好")
    return FileResponse(p)


class PublicWebFiles(StaticFiles):
    """Explicit publication list: accidentally copied data never becomes public."""
    FILES = {'index.html','checkin.html','style.css','auth.css','favicon.svg',
             'admin.js','card.js','card-core.js','security.js','security.css',
             'knowledge.css','vendor/qrcode.min.js','legal.js','legal.css','legal-confirm.js'}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.published = set(self.FILES)
        manifest = Path(self.directory) / 'assets-manifest.json'
        if manifest.exists():
            self.published.update(p for p in json.loads(manifest.read_text(encoding='utf-8'))
                                  if re.fullmatch(r'assets/[a-z-]+\.[a-f0-9]{12}\.js', p))

    async def get_response(self,path,scope):
        # Starlette normalizes nested paths with the host OS separator.
        path = path.replace(os.sep, '/')
        path = 'index.html' if path in ('','.','/') else path
        if path not in self.published:
            raise HTTPException(404,'文件不存在')
        return await super().get_response(path,scope)


if WEB_DIR.exists():
    app.mount("/", PublicWebFiles(directory=WEB_DIR, html=True), name="web")

