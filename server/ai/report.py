"""战报生成客户端。

和词条抽取（deepseek.py）共用同一套密钥与端点，但任务完全不同：
抽取是「把口语变成结构化词条」，战报是「把词条变成对外传播的稿件」，
所以提示词、温度、输出格式都单独一套。

输出 JSON：
    { "title": "...", "body": "markdown", "quotes": [{"text","from"}], "notes": ["..."] }
"""

import json
from typing import Any

import httpx

from ai import deepseek
from ai.privacy import prepare_messages

TIMEOUT = httpx.Timeout(240.0, connect=15.0)

SYSTEM_PROMPT = """你是「知合」社区的编辑。任务是把一场线下沙龙的知识沉淀，改写成一篇可以直接对外发布的战报。

## 核心原则

1. 读者是没到场的人。
   他不认识在场任何人，也没听过这个社群。第一段就要让他明白：这场会聊了什么、为什么值得花三分钟看完。
   不要写「本次沙龙于 X 月 X 日举行」这种开场。

2. 只写素材里有的。
   人名、公司、金额、订单量、团队规模、准确率一律照抄素材，不得推算、不得补充、不得美化。
   素材里标了「待核实」「自述」的，写的时候保留限定语（例如「据其本人自述」）。
   素材没有的信息（比如下一场时间、报名方式）直接不写，绝对不要编。

3. 有冲突不要抹平。
   同一件事在素材里有两种说法时，并列写出来。这个社群的纪律就是并列不取舍，
   战报里也不要替读者下结论。

4. 不要写成会议纪要。
   纪要记录「谁说了什么」，战报提炼「这对读者意味着什么」。
   人物只在能支撑观点时出现，不做逐人介绍，不按顺序点名。

5. 标题要具体到能看出内容。
   禁用「圆满举办」「成功召开」「顺利落幕」这类词。标题里最好有一个具体的数字或反常识的判断。

6. 不要写成宣传稿。
   不吹社群、不喊口号、不用「赋能」「闭环」「抓手」这类词。用具体的事和数字说话。

## 三种文体

### wechat（公众号推文，800–1200 字）
- 用 `## 小标题` 分 3–4 节，**必须用 markdown 的 `##` 语法，不要用 `**加粗行**` 代替小标题**，否则排版会塌成一整片
- 小标题本身要有信息量，能当摘要读（「交付模式变了：5 人的项目现在 1 人做」好过「关于交付的思考」）
- 至少一处 `> ` 引用原文金句，注明发言人
- 可以有 `- ` 列表，但不要通篇条目
- 结尾自然收束，不要写「敬请期待」

### moments（朋友圈短文，250–350 字）
- 不写小标题，2–4 段，段落短，适合手机竖屏阅读
- 用「」标出一句最值得转发的判断
- 不要用 markdown 标题语法，第一行就是正文
- 可以在最后一句留个钩子，但不要写「评论区扣 1」

### memo（内部纪要，600–900 字）
- 用 `## 一、核心结论` 这类带序号的 `##` 小标题
- `## 一、核心结论`：3–5 条，每条一句话，`- ` 开头
- `## 二、值得跟进的人与事`：写清谁、做什么、下一步该做什么
- `## 三、待核实`：素材里存疑或前后矛盾的事实，逐条列出
- `## 四、待办`：3–5 条可执行动作

## 输出

只返回一个 JSON 对象，不要解释文字，不要 markdown 代码围栏：

{
  "title": "标题（memo 与 wechat 必填；moments 可留空字符串）",
  "body": "markdown 正文",
  "quotes": [{"text": "直接引用的原话", "from": "发言人"}],
  "notes": ["发布前需要人工核实的事实，逐条一行"]
}

body 里**不要**写 `# 一级标题`——标题已经放在 title 字段里，重复会渲染成两个标题。
小节一律用 `## `。"""


def is_configured() -> bool:
    return deepseek.is_configured()


def _build_user_prompt(material: str, tone: str, event_title: str) -> str:
    tone_hint = {
        "wechat": "公众号推文，800–1200 字",
        "moments": "朋友圈短文，250–350 字",
        "memo": "内部纪要，600–900 字",
    }.get(tone, "公众号推文，800–1200 字")

    return f"""【活动】{event_title}
【文体】{tone_hint}

【素材】
{material}

请按系统提示里的规范写这篇战报。素材里没有的信息一律不写。"""


@deepseek.bounded_ai
async def generate(material: str, tone: str, event_title: str) -> dict[str, Any]:
    if not is_configured():
        raise deepseek.NotConfigured()

    payload = {
        "model": deepseek.MODEL,
        "messages": prepare_messages([
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": _build_user_prompt(material, tone, event_title)},
        ]),
        "response_format": {"type": "json_object"},
        # 战报需要一点文笔，温度比词条抽取高，但不能高到开始编
        "temperature": 0.65,
        "max_tokens": 4000,
    }

    headers = {"Authorization": f"Bearer {deepseek.API_KEY}", "Content-Type": "application/json"}

    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        resp = await client.post(f"{deepseek.BASE_URL}/chat/completions", json=payload, headers=headers)

    if resp.status_code != 200:
        detail = resp.text[:300]
        try:
            detail = resp.json().get("error", {}).get("message", detail)
        except Exception:
            pass
        raise deepseek.UpstreamError(resp.status_code, detail)

    data = resp.json()
    content = (data["choices"][0]["message"]["content"] or "").strip()
    if content.startswith("```"):
        content = content.split("\n", 1)[1] if "\n" in content else content
        content = content.rsplit("```", 1)[0]

    try:
        parsed = json.loads(content)
    except json.JSONDecodeError as e:
        raise deepseek.UpstreamError(502, f"模型没有返回合法 JSON：{e}")

    parsed["usage"] = data.get("usage", {})
    parsed["model"] = data.get("model", deepseek.MODEL)
    return parsed
