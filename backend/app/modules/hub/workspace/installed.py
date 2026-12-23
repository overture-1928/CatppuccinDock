"""Transactional package updates. The baseline is the normalized vendor version, not a copy of local edits."""

import json
import hashlib
import time
from fastapi import Depends, HTTPException
from pydantic import Field, ValidationError
from app.api.dependencies import require_user
from app.db.models import DockRecord, User, ServiceIntegration, new_id
from app.db.session import SessionLocal
from ..schemas import Key, Name, Strict
from ..automation.flows import locked
from .wave import router, write


class Install(Strict):
    name: Name
    remove: bool = False
    package: str = Field("", max_length=48)
    slots: dict[Key, Key] = Field(default_factory=dict, max_length=100)
    digest: str = Field("", max_length=64)


def merge(base, current, updated):
    if current == base:
        return updated
    if all(isinstance(v, dict) for v in (base, current, updated)):
        result = {}
        for k in current.keys() | updated.keys():
            if k not in current:
                if k not in base:
                    result[k] = updated[k]
            elif k not in updated:
                if k not in base or current[k] != base[k]:
                    result[k] = current[k]
            elif k in base:
                result[k] = merge(base[k], current[k], updated[k])
            else:
                result[k] = current[k]
        return result
    if all(isinstance(v, list) for v in (base, current, updated)) and len(base) == len(
        current
    ) == len(updated):
        return [merge(*values) for values in zip(base, current, updated)]
    return current


@router.get("/installed")
def installed(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "wave:installed"))
        return [
            {"name": name, "version": p["version"], "count": len(p["rows"])}
            for name, p in (row.data if row else {}).items()
        ]


def install(db, user, p):
    from app.dashboard.service import rows_for, snapshot, validate, replace
    from app.dashboard.schemas import Dashboard, WidgetInput

    record = locked(db, user.id, "wave:installed")
    existing = record.data.get(p.name, {"rows": {}, "version": 0})
    state = snapshot(rows_for(db, user.id))
    byid = {w["id"]: w for w in state["widgets"]}
    names = {w["title"] for w in state["widgets"]}
    wanted = {}
    changes = []
    version = 0
    if not p.remove:
        repo = db.get(DockRecord, (user.id, "wave:packages"))
        package = next(
            (
                v
                for v in (repo.data["items"] if repo else [])
                if v["id"] == p.package and v["name"] == p.name
            ),
            None,
        )
        if not package:
            raise HTTPException(404, "패키지 버전을 찾을 수 없습니다.")
        version = package["version"]
        doc = json.loads(package["source"])
        mapped = {}
        for s in doc["slots"]:
            target = p.slots[s["slot"]]
            server = db.get(ServiceIntegration, target)
            if (
                not server
                or server.user_id != user.id
                or server.provider != s["provider"]
            ):
                raise ValueError()
            mapped[s["slot"]] = target

        def bind(obj):
            if isinstance(obj, list):
                return [bind(v) for v in obj]
            if not isinstance(obj, dict):
                return obj
            return {
                k: mapped[v]
                if k in ("integration_id", "source_id", "server") and v
                else bind(v)
                for k, v in obj.items()
            }

        for v in bind(doc["widgets"]):
            item = WidgetInput.model_validate(v)
            if not item.title or item.id or item.title in wanted:
                raise ValueError()
            wanted[item.title] = validate(db, user, item)
    rows = {}
    pending = {}
    for title, old in existing["rows"].items():
        current = byid.get(old["id"])
        if not current:
            wanted.pop(title, None)
            changes.append(title + " · 직접 삭제한 위젯 유지")
            continue
        local = {k: v for k, v in current.items() if k != "id"}
        if title not in wanted:
            if local == old["base"]:
                byid.pop(old["id"])
                changes.append(title + " · 제거")
            else:
                changes.append(title + " · 사용자 변경본 유지")
            continue
        after = wanted.pop(title)
        combined = merge(old["base"], local, after)
        byid[old["id"]] = {"id": old["id"], **combined}
        rows[title] = {"id": old["id"], "base": after}
        fields = [k for k in after if combined.get(k) != local.get(k)]
        changes.append(
            title
            + " · "
            + (", ".join(fields) or "변경 없음")
            + (" · 사용자 수정 우선" if local != old["base"] else "")
        )
    for title, item in wanted.items():
        label = title
        n = 1
        while label in names:
            n += 1
            label = title[:70] + " " + str(n)
        names.add(label)
        item["title"] = label
        pending[title] = item
        changes.append(label + " · 새로 설치")
    updated = replace(
        db,
        user,
        Dashboard.model_validate(
            {
                "revision": state["revision"],
                "widgets": [*byid.values(), *pending.values()],
            }
        ),
    )
    for title, value in pending.items():
        w = next(
            w
            for w in updated["widgets"]
            if w["title"] == value["title"] and w["id"] not in byid
        )
        rows[title] = {"id": w["id"], "base": value}
    digest = hashlib.sha256(
        json.dumps(
            [
                user.id,
                state["revision"],
                existing,
                p.model_dump(exclude={"digest"}),
                changes,
            ],
            sort_keys=True,
        ).encode()
    ).hexdigest()
    if p.digest:
        if digest != p.digest:
            raise HTTPException(409, "설치 상태를 다시 검토하세요.")
        data = dict(record.data)
        if p.remove:
            data.pop(p.name, None)
        else:
            data[p.name] = {"rows": rows, "version": version, "revision": new_id()}
        if len(json.dumps(data).encode()) > 5000000:
            raise HTTPException(413, "기존 패키지를 먼저 정리하세요.")
        record.data = data
        record.at = time.time()
    return dict(changes=changes, digest=digest)


@router.post("/installed", dependencies=write)
def apply(p: Install, user: User = Depends(require_user)):
    with SessionLocal() as db:
        try:
            result = install(db, user, p)
        except (
            ValidationError,
            KeyError,
            AttributeError,
            TypeError,
            ValueError,
            RecursionError,
        ):
            raise HTTPException(422, "패키지 연결과 위젯 형식을 확인하세요.") from None
        if p.digest:
            db.commit()
        else:
            db.rollback()
        return result
