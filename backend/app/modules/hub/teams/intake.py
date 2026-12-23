"""Write-only links and explicitly dispatched app rows. No ambient app access."""

from copy import deepcopy
import json
import secrets
import time
from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy import select
from pydantic import Field, ValidationError
from app.api.dependencies import require_user
from app.db.models import DockRecord, User, new_id
from app.db.session import SessionLocal
from ..content import forge
from ..workspace import workbench
from ..automation.flows import locked, token_hash, write
from ..schemas import Strict, Key, Name

router = APIRouter(prefix="/api/hub/forms")


def source(db, uid, key):
    desk = locked(db, uid, "forge")
    app = next((a for a in desk.data.get("apps", []) if a["id"] == key), None)
    if not app:
        raise HTTPException(404, "앱이 없습니다.")
    return desk, app


def digest(value):
    return token_hash(json.dumps(value, sort_keys=True, ensure_ascii=False))


class Publish(Strict):
    title: Name
    fields: list[Key] = Field(min_length=1, max_length=16)
    days: int = Field(ge=1, le=90)
    limit: int = Field(ge=1, le=200)


def schema(app, ids):
    fields = [
        f
        for f in app["fields"]
        if f["id"] in ids
        and not f.get("hidden")
        and f["type"] in ("text", "number", "date", "select", "check")
    ]
    if (
        len(fields) != len(ids)
        or any(f.get("when") and f["when"] not in ids for f in fields)
        or any(
            f.get("required")
            and not f.get("hidden")
            and f["id"] not in ids
            and f["type"] not in ("formula", "rollup")
            for f in app["fields"]
        )
    ):
        raise HTTPException(
            422,
            "필수 열과 조건의 기준 열을 포함하세요. 연결과 이미지 열은 받을 수 없습니다.",
        )
    return [
        dict(
            id=f["id"],
            type=f["type"],
            name=f["name"],
            required=f.get("required", False),
            option=f.get("option", "") if f["type"] == "select" else "",
            when=f.get("when"),
            equals=f.get("equals", "") if f.get("when") else "",
        )
        for f in fields
    ]


@router.put("/request/{key}", dependencies=write)
def publish(key: Key, p: Publish, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        _, app = source(db, user.id, key)
        link = locked(db, user.id, "request:" + key)
        if link.data.get("queue"):
            raise HTTPException(409, "이전 응답을 모두 검토하세요.")
        token = secrets.token_urlsafe(32)
        link.token_hash = token_hash(token)
        link.data = dict(
            title=p.title,
            fields=schema(app, p.fields),
            schema=digest(app["fields"]),
            expires=time.time() + 86400 * p.days,
            limit=p.limit,
            count=0,
            queue=[],
        )
        return dict(token=token)


@router.get("/request/{key}")
def request_state(key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        link = db.get(DockRecord, (user.id, "request:" + key))
        return dict(**link.data, enabled=bool(link.token_hash)) if link else {}


@router.delete("/request/{key}", dependencies=write)
def stop(key: Key, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        link = db.get(DockRecord, (user.id, "request:" + key), with_for_update=True)
        if link:
            link.token_hash = None
        return {"ok": True}


def resolve(db, token):
    if len(token) == 43:
        link = db.scalar(
            select(DockRecord)
            .join(User)
            .where(
                User.active.is_(True),
                DockRecord.key.startswith("request:"),
                DockRecord.token_hash == token_hash(token),
            )
            .with_for_update(of=DockRecord)
        )
        if (
            link
            and link.data["expires"] > time.time()
            and link.data["count"] < link.data["limit"]
        ):
            return link
    raise HTTPException(404, "종료되었거나 제출 한도에 도달했습니다.")


@router.get("/send")
def questions(x_dock_form: str = Header("")):
    with SessionLocal() as db:
        d = resolve(db, x_dock_form).data
        return {k: d[k] for k in ("title", "fields", "expires")}


class Answer(Strict):
    values: dict[Key, str] = Field(max_length=16)
    tracking: bool = False


@router.post("/send", dependencies=write)
def answer(p: Answer, x_dock_form: str = Header("")):
    with SessionLocal.begin() as db:
        link = resolve(db, x_dock_form)
        d = deepcopy(link.data)
        fields = [forge.FieldSpec.model_validate(f) for f in d["fields"]]
        if (
            p.values.keys() - forge.visible(fields, p.values)
            or len(p.model_dump_json().encode()) > 16000
            or not any(p.values.values())
        ):
            raise HTTPException(422, "응답 내용과 길이를 확인하세요.")
        try:
            forge.App(
                id="form",
                name=d["title"],
                fields=fields,
                rows=[dict(id="answer", values=p.values)],
                view="table",
            )
        except ValidationError as e:
            raise HTTPException(422, "필수 답변과 형식을 확인하세요.") from e
        now = time.time()
        if len([t for t in d.get("times", []) if now - t < 60]) >= 20:
            raise HTTPException(429, "잠시 후 다시 제출하세요.")
        d["times"] = [now, *d.get("times", [])[:19]]
        d["count"] += 1
        serial = new_id()
        d["queue"].append(dict(id=serial, at=now, values=p.values))
        link.data = d
        if p.tracking:
            token = secrets.token_urlsafe(32)
            number = "R-" + serial.replace("-", "")[:12].upper()
            data = dict(
                number=number,
                stage="접수",
                app=link.key[8:],
                revision=new_id(),
                expires=now + 180 * 86400,
            )
            db.add(
                DockRecord(
                    user_id=link.user_id,
                    key="ticket:" + serial,
                    token_hash=token_hash(token),
                    data=data,
                )
            )
            d["queue"][-1]["number"] = number
            return dict(ok=True, number=number, token=token)
        return {"ok": True}


class Review(Strict):
    id: Key
    accept: bool


@router.post("/request/{key}", dependencies=write)
def review(key: Key, p: Review, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        desk, app = source(db, user.id, key)
        link = locked(db, user.id, "request:" + key)
        d = deepcopy(link.data)
        response = next((v for v in d.get("queue", []) if v["id"] == p.id), None)
        if not response:
            raise HTTPException(409, "이미 처리한 응답입니다.")
        app_row = new_id()
        ticket = db.get(DockRecord, (user.id, "ticket:" + p.id), with_for_update=True)
        if ticket:
            ticket.data = dict(
                ticket.data,
                stage="승인" if p.accept else "반려",
                record=app_row if p.accept else "",
                revision=new_id(),
            )
        if p.accept:
            if d["schema"] != digest(app["fields"]):
                raise HTTPException(
                    409, "구조가 바뀌었습니다. 이전 버전을 복원한 뒤 다시 검토하세요."
                )
            data = deepcopy(desk.data)
            next(a for a in data["apps"] if a["id"] == key)["rows"].insert(
                0, dict(id=app_row, values=response["values"])
            )
            data["revision"] = new_id()
            try:
                model = forge.Desk.model_validate(data)
            except ValidationError as e:
                raise HTTPException(422, "기록 형식과 앱 용량을 확인하세요.") from e
            workbench.changing(db, user.id, desk.data, model)
            desk.data = model.model_dump(mode="json")
            desk.at = time.time()
        d["queue"].remove(response)
        link.data = d
        return {"ok": True}


class Step(Strict):
    title: Name
    handler: Name
    evidence: str = Field("", max_length=150)


class Policy(Strict):
    steps: list[Step] = Field(min_length=1, max_length=12)
    fields: list[Key] = Field(min_length=1, max_length=16)


def actions(db, uid):
    for r, owner in db.execute(
        select(DockRecord, User)
        .join(User)
        .where(User.active.is_(True), DockRecord.key.startswith("stages:"))
    ):
        for task in r.data.get("items", []):
            if task["index"] == len(task["steps"]):
                continue
            step = task["steps"][task["index"]]
            if step["uid"] != uid:
                continue
            desk = db.get(DockRecord, (owner.id, "forge"))
            app = (
                next((a for a in desk.data["apps"] if a["id"] == r.key[7:]), None)
                if desk
                else None
            )
            entry = (
                next((v for v in app["rows"] if v["id"] == task["row"]), None)
                if app
                else None
            )
            if entry and task["hash"] == digest([entry, app["fields"]]):
                yield dict(
                    owner=owner.id,
                    by=owner.username,
                    app=app["name"],
                    key=app["id"],
                    id=task["id"],
                    index=task["index"],
                    step=step,
                    history=task["history"],
                    values=[
                        dict(name=f["name"], value=entry["values"].get(f["id"], ""))
                        for f in app["fields"]
                        if f["id"] in task["fields"]
                    ],
                )


@router.get("/assigned")
def assigned(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return list(actions(db, user.id))


@router.get("/stages/{key}")
def stages(key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        r = db.get(DockRecord, (user.id, "stages:" + key))
        if not r:
            return {}
        desk = db.get(DockRecord, (user.id, "forge"))
        app = next(a for a in desk.data["apps"] if a["id"] == key)
        rows = {entry["id"]: entry for entry in app["rows"]}
        return dict(
            **r.data,
            stale=[
                v["id"]
                for v in r.data["items"]
                if digest([rows.get(v["row"]), app["fields"]]) != v["hash"]
            ],
        )


@router.put("/stages/{key}", dependencies=write)
def configure(key: Key, p: Policy, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        _, app = source(db, user.id, key)
        r = locked(db, user.id, "stages:" + key)
        steps = []
        for s in p.steps:
            uid = db.scalar(
                select(User.id).where(User.username == s.handler, User.active.is_(True))
            )
            if not uid:
                raise HTTPException(422, "활성 계정 이름을 확인하세요.")
            steps.append(dict(**s.model_dump(), uid=uid))
        if set(p.fields) - {
            f["id"]
            for f in app["fields"]
            if not f.get("hidden")
            and f["type"] in ("text", "number", "check", "date", "select")
        }:
            raise HTTPException(422, "공개할 열을 확인하세요.")
        r.data = dict(
            steps=steps,
            fields=p.fields,
            shape=digest(app["fields"]),
            items=r.data.get("items", []),
        )
        return {"ok": True}


@router.post("/stages/{key}/{item}", dependencies=write)
def dispatch(key: Key, item: Key, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        _, app = source(db, user.id, key)
        r = locked(db, user.id, "stages:" + key)
        d = deepcopy(r.data)
        entry = next((e for e in app["rows"] if e["id"] == item), None)
        if not entry or digest(app["fields"]) != d.get("shape"):
            raise HTTPException(409, "구조와 절차를 다시 확인하고 저장하세요.")
        if len(d["items"]) >= 200 or any(
            v["row"] == item and v["index"] < len(v["steps"]) for v in d["items"]
        ):
            raise HTTPException(409, "처리 중인 행이거나 보관 한도입니다.")
        d["items"].append(
            dict(
                id=new_id(),
                fields=d["fields"],
                steps=d["steps"],
                row=item,
                hash=digest([entry, app["fields"]]),
                index=0,
                history=[],
            )
        )
        r.data = d
        return {"ok": True}


@router.delete("/stages/{key}/{item}", dependencies=write)
def recall(key: Key, item: Key, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "stages:" + key)
        if r.data:
            r.data = dict(r.data, items=[v for v in r.data["items"] if v["id"] != item])
        return {"ok": True}


class Verdict(Strict):
    index: int = Field(ge=0, le=11)
    evidence: str = Field("", max_length=800)


@router.post("/assigned/{owner}/{key}/{item}", dependencies=write)
def approve(
    owner: int, key: Key, item: Key, p: Verdict, user: User = Depends(require_user)
):
    with SessionLocal.begin() as db:
        if not db.scalar(
            select(User.id)
            .where(User.active.is_(True), User.id == owner)
            .with_for_update()
        ):
            raise HTTPException(404, "종료된 요청입니다.")
        r = db.get(DockRecord, (owner, "stages:" + key), with_for_update=True)
        d = deepcopy(r.data) if r else {}
        t = next((v for v in d.get("items", []) if v["id"] == item), None)
        if (
            not t
            or t["index"] != p.index
            or p.index >= len(t["steps"])
            or t["steps"][p.index]["uid"] != user.id
        ):
            raise HTTPException(403, "처리 가능한 단계가 아닙니다.")
        _, app = source(db, owner, key)
        entry = next((v for v in app["rows"] if v["id"] == t["row"]), None)
        step = t["steps"][p.index]
        if not entry or digest([entry, app["fields"]]) != t["hash"]:
            raise HTTPException(409, "원본이 변경되어 재요청이 필요합니다.")
        if step["evidence"] and not p.evidence:
            raise HTTPException(422, "필요한 자료를 첨부하세요.")
        t["history"].append(
            dict(
                step=step["title"],
                by=user.username,
                at=time.time(),
                evidence=p.evidence,
            )
        )
        t["index"] += 1
        r.data = d
        return {"ok": True}


def ticket_view(db, row):
    from app.db.models import AppDocument

    stage = row.data["stage"]
    if row.data.get("board"):
        doc = db.get(AppDocument, (row.user_id, "kanban"))
        card = next(
            (v for v in (doc.records if doc else []) if v["id"] == row.data["board"]),
            None,
        )
        if card:
            stage = card["stage"]
    return dict(number=row.data["number"], stage=stage, expires=row.data["expires"])


@router.get("/track")
def track(x_dock_ticket: str = Header("")):
    if len(x_dock_ticket) != 43:
        raise HTTPException(404)
    with SessionLocal() as db:
        row = db.scalar(
            select(DockRecord)
            .join(User)
            .where(
                User.active.is_(True),
                DockRecord.key.startswith("ticket:"),
                DockRecord.token_hash == token_hash(x_dock_ticket),
            )
        )
        if not row or row.data["expires"] <= time.time():
            raise HTTPException(404, "조회 링크가 종료되었습니다.")
        return ticket_view(db, row)


@router.get("/tickets/{key}")
def tickets(key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        rows = db.scalars(
            select(DockRecord)
            .where(
                DockRecord.user_id == user.id,
                DockRecord.key.startswith("ticket:"),
                DockRecord.data["app"].as_string() == key,
            )
            .order_by(DockRecord.at.desc())
            .limit(200)
        )
        return [
            dict(
                **{**row.data, **ticket_view(db, row)},
                id=row.key[7:],
                enabled=bool(row.token_hash),
            )
            for row in rows
        ]


class Dispatch(Strict):
    revision: Key
    title: Name | None = None
    board: bool = True
    date: str = Field("", max_length=10)
    time: str = Field("09:00", max_length=5)
    asset: Key | None = None
    revoke: bool = False


@router.put("/tickets/{key}/{item}", dependencies=write)
def dispatch_ticket(key: Key, item: Key, p: Dispatch, user: User = Depends(require_user)):
    from app.db.models import AppDocument
    from app.modules.personal.workspace import validate
    from ..workspace.studio import version

    with SessionLocal.begin() as db:
        _, app = source(db, user.id, key)
        row = db.get(DockRecord, (user.id, "ticket:" + item), with_for_update=True)
        if not row or row.data["app"] != key:
            raise HTTPException(404)
        if row.data["revision"] != p.revision:
            raise HTTPException(409, "이미 바뀐 요청입니다.")
        if p.revoke:
            row.token_hash = None
            row.data = dict(row.data, revision=new_id())
            return {"ok": True}
        if row.data["stage"] != "승인" or not p.title or not p.board:
            raise HTTPException(409, "승인 후 처리할 수 있습니다.")
        asset = None
        if p.asset:
            assets = db.get(AppDocument, (user.id, "assets"))
            asset = next(
                (v for v in (assets.records if assets else []) if v["id"] == p.asset),
                None,
            )
            if not asset:
                raise HTTPException(404, "연결할 자산을 찾지 못했습니다.")
        title = row.data["number"] + " · " + p.title

        def add(kind, entry):
            doc = db.get(AppDocument, (user.id, kind), with_for_update=True)
            old = doc.records if doc else []
            rows = validate(kind, [entry, *old])
            if not doc:
                doc = AppDocument(user_id=user.id, app=kind)
                db.add(doc)
            elif old:
                version(db, user.id, "app", kind, old)
            doc.records = rows
            doc.count = len(rows)
            doc.updated_at = time.time()
            doc.revision = new_id()

        board = new_id()
        event = new_id() if p.date else None
        add(
            "kanban",
            dict(
                id=board,
                title=title,
                body="자산 · " + asset["title"] if asset else "",
                project=app["name"],
                stage="대기",
                due=p.date,
            ),
        )
        if event:
            add(
                "calendar",
                dict(
                    id=event,
                    title=title,
                    day=p.date,
                    time=p.time,
                    minutes=30,
                    repeat="한 번",
                    place="",
                ),
            )
        row.data = dict(
            row.data,
            stage="대기",
            revision=new_id(),
            title=p.title,
            asset=p.asset,
            board=board,
            event=event,
        )
        return row.data
