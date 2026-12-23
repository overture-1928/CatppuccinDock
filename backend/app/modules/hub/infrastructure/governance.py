"""Per-account reference index. Only typed fields are indexed or rewritten."""

import hashlib
import json
import time
from copy import deepcopy
from typing import Literal
from collections import defaultdict, deque
from threading import Lock
from fastapi import Depends, HTTPException
from pydantic import Field, ValidationError
from sqlalchemy import select
from app.api.dependencies import require_user
from app.db.models import (
    User,
    Bookmark,
    BookmarkLayout,
    DockHub,
    DockProbe,
    DockRecord,
    ServiceIntegration,
    new_id,
)
from app.db.session import SessionLocal
from app.dashboard.schemas import Dashboard
from ..workspace.wave import router, write, stamp, save_snapshot, BOOK_VERSIONS
from ..schemas import Strict, Settings, Probe
from ..personal.atlas import Ref
from ..automation.linkup import Linkup, Operations
from ..automation.relay import Limits, WorkModes, Companion
from ..automation.flows import locked

routes = defaultdict(lambda: deque(maxlen=128))
guard = Lock()


def observe(route, ms):
    if not route or not route.startswith("/api/"):
        return
    with guard:
        routes[route].append(ms)


@router.get("/performance")
def performance(user: User = Depends(require_user)):
    if user.role != "admin":
        return []
    with guard:
        return sorted(
            [
                dict(
                    path=k,
                    count=len(v),
                    mean=round(sum(v) / len(v), 2),
                    p95=round(sorted(v)[int(0.95 * (len(v) - 1))], 2),
                    peak=round(max(v), 2),
                )
                for k, v in routes.items()
            ],
            key=lambda r: -r["p95"],
        )[:60]


class Repair(Strict):
    kind: Literal["service", "widget", "clean", "index"] = "index"
    old: Ref = ""
    new: Ref = ""
    digest: str = Field("", max_length=64)


def refs(db, user, p):
    from app.dashboard.service import rows_for, snapshot, replace

    uid = user.id
    cache = locked(db, uid, "index:references")
    connections = {
        v.id: v
        for v in db.scalars(
            select(ServiceIntegration).where(ServiceIntegration.user_id == uid)
        )
    }
    links = set(db.scalars(select(Bookmark.id).where(Bookmark.user_id == uid)))
    board = deepcopy(snapshot(rows_for(db, uid)))
    widgets = {v["id"]: v for v in board["widgets"]}
    sets = {"service": connections, "widget": widgets, "bookmark": links}
    if p.kind in ("service", "widget"):
        if not p.old or p.new not in sets[p.kind] or p.new == p.old:
            raise HTTPException(422, "새 대상을 선택하세요.")
        if (
            p.kind == "service"
            and p.old in connections
            and connections[p.old].provider != connections[p.new].provider
        ):
            raise HTTPException(422, "같은 종류의 연결을 선택하세요.")
        if (
            p.kind == "widget"
            and p.old in widgets
            and widgets[p.old]["widget_type"] != widgets[p.new]["widget_type"]
        ):
            raise HTTPException(422, "같은 형식의 위젯을 선택하세요.")
    change = []
    index = []
    versions = [
        board["revision"],
        sorted((v.id, v.revision) for v in connections.values()),
    ]

    def visit(parent, key, kind, where, optional=False, prefix=""):
        raw = parent[key]
        if not raw or not isinstance(raw, str):
            return
        val = raw.removeprefix(prefix)
        missing = kind in sets and val not in sets[kind]
        index.append(dict(kind=kind, target=val, path=where, missing=missing))
        if p.kind == kind and p.old == val:
            parent[key] = prefix + p.new
            change.append(where)
        elif optional and missing and p.kind == "clean":
            parent[key] = None
            change.append(where)

    def walk(obj, where):
        if isinstance(obj, dict):
            for key in list(obj):
                v = obj[key]
                path = f"{where}.{key}"
                if key in (
                    "server",
                    "primary",
                    "metric",
                    "runtime",
                    "service",
                    "integration_id",
                ) and isinstance(v, str):
                    visit(obj, key, "service", path)
                elif key in ("widget", "link", "app", "target_app"):
                    visit(
                        obj,
                        key,
                        {"widget": "widget", "link": "bookmark"}.get(key, "app"),
                        path,
                    )
                elif key in (
                    "servers",
                    "widgets",
                    "apps",
                    "links",
                    "tiles",
                ) and isinstance(v, list):
                    for i, item in enumerate(v):
                        kind = {
                            "servers": "service",
                            "widgets": "widget",
                            "apps": "app",
                            "links": "bookmark",
                            "tiles": "app",
                        }[key]
                        tile = key == "tiles" and str(item).startswith("widget-")
                        visit(
                            v,
                            i,
                            "widget" if tile else kind,
                            path + "[" + str(i) + "]",
                            True,
                            "widget-" if tile else "",
                        )
                    if all(isinstance(x, str) or x is None for x in v):
                        obj[key] = list(dict.fromkeys(x for x in v if x))
                elif key == "i" and str(v).startswith("widget-"):
                    visit(obj, key, "widget", path, True, "widget-")
                elif isinstance(v, (list, dict)):
                    walk(v, path)
            if "positions" in obj and isinstance(obj["positions"], list):
                obj["positions"] = [t for t in obj["positions"] if t.get("i")]
        elif isinstance(obj, list):
            for i, v in enumerate(obj):
                walk(v, where + "[" + str(i) + "]")

    def tile_rules(tiles, label):
        for tile in tiles:
            if tile.get("watch"):
                visit(tile, "watch", "service", label + " · 장애 감지")
            if tile.get("fallback", "").startswith("widget-"):
                visit(tile, "fallback", "widget", label + " · 대체 위젯", prefix="widget-")

    for w in widgets.values():
        where = "위젯 · " + (w["title"] or w["widget_type"])
        if w.get("integration_id"):
            visit(w, "integration_id", "service", where)
        cfg = w["config"]
        for field, kind in (("server", "service"), ("target_app", "app")):
            if field in cfg:
                visit(cfg, field, kind, where + "." + field)
        for i, b in enumerate(cfg.get("blocks") or []):
            if b.get("server") and b.get("kind") not in ("metric", "proxy"):
                visit(b, "server", "service", f"{where}.blocks[{i}]")
    if change:
        replace(db, user, Dashboard.model_validate(board))
    for name, schema in (
        ("linkup", Linkup),
        ("work-modes", WorkModes),
        ("companion", Companion),
        ("operations-map", Operations),
        ("limits-ledger", Limits),
    ):
        row = db.get(DockRecord, (uid, "wave:" + name))
        if not row:
            continue
        versions.append(row.data.get("revision"))
        data = deepcopy(row.data)
        start = len(change)
        if name == "companion":
            tile_rules(data.get("tiles", []), "위젯 교체 조건")
        elif name == "work-modes":
            for mode in data.get("modes", []):
                tile_rules(mode.get("tiles", []), "작업 환경 위젯")
            for f in data.get("formulas", []):
                for sensor in (f.get("first"), f.get("second")):
                    if not sensor or not sensor.get("server"):
                        continue
                    label = "계산식 · " + f["name"]
                    if sensor["server"].startswith("w-"):
                        visit(sensor, "server", "widget", label, prefix="w-")
                    else:
                        visit(sensor, "server", "service", label)
            for group, key, label in (("routes", "service", "북마크 경로"),
                                      ("modes", "service", "작업 환경"),
                                      ("policies", "id", "알림 정책")):
                for entry in data.get(group, []):
                    if entry.get(key):
                        visit(entry, key, "service", label)
        else:
            walk(data, name)
        if len(change) > start:
            meta = db.get(DockRecord, (uid, "metadata:wave"))
            if meta and meta.data.get(name, 0) > BOOK_VERSIONS.get(name, 1):
                raise HTTPException(409, "더 새로운 설정 형식입니다.")
            save_snapshot(db, uid, name, row.data, data)
            if name == "linkup":
                for before, b in zip(
                    row.data.get("bindings", []), data.get("bindings", [])
                ):
                    if (
                        p.kind == "service"
                        and before.get("server") == p.old
                        and b.get("server") == p.new
                    ):
                        b["auto"] = False
                for v in data.get("profiles", []):
                    if v.get("primary") not in v.get("servers", []):
                        v["primary"] = ""
            row.data = schema.model_validate({**data, "revision": new_id()}).model_dump(
                mode="json"
            )
            row.at = time.time()
            stamp(db, uid, name)
    hub = db.get(DockHub, uid)
    if hub:
        versions.append(hub.revision)
        data = deepcopy(hub.settings)
        start = len(change)
        for link, v in data.get("extra", {}).get("bindings", {}).items():
            for i in range(len(v)):
                visit(v, i, "service", "북마크 연결 · " + link, True)
            v[:] = list(dict.fromkeys(k for k in v if k))
        if len(change) > start:
            hub.settings = Settings.model_validate(data).model_dump(mode="json")
            hub.revision = new_id()
    grid = db.get(BookmarkLayout, uid)
    if grid:
        versions.append(grid.revision)
        tiles = deepcopy(grid.tiles)
        start = len(change)
        walk(tiles, "북마크 배치")
        if len(change) > start:
            grid.tiles = [v for v in tiles if v.get("i")]
            if len({v["i"] for v in grid.tiles}) != len(grid.tiles):
                raise HTTPException(409, "새 위젯이 이미 배치되어 있습니다.")
            grid.revision = new_id()
    for probe in db.scalars(
        select(DockProbe)
        .where(DockProbe.user_id == uid)
        .order_by(DockProbe.id)
        .with_for_update()
    ):
        cfg = deepcopy(probe.config)
        versions.append(cfg)
        if "widget" in cfg:
            visit(cfg, "widget", "widget", "경보 · " + cfg.get("name", ""))
            if cfg != probe.config:
                probe.config = Probe.model_validate(cfg).model_dump()
                probe.state = {"invalid": True}
                probe.history = {}
                probe.next_check = 0
    row = db.get(DockRecord, (uid, "graphs"), with_for_update=True)
    if row:
        data = deepcopy(row.data)
        versions.append(data.get("revision"))
        start = len(change)
        for g in data.get("graphs", []):
            if g.get("app"):
                visit(g, "app", "app", "자동화 · " + g["name"])
            if not g.get("server"):
                continue
            old = g["server"]
            visit(g, "server", "service", "자동화 · " + g["name"])
            if g["server"] != old:
                if any(
                    r["id"] == g["id"] and not r["done"] for r in data.get("runs", [])
                ):
                    raise HTTPException(409, "관련 자동화를 먼저 중지하세요.")
                data.setdefault("stamps", {}).pop(g["id"], None)
                g["approval"] = True
                g["model"] = ""
        if len(change) > start:
            data["revision"] = new_id()
            row.data = data
    meta = db.get(DockRecord, (uid, "metadata:wave"))
    if p.kind == "index":
        if cache.data.get("rows") != index:
            cache.data = {"rows": index}
            cache.at = time.time()
        return dict(rows=index, versions=meta.data if meta else {})
    digest = hashlib.sha256(
        json.dumps(
            [uid, p.kind, p.old, p.new, change, versions], sort_keys=True
        ).encode()
    ).hexdigest()
    if p.digest and p.digest != digest:
        raise HTTPException(409, "설정이 변경되었습니다. 다시 검사하세요.")
    if p.digest:
        cache.data = {}
    return dict(changes=change, digest=digest)


@router.post("/references", dependencies=write)
def references(p: Repair, user: User = Depends(require_user)):
    with SessionLocal() as db:
        try:
            result = refs(db, user, p)
        except ValidationError:
            raise HTTPException(
                422, "참조를 바꾸면 유효하지 않은 설정이 생깁니다."
            ) from None
        if p.kind == "index" or p.digest:
            db.commit()
        else:
            db.rollback()
        return result
