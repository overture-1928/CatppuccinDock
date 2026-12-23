"""Explicit memory selection and local preflight. This module never contacts a model."""

from datetime import date, datetime, timezone
import hashlib
import json
from typing import Literal
from pydantic import Field
from fastapi import HTTPException
from ..schemas import Strict, Key

WAVE_SCOPES = {
    "structure":{"servers"},
    "revise":{"servers"},
    "boardplan":{"servers"},
    "responsebook":{"servers","events","documents","apps"},
    "operator":{"servers","events"},
    "flowplan":{"servers"},
    "design": {"servers"},
    "diagnose": {"servers", "events"},
    "capacity": {"servers"},
    "curate": {"bookmarks"},
    "weekplan": {"events", "apps", "tasks"},
    "crosslink": {"documents", "pages", "apps", "bookmarks"},
}
Task = Literal["structure","revise","boardplan","responsebook",
    "operator","flowplan",
    "design",
    "diagnose",
    "capacity",
    "curate",
    "weekplan",
    "crosslink",
    "chat",
    "organize",
    "widget",
    "rule",
    "calendar",
    "meeting",
    "inbox",
    "report",
    "app",
    "flow",
    "routines",
    "weekly",
    "monthly",
    "summary",
    "compare",
]


class Route(Strict):
    server: Key
    model: str = Field(min_length=1, max_length=160)
    ceiling: float = Field(ge=0, le=100000, allow_inf_nan=False)


class Fact(Strict):
    id: Key
    text: str = Field(min_length=1, max_length=500)
    until: date | None = None


class Term(Strict):
    alias: str = Field(min_length=2, max_length=64)
    meaning: str = Field(min_length=1, max_length=140)


class Exercise(Strict):
    id: Key
    question: str = Field(min_length=1, max_length=400)
    document: Key
    expected: str = Field("", max_length=180)
    previous: list[str] = Field(default_factory=list, max_length=10)


def active(fact):
    return fact.until is None or fact.until >= datetime.now(timezone.utc).date()


def terms(text, settings):
    import re

    mapping = {t.alias.casefold(): t.meaning for t in settings.terms}
    if not mapping:
        return text
    pattern = "|".join(re.escape(k) for k in sorted(mapping, key=len, reverse=True))
    return re.sub(
        pattern, lambda m: mapping.get(m[0].casefold(), m[0]), text, flags=re.IGNORECASE
    )[:2000]


def quotation(config, provider, p, material, history, instruction, revision):
    route = config.routes.get(p.mode)
    price = config.prices.get(provider + "/" + p.model)
    cap = route.ceiling if route else None
    # Conservative byte estimate with room for message framing and a bounded output.
    units = (
        len(
            json.dumps(
                [p.question, material, history, instruction], ensure_ascii=False
            ).encode()
        )
        + 1024
    )
    limit = {"ollama": 1500, "claude": 1800}.get(provider, 2500)
    cost = (units * price[0] + limit * price[1]) / 1e6 if price else None
    error = ""
    if route:
        if route.server != p.server or route.model != p.model:
            error = "이 작업에서 허용한 연결과 모델을 선택하세요."
        elif cost is None:
            error = "이 작업에 지정한 모델의 입력·출력 단가를 먼저 등록하세요."
        elif cost > cap:
            error = "예상 금액이 작업 한도를 넘습니다. 첨부를 줄이거나 대화 기록을 제외하세요."
    digest = hashlib.sha256(
        json.dumps(
            [
                p.model,
                p.server,
                revision,
                p.mode,
                p.question,
                material,
                history,
                instruction,
                p.facts,
                price,
                cap,
            ],
            ensure_ascii=False,
        ).encode()
    ).hexdigest()
    return dict(
        cost=cost, cap=cap, error=error, digest=digest, limit=limit, units=units
    )


def prepare(p, c, provider, config, past, revision, instruction):
    from .assistant import scrub

    def clean(text):
        result = scrub(text)
        return result.replace(c.secret, "[비공개]") if c.secret else result

    available = {f.id: f for f in config.facts if active(f)}
    if any(k not in available for k in p.facts):
        raise HTTPException(409, "선택한 사실이 삭제되었거나 만료되었습니다.")
    additions = [available[i].text for i in dict.fromkeys(p.facts)]
    context = clean(
        "\n".join([p.context, *["승인한 사실 · " + s for s in additions]]).strip()
    )
    if len(context) > 14000:
        raise HTTPException(
            422, "선택한 사실을 포함해 자료를 14,000자 이내로 줄이세요."
        )
    if p.expand:
        p.question = terms(p.question, config)
    p.question = clean(p.question)
    history = [(clean(a), clean(b)) for a, b in past]
    info = quotation(config, provider, p, context, history, instruction, revision)
    return dict(
        **info,
        context=context,
        history=history,
        question=p.question,
        instruction=instruction,
    )
