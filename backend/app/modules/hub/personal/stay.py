"""Room instructions and revocable, entity-specific guest controls."""

import json
import re
import secrets
import time
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field
from sqlalchemy import select
from app.api.dependencies import require_user
from app.core.security import cipher
from app.db.models import User, DockRecord, ServiceIntegration, new_id
from app.db.session import SessionLocal
from app.integrations.transport import Client
from app.integrations.readings import slots
from ..automation.flows import locked, write, token_hash
from ..schemas import Key, Strict
from ..workspace.desk import data
from ..worker import event

router = APIRouter(prefix="/api/hub/stay")
ACTIONS = {
    "light": ["turn_on", "turn_off"],
    "media_player": ["media_play", "media_pause"],
}


class Invite(Strict):
    room: Key
    revision: Key
    sensors: list[Key] = Field(default_factory=list, max_length=12)
    expires: int = Field(gt=0)


class Control(Strict):
    id: Key
    command: Literal["turn_on", "turn_off", "media_play", "media_pause"]


def controls(db, uid, home):
    from app.modules.registry import registry

    if "homeassistant" in registry.disabled:
        return {}
    services = {
        s.id: s
        for s in db.scalars(
            select(ServiceIntegration).where(
                ServiceIntegration.provider == "homeassistant",
                ServiceIntegration.user_id == uid,
            )
        )
    }
    out = {}
    for sensor in home.get("sensors", []):
        domain = {"light": "light", "media": "media_player"}.get(sensor["type"])
        s = services.get(sensor.get("service"))
        if not domain or not s or not s.config.get("enabled"):
            continue
        key = s.config.get("scope", "")
        if not re.fullmatch(domain + r"\.[a-z0-9_]+", key) or key.split(".")[1] in {
            "all",
            "none",
        }:
            continue
        out[sensor["id"]] = dict(
            entity=key,
            name=sensor["name"],
            domain=domain,
            server=s.id,
            version=s.revision,
            zone=sensor["zone"],
        )
    return out


@router.get("")
def settings(user: User = Depends(require_user)):
    with SessionLocal() as db:
        options = controls(db, user.id, data(db, user.id, "habitat"))
        rows = db.scalars(
            select(DockRecord).where(
                DockRecord.user_id == user.id, DockRecord.key.startswith("stay:")
            )
        )
        return dict(
            options=options,
            active=[
                dict(
                    id=v.key[5:],
                    room=v.data["room"],
                    expires=v.data["expires"],
                    count=len(v.data["devices"]),
                )
                for v in rows
                if v.data["expires"] > time.time()
            ],
        )


@router.post("", dependencies=write)
def invite(p: Invite, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        base = locked(db, user.id, "habitat").data
        if base.get("revision") != p.revision:
            raise HTTPException(409, "도면이 변경되었습니다.")
        room = next((v for v in base["rooms"] if v["id"] == p.room), None)
        if not room or not time.time() < p.expires <= time.time() + 31 * 86400:
            raise HTTPException(422, "방과 31일 이내 퇴실 시각을 확인하세요.")
        active = 0
        for rec in db.scalars(
            select(DockRecord).where(
                DockRecord.user_id == user.id, DockRecord.key.startswith("stay:")
            )
        ):
            if rec.data["expires"] <= time.time():
                db.delete(rec)
            else:
                active += 1
        if active >= 16:
            raise HTTPException(409, "기존 링크를 정리하세요.")
        choices = controls(db, user.id, base)
        if any(choices.get(k, {}).get("zone") != p.room for k in p.sensors):
            raise HTTPException(
                422, "선택한 방의 연결된 조명과 음악 기기만 지정하세요."
            )
        devices = {new_id(): {**choices[k], "sensor": k} for k in set(p.sensors)}
        token = secrets.token_urlsafe(32)
        key = new_id()
        db.add(
            DockRecord(
                key="stay:" + key,
                user_id=user.id,
                token_hash=token_hash(token),
                data=dict(
                    room=room["name"],
                    zone=p.room,
                    guide=room["guide"],
                    devices=devices,
                    expires=p.expires,
                ),
            )
        )
        return dict(token=token, id=key)


@router.delete("/{key}", dependencies=write)
def revoke(key: Key, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = db.get(DockRecord, (user.id, "stay:" + key), with_for_update=True)
        if not r:
            raise HTTPException(404)
        db.delete(r)
        return dict(ok=True)


def lookup(db, request, lock=False):
    q = select(DockRecord).where(
        DockRecord.token_hash
        == token_hash(request.headers.get("X-Dock-Guest", "")[:128]),
        DockRecord.key.startswith("stay:"),
    )
    row = db.scalar(q.with_for_update() if lock else q)
    if (
        not row
        or row.data["expires"] <= time.time()
        or not db.get(User, row.user_id).active
    ):
        raise HTTPException(404, "종료된 안내입니다.")
    home = data(db, row.user_id, "habitat")
    if not any(r["id"] == row.data["zone"] for r in home.get("rooms", [])):
        raise HTTPException(404, "종료된 안내입니다.")
    choices = controls(db, row.user_id, home)
    active = {
        k: v
        for k, v in row.data["devices"].items()
        if choices.get(v["sensor"]) == {i: j for i, j in v.items() if i != "sensor"}
    }
    return row, active


@router.get("/guest")
def guest(request: Request):
    with SessionLocal() as db:
        row, options = lookup(db, request)
        return dict(
            room=row.data["room"],
            guide=row.data["guide"],
            expires=row.data["expires"],
            devices=[
                dict(id=k, name=v["name"], actions=ACTIONS[v["domain"]])
                for k, v in options.items()
            ],
        )


@router.post("/guest", dependencies=write)
def operate(request: Request, p: Control):
    with SessionLocal.begin() as db:
        row, options = lookup(db, request, True)
        d = options.get(p.id)
        if not d or p.command not in ACTIONS[d["domain"]]:
            raise HTTPException(403, "허용되지 않은 조작입니다.")
        if row.data.get("after", 0) > time.time():
            raise HTTPException(429, "잠시 후 다시 시도하세요.")
        s = db.get(ServiceIntegration, d["server"])
        uid, config, secret = row.user_id, s.config, s.token_encrypted
        row.data = {**row.data, "after": time.time() + 3}
    if not slots.acquire(blocking=False):
        raise HTTPException(429)
    try:
        client = Client(config, cipher().decrypt(secret.encode()).decode())
        client.exchange(
            "/api/services/" + d["domain"] + "/" + p.command,
            auth="Bearer " + client.secret,
            method="POST",
            headers={"Content-Type": "application/json"},
            body=json.dumps({"entity_id": d["entity"]}).encode(),
            mode="empty",
        )
    except Exception:
        raise HTTPException(502, "기기를 확인하세요.") from None
    finally:
        slots.release()
    with SessionLocal.begin() as db:
        event(db, uid, "activity", "손님 조작 · " + d["name"] + " · " + p.command)
    return dict(ok=True)
