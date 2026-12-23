"""Previewable, bounded data selections for the six wave assistant modes."""

from datetime import date, timedelta
from typing import Literal
from fastapi import Depends, HTTPException
from pydantic import Field
from app.api.dependencies import require_user
from app.db.models import User
from app.db.session import SessionLocal
from .assistant import candidates, prefs, Search, scrub
from .ai_policy import WAVE_SCOPES
from ..workspace.wave import router, write
from ..schemas import Strict


class Material(Strict):
    mode: Literal["structure","revise","boardplan","responsebook","operator","flowplan","diagnose", "capacity", "weekplan", "crosslink"]
    term: str = Field("", max_length=80)
    day: date


@router.post("/material", dependencies=write)
def material(p: Material, user: User = Depends(require_user)):
    scopes = WAVE_SCOPES[p.mode]
    with SessionLocal() as db:
        if scopes - set(prefs(db, user.id).scopes):
            raise HTTPException(403, "AI 설정에서 필요한 자료 접근을 허용하세요.")
        buckets = {}
        allowed = {
            "structure":{"service"},"revise":{"service"},"boardplan":{"service"},
            "responsebook":{"service","event","wiki","document"},
            "operator":{"service","event"},
            "flowplan":{"service"},
            "diagnose": {"service", "event"},
            "capacity": {"service"},
            "crosslink": {"wiki", "kanban", "document", "archive", "bookmark"},
            "weekplan": {"calendar", "task", "event"},
        }[p.mode]
        for app, key, title, text in candidates(
            db, user, Search(scopes=sorted(scopes), question="자료")
        ):
            if app not in allowed:
                continue
            if app == "event" and p.mode!="responsebook" and text[:10] < (p.day - timedelta(days=7)).isoformat():
                continue
            if p.mode == "weekplan" and app == "task" and text.endswith(" 완료"):
                continue
            clean = scrub(str(text or ""))
            title = scrub(str(title or ""))[:100]
            if p.term and p.term.casefold() not in (title + " " + clean).casefold():
                continue
            group = buckets.setdefault(app, [])
            if len(group) < 30:
                group.append(
                    dict(
                        kind=app,
                        id=key,
                        title=title,
                        snippet=clean[: 600 if app == "service" else 240],
                    )
                )
        return {
            "items": [
                group[i]
                for i in range(30)
                for group in buckets.values()
                if len(group) > i
            ][:60]
        }
