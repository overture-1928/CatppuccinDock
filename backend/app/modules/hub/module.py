import asyncio
import json
import re
import time

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select, func, update, delete, or_
from sqlalchemy.orm import load_only
from starlette.concurrency import run_in_threadpool

from app.api.account_sessions import live_session
from app.api.dependencies import require_user, require_mutation_header
from app.core.security import cipher
from app.db.models import DockHub, DockEvent, DockProbe, LoginSession, ServiceIntegration, User, new_id
from app.db.session import SessionLocal
from app.modules.base import Module
from app.modules.custom.module import bind
from .schemas import Save, Settings, Transfer, Hook, Probe
from .worker import event, run_due, run_one, target
from .automation import linkup as linkup, relay as relay
from .integrations import unified as unified
from .automation import jobfile
from .integrations import inspections
from .infrastructure import governance as governance
from .workspace import installed as installed
from .content import research as research
from .personal import personal as personal, atlas as atlas
from .infrastructure import gitplan as gitplan
from .integrations import connector as connector
from .workspace import wave
from .teams import projects
from .personal import lifestyle, catalogue, stay, habitat
from .teams import limits, steward
from .portability import passage, bundles
from .content import archive
from .teams import review, intake
from .personal import home, domestic
from .teams import planning
from .infrastructure import engineering
from .workspace import lenses
from .automation import delivery
from .infrastructure import fleet, public_status
from .portability import collections_export
from .infrastructure import assets
from .portability import transfers
from .content import study
from .workspace import horizon, pulse
from .automation import digest, briefing
from .workspace import orbit, desk, desk_media
from .automation import flows
from .workspace import operations
from .infrastructure import remote
from .content import library
from .teams import collaboration
from .content import assistant
from .workspace import studio
from .content import forge
from .automation import automata
from .workspace import workbench
from .content import sheets
from .portability import lab
from .workspace import plus, studio_tools

router = APIRouter(prefix="/api/hub")
write = [Depends(require_mutation_header)]


def own(db, user):
    db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    hub = db.get(DockHub, user.id)
    if not hub:
        hub = DockHub(user_id=user.id, settings={}, revision="")
        db.add(hub)
    return hub


def view(hub):
    return dict(
        revision=hub.revision if hub else "",
        settings=Settings.model_validate(hub.settings or {} if hub else {}).model_dump(mode="json"),
        discord=bool(hub and hub.webhook),
    )


@router.get("")
def settings(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return view(db.get(DockHub, user.id))


@router.put("", dependencies=write)
def save(payload: Save, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        hub = own(db, user)
        if hub.revision != payload.revision:
            raise HTTPException(409, "다른 기기에서 구성이 바뀌었습니다. 새로 불러온 후 다시 저장하세요.")
        data = payload.settings.model_dump(mode="json")
        if "theme_colors" not in payload.settings.model_fields_set:
            data["theme_colors"] = hub.settings.get("theme_colors", {})
        # Alias membership is assigned only by the owner-checked bookmark endpoint.
        data["aliases"] = hub.settings.get("aliases", {})
        existing = hub.settings.get("templates", [])
        for t in data["templates"]:
            if t not in existing:
                bind(db, user, t["config"], {}, False)
        previous={r["id"]:r for r in hub.settings.get("extra",{}).get("assets",[])}
        current={r["id"]:r for r in data["extra"]["assets"]}
        fleet.asset_log(db,user.id,previous,current)
        for asset in previous.keys()|current.keys():
            a,b=previous.get(asset),current.get(asset)
            if a==b:continue
            change=("추가" if not a else "제거" if not b else " · ".join(
                f"{title} {str(a.get(key,'') or '—')[:60]} → {str(b.get(key,'') or '—')[:60]}"
                for key,title in (("version","버전"),("system","시스템"),("specs","사양"),("address","주소"),("parent","상위 자산"),("name","이름")) if a.get(key)!=b.get(key)))
            if change:event(db,user.id,"activity",f"자산 · {(b or a)['name']} · {change}")
        changed = [k for k, v in data.items() if v != (hub.settings or {}).get(k)]
        if changed:
            from .workspace.studio import version
            version(db,user.id,"settings","all",Settings.model_validate(hub.settings or {}).model_dump(mode="json"))
            names = dict(extra="개인화·운영",
                focus="집중 모드", fixed="높이 고정", schedules="시간별 배치", companions="위젯 연결",
                sessions="작업 세션", routes="내부망 주소", maintenance="점검 시간", dependencies="서비스 의존 관계",
                aliases="별칭",
                smart="스마트 북마크",
                folders="폴더",
                stacks="스택",
                presets="프리셋",
                templates="템플릿",
                plugins="플러그인",
                colors="테마", theme_colors="테마",
                devices="기기별 배치",
                edge="사이드 패널",
                footer="하단 표시",
                footer_items="하단바 항목",
            )
            event(
                db,
                user.id,
                "activity",
                "독 설정 변경 · " + ", ".join(dict.fromkeys(names[k] for k in changed if data[k] or k in hub.settings)),
            )
        hub.settings = data
        hub.revision = new_id()
        db.flush()
        return view(hub)


@router.put("/discord", dependencies=write)
def webhook(payload: Hook, user: User = Depends(require_user)):
    if payload.url and not re.fullmatch(
        r"https://discord\.com/api/webhooks/[0-9]{12,24}/[A-Za-z0-9._-]{20,190}", payload.url
    ):
        raise HTTPException(422, "Discord 웹후크 주소를 확인하세요.")
    with SessionLocal.begin() as db:
        hub = own(db, user)
        hub.webhook = cipher().encrypt(payload.url.encode()).decode() if payload.url else ""
        hub.revision = new_id()
        event(db, user.id, "activity", "Discord 알림 설정 변경")
    return {"ok": True}


def audience(user, sid):
    return (DockEvent.user_id == user.id, or_(DockEvent.recipient == "", DockEvent.recipient == sid))


@router.get("/feed")
def feed(request: Request, user: User = Depends(require_user)):
    from app.modules.registry import registry
    from app.modules.monitoring.router import bookmark_monitors

    with SessionLocal() as db:
        sid = live_session(db, request, user).public_id
        items = []
        # Frequent layout changes must not push alerts out of the notification list.
        for condition in (DockEvent.kind != "activity", DockEvent.kind == "activity"):
            events = db.scalars(
                select(DockEvent)
                .where(*audience(user, sid), condition)
                .order_by(DockEvent.at.desc())
                .limit(150)
            )
            items.extend(
                dict(id=r.id, at=r.at, message=r.message, url=r.url, kind=r.kind, seen=r.seen) for r in events
            )
        items.sort(key=lambda r: r["at"], reverse=True)
        probes = []
        for row in db.scalars(
            select(DockProbe)
            .options(load_only(DockProbe.config, DockProbe.state))
            .where(DockProbe.user_id == user.id)
            .order_by(DockProbe.id)
        ):
            state = row.state
            try:
                if target(db, user, row.config)[2] != row.config["signature"]:
                    state = {"invalid": True}
            except HTTPException:
                state = {"invalid": True}
            probes.append(
                dict(id=row.id, config={k: v for k, v in row.config.items() if k != "signature"}, state=state)
            )
        monitors = []
        if "monitoring" not in registry.disabled:
            mapped = bookmark_monitors(db, user)
            for r in {r.id: r for r in mapped.values()}.values():
                history = r.history or []
                monitors.append(
                    dict(
                        name=r.name,
                        id=r.id,
                        interval=r.interval,
                        links=[key for key,monitor in mapped.items() if monitor.id==r.id],
                        ms=history[-1].get("ms") if history else None,
                        state=r.state,
                        at=r.checked_at,
                        samples=[s["state"] for s in history],
                        failures=[s["at"] for s in history if s["state"] == "down"],
                    )
                )
        services = [
            dict(id=r.id, name=r.config.get("name"), provider=r.provider, at=r.checked_at, error=bool(r.error), metrics=linkup.numeric(r.result or {}) if not r.error else {})
            for r in db.scalars(
                select(ServiceIntegration)
                .options(
                    load_only(
                        ServiceIntegration.config,
                        ServiceIntegration.provider,
                        ServiceIntegration.checked_at,
                        ServiceIntegration.result,
                        ServiceIntegration.error,
                    )
                )
                .where(ServiceIntegration.user_id == user.id)
            )
            if r.provider not in registry.disabled and r.config.get("enabled")
        ]
        row=db.get(flows.DockRecord,(user.id,"automation"))
        return dict(trials=steward.allowed_trials(db,user,sid),events=items, probes=probes, services=services, monitors=monitors, rules=row.data.get("rules",{}) if row else {})


@router.post("/seen", dependencies=write)
def seen(request: Request, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        sid = live_session(db, request, user).public_id
        db.execute(update(DockEvent).where(*audience(user, sid), DockEvent.seen.is_(False)).values(seen=True))
    return {"ok": True}


@router.delete("/events/{key}", dependencies=write)
def dismiss(key: str, request: Request, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        sid = live_session(db, request, user).public_id
        db.execute(delete(DockEvent).where(*audience(user, sid), DockEvent.id == key))
    return {"ok": True}


@router.post("/send", dependencies=write)
def send(payload: Transfer, user: User = Depends(require_user)):
    if payload.url and (payload.url.username or payload.url.password):
        raise HTTPException(422, "인증 정보가 없는 링크를 입력하세요.")
    with SessionLocal.begin() as db:
        own(db, user)
        if payload.recipient and not db.scalar(
            select(LoginSession.public_id).where(
                LoginSession.user_id == user.id,
                LoginSession.public_id == payload.recipient,
                LoginSession.expires_at > time.time(),
            )
        ):
            raise HTTPException(404, "로그인된 기기를 선택하세요.")
        if (
            db.scalar(
                select(func.count())
                .select_from(DockEvent)
                .where(
                    DockEvent.user_id == user.id,
                    DockEvent.kind == "transfer",
                    DockEvent.at > time.time() - 60,
                )
            )
            >= 20
        ):
            raise HTTPException(429, "잠시 후 다시 보내세요.")
        event(
            db, user.id, "transfer", payload.message, url=str(payload.url or ""), recipient=payload.recipient
        )
    return {"ok": True}


@router.post("/probes", dependencies=write)
def add_probe(payload: Probe, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        hub = own(db, user)
        if payload.discord and not hub.webhook:
            raise HTTPException(422, "먼저 Discord 알림을 연결하세요.")
        if db.scalar(select(func.count()).select_from(DockProbe).where(DockProbe.user_id == user.id)) >= 20:
            raise HTTPException(422, "측정 항목은 계정당 20개까지 저장할 수 있어요.")
        cfg = payload.model_dump()
        cfg["signature"] = target(db, user, cfg)[2]
        row = DockProbe(user_id=user.id, config=cfg)
        db.add(row)
        event(db, user.id, "activity", "지표 기록 시작 · " + payload.name)
        db.flush()
        return {"id": row.id}


def probe(db, user, key, lock=False):
    query = select(DockProbe).where(DockProbe.id == key, DockProbe.user_id == user.id)
    row = db.scalar(query.with_for_update() if lock else query)
    if not row:
        raise HTTPException(404, "측정 항목을 찾지 못했어요.")
    return row


@router.get("/probes/{key}")
def history(key: str, user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = probe(db, user, key)
        if target(db, user, row.config)[2] != row.config["signature"]:
            raise HTTPException(409, "원본 지표가 바뀌었습니다.")
        return row.history


@router.post("/probes/{key}/check", dependencies=write)
def check(key: str, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = probe(db, user, key, True)
        if row.state.get("at", 0) > time.time() - 15 or (row.lease and row.next_check > time.time()):
            raise HTTPException(409, "측정 중이거나 최근에 확인했습니다. 잠시 후 다시 시도하세요.")
        row.next_check = 0
    run_one(key)
    return {"ok": True}


@router.delete("/probes/{key}", dependencies=write)
def remove(key: str, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = probe(db, user, key, True)
        event(db, user.id, "activity", "지표 기록 삭제 · " + row.config["name"])
        db.delete(row)
    return {"ok": True}


def version(request, user, previous=None):
    from app.modules.monitoring.router import bookmark_monitors
    from app.modules.registry import registry

    with SessionLocal() as db:
        sid = live_session(db, request, user).public_id
        current = db.get(User, user.id)
        if not current or not current.active or current.role != user.role:
            raise HTTPException(401)
        newest, unread = db.execute(
            select(func.max(DockEvent.at), func.count().filter(DockEvent.seen.is_(False))).where(
                *audience(user, sid)
            )
        ).one()
        stamp = sum(db.scalars(select(DockProbe.next_check).where(DockProbe.user_id == user.id)))
        revision = db.scalar(select(DockHub.revision).where(DockHub.user_id == user.id))
        status = 0
        if "monitoring" not in registry.disabled:
            status = max((m.checked_at or 0 for m in bookmark_monitors(db, user).values()), default=0)
        layout = db.scalar(
            select(func.max(DockEvent.at)).where(
                DockEvent.user_id == user.id,
                DockEvent.kind == "activity",
                or_(DockEvent.message.like("위젯 배치%"), DockEvent.message.like("서비스 연결%")),
            )
        )
        refresh = db.scalar(
            select(func.max(ServiceIntegration.checked_at)).where(ServiceIntegration.user_id == user.id)
        )
        current = [newest, unread, stamp, revision, status, layout, refresh]
        samples=[]
        if previous and refresh!=previous[6]:
            for row in db.scalars(select(ServiceIntegration).where(
                ServiceIntegration.user_id==user.id,
                ServiceIntegration.checked_at > (previous[6] or 0),
            )):
                if row.provider in registry.disabled or not row.config.get("enabled"):
                    continue
                samples.append(dict(id=row.id, at=row.checked_at,error=bool(row.error),
                    metrics={} if row.error else linkup.numeric(row.result or {})))
        return current,samples


@router.get("/stream")
async def stream(request: Request, user: User = Depends(require_user)):
    async def updates():
        last = None
        for _ in range(12):
            if await request.is_disconnected():
                break
            try:
                current,samples = await run_in_threadpool(version, request, user,last)
            except HTTPException:
                return
            if samples:
                yield "event: metrics\ndata: " + json.dumps(samples) + "\n\n"
            if current != last:
                yield "data: " + json.dumps(current) + "\n\n"
                last = current
            else:
                yield ": keep-alive\n\n"
            await asyncio.sleep(4)

    return StreamingResponse(
        updates(),
        media_type="text/event-stream",
        headers={"X-Accel-Buffering": "no", "Cache-Control": "no-cache"},
    )


definition = Module("hub", "독 센터", routers=(router,wave.router,projects.router,lifestyle.router,catalogue.router,stay.router,habitat.router,limits.router,steward.router,passage.router,bundles.router,archive.router,review.router,intake.router,home.router,domestic.router,planning.router,engineering.router,lenses.router,delivery.router,fleet.router,public_status.router,collections_export.router,assets.router,transfers.router,study.router,horizon.router,pulse.router,briefing.router,orbit.router,desk.router,desk_media.router,flows.router,operations.router,remote.router,library.router,collaboration.router,assistant.router,studio.router,forge.router,automata.router,workbench.router,sheets.router,lab.router,plus.router,studio_tools.router), widgets=(forge.widget,unified.widget,inspections.widget), jobs=(run_due,archive.tick,digest.tick,orbit.tick,desk.tick,flows.tick,studio.tick,automata.tick,forge.tick,lab.tick,plus.tick,studio_tools.tick,jobfile.tick))
