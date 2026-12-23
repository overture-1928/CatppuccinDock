"""Account-to-account encrypted selection. No login or integration secrets."""

from collections import Counter
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from pydantic import Field, ValidationError
from app.api.dependencies import require_user
from app.db.models import ServiceIntegration, Tab, User, AppDocument, DockRecord, new_id
from app.db.session import SessionLocal
from app.services import backups
from app.schemas.backups import ImportApply
from app.modules.personal.workspace import known, validate
from . import bundles
from ..content import forge
from ..schemas import Strict, Name, Key
from ..automation.flows import write

router = APIRouter(prefix="/api/hub/passage")


class Selection(Strict):
    target: Name
    tabs: list[Key] = Field(default_factory=list, max_length=100)
    apps: list[Key] = Field(default_factory=list, max_length=40)
    custom: list[Key] = Field(default_factory=list, max_length=24)
    servers: list[Key] = Field(default_factory=list, max_length=100)
    password: str = Field(min_length=12, max_length=128)


def offered(db, uid):
    desk = db.get(DockRecord, (uid, "forge"))
    return dict(
        tabs=[
            dict(id=t.id, name=t.name)
            for t in db.scalars(
                select(Tab).where(Tab.user_id == uid).order_by(Tab.position, Tab.id)
            )
        ],
        apps=[
            dict(id=a.app, count=a.count)
            for a in db.scalars(select(AppDocument).where(AppDocument.user_id == uid))
        ],
        custom=[
            dict(id=a["id"], name=a["name"])
            for a in (desk.data if desk else {}).get("apps", [])
        ],
        servers=[
            dict(
                id=s.id,
                name=str(s.config.get("name") or s.provider)[:80],
                provider=s.provider,
            )
            for s in db.scalars(
                select(ServiceIntegration).where(ServiceIntegration.user_id == uid)
            )
        ],
    )


@router.get("")
def choices(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return dict(account=user.username, **offered(db, user.id))


class Reconnect(Strict):
    provider: Key
    name: Name


class Package(Strict):
    version: Literal[1]
    account: Name
    target: Name
    tabs: list[dict] = Field(max_length=100)
    apps: dict[Key, list[dict]] = Field(max_length=40)
    custom: list[forge.App] = Field(max_length=24)
    servers: list[Reconnect] = Field(max_length=100)


@router.post("/pack", dependencies=write)
def pack(p: Selection, user: User = Depends(require_user)):
    with SessionLocal() as db:
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        data = offered(db, user.id)
        for k, options in data.items():
            if set(getattr(p, k)) - {o["id"] for o in options}:
                raise HTTPException(409, "선택한 자료를 현재 계정에서 찾지 못했습니다.")
        doc = backups.export_document(db, user, False, False, False, True, False)
        tabs = [v for t, v in zip(data["tabs"], doc["tabs"]) if t["id"] in p.tabs]
        for t in tabs:
            for c in t["categories"]:
                c["links"] = [v for v in c["links"] if not v.get("shared_link_id")]
        w = doc["workspace"]
        package = Package(
            version=1,
            account=user.username,
            target=p.target,
            tabs=tabs,
            apps={k: w["apps"][k] for k in p.apps},
            custom=[
                a for a in w["bundle"]["desk"].get("apps", []) if a["id"] in p.custom
            ],
            servers=[
                dict(name=s["name"], provider=s["provider"])
                for s in data["servers"]
                if s["id"] in p.servers
            ],
        )
        if len(package.model_dump_json().encode()) > 10 * 1024**2:
            raise HTTPException(413, "이전 파일은 10 MiB까지입니다. 항목을 나누세요.")
        return backups.encrypt_document(package.model_dump(mode="json"), p.password)


class Envelope(Strict):
    document: dict
    password: str = Field(min_length=12, max_length=128)
    conflicts: Literal["copy", "merge"] = "copy"
    suffix: Name = "이전"


def unique(name, seen, suffix, limit=80):
    original = name
    n = 0
    while name in seen:
        n += 1
        tag = " · " + suffix[:30] + (" " + str(n) if n > 1 else "")
        name = original[: limit - len(tag)] + tag
    seen.add(name)
    return name


@router.post("/preview", dependencies=write)
def preview(p: Envelope, user: User = Depends(require_user)):
    if (
        p.document.get("format") != "CatppuccinDock.encrypted"
        or len(backups.serialized(p.document)) > 15 * 1024**2
    ):
        raise HTTPException(422, "암호화된 포털 이전 파일을 선택하세요.")
    try:
        content = Package.model_validate(backups.unseal(p.document, p.password))
    except ValidationError as exc:
        raise HTTPException(422, "선택 이전 형식을 확인하세요.") from exc
    if content.target != user.username:
        raise HTTPException(403, "이 파일의 수신 계정이 아닙니다.")
    with SessionLocal.begin() as db:
        data = offered(db, user.id)
        changes = Counter()
        tabs = {t["name"] for t in data["tabs"]}
        names = {v["name"] for v in data["custom"]}
        mapping = {a.id: new_id() for a in content.custom}
        if len(mapping) != len(content.custom) or len(mapping) + len(names) > 24:
            raise HTTPException(422, "내 앱 개수와 중복 식별자를 확인하세요.")
        for t in content.tabs:
            if (
                not isinstance(t.get("name"), str)
                or t.get("widgets")
                or t.get("background_key")
            ):
                raise HTTPException(422, "탭 구성을 확인하세요.")
            if t["name"] in tabs:
                if p.conflicts == "copy":
                    t["name"] = unique(t["name"], tabs, p.suffix)
                    changes["탭 이름 변경"] += 1
                else:
                    changes["기존 탭으로 합침"] += 1
            tabs.add(t["name"])
        for app in content.custom:
            old = app.name
            app.name = unique(app.name, names, p.suffix)
            changes["내 앱 이름 변경"] += int(old != app.name)
            app.id = mapping[app.id]
            for field in app.fields:
                if field.type in ("link", "rollup"):
                    ref, *rest = field.option.split(":")
                    if ref not in mapping:
                        raise HTTPException(
                            422, "연결된 내 앱도 함께 선택해 내보내세요."
                        )
                    field.option = ":".join([mapping[ref], *rest])
                    changes["앱 참조 다시 연결"] += 1
        for app, rows in content.apps.items():
            known(app)
            backups_app = validate(app, rows)
            existing = db.get(AppDocument, (user.id, app))
            prev = existing.records if existing else []
            ids = {v["id"] for v in prev}
            titles = {k for v in prev for k in [v["title"], *v.get("aliases", [])]}
            days = {v.get("day") for v in prev}
            keep = []
            for r in backups_app:
                if app == "journal" and r.get("day") in days:
                    changes["같은 날짜 일기 제외"] += 1
                    continue
                if r["id"] in ids:
                    if p.conflicts == "merge":
                        changes["같은 기록 제외"] += 1
                        continue
                    r["id"] = new_id()
                    changes["기록 키 변경"] += 1
                if app == "wiki":
                    old = r["title"]
                    r["title"] = unique(old, titles, p.suffix, 200)
                    changes["문서 이름 변경"] += int(old != r["title"])
                    r["aliases"] = [k for k in r.get("aliases", []) if k not in titles]
                    titles.update(r["aliases"])
                if app == "time":
                    r["start"] = 0
                keep.append(r)
            validate(app, [*prev, *keep])
            content.apps[app] = keep
        custom = [v.model_dump() for v in content.custom]
        doc = backups.open_document(
            dict(
                tabs=content.tabs or [dict(name="temporary")],
                workspace=dict(
                    apps=content.apps,
                    widget_ids=[],
                    grids={},
                    bundle=dict(desk=dict(apps=custom), graphs=[], files=[]),
                ),
            ),
            "",
        )
        if not content.tabs:
            doc["tabs"] = []
        if any(
            v.get("shared_link_id")
            for t in doc["tabs"]
            for c in t["categories"]
            for v in c["links"]
        ):
            raise HTTPException(422, "공유 링크는 원본에서 관리하세요.")
        preview = backups.stage(db, user, "passage", doc)
        return dict(
            account=content.account,
            target=user.username,
            id=preview,
            changes=changes,
            tabs=[t["name"] for t in content.tabs],
            records=sum(map(len, content.apps.values())),
            custom=[a.name for a in content.custom],
            servers=content.servers,
        )


@router.post("/apply/{key}", dependencies=write)
def apply(key: Key, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        before = bundles.capture(db, user.id)
        params = ImportApply(preview_id=key, apply_apps=True, sections=["apps"])
        result = backups.apply(db, user, params, "passage")
        bundles.record(db, user.id, before, "포털 이전")
        return result
