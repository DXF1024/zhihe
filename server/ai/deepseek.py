"""DeepSeek 抽取客户端。

密钥通过环境变量注入，代码里不落任何凭据：
    DEEPSEEK_API_KEY   必填
    DEEPSEEK_BASE_URL  可选，默认 https://api.deepseek.com
    DEEPSEEK_MODEL     可选，默认 deepseek-chat
"""

import asyncio
from functools import wraps
import json
import logging
import os
import request_guard
from ai.privacy import prepare_messages
from typing import Any

import httpx

API_KEY = os.getenv("DEEPSEEK_API_KEY", "").strip()
BASE_URL = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/")
MODEL = os.getenv("DEEPSEEK_MODEL", "deepseek-chat")

TIMEOUT = httpx.Timeout(120.0, connect=15.0)


class NotConfigured(RuntimeError):
    def __init__(self):
        logging.getLogger('zhihe.ai').error('ai_failed trace=%s reason=not_configured', request_guard.TRACE_ID.get())
        super().__init__("智能服务暂不可用，请联系管理员")


class UpstreamError(RuntimeError):
    def __init__(self, status: int, detail: str):
        self.status = status
        logging.getLogger('zhihe.ai').error('ai_failed trace=%s reason=upstream status=%s', request_guard.TRACE_ID.get(), status)
        super().__init__("智能服务暂不可用，请稍后重试")


def bounded_ai(fn):
    @wraps(fn)
    async def wrapped(*args, **kwargs):
        try:
            return await asyncio.wait_for(fn(*args, **kwargs), timeout=150)
        except (asyncio.TimeoutError, httpx.TimeoutException):
            raise UpstreamError(504, 'timeout') from None
        except httpx.RequestError:
            raise UpstreamError(502, 'connection') from None
    return wrapped


SYSTEM_PROMPT = """你是「知合」知识库的知识整理助手。任务是把一段线下交流会的录音转写，整理成可以写进知识库的结构化词条。

严格遵循以下规范：

1. 三种口径不得混写
   - 原文事实：说话人当场说过的话，直接陈述
   - 整理者归纳：你从多段发言里提炼的判断，必须显式标注「整理者归纳」
   - 待核实：说法冲突、没有出处、或依赖外部数据未验证的，标注「待核实」

2. 命名与路径
   - 人物页：wiki/02-people/人名.md
   - 概念页：wiki/03-concepts/概念名.md
   - 活动页：wiki/01-events/YYYY-MM-DD 活动名.md
   文件名就是词条的链接目标，必须全局唯一。

3. 双链
   正文提到其他人物、概念、活动时，用 [[名称]] 链接。链接名必须与已有词条标题或别名完全一致；
   指向还不存在的词条时，仍然写 [[名称]]，系统会把它标成待创建。

4. 词条正文格式
   必须以 YAML frontmatter 开头。正文用 ## 分节，不要写一级标题（标题由 frontmatter 的 title 决定）。

5. frontmatter 规范（严格，写错会让索引页的 Dataview 查询失效）
   - tags 只允许这四个值之一：person / concept / event / entity
     错误：tags: [参会者, 新媒体运营]
     正确：tags:\n  - person
   - events、aliases 一律写纯文本，YAML 里禁止出现 [[ ]]
     错误：events:\n  - "[[2030-01-15 示例交流会]]"
     正确：events:\n  - 2030-01-15 示例交流会
   - person 类字段顺序：title, type, role, events, aliases, tags, created, updated
   - concept 类字段顺序：title, type, aliases, tags, created, updated
   - aliases 只能来自原文里明确出现的称呼，或已有档案里已有的别名，不得自行编造

6. 人物页固定章节（按此顺序，没有内容就整节省略，不要自创章节名）
   ## 基本信息
   ## 参会记录
   ## 本次材料要点
   ## 可对接资源
   ## 待对接需求
   ## 相关概念
   ## 待跟进

   其中「可对接资源」写本人明确自述能对外提供的资源、能力、人脉、场地等；
   「待对接需求」写本人明确说正在找的客户、合作、资源、帮助等。
   两节都用 `- ` 列表，每条不超过 12 字，最多 5 条；原文没有明确提到就整节省略。
   严禁把「我没做过 / 不擅长 / 没有」写成能提供，也不要从别人的评价里推断。

7. 人物页特殊规则（优先于下面的通用合并规则）：
   人物页 body 只输出本次原文新增的补充，不复制现有档案，不输出参会记录。
   服务端会保留旧档案并把本次补充作为独立来源追加。没有活动时不得关联任何历史活动。
   不得从导入日期推断活动发生日期，不得生成未指定的活动页。

   其他类型更新已有档案（action=update）时必须合并，不能重写
   用户消息里会附上「现有档案」全文。你必须输出合并后的完整档案：
   - 原有每一个章节都要保留，不允许删除、改名或合并
   - 原有内容原样保留，只允许补充
   - 新信息写进对应章节；确实没有对应章节时，才能新增章节
   - 新旧说法冲突时并列保留，各自标注来源，不要覆盖
   - 如果做不到完整保留，就不要输出 update，改为 action=new 并在 excerpt 里说明原因

8. 不要编造
   转写里没提到的信息一律不写。数字、金额、准确率等一律按「待核实」处理。

输出要求：只返回一个 JSON 对象，不要任何解释文字、不要 markdown 代码围栏。结构如下：

{
  "summary": "这次转写讲了什么，两句话",
  "drafts": [
    {
      "action": "new" | "update",
      "type": "person" | "concept" | "event",
      "title": "词条标题",
      "path": "wiki/02-people/xxx.md",
      "excerpt": "一句话摘要，不超过 40 字",
      "body": "完整的 markdown 正文，含 frontmatter",
      "provides": ["本人明确自述能提供的资源，没有就空数组"],
      "needs": ["本人明确说正在找的东西，没有就空数组"]
    }
  ]
}"""


def is_configured() -> bool:
    return bool(API_KEY)


def _build_user_prompt(text: str, event: str, speaker: str, known: list[str], existing: str = "") -> str:
    known_block = "、".join(known[:120]) if known else "（无）"
    existing_block = (
        f"\n【现有档案（update 时必须在此基础合并，不许丢章节）】\n{existing}\n"
        if existing.strip()
        else "\n【现有档案】无，本次均为新建。\n"
    )
    return f"""【活动】{event or "未指定"}
【发言人】{speaker or "未指定"}

【库里已有的词条标题】
{known_block}
{existing_block}
【转写全文】
{text}

请按规范整理。已有词条如果本次有新增内容，用 action=update 并在正文里合并旧内容；否则用 action=new。"""


@bounded_ai
async def extract(
    text: str,
    event: str = "",
    speaker: str = "",
    known: list[str] | None = None,
    existing: str = "",
) -> dict[str, Any]:
    if not is_configured():
        raise NotConfigured()

    payload = {
        "model": MODEL,
        "messages": prepare_messages([
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": _build_user_prompt(text, event, speaker, known or [], existing)},
        ]),
        "response_format": {"type": "json_object"},
        "temperature": 0.2,
        "max_tokens": 4000,
    }

    headers = {"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"}

    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        resp = await client.post(f"{BASE_URL}/chat/completions", json=payload, headers=headers)

    if resp.status_code != 200:
        detail = resp.text[:300]
        try:
            detail = resp.json().get("error", {}).get("message", detail)
        except Exception:
            pass
        raise UpstreamError(resp.status_code, detail)

    data = resp.json()
    content = data["choices"][0]["message"]["content"]
    content = content.strip()
    if content.startswith("```"):
        content = content.split("\n", 1)[1] if "\n" in content else content
        content = content.rsplit("```", 1)[0]
    try:
        parsed = json.loads(content)
    except json.JSONDecodeError as e:
        raise UpstreamError(502, f"模型没有返回合法 JSON：{e}")

    parsed["usage"] = data.get("usage", {})
    parsed["model"] = data.get("model", MODEL)
    return parsed


@bounded_ai
async def chat(
    messages: list[dict],
    temperature: float = 0.2,
    max_tokens: int = 1200,
    response_format: dict | None = None,
) -> dict[str, Any]:
    """通用对话，问答等任务复用同一个客户端与密钥。"""
    if not is_configured():
        raise NotConfigured()

    payload = {
        "model": MODEL,
        "messages": prepare_messages(messages),
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if response_format:
        payload["response_format"] = response_format

    headers = {"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"}
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        resp = await client.post(f"{BASE_URL}/chat/completions", json=payload, headers=headers)

    if resp.status_code != 200:
        detail = resp.text[:300]
        try:
            detail = resp.json().get("error", {}).get("message", detail)
        except Exception:
            pass
        raise UpstreamError(resp.status_code, detail)

    data = resp.json()
    content = (data["choices"][0]["message"]["content"] or "").strip()
    return {"content": content, "usage": data.get("usage", {}), "model": data.get("model", MODEL)}


async def chat_json(
    messages: list[dict],
    temperature: float = 0.2,
    max_tokens: int = 1200,
) -> dict[str, Any]:
    result = await chat(
        messages, temperature=temperature, max_tokens=max_tokens,
        response_format={"type": "json_object"},
    )
    content = result["content"]
    if content.startswith("```"):
        content = content.split("\n", 1)[1] if "\n" in content else content
        content = content.rsplit("```", 1)[0]
    try:
        parsed = json.loads(content)
    except json.JSONDecodeError as e:
        raise UpstreamError(502, f"模型没有返回合法 JSON：{e}")
    parsed["usage"] = result["usage"]
    parsed["model"] = result["model"]
    return parsed


PROFILE_TAGS_PROMPT = """你从一段线下交流会的录音转写里，只提取发言人本人明确自述的两类信息：

1. provides：他本人能对外提供的资源、能力、人脉、场地等
2. needs：他本人正在寻找的客户、合作、资源、帮助等

规则：
- 只提取本人第一人称明确说过的内容；别人对他的评价、转述不算。
- 明确说「没做过 / 不擅长 / 没有」的内容，绝对不能写成能提供。
- 每条 4–12 个汉字，最多 5 条；没有就返回空数组。
- 每条必须附一句原文依据，evidence.quote 必须是转写原文里的连续片段，不许改写。
- 拿不准就不写，宁可少不要编。

只返回 JSON，不要解释文字：
{
  "provides": ["..."],
  "needs": ["..."],
  "evidence": [{"field": "provides|needs", "value": "...", "quote": "原文片段"}]
}"""


def _clean_tag_list(values) -> list[str]:
    out, seen = [], set()
    if not isinstance(values, list):
        return out
    for v in values:
        s = str(v).strip().strip("，,。；;、")
        if not s or len(s) > 16 or s in seen:
            continue
        seen.add(s)
        out.append(s)
        if len(out) >= 5:
            break
    return out


async def extract_profile_tags(text: str, speaker: str = "", event: str = "", existing: str = "") -> dict[str, Any]:
    """回填专用：只抽 provides / needs，比整页抽取便宜也更可控。"""
    if not is_configured():
        raise NotConfigured()

    existing_block = (
        f"\n【现有档案（仅供理解人物背景，不要照抄）】\n{existing[:3000]}\n"
        if existing.strip() else ""
    )
    parsed = await chat_json(
        [
            {"role": "system", "content": PROFILE_TAGS_PROMPT},
            {"role": "user", "content": f"""【活动】{event or "未指定"}
【发言人】{speaker or "未指定"}
{existing_block}
【转写全文】
{text[:12000]}
"""},
        ],
        temperature=0.1,
        max_tokens=800,
    )
    return {
        "provides": _clean_tag_list(parsed.get("provides")),
        "needs": _clean_tag_list(parsed.get("needs")),
        "evidence": parsed.get("evidence") if isinstance(parsed.get("evidence"), list) else [],
        "usage": parsed.get("usage", {}),
        "model": parsed.get("model", MODEL),
    }
