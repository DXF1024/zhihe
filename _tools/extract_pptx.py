"""从 .pptx 里零依赖提取幻灯片文字。

服务器上没有 python-pptx，也不允许装依赖，所以直接按 OOXML 规范用标准库解析：
- zipfile 按成员读取（53MB 的 PPT 也只解出 slideN.xml，不整体进内存）；
- xml.etree.ElementTree 解析每页 XML；
- 缺 rels / 缺 presentation.xml 都不影响，因为本模块压根不依赖它们。

对外两个入口：
- extract_slides(path) -> [{"no": 1..N, "title": str, "lines": [str, ...]}]
- render_markdown(slides, stem, rel_path) -> 一份可直接丢给 Quartz 的 Markdown 文本
"""

import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

# OOXML 命名空间（DrawingML 存文字，PresentationML 存结构）
_NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
_NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main"
A = "{%s}" % _NS_A
P = "{%s}" % _NS_P

# ppt/slides/slideN.xml：按 N 的数字排序（slide10 排在 slide2 后面）
_SLIDE_RE = re.compile(r"^ppt/slides/slide(\d+)\.xml$")

# 标题占位符的 type 值；不带 type 属性的 p:ph 是正文占位符
_TITLE_PH_TYPES = {"title", "ctrTitle"}

# 单页正文超过这个字数就截断，避免一页把检索/页面撑爆
MAX_PAGE_CHARS = 2000

# 截断后的省略号（后面 Markdown 里也要用）
ELLIPSIS = "…"


def _clean(s):
    """统一空白：全角/半角空格、制表符、换行都压成单个空格，去首尾空白。"""
    return re.sub(r"\s+", " ", str(s or "")).strip()


def _slide_members(zf):
    """返回按幻灯片序号排好的 zip 成员名列表。"""
    found = []
    for name in zf.namelist():
        m = _SLIDE_RE.match(name)
        if m:
            found.append((int(m.group(1)), name))
    found.sort(key=lambda x: x[0])
    return [name for _, name in found]


def _paragraph_texts(root):
    """按 a:p 段落收集文字：同一段落里的多个 a:r 直接拼接（run 常被拆碎）。

    返回非空段落列表，页面上一个文字都没有时返回 []。
    """
    lines = []
    for para in root.iter(A + "p"):
        buf = []
        for t in para.iter(A + "t"):
            if t.text:
                buf.append(t.text)
        line = _clean("".join(buf))
        if line:
            lines.append(line)
    return lines


def _placeholder_type(shape):
    """取形状的占位符类型；不是占位符返回 None，p:ph 无 type 视为 body。"""
    nv_sp_pr = shape.find(P + "nvSpPr")
    if nv_sp_pr is None:
        return None
    nv_pr = nv_sp_pr.find(P + "nvPr")
    if nv_pr is None:
        return None
    ph = nv_pr.find(P + "ph")
    if ph is None:
        return None
    return ph.get("type") or "body"


def _title_from_placeholders(root):
    """优先从 title/ctrTitle 占位符取标题，取不到返回空串。"""
    for shape in root.iter(P + "sp"):
        if _placeholder_type(shape) not in _TITLE_PH_TYPES:
            continue
        for para in shape.iter(A + "p"):
            text = _clean("".join(t.text or "" for t in para.iter(A + "t")))
            if text:
                return text
    return ""


def extract_slides(pptx_path):
    """解析 pptx，返回每页的文字内容。

    - 每页 {"no": 页序(1..N), "title": 标题, "lines": [段落, ...]}
    - 标题优先取 title/ctrTitle 占位符；整份稿子没有占位符时退回「该页第一个非空文本」
      （很多发布会风格 PPT 是用普通文本框排版的，没有标题占位符）。
    - 文件打不开 / 单页 XML 坏掉都只跳过，不抛异常、不整体崩。
    """
    path = Path(pptx_path)
    if not path.exists() or not path.is_file():
        return []
    try:
        zf = zipfile.ZipFile(path)
    except (zipfile.BadZipFile, OSError):
        return []

    slides = []
    with zf:
        members = zf.infolist()
        if len(members) > 10000 or sum(m.file_size for m in members) > 100_000_000:
            return []
        for idx, member in enumerate(_slide_members(zf), 1):
            if idx > 1000 or zf.getinfo(member).file_size > 5_000_000:
                break
            try:
                root = ET.fromstring(zf.read(member))
            except (KeyError, OSError, ET.ParseError, ValueError):
                # 单页坏了就跳过，别让一页毁掉整份稿子
                continue
            lines = _paragraph_texts(root)
            title = _title_from_placeholders(root)
            if not title and lines:
                title = lines[0]
            slides.append({"no": idx, "title": title, "lines": lines})
    return slides


def _yaml_quote(s):
    """frontmatter 双引号字符串转义。"""
    return str(s).replace("\\", "\\\\").replace('"', '\\"')


def render_markdown(slides, stem, rel_path, max_chars=MAX_PAGE_CHARS):
    """把 extract_slides 的结果渲染成 Markdown 页。

    stem：文件名（不含扩展名），用于标题；
    rel_path：PPT 相对 vault 的路径，写进「原件」引用。
    """
    stem = str(stem)
    rel = str(rel_path).replace("\\", "/")
    out = [
        "---",
        'title: "%s · 幻灯片文字稿"' % _yaml_quote(stem),
        "tags: [幻灯片]",
        "---",
        "",
        "> 本页由 _tools/extract_pptx.py 从 PPT 自动提取，共 %d 页。原件：/kb/%s"
        % (len(slides), rel),
        "",
    ]
    for slide in slides:
        heading = "## 第 %d 页" % slide["no"]
        if slide["title"]:
            heading += " · " + slide["title"]
        out.append(heading)
        out.append("")

        body_lines = list(slide["lines"])
        # 标题已经出现在小标题里了，正文里重复的首行去掉，页面更干净
        if body_lines and slide["title"] and body_lines[0] == slide["title"]:
            body_lines = body_lines[1:]
        text = "\n\n".join(body_lines)
        if len(text) > max_chars:
            text = text[:max_chars].rstrip() + ELLIPSIS
        out.append(text if text else "（本页无文字内容）")
        out.append("")
    return "\n".join(out).rstrip() + "\n"
