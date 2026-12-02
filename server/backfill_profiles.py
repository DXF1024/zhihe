"""从转写回填人物档案的 provides / needs。

默认只跑抽取并生成 diff 报告，不写 vault；确认后加 --apply 才落盘。
每条写入的值都必须能在转写原文里找到连续依据，找不到的丢弃，
防止模型把「我没做过 X」抽成「能做 X」。

用法：
    python backfill_profiles.py                # 只生成报告
    python backfill_profiles.py --apply        # 写 vault 并同步 SQLite
    python backfill_profiles.py --person 示例丁 --apply
"""

import argparse
import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path

SERVER = Path(__file__).resolve().parent
ENV_FILE = SERVER / ".env"
if ENV_FILE.exists():
    for line in ENV_FILE.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())

sys.path.insert(0, str(SERVER))

import config  # noqa: E402
from ai import deepseek  # noqa: E402

FM_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.S)
COMMENT_RE = re.compile(r"<!--.*?-->", re.S)
SECTION_RE = re.compile(r"^##\s+(.+)$", re.M)
BULLET_RE = re.compile(r"^[-*]\s+(.+)$", re.M)

PROVIDE_HEADS = ["可对接资源", "能提供"]
NEED_HEADS = ["待对接需求", "需求", "想找", "求助"]

REPORT_JSON = SERVER / "backfill_report.json"
REPORT_MD = SERVER / "backfill_report.md"

# 这些抽取结果不是「可提供资源」或太笼统，写进档案只会污染撮合
PROVIDE_BLOCK = {"喜欢交朋友", "私下交流", "公司几百号人需求"}
NEED_BLOCK = {
    "听大家高见", "吸收大家优点", "了解大家ai玩法", "学习ai",
    "学习了解ai", "了解各行业", "学习ai前沿技术", "交流学习",
}


def parse_fm(text: str) -> dict:
    m = FM_RE.match(text)
    if not m:
        return {}
    data, cur = {}, None
    for line in m.group(1).split("\n"):
        if re.match(r"^\s+-\s+", line) and cur:
            data.setdefault(cur, [])
            if not isinstance(data[cur], list):
                data[cur] = [data[cur]]
            data[cur].append(line.strip()[1:].strip().strip('"').strip("'"))
            continue
        kv = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if kv:
            k, v = kv.group(1), kv.group(2).strip()
            cur = k
            if v.startswith("[") and v.endswith("]"):
                inner = v[1:-1].strip()
                data[k] = [x.strip().strip('"').strip("'") for x in inner.split(",") if x.strip()]
            elif v == "":
                data[k] = []
            else:
                data[k] = v.strip('"').strip("'")
    return data


def clean_text(text: str) -> str:
    text = FM_RE.sub("", text, count=1)
    text = COMMENT_RE.sub("", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def section_items(text: str, heads: list[str]) -> list[str]:
    """取某个二级标题下的 bullet；标题不存在或没有 bullet 都返回空。"""
    lines = text.split("\n")
    grabbing = False
    out = []
    for line in lines:
        m = re.match(r"^##\s+(.+)$", line)
        if m:
            grabbing = any(h in m.group(1) for h in heads)
            continue
        if grabbing:
            b = re.match(r"^[-*]\s+(.+)$", line.strip())
            if b:
                out.append(re.sub(r"\*\*|\[\[|\]\]", "", b.group(1)).strip())
    return out


def norm(s: str) -> str:
    return re.sub(r"[\s，。！？；：、,.!?;:\"'“”‘’（）()【】\[\]—\-…·]+", "", str(s)).lower()


def verify_and_filter(raw: dict, transcript: str) -> tuple[dict, list[dict]]:
    text_norm = norm(transcript)
    evidence = {}
    for e in raw.get("evidence") or []:
        if not isinstance(e, dict):
            continue
        field = str(e.get("field") or "")
        value = str(e.get("value") or "").strip()
        quote = str(e.get("quote") or "").strip()
        if field not in ("provides", "needs") or not value or not quote:
            continue
        if len(norm(quote)) < 6 or norm(quote) not in text_norm:
            continue
        evidence[(field, norm(value))] = quote

    accepted, dropped = {"provides": [], "needs": []}, []
    for field in ("provides", "needs"):
        for v in raw.get(field) or []:
            v = str(v).strip().strip("，,。；;、")
            if not v:
                continue
            reason = ""
            nv = norm(v)
            if len(v) > 16:
                reason = "超过 16 字"
            elif any(x in v for x in ("没有", "没做", "不会", "不擅长", "无法", "不提供", "不需要")):
                reason = "含否定词"
            elif field == "provides" and nv in {norm(x) for x in PROVIDE_BLOCK}:
                reason = "不是可对外提供的资源"
            elif field == "needs" and nv in {norm(x) for x in NEED_BLOCK}:
                reason = "过于笼统，无法用于撮合"
            elif (field, nv) not in evidence:
                reason = "找不到可核对的原文依据"
            if reason:
                dropped.append({"field": field, "value": v, "reason": reason})
                continue
            accepted[field].append({"value": v, "quote": evidence[(field, norm(v))]})
    return accepted, dropped


def add_section(text: str, heading: str, items: list[str]) -> str:
    block = f"## {heading}\n\n" + "\n".join(f"- {x}" for x in items) + "\n\n"
    for marker in ("\n## 相关概念", "\n## 相关人物", "\n## 待跟进", "\n## 来源"):
        idx = text.find(marker)
        if idx > 0:
            return text[:idx + 1] + block + text[idx + 1:]
    return text.rstrip() + "\n\n" + block


def touch_updated(text: str, today: str) -> str:
    m = FM_RE.match(text)
    if not m:
        return text
    fm = m.group(1)
    if re.search(r"^updated:.*$", fm, re.M):
        fm = re.sub(r"^updated:.*$", f"updated: {today}", fm, count=1, flags=re.M)
    else:
        fm += f"\nupdated: {today}"
    return "---\n" + fm + "\n---\n" + text[m.end():]


async def extract_one(speaker: str, info: dict, sem: asyncio.Semaphore) -> dict:
    transcript = "\n\n".join(info.get("parts") or [])
    async with sem:
        raw = None
        error = ""
        for attempt in range(3):
            try:
                raw = await deepseek.extract_profile_tags(
                    transcript, speaker, info["event"], info["existing"],
                )
                break
            except deepseek.UpstreamError as e:
                error = str(e)
                if e.status in (429, 500, 502, 503) and attempt < 2:
                    await asyncio.sleep(5 * (attempt + 1))
                    continue
                break
            except Exception as e:
                error = f"{type(e).__name__}: {e}"
                break

        if raw is None:
            print(f"  [失败] {speaker}: {error}")
            return {"speaker": speaker, "error": error, "raw": {}, "accepted": {}, "dropped": []}

        accepted, dropped = verify_and_filter(raw, transcript)
        print(
            f"  [完成] {speaker}: provides {len(accepted['provides'])} / needs {len(accepted['needs'])}"
            f"（丢弃 {len(dropped)}）"
        )
        return {
            "speaker": speaker,
            "event": info["event"],
            "path": f"wiki/02-people/{info['person'].name}",
            "raw": {"provides": raw.get("provides", []), "needs": raw.get("needs", [])},
            "accepted": accepted,
            "dropped": dropped,
            "model": raw.get("model", ""),
            "usage": raw.get("usage", {}),
        }


def write_report(results: list[dict], applied: bool) -> None:
    REPORT_JSON.write_text(
        json.dumps({"applied": applied, "results": results}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    lines = [
        "# provides / needs 回填报告",
        "",
        f"- 生成时间：{date.today().isoformat()}",
        f"- 是否写入 vault：{'是' if applied else '否（仅预演）'}",
        f"- 人物数：{len(results)}",
        "",
        "| 姓名 | provides | needs | 丢弃 | 状态 |",
        "| --- | --- | --- | --- | --- |",
    ]
    for r in results:
        if r.get("error"):
            lines.append(f"| {r['speaker']} | — | — | — | 失败：{r['error'][:40]} |")
            continue
        acc = r["accepted"]
        status = "已写入" if r.get("applied") else ("有可写内容" if (acc["provides"] or acc["needs"]) else "无可写内容")
        lines.append(
            f"| {r['speaker']} | {'、'.join(x['value'] for x in acc['provides']) or '—'} "
            f"| {'、'.join(x['value'] for x in acc['needs']) or '—'} "
            f"| {len(r['dropped'])} | {status} |"
        )

    lines += ["", "## 逐人依据", ""]
    for r in results:
        if r.get("error"):
            continue
        lines.append(f"### {r['speaker']}")
        lines.append("")
        if not r["accepted"]["provides"] and not r["accepted"]["needs"]:
            lines.append("无可信内容。")
        for field, label in (("provides", "能提供"), ("needs", "正在找")):
            for item in r["accepted"][field]:
                lines.append(f"- **{label}**：{item['value']}")
                lines.append(f"  - 原文：{item['quote']}")
        if r["dropped"]:
            lines.append("- 丢弃项：")
            for d in r["dropped"]:
                lines.append(f"  - [{d['field']}] {d['value']} —— {d['reason']}")
        lines.append("")

    REPORT_MD.write_text("\n".join(lines), encoding="utf-8")


def collect_groups(only: str = "") -> dict:
    groups = {}
    for p in sorted(config.TRANSCRIPT_DIR.glob("*.md")):
        text = p.read_text(encoding="utf-8", errors="replace")
        fm = parse_fm(text)
        speaker = str(fm.get("speaker") or "").strip()
        if not speaker or speaker.startswith("姓名待确认"):
            continue
        if only and speaker != only:
            continue
        person = config.PEOPLE_DIR / f"{speaker}.md"
        if not person.exists():
            continue
        clean = clean_text(text)
        if len(clean) < 100:
            continue
        g = groups.setdefault(speaker, {
            "person": person,
            "event": str(fm.get("event") or ""),
            "parts": [],
            "existing": person.read_text(encoding="utf-8", errors="replace"),
        })
        g["parts"].append(clean)
    return groups


def sync_db() -> None:
    r = subprocess.run(
        [sys.executable, str(SERVER / "sync_members.py")],
        capture_output=True, text=True, encoding="utf-8", errors="replace", cwd=str(SERVER),
    )
    if r.returncode != 0:
        print("  [警告] sync_members 失败：", (r.stderr or r.stdout)[-300:])
    else:
        print("  " + (r.stdout or "").strip())

    import db
    conn = db.get_conn()
    total = conn.execute("SELECT COUNT(*) c FROM members").fetchone()["c"]
    with_provides = conn.execute(
        "SELECT COUNT(*) c FROM members WHERE provides IS NOT NULL AND provides NOT IN ('','[]')"
    ).fetchone()["c"]
    with_needs = conn.execute(
        "SELECT COUNT(*) c FROM members WHERE needs IS NOT NULL AND needs NOT IN ('','[]')"
    ).fetchone()["c"]
    conn.close()
    print(f"  数据库：{with_provides}/{total} 人有 provides，{with_needs}/{total} 人有 needs")


async def main_async(args) -> int:
    groups = collect_groups(args.person)
    if not groups:
        print("没有找到可回填的人物（需要转写里的 speaker 与人物页同名）。")
        return 1

    if args.from_report:
        if not REPORT_JSON.exists():
            print(f"找不到上次报告：{REPORT_JSON}")
            return 1
        data = json.loads(REPORT_JSON.read_text(encoding="utf-8"))
        results = [r for r in data.get("results") or [] if r.get("speaker") in groups]
        print(f"复用上次报告：{len(results)} 人，模式：{'写入' if args.apply else '预演'}")
    else:
        if not deepseek.is_configured():
            print("DEEPSEEK_API_KEY 未配置，无法回填。")
            return 1
        print(f"待抽取 {len(groups)} 人，并发 {args.concurrency}，模式：{'写入' if args.apply else '预演'}")
        sem = asyncio.Semaphore(max(1, args.concurrency))
        tasks = [extract_one(name, info, sem) for name, info in groups.items()]
        results = []
        for fut in asyncio.as_completed(tasks):
            results.append(await fut)
        results.sort(key=lambda r: r["speaker"])

    applied_count = 0
    if args.apply:
        today = date.today().isoformat()
        for r in results:
            if r.get("error"):
                continue
            info = groups[r["speaker"]]
            text = info["existing"]
            existing_provides = section_items(text, PROVIDE_HEADS)
            existing_needs = section_items(text, NEED_HEADS)
            changed = False
            if r["accepted"]["provides"] and not existing_provides:
                text = add_section(text, "可对接资源", [x["value"] for x in r["accepted"]["provides"]])
                changed = True
            elif r["accepted"]["provides"]:
                r["dropped"].append({"field": "provides", "value": "（原有章节）", "reason": "已有可对接资源，未覆盖"})
            if r["accepted"]["needs"] and not existing_needs:
                text = add_section(text, "待对接需求", [x["value"] for x in r["accepted"]["needs"]])
                changed = True
            elif r["accepted"]["needs"]:
                r["dropped"].append({"field": "needs", "value": "（原有章节）", "reason": "已有需求章节，未覆盖"})
            r["applied"] = changed
            if changed:
                shutil.copy2(info["person"], info["person"].with_suffix(".md.bak"))
                info["person"].write_text(touch_updated(text, today), encoding="utf-8")
                applied_count += 1

    write_report(results, args.apply)
    print(f"\n报告：{REPORT_MD}")
    print(f"JSON：{REPORT_JSON}")
    if args.apply:
        print(f"已写入 {applied_count} 个人物页，正在同步 SQLite…")
        sync_db()
    else:
        print("这是预演，没有改动 vault。确认报告后加 --apply 写入。")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true", help="写入 vault 并同步 SQLite")
    parser.add_argument("--person", default="", help="只处理某个人")
    parser.add_argument("--concurrency", type=int, default=3)
    parser.add_argument("--from-report", action="store_true", help="复用 backfill_report.json，不重新调用模型")
    args = parser.parse_args()
    return asyncio.run(main_async(args))


if __name__ == "__main__":
    raise SystemExit(main())
