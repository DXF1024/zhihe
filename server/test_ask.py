"""问知识库检索的回归测试：标题路径分块、heading 权重、引用锚点、整句兜底。

全部用临时 content 目录，不联网、不碰真实数据。
    python test_ask.py
"""

import json
import sys
import tempfile
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

# Windows 控制台默认 GBK，heading 里的「›」会触发 UnicodeEncodeError，统一转 UTF-8
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

import config  # noqa: E402
from routers import ask  # noqa: E402

PASS, FAIL = [], []

FILES = {
    "index.md": (
        "---\ntitle: 知识库\n---\n\n"
        "# 知识库\n\n社区知识库目录，包含人物、概念与活动。\n"
    ),
    "wiki/02-people/示例甲.md": (
        "---\ntitle: 示例甲\nrole: 创始人\ncompany: 示例社区\n---\n\n"
        "# 示例甲\n\n"
        "## 业务方向\n\n"
        "示例甲在虚构的社区排练短剧，用 GA4 整理演示数据。\n\n"
        "## 联系方式\n\n请通过示例社区发起联系。\n"
    ),
    "wiki/03-concepts/内容生产.md": (
        "---\ntitle: 内容生产\n---\n\n"
        "# 内容生产\n\n"
        "## 工具链\n\n"
        "批量生产内容常用 剪映 与 可灵，英文文档里写作 CapCut 和 Kling。\n\n"
        "## 案例\n\n一个探店账号用 剪映 每周产出 20 条视频。\n"
    ),
    "wiki/01-events/周三茶会.md": (
        "---\ntitle: 周三茶会\n---\n\n"
        "## 时间与地点\n\n每周三晚上八点有线上答疑，地点在腾讯会议。\n"
    ),
    "wiki/03-concepts/散记.md": (
        "---\ntitle: 散记\n---\n\n"
        "社区公约强调真诚交流。\n\n"
        "遇到问题先看这份说明，这是怎么做的呢。\n"
    ),
    "wiki/03-concepts/投放.md": (
        "---\ntitle: 投放\n---\n\n"
        "# 投放\n\n"
        "## 渠道投放\n\n预算分配参考表格，季度复盘一次。\n"
    ),
}


def check(label, got, want):
    ok = got == want
    (PASS if ok else FAIL).append(label)
    print(f"  {'OK ' if ok else 'FAIL'}  {label}: {got}" + ("" if ok else f" (期望 {want})"))


def check_true(label, cond, detail=""):
    ok = bool(cond)
    (PASS if ok else FAIL).append(label)
    print(f"  {'OK ' if ok else 'FAIL'}  {label}: {ok}" + ("" if ok else f" ({detail})"))


def build_content() -> Path:
    root = Path(tempfile.mkdtemp(prefix="tea-ask-test-"))
    for rel, text in FILES.items():
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
    return root


def main_test():
    old_content = config.CONTENT
    old_cache = ask._CACHE
    root = build_content()
    config.CONTENT = root
    ask._CACHE = {"key": None, "docs": [], "df": {}, "avgdl": 1.0}
    try:
        print("\n== 分块与标题路径 ==")
        chunks = ask._chunks("# 指南\n\n前言。\n\n## 安装\n\n步骤甲。\n\n## 使用\n\n演示乙。")
        check("chunk 数", len(chunks), 3)
        check("前言归属上级 #", chunks[0], ("指南", "# 指南\n\n前言。"))
        check("二级标题拼成 上级 › 当前", chunks[1][0], "指南 › 安装")
        check("## 块文本保持", chunks[2], ("指南 › 使用", "## 使用\n\n演示乙。"))
        check("只有 ## 时 heading 就是它", ask._chunks("## 单独\n\n正文。")[0][0], "单独")
        check("没有标题时 heading 为空", ask._chunks("只有正文。")[0][0], "")

        print("\n== heading 进索引（额外 1.5 权重） ==")
        ask._corpus()
        docs = ask._CACHE["docs"]
        target = [d for d in docs
                  if d["path"] == "wiki/03-concepts/投放.md" and "渠道" in d["tokens"]][0]
        # chunk 原文里带一行 `## 渠道投放`（算 1 次），heading 字段再按 1.5 加权
        check("heading 词加权 1.5", target["tokens"].get("渠道"), 2.5)
        check("只出现在 heading 的词也能检索到",
              ask._search("渠道投放", 5)[0]["path"], "wiki/03-concepts/投放.md")

        print("\n== 中文 / 英文 / 数字命中 ==")
        res = ask._search("谁在做短剧", 5)
        check_true("中文问题有命中", bool(res), res)
        check("中文命中正确文件", res[0]["path"], "wiki/02-people/示例甲.md")
        check("标题字段不变", res[0]["title"], "示例甲")
        check("heading 路径（# › ##）", res[0]["heading"], "示例甲 › 业务方向")
        check_true("quote 不夹带 Markdown 标题标记", not res[0]["quote"].startswith("#"),
                   res[0]["quote"])
        check("n 从 1 连续编号", [s["n"] for s in res], list(range(1, len(res) + 1)))

        res = ask._search("capcut 怎么用", 5)
        check("英文命中正确文件", res[0]["path"], "wiki/03-concepts/内容生产.md")
        check("英文命中 heading", res[0]["heading"], "内容生产 › 工具链")
        check_true("quote 保留原文大小写", "CapCut" in res[0]["quote"], res[0]["quote"])

        res = ask._search("GA4 数据", 5)
        check("数字 + 英文词命中", res[0]["path"], "wiki/02-people/示例甲.md")
        check_true("quote 含命中的数字词", "GA4" in res[0]["quote"], res[0]["quote"])

        res = ask._search("线上答疑", 5)
        check("没有上级 # 时 heading 只有 ##", res[0]["heading"], "时间与地点")
        check("命中所属文件", res[0]["path"], "wiki/01-events/周三茶会.md")

        res = ask._search("社区公约", 5)
        check("无标题文件 heading 为空", res[0]["heading"], "")
        check("无标题文件也能命中", res[0]["path"], "wiki/03-concepts/散记.md")

        print("\n== quote / anchor / sources 字段 ==")
        for i, s in enumerate(ask._search("谁在做短剧", 3)):
            check_true(f"quote 是 chunk 的精确子串 #{i + 1}", s["quote"] in s["text"],
                       (s["quote"], s["text"]))
            check_true(f"quote 非空且 ≤120 字 #{i + 1}", 0 < len(s["quote"]) <= 120, len(s["quote"]))
            check_true(f"anchor 以页面地址开头 #{i + 1}",
                       s["anchor"].startswith(s["url"] + "#:~:text="), s["anchor"])
            # 文本片段匹配的是渲染后的可见文字，所以锚点里不能出现 Markdown 标记
            anchor_text = urllib.parse.unquote(s["anchor"].split("#:~:text=", 1)[1])
            check_true(f"锚点文字非空 #{i + 1}", bool(anchor_text.strip()), anchor_text)
            check_true(f"锚点文字不含 Markdown 标记 #{i + 1}",
                       not any(x in anchor_text for x in ("##", "[[", "**", "> ")), anchor_text)
            check_true(f"新旧字段齐全 #{i + 1}",
                       all(k in s for k in ("n", "title", "path", "url", "snippet",
                                            "score", "heading", "quote", "anchor")), sorted(s))
        check_true("sources 可 JSON 序列化",
                   bool(json.dumps(ask._search("谁在做短剧", 3), ensure_ascii=False)))

        print("\n== 送给模型的【资料】 ==")
        mat = ask._material(ask._search("谁在做短剧", 1))
        check_true("资料行以 [来源 1] 开头", mat.startswith("[来源 1]"), mat[:40])
        check_true("资料行带 heading", "《示例甲》 › 示例甲 › 业务方向" in mat, mat[:120])
        check_true("资料行带路径", "（wiki/02-people/示例甲.md）" in mat, mat[:120])

        print("\n== BM25 全 0 时整句兜底 ==")
        res = ask._search("这是怎么做的呢", 3)
        check_true("兜底有命中", bool(res), res)
        check("兜底命中正确文件", res[0]["path"], "wiki/03-concepts/散记.md")
        check("兜底 score 记 0.0", res[0]["score"], 0.0)
        check_true("兜底 quote 含整句", "这是怎么做的呢" in res[0]["quote"], res[0]["quote"])
        res = ask._search("这是怎么做的呢？", 2)
        check("带标点也能兜底", res[0]["path"], "wiki/03-concepts/散记.md")
        check("完全无命中返回空", ask._search("区块链量子计算", 5), [])

        print("\n== 同一文件只出一个 source / top_k ==")
        res = ask._search("剪映", 10)
        paths = [s["path"] for s in res]
        check("同一文件只出现一次", paths.count("wiki/03-concepts/内容生产.md"), 1)
        check("不同 path 不重复", len(paths), len(set(paths)))
        check("top_k 生效", len(ask._search("剪映", 1)), 1)
    finally:
        config.CONTENT = old_content
        ask._CACHE = old_cache

    total = len(PASS) + len(FAIL)
    print(f"\n{'=' * 46}\n通过 {len(PASS)} / 失败 {len(FAIL)}（共 {total} 项）")
    for label in FAIL:
        print("  失败：" + label)
    return 0 if not FAIL else 1


if __name__ == "__main__":
    sys.exit(main_test())
