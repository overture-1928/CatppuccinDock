"""Typed search over account-owned snapshots. No upstream requests."""

import time
import hashlib
import json
from datetime import date, datetime
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from pydantic import Field, model_validator
from app.db.models import (
    DockProbe,
    DockEvent,
    DockRecord,
    ServiceIntegration,
    AppDocument,
    WidgetInstance,
    User,
)
from app.db.session import SessionLocal
from app.api.dependencies import require_user
from ..schemas import Strict, Key
from ..automation.flows import locked, write

router = APIRouter(prefix="/api/hub/lenses")


class Lens(Strict):
    phrase: str = Field("", max_length=120)
    after: date | None = None
    before: date | None = None
    state: Literal["", "failed", "ok"] = ""
    kind: Literal["", "money", "bytes", "ms", "metric"] = ""
    low: float | None = Field(None, ge=-1e18, le=1e18, allow_inf_nan=False)
    high: float | None = Field(None, ge=-1e18, le=1e18, allow_inf_nan=False)
    zone: str = Field("UTC", max_length=80)

    @model_validator(mode="after")
    def consistent(self):
        try:
            ZoneInfo(self.zone)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("올바른 시간대를 선택하세요.") from None
        if self.after and self.before and self.before < self.after:
            raise ValueError("날짜 순서를 확인하세요.")
        if self.high is not None and self.low is not None and self.high < self.low:
            raise ValueError("수치 범위를 확인하세요.")
        return self


@router.post("", dependencies=write)
def search(p: Lens, user: User = Depends(require_user)):
    from app.modules.registry import registry
    from ..portability.lab import record

    uid = user.id
    zone = ZoneInfo(p.zone)
    parts = p.phrase.casefold().split()
    hits = []
    total = 0

    def add(
        key, title, detail, day, kind="", value=None, state="", app="", panel="자료"
    ):
        nonlocal total
        if p.kind and kind != p.kind or p.state and state != p.state:
            return
        if p.low is not None and (value is None or value < p.low):
            return
        if p.high is not None and (value is None or value > p.high):
            return
        if isinstance(day, (float, int)):
            day = datetime.fromtimestamp(day, zone).date().isoformat()
        if p.after and (not day or day < p.after.isoformat()):
            return
        if p.before and (not day or day > p.before.isoformat()):
            return
        if parts and not all(
            part in (title + " " + detail).casefold() for part in parts
        ):
            return
        total += 1
        if len(hits) < 5000:
            hits.append(
                dict(
                    id=key,
                    title=title[:110],
                    detail=detail[:160],
                    day=day,
                    kind=kind,
                    value=value,
                    state=state,
                    app=app,
                    panel=panel,
                )
            )

    with SessionLocal() as db:
        if p.kind in ("", "money") and "personal" not in registry.disabled:
            for key, rows in db.execute(
                select(AppDocument.app, AppDocument.records).where(
                    AppDocument.user_id == uid
                )
            ):
                for i, r in enumerate(rows):
                    day = (
                        r.get("day")
                        or r.get("date")
                        or r.get("first")
                        or r.get("due")
                        or ""
                    )
                    if not isinstance(day, str) or len(day) < 10:
                        day = ""
                    title = r.get("title") or r.get("name") or r.get("label")
                    if not title:
                        continue
                    text = " · ".join(
                        str(r[x])[:60]
                        for x in ["kind", "category", "group", "status", "shop"]
                        if r.get(x)
                    )
                    money = key in ("ledger", "split", "subscriptions")
                    add(
                        f"{key}:{r.get('id', i)}",
                        str(title),
                        ("가계부 · " if key == "ledger" else "") + text,
                        day[:10],
                        "money" if money else "",
                        r.get("amount") if money else None,
                        app=key,
                    )
        if p.kind in ("", "bytes"):
            for f in db.scalars(
                select(DockRecord.data).where(
                    DockRecord.user_id == uid, DockRecord.key.startswith("file:")
                )
            ):
                if not f.get("isolated"):
                    add(
                        "file:" + f["id"],
                        f["name"],
                        "파일 · " + f.get("album", ""),
                        f["at"],
                        "bytes",
                        f["size"],
                        "ok",
                        panel="자료",
                    )
            for v in record(db, uid, "backup-schedule").get("entries", []):
                add(
                    "backup:" + v["id"],
                    "자동 백업",
                    "저장 완료",
                    v["at"],
                    "bytes",
                    v["size"],
                    "ok",
                    panel="운영",
                )
        if not p.kind:
            for e in db.scalars(
                select(DockEvent)
                .where(
                    DockEvent.user_id == uid,
                    DockEvent.recipient == "",
                    DockEvent.kind != "transfer",
                )
                .order_by(DockEvent.at.desc())
                .limit(1500)
            ):
                state = (
                    "failed"
                    if e.kind in ("warning", "alarm") or "실패" in e.message
                    else "ok"
                    if e.kind == "recovery" or "완료" in e.message
                    else ""
                )
                add("event:" + e.id, e.message, "알림", e.at, state=state, panel="알림")
        if p.kind in ("", "ms"):
            for s in db.scalars(
                select(ServiceIntegration).where(ServiceIntegration.user_id == uid)
            ):
                stats = record(db, uid, "timing:" + s.id)
                if stats.get("rev") != s.revision:
                    continue
                for at, duration, failed, widget in stats.get("list", []):
                    add(
                        f"time:{s.id}:{at}",
                        s.config.get("name", s.provider),
                        s.provider + " · 응답 시간",
                        at,
                        "ms",
                        duration,
                        "failed" if failed else "ok",
                        panel="운영",
                    )
        if p.kind in ("", "metric"):
            for probe in db.scalars(select(DockProbe).where(DockProbe.user_id == uid)):
                cfg = probe.config
                for at, s, n, total_samples in (probe.history or {}).get("month", []):
                    if total_samples:
                        add(
                            f"probe:{probe.id}:{at}",
                            cfg["name"],
                            "지표 · 6시간 평균 · " + cfg["field"],
                            at,
                            "metric",
                            round(s / n, 5) if n else None,
                            "failed" if n < total_samples else "ok",
                            panel="운영",
                        )
    hits.sort(key=lambda r: r["day"], reverse=True)
    return dict(items=hits[:1000], total=total)


class Baseline(Strict):
    revision: str = Field("", max_length=64)
    signature: str = Field(max_length=64)
    rows: dict[str, str] | None = Field(None, max_length=1000)


def binding(db, user, key):
    w = db.get(WidgetInstance, key)
    if not w or w.user_id != user.id or w.widget_type != "hub.view":
        raise HTTPException(404, "검색 위젯을 찾지 못했습니다.")
    selected = {k: w.config.get(k) for k in ("term", "source", "lens")}
    return hashlib.sha256(json.dumps(selected, sort_keys=True).encode()).hexdigest()


def snapshot(row, signature):
    if not row or row.data.get("signature") != signature:
        return dict(signature=signature, revision="", at=None, rows={})
    return row.data


@router.get("/{key}")
def read(key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        return snapshot(
            db.get(DockRecord, (user.id, "baseline:" + key)), binding(db, user, key)
        )


@router.post("/{key}", dependencies=write)
def update(key: Key, p: Baseline, user: User = Depends(require_user)):
    from app.db.models import new_id

    with SessionLocal.begin() as db:
        row = locked(db, user.id, "baseline:" + key)
        sig = binding(db, user, key)
        if p.signature != sig or p.revision != snapshot(row, sig)["revision"]:
            raise HTTPException(409, "다른 기기에서 조건이나 확인 시각이 바뀌었습니다.")
        if p.rows is None:
            row.data = {}
        else:
            if any(len(k) > 180 or len(v) > 110 for k, v in p.rows.items()):
                raise HTTPException(422, "검색 결과 길이를 확인하세요.")
            row.data = dict(
                signature=sig, revision=new_id(), at=time.time(), rows=p.rows
            )
        return snapshot(row, sig)
