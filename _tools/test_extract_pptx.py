"""extract_pptx 与 sync_content.write_pptx_pages 的自测。

不依赖 pytest，也不往项目里写任何东西（临时文件都放系统 temp 目录）：
1) 用 zipfile 现场造一个 3 页的最小 pptx（中文标题 + 要点），断言页数/标题/正文；
2) 断言标题优先取 title/ctrTitle 占位符，没有占位符时退回该页第一条文本；
3) 断言单页超长截断、空页、坏包、文件不存在都不会崩；
4) 在临时目录里跑一次 sync_content.write_pptx_pages，校验生成的 Markdown 结构；
5) 对真实 vault 里 53MB 的 PPT 跑一次，断言页数 > 0 并打印页数/首页标题/耗时。

运行：python _tools/test_extract_pptx.py
退出码 0 = 全过，1 = 有失败。
"""

import os
import sys
import tempfile
import time
import zipfile
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

BASE_DIR = Path(__file__).resolve().parent.parent
TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))

import extract_pptx  # noqa: E402  （要先把 _tools 放进 sys.path）
import sync_content  # noqa: E402  （import 不会执行 main）

# 真实 vault 里的那份 53MB PPT（只读，不复制、不修改）
VAULT = Path(os.getenv("VAULT_PATH") or (BASE_DIR / "vault")).expanduser()
REAL_PPTX = VAULT / "raw" / "03-slides" / "AI-Short-Drama.pptx"

# 断言计数
_PASS = 0
_FAILS = []


def check(name, cond, detail=""):
    """记录一条断言结果。"""
    global _PASS
    if cond:
        _PASS += 1
        print(f"[OK]   {name}")
    else:
        _FAILS.append(name)
        print(f"[FAIL] {name}" + (f"  -> {detail}" if detail else ""))


# ---------------------------------------------------------------- 造最小 pptx

_NS_DECL = (
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
)

_CONTENT_TYPES = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    '<Default Extension="xml" ContentType="application/xml"/>'
    '<Override PartName="/ppt/presentation.xml" '
    'ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
    + "".join(
        '<Override PartName="/ppt/slides/slide%d.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' % i
        for i in (1, 2, 3)
    )
    + "</Types>"
)

_ROOT_RELS = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    '<Relationship Id="rId1" '
    'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
    'Target="ppt/presentation.xml"/>'
    "</Relationships>"
)

_PRESENTATION = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    "<p:presentation %s><p:sldIdLst>"
    '<p:sldId id="256" r:id="rId2"/>'
    '<p:sldId id="257" r:id="rId3"/>'
    '<p:sldId id="258" r:id="rId4"/>'
    '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>' % _NS_DECL
)

_PRESENTATION_RELS = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + "".join(
        '<Relationship Id="rId%d" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" '
        'Target="slides/slide%d.xml"/>' % (i + 1, i)
        for i in (1, 2, 3)
    )
    + "</Relationships>"
)


def _shape(paragraphs, ph_type=None, no_placeholder=False, sid=2):
    """拼一个 p:sp 形状。

    ph_type=None + no_placeholder=False -> 正文占位符（p:ph 无 type）
    ph_type="title"/"ctrTitle"         -> 标题占位符
    no_placeholder=True                -> 普通文本框（很多发布会 PPT 就是这种）
    """
    if no_placeholder:
        nv_pr = "<p:nvPr/>"
    elif ph_type:
        nv_pr = '<p:nvPr><p:ph type="%s"/></p:nvPr>' % ph_type
    else:
        nv_pr = "<p:nvPr><p:ph/></p:nvPr>"
    runs = "".join(
        "<a:p><a:r><a:t>%s</a:t></a:r></a:p>" % p for p in paragraphs
    )
    return (
        '<p:sp><p:nvSpPr><p:cNvPr id="%d" name="形状%d"/><p:cNvSpPr/>%s</p:nvSpPr>'
        "<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>%s</p:txBody></p:sp>"
        % (sid, sid, nv_pr, runs)
    )


def _slide_xml(shapes):
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        "<p:sld %s><p:cSld><p:spTree>"
        '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
        "<p:grpSpPr/>%s</p:spTree></p:cSld></p:sld>" % (_NS_DECL, "".join(shapes))
    )


# 三页的最小稿子：
#   第 1 页：标准 title + 正文占位符
#   第 2 页：正文形状在前、ctrTitle 在后（验证标题不是「第一个非空文本」）
#   第 3 页：完全没有占位符，标题退回第一条文本
_SLIDE_1 = _slide_xml(
    [
        _shape(["AI短剧：第一页标题"], ph_type="title", sid=2),
        _shape(["要点一：生成能力", "要点二：制作门槛"], sid=3),
    ]
)
_SLIDE_2 = _slide_xml(
    [
        _shape(["正文先出现", "标题其实在后面"], sid=2),
        _shape(["第二页标题"], ph_type="ctrTitle", sid=3),
    ]
)
_SLIDE_3 = _slide_xml(
    [
        _shape(["第三页没有占位符", "兜底取这一行"], no_placeholder=True, sid=2),
    ]
)


def build_min_pptx(dest):
    """现场写一个 3 页 pptx。

    故意不写 ppt/slides/_rels/*.rels，用来验证「缺 rels 也能解析」。
    """
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", _CONTENT_TYPES)
        zf.writestr("_rels/.rels", _ROOT_RELS)
        zf.writestr("ppt/presentation.xml", _PRESENTATION)
        zf.writestr("ppt/_rels/presentation.xml.rels", _PRESENTATION_RELS)
        zf.writestr("ppt/slides/slide1.xml", _SLIDE_1)
        zf.writestr("ppt/slides/slide2.xml", _SLIDE_2)
        zf.writestr("ppt/slides/slide3.xml", _SLIDE_3)
    return dest


# ---------------------------------------------------------------- 1. 最小稿子

def test_min_pptx(tmp):
    pptx = build_min_pptx(Path(tmp) / "最小演示.pptx")
    slides = extract_pptx.extract_slides(pptx)

    check("3 页稿子提取出 3 页", len(slides) == 3, f"实际 {len(slides)} 页")
    check("页序是 1..3", [s["no"] for s in slides] == [1, 2, 3], str([s["no"] for s in slides]))
    check("第 1 页取 title 占位符", slides[0]["title"] == "AI短剧：第一页标题", slides[0]["title"])
    check("第 1 页正文两段都收到", slides[0]["lines"] == ["AI短剧：第一页标题", "要点一：生成能力", "要点二：制作门槛"], str(slides[0]["lines"]))
    check("第 2 页取 ctrTitle 占位符（不是第一条文本）", slides[1]["title"] == "第二页标题", slides[1]["title"])
    check("第 2 页正文保留在 lines 里", "正文先出现" in slides[1]["lines"], str(slides[1]["lines"]))
    check("第 3 页无占位符时退回第一条文本", slides[2]["title"] == "第三页没有占位符", slides[2]["title"])
    check("第 3 页 lines 完整", slides[2]["lines"] == ["第三页没有占位符", "兜底取这一行"], str(slides[2]["lines"]))


# ---------------------------------------------------------------- 2. 渲染

def test_render():
    slides = [
        {"no": 1, "title": "一", "lines": ["一", "正文甲", "正文乙"]},
        {"no": 2, "title": "", "lines": []},
        {"no": 3, "title": "三", "lines": ["啊" * 3000]},
    ]
    md = extract_pptx.render_markdown(slides, "演示", r"raw\03-slides\演示.pptx")

    check("frontmatter title 正确", 'title: "演示 · 幻灯片文字稿"' in md, md[:120])
    check("frontmatter tags 正确", "tags: [幻灯片]" in md, md[:120])
    check("文件以 --- 收尾 frontmatter", md.startswith("---\ntitle: "), md[:40])
    check("引用行含页数与原件路径",
          "> 本页由 _tools/extract_pptx.py 从 PPT 自动提取，共 3 页。原件：/kb/raw/03-slides/演示.pptx" in md,
          md[:400])
    check("页标题带页序", "## 第 1 页 · 一" in md and "## 第 3 页 · 三" in md)
    check("标题重复的首行从正文去掉", md.count("一") == 1, str(md.count("一")))
    check("段落之间空行", "正文甲\n\n正文乙" in md, repr(md))
    check("空页渲染占位说明", "## 第 2 页" in md and "（本页无文字内容）" in md, repr(md))
    check("超长页被截断到 2000 字", md.count("啊") == 2000, str(md.count("啊")))
    check("截断后带省略号", "…" in md)
    check("正文不含二进制垃圾", "\x00" not in md)
    # 每页都是「## 第 N 页」开头，页数对得上
    check("3 个页小标题", md.count("## 第 ") == 3, str(md.count("## 第 ")))

    # 空稿子：只有 frontmatter 和引用行，不崩
    empty_md = extract_pptx.render_markdown([], "空稿", "raw/空稿.pptx")
    check("空稿渲染不崩且页数写 0", "共 0 页" in empty_md and "## 第" not in empty_md, repr(empty_md[:300]))


# ---------------------------------------------------------------- 3. 容错

def test_tolerance(tmp):
    tmp = Path(tmp)
    check("文件不存在返回空列表", extract_pptx.extract_slides(tmp / "不存在.pptx") == [])

    bad = tmp / "坏包.pptx"
    bad.write_bytes(b"this is not a zip file at all")
    check("坏包返回空列表不抛异常", extract_pptx.extract_slides(bad) == [])

    # 只有 ppt/presentation.xml、没有任何 slide：应返回空列表而不是报错
    no_slide = tmp / "无页.pptx"
    with zipfile.ZipFile(no_slide, "w") as zf:
        zf.writestr("ppt/presentation.xml", _PRESENTATION)
    check("无 slide 成员的包返回空列表", extract_pptx.extract_slides(no_slide) == [])

    # 坏一页不影响其它页：把 slide2 换成非法 XML
    broken = tmp / "一页坏.pptx"
    with zipfile.ZipFile(broken, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("ppt/slides/slide1.xml", _SLIDE_1)
        zf.writestr("ppt/slides/slide2.xml", "<p:sld><没闭合")
        zf.writestr("ppt/slides/slide3.xml", _SLIDE_3)
    got = extract_pptx.extract_slides(broken)
    check("坏一页只跳过该页", [s["title"] for s in got] == ["AI短剧：第一页标题", "第三页没有占位符"], str([s["title"] for s in got]))


# ---------------------------------------------------------------- 4. 同步集成

def test_sync_integration(tmp):
    tmp = Path(tmp)
    vault = tmp / "vault"
    content = tmp / "content"
    slide_dir = vault / "raw" / "03-slides"
    build_min_pptx(slide_dir / "演示.pptx")
    # 备份文件命中的是 .bak 结尾，不是 .pptx，本来就不会被 rglob 命中；
    # 再放一个 .PPTX 大写后缀，验证大小写不敏感。
    build_min_pptx(slide_dir / "大写.PPTX")

    pages = sync_content.write_pptx_pages(vault, content)
    check("集成后写出 2 个文字稿页", pages == 2, str(pages))

    dest = content / "raw" / "03-slides" / "演示-slides.md"
    check("文字稿落在同目录、名为 <stem>-slides.md", dest.exists(), str(dest))
    if dest.exists():
        md = dest.read_text(encoding="utf-8")
        check("集成页有完整 frontmatter", md.startswith('---\ntitle: "演示 · 幻灯片文字稿"\ntags: [幻灯片]\n---\n'), md[:120])
        check("集成页引用原件相对路径", "原件：/kb/raw/03-slides/演示.pptx" in md, md[:300])
        check("集成页共 3 页", "共 3 页" in md)
        check("集成页含第 1 页标题", "## 第 1 页 · AI短剧：第一页标题" in md)
        check("集成页含中文要点", "要点一：生成能力" in md)
        check("集成页标题不重复", md.count("AI短剧：第一页标题") == 1, str(md.count("AI短剧：第一页标题")))
    check("大写 .PPTX 也生成了页面", (content / "raw" / "03-slides" / "大写-slides.md").exists())
    check("临时 content 里没有别的 md", len(list(content.rglob("*.md"))) == 2, str(len(list(content.rglob("*.md")))))

    # 幂等：再跑一次覆盖写，页数不变
    check("重复调用幂等", sync_content.write_pptx_pages(vault, content) == 2)

    # 没有 pptx 的 vault：返回 0，且不产生任何文件
    empty_vault = tmp / "empty-vault"
    empty_content = tmp / "empty-content"
    (empty_vault / "raw").mkdir(parents=True)
    (empty_vault / "raw" / "a.md").write_text("# hello\n", encoding="utf-8")
    check("无 pptx 时返回 0", sync_content.write_pptx_pages(empty_vault, empty_content) == 0)
    check("无 pptx 时零产出", not empty_content.exists() or not list(empty_content.rglob("*")))


# ---------------------------------------------------------------- 5. 真实 PPT

def test_real_pptx():
    if not REAL_PPTX.exists():
        check("真实 PPT 存在", False, str(REAL_PPTX))
        return
    t0 = time.perf_counter()
    slides = extract_pptx.extract_slides(REAL_PPTX)
    elapsed = time.perf_counter() - t0

    check("真实 PPT 能提取出页数", len(slides) > 0, f"{len(slides)} 页")
    check("真实 PPT 首页有标题", bool(slides and slides[0]["title"].strip()), str(slides[0]["title"] if slides else ""))
    check("真实 PPT 页序连续且从 1 开始", [s["no"] for s in slides] == list(range(1, len(slides) + 1)), str([s["no"] for s in slides]))
    check("真实 PPT 至少一页有正文", any(s["lines"] for s in slides))

    # 渲染真实稿子，确认没有二进制、页数标注对得上
    md = extract_pptx.render_markdown(slides, REAL_PPTX.stem, "raw/03-slides/" + REAL_PPTX.name)
    check("真实稿渲染页数标注正确", "共 %d 页" % len(slides) in md)
    check("真实稿渲染无 NUL 字节", "\x00" not in md)
    check("真实稿渲染每个页序都出现", all(("## 第 %d 页" % s["no"]) in md for s in slides))

    print("")
    print(f"[INFO] 真实 PPT：{REAL_PPTX}")
    print(f"[INFO] 总页数 = {len(slides)}")
    print(f"[INFO] 首页标题 = {slides[0]['title'] if slides else '(无)'}")
    print(f"[INFO] 提取耗时 = {elapsed:.3f}s")
    print(f"[INFO] 渲染后 Markdown 长度 = {len(md)} 字符")
    print("")
    return slides


# ---------------------------------------------------------------- 主流程

def main():
    with tempfile.TemporaryDirectory(prefix="extract_pptx_test_") as tmp:
        test_min_pptx(tmp)
        test_render()
        test_tolerance(tmp)
        test_sync_integration(tmp)
        test_real_pptx()

    total = _PASS + len(_FAILS)
    print("")
    if _FAILS:
        print(f"FAILED: {len(_FAILS)} / {total}")
        for name in _FAILS:
            print(f"  - {name}")
        return 1
    print(f"PASSED: {_PASS} / {total}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

