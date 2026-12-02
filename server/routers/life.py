"""人生决策：独立于知识库的《高性价比人生指南》问答工具。

- 语料在 data/life-book（CC BY 4.0），不进 vault / 不进 /kb
- 先检索「章 · 条」，再让模型只基于检索结果回答并标注第几章第几条
- 自伤 / 急救类问题不交给模型，直接给固定求助信息
"""

import asyncio
import os
import random
import time
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

import auth
import ratelimit
import life_book
from ai import deepseek

router = APIRouter(prefix="/api/life", tags=["life"],
                   dependencies=[Depends(auth.require_user)])

SELF_HARM = ("自杀", "想死", "不想活", "轻生", "自残", "结束生命", "跳楼", "割腕", "喝农药", "烧炭")
EMERGENCY = ("胸痛", "呼吸困难", "大出血", "昏迷", "抽搐", "中毒", "窒息", "溺水", "火灾", "触电", "心脏骤停")

SAFE_SELF_HARM = (
    "先停一下，这条不需要算账。\n\n"
    "如果你或身边的人正在经历自伤/自杀的想法，请立刻联系身边的人陪着，并拨打：\n"
    "- 心理援助热线 **12356**\n"
    "- 急救 **120**，报警 **110**\n\n"
    "书里这一节也写了：有自杀念头，先告诉一个你信得过的人（第 1 章第 25、32、43 条）。\n"
    "这里不提供方法，也不做评价，先把人照顾好。"
)
SAFE_EMERGENCY = (
    "这属于急救场景，先别查资料、别算账。\n\n"
    "1. 立刻拨打 **120**（火灾/溺水同时打 **110/119**）\n"
    "2. 让身边的人一起帮忙，不要独自处理\n"
    "3. 按接线员的指示做，不要自行用药或搬运伤者\n\n"
    "《高性价比人生指南》第 13 章「紧急情况」有更细的处置步骤，但现场以急救人员指令为准。"
)

DISCLAIMER = "以上内容来自《高性价比人生指南》的整理，只用于帮你算账，不构成医疗、法律或投资建议；具体问题请找对应专业人士。"

SYSTEM_PROMPT = """你是「人生决策」工具，只依据用户消息里给出的《高性价比人生指南》【资料】回答。

规则：
1. 只能使用【资料】里的内容，不得补充资料之外的事实、数字、人名或法条；资料不够就直说“书里没有写到”。
2. 回答用三段：
   结论：一句话给判断（值 / 不值 / 看情况，看情况要说清条件）
   算账：成本、收益、最坏情况，用资料里的数字并标注 [来源 N]
   依据：标注「第 X 章第 Y 条」，可附一句原文短引
3. 不超过 450 字，全程中文，不要说教。
4. 遇到医疗、法律、急救、自伤问题，只给“去找谁/打什么电话”，不给具体诊疗或法律操作。
5. 结尾固定加一句：以上只是按书算账，不构成专业建议。"""


class AskRequest(BaseModel):
    question: str
    top_k: int = 4


def _crisis_answer(question: str) -> str | None:
    if any(k in question for k in SELF_HARM):
        return SAFE_SELF_HARM
    if any(k in question for k in EMERGENCY):
        return SAFE_EMERGENCY
    return None


def _material(sources: list[dict]) -> str:
    return "\n\n".join(
        f"[来源 {s['n']}]《{s['chapter_title']}》{s['heading']} {s['item_title']}\n{s['text']}"
        for s in sources
    )


@router.get("/chapters")
def chapters():
    return {
        "chapters": life_book.chapters(),
        "book": {
            "title": "高性价比人生指南",
            "license": "CC BY 4.0",
            "source": "https://github.com/eternity4719/HowToLiveBetter",
        },
    }


@router.get("/chapters/{chapter_id}")
def chapter(chapter_id: str):
    ch = life_book.chapter_body(chapter_id)
    if not ch:
        raise HTTPException(404, "章节不存在")
    return ch


@router.get("/daily")
def daily():
    qs = life_book.daily_questions()
    idx = date.today().toordinal() % len(qs)
    return {"question": qs[idx], "date": date.today().isoformat(), "index": idx}


@router.get("/random")
def random_question():
    qs = life_book.daily_questions()
    return {"question": random.choice(qs)}


@router.post("/ask")
async def ask_life(req: AskRequest, user: dict = Depends(auth.require_user)):
    limit = int(os.getenv("LIFE_LIMIT_PER_HOUR") or 30)
    allowed, wait = ratelimit.hit(f"life:{user['id']}", limit=limit, window_seconds=3600)
    if not allowed:
        raise HTTPException(429, f"问得太频繁了，请 {max(wait // 60, 1)} 分钟后再试")

    question = (req.question or "").strip()
    if len(question) < 2:
        raise HTTPException(400, "问题太短，至少写两个字")
    if len(question) > 500:
        raise HTTPException(400, "问题太长，控制在 500 字以内")

    t0 = time.time()
    safe = _crisis_answer(question)
    if safe:
        return {"answer": safe, "sources": [], "safety": True,
                "usage": {}, "seconds": round(time.time() - t0, 1)}

    top_k = max(1, min(int(req.top_k or 4), 6))
    sources = await asyncio.to_thread(life_book.search, question, top_k)
    if not sources:
        return {
            "answer": "这本书里没有写到和这个问题相关的内容。可以换个说法，或者把问题拆具体一点（比如“要不要”“值不值”“先做什么”）。",
            "sources": [], "safety": False, "usage": {}, "model": "",
            "seconds": round(time.time() - t0, 1),
        }

    material = _material(sources)
    for s in sources:
        s.pop("text", None)
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": f"【问题】{question}\n\n【资料】\n{material}\n\n请只依据上面的资料回答。"},
    ]
    try:
        result = await deepseek.chat(messages, temperature=0.2, max_tokens=1000)
    except deepseek.NotConfigured as e:
        raise HTTPException(503, str(e))
    except deepseek.UpstreamError as e:
        raise HTTPException(502, str(e))

    answer = (result.get("content") or "").strip()
    return {
        "answer": answer,
        "sources": sources,
        "safety": False,
        "disclaimer": DISCLAIMER,
        "usage": result.get("usage", {}),
        "seconds": round(time.time() - t0, 1),
    }
