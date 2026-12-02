"""一条命令完成：vault 同步 -> 构建到临时目录 -> 原子替换 public。

为什么不在 public 上直接构建：构建中途被打断（重启服务、Ctrl+C、Quartz 崩溃）
会把 public 清空一半，知识库直接 404。现在先建到 public.next，成功后再整体换上去，
任何一个环节失败，旧的 public 都保持原样。
"""

import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

BASE = Path(__file__).resolve().parent.parent


sys.path.insert(0, str(BASE / "server"))
from envutil import load_env  # noqa: E402

# 必须在 import sync_content 之前读 .env：sync_content 在模块导入时就读 VAULT。
load_env(BASE / "server" / ".env")
sys.path.insert(0, str(Path(__file__).parent))

import sync_content  # noqa: E402

PUBLIC = BASE / "public"
PUBLIC_NEXT = BASE / "public.next"
PUBLIC_OLD = BASE / "public.old"
CONTENT = Path(os.getenv("CONTENT_DIR") or (BASE / "content"))
QUARTZ = BASE / "quartz"


def _find_node() -> str | None:
    """按 NODE_BIN → PATH → 常见安装位置找 node；找不到就明确报错，别拿本机路径硬试。"""
    candidates = [
        os.getenv("NODE_BIN"),
        shutil.which("node"),
        r"C:\Program Files\nodejs\node.exe",
    ]
    for c in candidates:
        if c and Path(c).is_file():
            return c
    return None


NODE = _find_node()


def clean_output(directory: Path = None):
    """清空输出目录的内容，但保留目录本身。

    系统安全策略会拦截「删除目录」的回收站操作，所以不能 rmtree 整个目录；
    逐个删除文件是可行的。Quartz 侧的清理则通过 QUARTZ_SKIP_CLEAN 跳过。
    """
    directory = directory or PUBLIC
    if not directory.exists():
        directory.mkdir(parents=True)
        return 0
    count = 0
    for root, dirs, files in os.walk(directory, topdown=False):
        for f in files:
            try:
                os.unlink(os.path.join(root, f))
                count += 1
            except OSError:
                pass
        for d in dirs:
            try:
                os.rmdir(os.path.join(root, d))
            except OSError:
                pass
    return count


META_FILE = BASE / "_tools" / ".build-meta.json"


def _last_page_count() -> int:
    try:
        import json

        return int(json.loads(META_FILE.read_text(encoding="utf-8")).get("pages", 0))
    except Exception:
        return 0


def _save_page_count(pages: int) -> None:
    try:
        import json

        META_FILE.write_text(json.dumps({"pages": pages}), encoding="utf-8")
    except OSError:
        pass


def swap_output() -> int:
    """把 public.next 换成 public：先备份旧的，再整体改名，最后删旧的。

    站点在切换瞬间只会看到「旧目录」或「新目录」，不会看到空目录。
    """
    if PUBLIC_OLD.exists():
        shutil.rmtree(PUBLIC_OLD, ignore_errors=True)
    moved_old = False
    if PUBLIC.exists():
        os.replace(PUBLIC, PUBLIC_OLD)
        moved_old = True
    try:
        os.replace(PUBLIC_NEXT, PUBLIC)
    except OSError:
        # 第二步失败：把旧站点放回去，别让 /kb 变成 404
        if moved_old and PUBLIC_OLD.exists() and not PUBLIC.exists():
            os.replace(PUBLIC_OLD, PUBLIC)
        raise
    removed = 0
    if PUBLIC_OLD.exists():
        for root, dirs, files in os.walk(PUBLIC_OLD, topdown=False):
            removed += len(files)
        shutil.rmtree(PUBLIC_OLD, ignore_errors=True)
    return removed


IMG_TAG_PATTERN = re.compile(r'(href|src)="((?:\.\./)+)([^"]*)"')


def rewrite_asset_paths(root: Path, prefix: str = "/kb") -> int:
    """把深层的相对资源路径改成带前缀的绝对路径。

    Quartz 生成的 CSS/JS 引用是按 slug 深度算的相对路径（如 ../../index-xxx.css）。
    一旦整个站点挂到 /kb 子路径下，这个相对路径就会退到站点根，导致 404。
    构建后统一重写成 /kb/xxx，静态站就不再依赖当前 URL 深度。
    """
    count = 0
    for p in root.rglob("*.html"):
        text = p.read_text(encoding="utf-8")
        new = IMG_TAG_PATTERN.sub(lambda m: f'{m.group(1)}="{prefix}/{m.group(3)}"', text)
        if new != text:
            p.write_text(new, encoding="utf-8")
            count += 1
    return count


def copy_vendor(root: Path) -> int:
    """把图谱要用的本地库复制进产物，避免运行时再走 CDN。"""
    src = BASE / "_tools" / "vendor"
    if not src.exists():
        return 0
    dest = root / "static" / "vendor"
    dest.mkdir(parents=True, exist_ok=True)
    n = 0
    for f in src.glob("*.js"):
        shutil.copy2(f, dest / f.name)
        n += 1
    return n


def apply_site_base_url(root: Path) -> int:
    """把产物里的本机地址换成 SITE_BASE_URL（部署用），并写 CNAME。"""
    base = (os.getenv("SITE_BASE_URL") or "").strip().rstrip("/")
    if not base:
        return 0
    if not base.startswith(("http://", "https://")):
        base = "https://" + base
    new_kb = base if base.endswith("/kb") else base + "/kb"
    site = base[:-3] if base.endswith("/kb") else base
    old_bits = [
        "https://127.0.0.1:3200/kb", "http://127.0.0.1:3200/kb", "127.0.0.1:3200/kb",
        "https://127.0.0.1:3200", "http://127.0.0.1:3200", "127.0.0.1:3200",
    ]
    changed = 0
    for p in list(root.rglob("*.html")) + list(root.rglob("*.xml")) + list(root.rglob("*.json")):
        try:
            text = p.read_text(encoding="utf-8")
        except OSError:
            continue
        new = text
        for old in old_bits:
            if old in new:
                target = new_kb if old.endswith("/kb") else site
                new = new.replace(old, target)
        if new != text:
            p.write_text(new, encoding="utf-8")
            changed += 1
    host = base.split("://", 1)[-1].split("/", 1)[0]
    try:
        (root / "CNAME").write_text(host + "\n", encoding="utf-8")
    except OSError:
        pass
    return changed


def check_vendor(root: Path) -> list[str]:
    """图谱依赖必须复制成功，否则图谱会静默空白。"""
    vendor = root / "static" / "vendor"
    missing = []
    for name in ("d3.min.js", "pixi.min.js"):
        f = vendor / name
        if not f.exists() or f.stat().st_size == 0:
            missing.append(name)
    return missing


def sync_member_rows():
    """vault 里的人物页 → members 表。放进构建里，保证入库/编辑后成员列表同步。"""
    script = BASE / "server" / "sync_members.py"
    if not script.exists():
        return
    try:
        r = subprocess.run(
            [sys.executable, str(script)],
            cwd=str(BASE / "server"),
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180,
        )
        lines = (r.stdout or "").strip().splitlines()
        if lines:
            print("  " + lines[-1])
        if r.returncode != 0:
            print("  [warn] 成员同步失败：" + (r.stderr or "")[-200:])
    except Exception as e:  # 同步失败不该阻断建站
        print(f"  [warn] 成员同步异常：{e}")


def main():
    if NODE is None:
        print("找不到 node：请安装 Node.js 22+，或在 server/.env 里设置 NODE_BIN=/path/to/node")
        sys.exit(2)

    print("[1/5] 同步 vault -> content")
    sync_content.main()
    print("  [成员档案 -> 数据库]")
    sync_member_rows()

    print("[2/5] 准备临时输出目录 public.next")
    print(f"  removed {clean_output(PUBLIC_NEXT)} files")

    print("[3/5] 构建到 public.next")
    env = dict(os.environ, QUARTZ_SKIP_CLEAN="1")
    script = QUARTZ / "quartz" / "bootstrap-cli.mjs"
    r = subprocess.run(
        [NODE, str(script), "build", "-d", os.fspath(CONTENT), "-o", os.fspath(PUBLIC_NEXT)],
        cwd=QUARTZ,
        env=env,
    )
    if r.returncode != 0:
        print("build failed，旧的知识库保持不动")
        sys.exit(1)

    print("[4/5] 重写资源路径 -> /kb")
    n = rewrite_asset_paths(PUBLIC_NEXT)
    site = apply_site_base_url(PUBLIC_NEXT)
    if site:
        print(f"  site base url applied to {site} files")

    print("[5/5] 复制本地依赖 + 替换 public")
    v = copy_vendor(PUBLIC_NEXT)
    missing = check_vendor(PUBLIC_NEXT)
    if missing:
        print(f"  [warn] 图谱依赖缺失：{missing}（图谱可能不显示）")
    html = len(list(PUBLIC_NEXT.rglob("*.html")))
    last = _last_page_count()
    if html < 5 or not (PUBLIC_NEXT / "index.html").exists():
        print(f"构建产物不完整（{html} 页），放弃替换，旧的知识库保持不动")
        sys.exit(1)
    if last and html < last * 0.8:
        print(f"页数从 {last} 掉到 {html}（超过 20%），疑似配置错误，放弃替换")
        sys.exit(1)
    swap_output()
    _save_page_count(html)
    print(f"done: {n} html rewritten, {v} vendor files, {html} pages total in {PUBLIC}")


if __name__ == "__main__":
    main()

