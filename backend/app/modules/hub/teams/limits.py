"""Owner-only inspection of the readings pipeline."""

import time
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import select
from app.api.dependencies import require_user, require_mutation_header
from app.db.models import User, WidgetInstance, ServiceIntegration, new_id
from app.db.session import SessionLocal
from app.integrations import usage
from ..schemas import Strict, Key

router = APIRouter(prefix="/api/hub/usage")


class Policy(Strict):
    revision: Key
    version: str = Field("", max_length=36)
    priority: list[Key] = Field(default_factory=list, max_length=128)
    reserve: int = Field(ge=0, le=1000000)
    accept: float | None = None


def source(db, uid, key, lock=False):
    from app.modules.registry import registry

    q = select(ServiceIntegration).where(
        ServiceIntegration.user_id == uid, ServiceIntegration.id == key
    )
    row = db.scalar(q.with_for_update() if lock else q)
    if not row or row.provider in registry.disabled:
        raise HTTPException(404, "연동을 찾지 못했습니다.")
    return row


def targets(db, row):
    return [
        dict(id=w.id, name=w.title or w.widget_type, enabled=w.enabled)
        for w in db.scalars(
            select(WidgetInstance).where(WidgetInstance.user_id == row.user_id)
        )
        if usage.matches(w, row)
    ]


@router.get("/{key}")
def detail(key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = source(db, user.id, key)
        data = usage.load(db, row)
        now = time.time()
        counts = [
            sum(v[i] for k, v in data.get("calls", {}).items() if int(k) > now - 3600)
            for i in range(3)
        ]
        retry = max(
            [data.get("resume", 0)]
            + [v.get("until", 0) for v in row.result.values() if v.get("error")]
        )
        q = data.get("quota", {})
        return dict(
            id=key,
            revision=row.revision,
            version=data.get("version", ""),
            cards=targets(db, row),
            scope=row.config.get("scope", "")
            if row.provider in {"jsonapi", "mapped"}
            else None,
            priority=data.get("priority", []),
            reserve=data.get("reserve", 0),
            at=row.checked_at,
            counts=counts,
            quota=q if q.get("until", 0) > now else None,
            retry=retry if retry > now else None,
            baseline=data.get("baseline", {}),
            shape=data.get("shape", {}),
        )


@router.put("/{key}", dependencies=[Depends(require_mutation_header)])
def save(key: Key, p: Policy, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = source(db, user.id, key, True)
        data = usage.load(db, row).copy()
        if p.revision != row.revision or p.version != data.get("version", ""):
            raise HTTPException(409, "연결 또는 정책이 바뀌었습니다. 다시 확인하세요.")
        if set(p.priority) - {t["id"] for t in targets(db, row) if t["enabled"]}:
            raise HTTPException(422, "연결되어 있는 활성 카드만 지정하세요.")
        if p.accept is not None:
            if p.accept != row.checked_at or not data.get("shape"):
                raise HTTPException(409, "응답이 바뀌었습니다. 새로고침 후 확인하세요.")
            data["baseline"] = data["shape"]
        usage.persist(
            db,
            row,
            dict(
                data,
                reserve=p.reserve,
                priority=list(dict.fromkeys(p.priority)),
                version=new_id(),
            ),
        )
        return dict(ok=True)
