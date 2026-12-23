"""Per-owner history, account transfers and explicit row-level collaboration."""

import base64
import time
from copy import deepcopy
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, ValidationError, model_validator
from sqlalchemy import select
from app.api.dependencies import require_mutation_header, require_user
from app.core.security import cipher
from app.db.models import DockRecord, User, new_id
from app.db.session import SessionLocal
from ..content import forge
from ..automation import automata
from ..infrastructure.assets import Families
from ..content.study import Study
from ..portability.portable import Personal
from ..automation.flows import locked
from ..schemas import Strict, Key, Name
from .studio import version
from ..worker import event

router = APIRouter(prefix="/api/hub/workbench")
write = [Depends(require_mutation_header)]


def changing(db, uid, previous, desk, trigger=True):
    old = {a["id"]: a for a in previous.get("apps", [])}
    current = {a.id: a.model_dump(mode="json") for a in desk.apps}
    if old == current and previous.get("boards", []) == [
        b.model_dump() for b in desk.boards
    ]:
        return
    version(
        db,
        uid,
        "desk",
        "all",
        dict(apps=list(old.values()), boards=previous.get("boards", [])),
    )
    for key in old.keys() - current.keys():
        grant = db.get(DockRecord, (uid, "grant:" + key))
        if grant:
            db.delete(grant)
        for prefix in ("request:", "stages:"):
            related = db.get(DockRecord, (uid,prefix + key))
            if related:
                db.delete(related)
    if not trigger:
        return
    row = db.get(DockRecord, (uid, "graphs"), with_for_update=True)
    if not row:
        return
    d = deepcopy(row.data)
    for graph in d.get("graphs", []):
        key = graph.get("app")
        if key not in old or key not in current:
            continue
        before, after = [
            {i["id"]: i["values"] for i in a["rows"]} for a in (old[key], current[key])
        ]
        counts = dict(
            add=len(after.keys() - before.keys()),
            remove=len(before.keys() - after.keys()),
            edit=sum(before[i] != after[i] for i in before.keys() & after.keys()),
        )
        count = counts.get(graph.get("change"), sum(counts.values()))
        if count:
            if sum(not r["done"] for r in d["runs"]) >= 35:
                event(db, uid, "warning", graph["name"] + " · 동시 실행 한도 초과")
                continue
            import hashlib
            identity=hashlib.sha256(str((before,after)).encode()).hexdigest()
            automata.enqueue(db,uid,d,automata.Graph.model_validate(graph),count,time.time(),identity,"앱 변경")
    if d != row.data:
        row.data = d


@router.get("/history")
def history(user: User = Depends(require_user)):
    with SessionLocal() as db:

        def items(key):
            r = db.get(DockRecord, (user.id, "versions:" + key))
            return r.data["items"] if r else []

        return dict(desk=items("desk:all"), widgets=items("deleted:widgets"))


class Permission(Strict):
    username: Name
    mode: Literal["read", "edit", "remove"]
    fields: list[Key] | None = Field(None, min_length=1, max_length=16)
    rows: list[Key] | None = Field(None, min_length=1, max_length=1000)


def projection(app, scope):
    if not isinstance(scope, dict):
        return app
    fields = [dict(id=f["id"], name=f["name"], type=f["type"], option="")
              for f in app["fields"] if f["id"] in scope["fields"] and f["type"] == scope["fields"][f["id"]]
              and f["type"] not in ("formula","rollup","link") and not f.get("hidden")]
    allowed = {f["id"] for f in fields}
    rows = [dict(id=r["id"],values={k:v for k,v in r["values"].items() if k in allowed})
            for r in app["rows"] if allowed and (scope["rows"] is None or r["id"] in scope["rows"])]
    return dict(id=app["id"],name=app["name"],view="table",fields=fields,rows=rows)


@router.put("/share/{key}", dependencies=write)
def grant(key: Key, p: Permission, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        desk = locked(db, user.id, "forge")
        other = db.scalar(select(User).where(User.username == p.username))
        if (
            not other
            or other.id == user.id
            or not any(a["id"] == key for a in desk.data.get("apps", []))
        ):
            raise HTTPException(422, "대상 계정과 앱을 확인하세요.")
        r = locked(db, user.id, "grant:" + key)
        acl = dict(r.data)
        if p.mode == "remove":
            acl.pop(str(other.id), None)
        elif p.fields is not None or p.rows is not None:
            app=next(a for a in desk.data["apps"] if a["id"]==key)
            allowed={f["id"]:f["type"] for f in app["fields"] if not f.get("hidden") and f["type"] not in ("formula","rollup","link") and (not p.fields or f["id"] in p.fields)}
            if p.mode!="read" or not allowed or set(p.fields or [])-allowed.keys() or set(p.rows or [])-{r["id"] for r in app["rows"]}:
                raise HTTPException(422,"공유할 열과 행을 확인하세요. 부분 공유는 열람만 가능합니다.")
            acl[str(other.id)] = dict(fields=allowed, rows=p.rows, ref=new_id())
        else:
            acl[str(other.id)] = p.mode
        if len(acl) > 30:
            raise HTTPException(422, "앱당 30명까지 공유할 수 있습니다.")
        r.data = acl
    return {"ok": True}


@router.get("/shared")
def shared(user: User = Depends(require_user)):
    with SessionLocal() as db:
        received = []
        sent = []
        for r, owner in db.execute(
            select(DockRecord, User)
            .join(User, User.id == DockRecord.user_id)
            .where(DockRecord.key.like("grant:%"), User.active.is_(True))
        ):
            key = r.key[6:]
            if r.user_id == user.id:
                for uid, mode in r.data.items():
                    u = db.get(User, int(uid))
                    if u:
                        sent.append(dict(id=key, name=u.username, mode="read" if isinstance(mode,dict) else mode,scope=mode if isinstance(mode,dict) else None))
            elif str(user.id) in r.data:
                desk = db.get(DockRecord, (owner.id, "forge"))
                a = (
                    next((a for a in desk.data["apps"] if a["id"] == key), None)
                    if desk
                    else None
                )
                if a:
                    scope=r.data[str(user.id)]
                    received.append(
                        dict(
                            owner=owner.id,
                            name=owner.username,
                            mode="read" if isinstance(scope,dict) else scope,
                            ref=scope["ref"] if isinstance(scope,dict) else "",
                            app=projection(a,scope),
                            revision=desk.data["revision"],
                        )
                    )
        return dict(received=received, sent=sent)


class Update(Strict):
    revision: Key
    rows: list[forge.Item] = Field(max_length=1000)


@router.put("/shared/{owner}/{key}", dependencies=write)
def edit(owner: int, key: Key, p: Update, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        u = db.get(User, owner, with_for_update=True)
        grant = db.get(DockRecord, (owner, "grant:" + key))
        if not u or not u.active or not grant or grant.data.get(str(user.id)) != "edit":
            raise HTTPException(403, "편집 권한이 없습니다.")
        row = db.get(DockRecord, (owner, "forge"))
        if row.data["revision"] != p.revision:
            raise HTTPException(409, "공유 자료가 변경되었습니다. 다시 여세요.")
        d = deepcopy(row.data)
        app = next((a for a in d["apps"] if a["id"] == key), None)
        if not app:
            raise HTTPException(404, "공유가 종료되었습니다.")
        app["rows"] = p.model_dump()["rows"]
        d["revision"] = new_id()
        try:
            desk = forge.Desk.model_validate(d)
        except ValidationError as e:
            raise HTTPException(422, "열 형식과 필수 항목을 확인하세요.") from e
        changing(db, owner, row.data, desk)
        row.data = desk.model_dump(mode="json")
        row.at = time.time()
        event(db, owner, "activity", user.username + " · " + app["name"] + " 편집")
    return {"ok": True}


class File(Strict):
    id: Key
    name: Name
    album: Name
    isolated: float | None = Field(None, ge=0, le=253402300799)
    unlinked: float | None = Field(None, ge=0, le=253402300799)
    content: str = Field(max_length=33554432)

    def raw(self):
        b = base64.b64decode(self.content, validate=True)
        if len(b) > 25165824:
            raise ValueError("size")
        return b


class Bundle(Strict):
    personal: Personal | None = None
    study: Study | None = None
    attachments: Families | None = None
    desk: forge.Desk
    graphs: list[automata.Graph] = Field(max_length=15)
    files: list[File] = Field(max_length=120)

    @model_validator(mode="after")
    def limits(self):
        if sum(len(f.raw()) for f in self.files) > 67108864:
            raise ValueError("large")
        for items in (self.graphs, self.files):
            if len({a.id for a in items}) != len(items):
                raise ValueError("duplicate")
        if self.attachments:
            ids = [f for g in self.attachments.groups.values() for f in g.versions]
            if len(set(ids)) != len(ids) or set(ids) - {f.id for f in self.files if not f.isolated}:
                raise ValueError("attachment")
        return self


def pack(db, uid, files):
    def data(key):
        r = db.get(DockRecord, (uid, key))
        return r.data if r else {}

    docs = []
    if files:
        for f in db.scalars(
            select(DockRecord).where(
                DockRecord.user_id == uid, DockRecord.key.like("file:%")
            )
        ):
            docs.append(
                dict(
                    id=f.data["id"],
                    name=f.data["name"],
                    album=f.data["album"],
                    isolated=f.data.get("isolated"),
                    unlinked=f.data.get("unlinked"),
                    content=base64.b64encode(
                        cipher().decrypt(f.secret.encode())
                    ).decode(),
                )
            )
    return dict(desk=data("forge"), graphs=data("graphs").get("graphs", []), files=docs, study=data("study") or None, attachments=(data("attachments") or None) if files else None)


def unpack(db, user, workspace, selected, mode, mapping):
    uid = user.id
    try:
        b = Bundle.model_validate(workspace["bundle"])

        def merge(old, items):
            indexed = {i["id"]: i for i in old}
            for i in items:
                if i["id"] not in indexed or mode == "replace":
                    indexed[i["id"]] = i
            return list(indexed.values())

        if "apps" in selected and b.study:
            study = locked(db, uid, "study")
            content = b.study.model_dump(mode="json")
            if mode == "merge":
                for field in ("reviews", "quotes"):
                    content[field].update(study.data.get(field, {}))
            content["revision"] = new_id()
            checked = Study.model_validate(content)
            if len(checked.model_dump_json().encode()) > 2000000:
                raise ValueError("study")
            study.data = content
        if "apps" in selected:
            row = locked(db, uid, "forge")
            d = b.desk.model_dump(mode="json")
            for board in d["boards"]:
                for cell in board["blocks"]:
                    if cell["kind"] == "widget":
                        cell["ref"] = mapping.get(cell["ref"], cell["ref"])
            if mode == "merge":
                d = {
                    **d,
                    **row.data,
                    **{
                        k: merge(row.data.get(k, []), d[k])
                        for k in ("apps", "boards", "service_dates")
                    },
                }
            d["revision"] = new_id()
            desk = forge.Desk.model_validate(d)
            if mode == "replace":
                for app in desk.apps:
                    grant = db.get(DockRecord, (uid, "grant:" + app.id))
                    if grant:
                        db.delete(grant)
            changing(db, uid, row.data, desk, False)
            row.data = desk.model_dump(mode="json")
        if "flows" in selected:
            g = automata.state(db, uid)
            if any(not a["done"] for a in g.data.get("runs", [])):
                raise HTTPException(409, "진행 중인 흐름을 먼저 중지하세요.")
            old = g.data.get("graphs", [])
            imports = []
            for graph in b.graphs:
                data = graph.model_dump()
                data.update(trigger="", app="", server="",calendar="")
                for step in data["nodes"]:
                    step["respondent"]=""
                for n in data["nodes"]:
                    if n["kind"] == "show":
                        n["text"] = mapping.get(n["text"], n["text"])
                imports.append(data)
            graphs = merge(old, imports)
            if len(graphs) > 15:
                raise ValueError("too many")
            retained = {a["id"] for a in old if a in graphs and a not in imports}
            g.data = {
                **g.data,
                "revision": new_id(),
                "graphs": graphs,
                "edges": {
                    k: v for k, v in g.data.get("edges", {}).items() if k in retained
                },
                "stamps": {
                    k: v for k, v in g.data.get("stamps", {}).items() if k in retained
                },
                "signals": [],
                "runs": g.data.get("runs", []),
            }
        if "files" in selected:
            sizes = {f["id"]: f["size"] for f in forge.file_meta(db, uid)}
            for f in b.files:
                if f.id in sizes and mode == "merge":
                    continue
                r = locked(db, uid, "file:" + f.id)
                raw = f.raw()
                sizes[f.id] = len(raw)
                r.secret = cipher().encrypt(raw).decode()
                r.data = dict(
                    id=f.id, name=f.name, album=f.album, size=len(raw), at=time.time(),
                    isolated=f.isolated, unlinked=f.unlinked
                )
            db.flush()
            if len(sizes) > 120 or sum(sizes.values()) > 67108864:
                raise ValueError("quota")
            if b.attachments is not None:
                row = locked(db, uid, "attachments")
                groups = b.attachments.model_dump()["groups"]
                if mode == "merge":
                    groups.update(row.data.get("groups", {}))
                ids = [f for g in groups.values() for f in g["versions"]]
                allowed = {v["id"] for v in forge.file_meta(db,uid) if not v.get("isolated")}
                if len(set(ids)) != len(ids) or set(ids) - allowed:
                    raise ValueError("attachment")
                row.data = Families(groups=groups, revision=new_id()).model_dump()
    except (ValueError, KeyError) as exc:
        raise HTTPException(
            422, "백업 형식, 앱 수와 계정 저장 한도를 확인하세요."
        ) from exc


@router.get("/report/{key}")
def report(key: Key, user: User = Depends(require_user)):
    from app.db.models import ServiceIntegration
    from app.modules.registry import registry

    with SessionLocal() as db:
        s = db.get(ServiceIntegration, key)
        if (
            not s
            or s.user_id != user.id
            or not s.config.get("enabled")
            or s.provider in registry.disabled
        ):
            raise HTTPException(404, "활성 연결을 확인하세요.")
        trend = db.get(DockRecord, (user.id, "trend:" + key))
        outages = db.get(DockRecord, (user.id, "incidents:" + key))
        return dict(
            series=trend.data.get("daily", {})
            if trend and trend.data["revision"] == s.revision
            else {},
            incidents=outages.data["items"] if outages else [],
        )


@router.get("/impact/{key}")
def impact(key: Key, user: User = Depends(require_user)):
    from app.db.models import (
        WidgetInstance,
        DockProbe,
        DockHub,
        BookmarkLayout,
        DeviceGrid,
    )

    def uses(data, keys):
        if isinstance(data, dict):
            return any(uses(v, keys) for v in data.values())
        if isinstance(data, list):
            return any(uses(v, keys) for v in data)
        return isinstance(data, str) and data in keys

    with SessionLocal() as db:

        def payload(k):
            r = db.get(DockRecord, (user.id, k))
            return r.data if r else {}

        widgets = {
            w.id: w.title or w.widget_type
            for w in db.scalars(
                select(WidgetInstance).where(WidgetInstance.user_id == user.id)
            )
            if w.integration_id == key or w.source_id == key or uses(w.config, {key})
        }
        ids = {key, *widgets}
        result = ["위젯 " + v for v in widgets.values()]
        tile_ids = {"widget-" + i for i in ids}
        grids = list(
            db.scalars(select(DeviceGrid).where(DeviceGrid.user_id == user.id))
        )
        common = db.get(BookmarkLayout, user.id)
        for grid in [common, *grids]:
            if grid and any(t["i"] in tile_ids for t in grid.tiles):
                result.append(
                    "북마크 배치 · "
                    + {"desktop": "PC", "tablet": "태블릿", "mobile": "모바일"}.get(
                        getattr(grid, "device", ""), "공통"
                    )
                )
        # Connections also drive the shared widget rules, quick links and computed metrics.
        affected = ids | tile_ids | {"widget-" + i for i in widgets}
        for book, fields in {
            "companion": {"tiles": "위젯 표시 설정", "runbooks": "운영 매뉴얼", "spaces": "작업 공간", "edges": "서비스 의존 관계"},
            "work-modes": {"formulas": "계산 지표", "modes": "상황별 구성", "policies": "알림 정책", "routes": "북마크 주소"},
            "linkup": {"profiles": "연결 북마크", "bindings": "서버 연결", "variables": "공유 변수"},
        }.items():
            document = payload("wave:" + book)
            for field, label in fields.items():
                for entry in document.get(field, []):
                    if isinstance(entry, dict) and uses(entry, affected):
                        identifier = entry.get("id", "")
                        title = entry.get("name") or widgets.get(identifier.removeprefix("widget-")) or identifier
                        result.append(label + (" · " + title if title else ""))
        prefs = payload("desk")
        for i in ids:
            if i in prefs.get("displays", {}):
                result.append("위젯 표시 조건")
            if group := prefs.get("utility", {}).get("bus", {}).get(i):
                result.append("위젯 데이터 전달 · " + group)
        for p in db.scalars(select(DockProbe).where(DockProbe.user_id == user.id)):
            if uses(p.config, ids):
                ids.add(p.id)
                result.append("측정 " + p.config.get("name", p.id))
        hub = db.get(DockHub, user.id)
        for k, rows in [
            ("대시보드", payload("forge").get("boards", [])),
            ("자동화", payload("graphs").get("graphs", [])),
            ("조건", hub.settings.get("extra", {}).get("flows", []) if hub else []),
        ]:
            result.extend(
                k + " " + r.get("name", r["id"]) for r in rows if uses(r, ids)
            )
        return result
