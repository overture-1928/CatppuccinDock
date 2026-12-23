"""Shared copies only. Annotations and delivery receipts are kept outside the editor revision."""

import time
from copy import deepcopy
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from pydantic import Field, ValidationError
from app.api.dependencies import require_user
from app.db.models import User, new_id
from app.db.session import SessionLocal
from .collaboration import existing, space_view, Entry
from ..automation.flows import write
from ..schemas import Strict, Key, Name

router = APIRouter(prefix="/api/hub/review")


def context(db, owner, key, uid, editor=False):
    r = existing(db, owner, key)
    view = space_view(r, uid)
    if editor and view["role"] == "view":
        raise HTTPException(403, "편집 권한이 필요합니다.")
    return r, view


def pointer(r, user):
    p = r.data.get("point")
    if (
        p
        and p["at"] > time.time() - 35
        and (r.user_id == p["uid"] or r.data["grants"].get(str(p["uid"])) == "edit")
    ):
        return dict(card=p["card"], x=p["x"], y=p["y"], mine=p["uid"] == user.id)


@router.get("/{owner}/{key}")
def read(owner: int, key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        r, _ = context(db, owner, key, user.id)
        return dict(
            account=user.username,
            threads=r.data.get("deliberation", []),
            shifts=r.data.get("shifts", []),
            point=pointer(r, user),
        )


class Comment(Strict):
    entry: Key
    revision: Key
    field: Literal["title", "detail"]
    line: int = Field(0, ge=0, le=2000)
    cell: int | None = Field(None, ge=0, le=2000)
    note: str = Field(min_length=1, max_length=600)
    suggestion: str | None = Field(None, max_length=2000)


def locate(v, target):
    if target["field"] == "title":
        return v["title"]
    try:
        line = v["detail"].split("\n")[target["line"]]
        return line if target["cell"] is None else line.split("|")[target["cell"]]
    except IndexError:
        return None


def locate_entry(view, entry):
    return next((v for v in view["entries"] if v["id"] == entry), None)


@router.post("/{owner}/{key}/discuss", dependencies=write)
def start(owner: int, key: Key, p: Comment, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r, view = context(db, owner, key, user.id)
        entry = locate_entry(view, p.entry)
        target = p.model_dump(exclude={"revision"})
        before = locate(entry, target) if entry else None
        if view["revision"] != p.revision or before is None:
            raise HTTPException(409, "원문이 바뀌었습니다. 새 내용을 확인하세요.")
        if p.suggestion is not None and (
            "\n" in p.suggestion
            or p.cell is not None
            and "|" in p.suggestion
            or before == p.suggestion
            or p.field == "title"
            and not (1 <= len(p.suggestion) <= 80)
        ):
            raise HTTPException(422, "선택한 줄 또는 칸만 수정하세요.")
        threads = r.data.get("deliberation", [])
        if len(threads) >= 250:
            raise HTTPException(409, "해결한 논의를 정리하세요.")
        thread = dict(
            **target,
            id=new_id(),
            at=time.time(),
            author=user.username,
            title=entry["title"],
            before=before,
            replies=[],
            state="open",
        )
        r.data = dict(r.data, deliberation=[thread, *threads])
        return thread


class Resolve(Strict):
    id: Key
    action: Literal["reply", "accept", "close", "remove"]
    reason: str = Field("", max_length=600)


@router.post("/{owner}/{key}/decide", dependencies=write)
def decide(owner: int, key: Key, p: Resolve, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r, view = context(db, owner, key, user.id)
        threads = deepcopy(r.data.get("deliberation", []))
        t = next((v for v in threads if v["id"] == p.id), None)
        if not t or (p.action == "remove") == (t["state"] == "open"):
            raise HTTPException(409, "논의 상태가 변경됐습니다.")
        if (
            p.action != "reply"
            and view["role"] != "owner"
            and not (
                p.action == "close"
                and t["suggestion"] is None
                and view["role"] == "edit"
            )
        ):
            raise HTTPException(403, "처리 권한이 없습니다.")
        if p.action != "remove" and not p.reason:
            raise HTTPException(422, "답변 또는 처리 사유를 적으세요.")
        audit = dict(at=time.time(), by=user.username, reason=p.reason)
        if p.action == "reply":
            if len(t["replies"]) >= 40:
                raise HTTPException(409, "댓글 한도입니다.")
            t["replies"].append(audit)
        elif p.action == "remove":
            threads.remove(t)
        else:
            if p.action == "accept":
                entry = locate_entry(view, t["entry"])
                new = t["suggestion"]
                if new is None or not entry or locate(entry, t) != t["before"]:
                    raise HTTPException(409, "선택한 원문이 바뀌어 병합할 수 없습니다.")
                if t["field"] == "title":
                    entry["title"] = new
                else:
                    lines = entry["detail"].split("\n")
                    i, j = t["line"], t["cell"]
                    if j is None:
                        lines[i] = new
                    else:
                        cells = lines[i].split("|")
                        cells[j] = new
                        lines[i] = "|".join(cells)
                    entry["detail"] = "\n".join(lines)
                try:
                    Entry.model_validate(entry)
                except ValidationError as e:
                    raise HTTPException(
                        422, "병합된 글의 형식과 길이를 확인하세요."
                    ) from e
                r.data = dict(r.data, entries=view["entries"], revision=new_id())
                r.at = time.time()
            t.update(state=p.action, resolution=audit)
        r.data = dict(r.data, deliberation=threads)
        return dict(ok=True)


class Point(Strict):
    card: Key | None = None
    x: float = Field(0.5, ge=0, le=1)
    y: float = Field(0.5, ge=0, le=1)


@router.get("/{owner}/{key}/point")
def current(owner: int, key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        r, _ = context(db, owner, key, user.id)
        return pointer(r, user)


@router.post("/{owner}/{key}/point", dependencies=write)
def present(owner: int, key: Key, p: Point, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r, view = context(db, owner, key, user.id, True)
        current = pointer(r, user)
        if current and not current["mine"] and (p.card or owner != user.id):
            raise HTTPException(409, "다른 사람이 발표 중입니다.")
        if p.card and not locate_entry(view, p.card):
            raise HTTPException(409, "발표할 카드를 확인하세요.")
        point = dict(**p.model_dump(), at=time.time(), uid=user.id) if p.card else None
        r.data = dict(r.data, point=point)
        return pointer(r, user)


class Transfer(Strict):
    id: Key
    kind: Literal["할 일", "경보", "결정"]
    title: str = Field(min_length=1, max_length=400)


class Handoff(Strict):
    receiver: Name
    items: list[Transfer] = Field(min_length=1, max_length=40)


@router.post("/{owner}/{key}/handoff", dependencies=write)
def handoff(owner: int, key: Key, p: Handoff, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r, _ = context(db, owner, key, user.id, True)
        receiver = db.scalar(
            select(User).where(User.username == p.receiver, User.active.is_(True))
        )
        if (
            not receiver
            or receiver.id == user.id
            or (receiver.id != owner and str(receiver.id) not in r.data["grants"])
        ):
            raise HTTPException(422, "공간에 참여하는 다른 계정을 지정하세요.")
        shifts = r.data.get("shifts", [])
        done = {
            (v["kind"], v["id"])
            for s in shifts
            if s["uid"] == user.id
            for v in s["items"]
            if v.get("seen")
        }
        items = []
        for v in p.items:
            if (v.kind, v.id) not in done:
                items.append(v.model_dump())
                done.add((v.kind, v.id))
        if not items:
            raise HTTPException(409, "이미 확인한 항목입니다.")
        if len(shifts) >= 100:
            raise HTTPException(409, "지난 인수인계를 정리하세요.")
        sheet = dict(
            id=new_id(),
            at=time.time(),
            author=user.username,
            uid=user.id,
            receiver=p.receiver,
            to=receiver.id,
            items=items,
        )
        r.data = dict(r.data, shifts=[sheet, *shifts])
        return sheet


class Receipt(Strict):
    sheet: Key
    item: int | None = Field(None, ge=0, le=39)


@router.post("/{owner}/{key}/receipt", dependencies=write)
def receipt(owner: int, key: Key, p: Receipt, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r, _ = context(db, owner, key, user.id)
        shifts = deepcopy(r.data.get("shifts", []))
        sheet = next((s for s in shifts if s["id"] == p.sheet), None)
        if not sheet:
            raise HTTPException(404, "인수인계를 찾지 못했습니다.")
        if p.item is None and (owner == user.id or sheet["uid"] == user.id):
            shifts.remove(sheet)
        elif (
            p.item is not None
            and p.item < len(sheet["items"])
            and sheet["to"] == user.id
        ):
            sheet["items"][p.item].setdefault("seen", time.time())
        else:
            raise HTTPException(403, "다음 담당자만 확인할 수 있습니다.")
        r.data = dict(r.data, shifts=shifts)
        return dict(ok=True)
