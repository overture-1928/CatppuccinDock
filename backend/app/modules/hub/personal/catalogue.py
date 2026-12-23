"""Explicit selection inside the authenticated service detail card."""

import base64
import re
import secrets
from starlette.concurrency import run_in_threadpool
from fastapi import Request, APIRouter, Depends, HTTPException
from pydantic import Field
from app.api.dependencies import require_user
from app.core.security import cipher
from app.db.models import User
from app.db.session import SessionLocal
from app.integrations.readings import slots
from app.integrations.transport import Client
from app.modules.sources.linked import project, read_more
from ..teams.limits import source
from ..infrastructure.observations import samples
from typing import Literal
from app.db.models import new_id
from ..teams.collaboration import existing, space_view
from ..automation.flows import write, locked
from ..schemas import Key, Strict

router = APIRouter(prefix="/api/hub/catalogue")
router.get("/{key}/samples/{item}")(samples)


class Selection(Strict):
    action: Key
    key: str = Field("", pattern=r"^[a-zA-Z0-9_-]{0,100}$")
    term: str = Field("", max_length=200)


def connection(db, uid, key):
    row = source(db, uid, key)
    if not row.config.get("enabled"):
        raise HTTPException(409, "연결이 꺼져 있습니다.")
    return (
        row.provider,
        row.config,
        Client(
            row.config,
            cipher().decrypt(row.token_encrypted.encode()).decode()
            if row.token_encrypted
            else "",
        ),
    )


@router.post("/{key}", dependencies=write)
def detail(key: Key, p: Selection, user: User = Depends(require_user)):
    with SessionLocal() as db:
        provider, conf, c = connection(db, user.id, key)
    if not slots.acquire(blocking=False):
        raise HTTPException(429)
    try:
        return project(c, read_more(c, provider, conf, p.action, p.key, p.term))
    except Exception:
        raise HTTPException(
            502, "선택한 자료를 불러오지 못했습니다. 연결과 권한을 확인하세요."
        ) from None
    finally:
        slots.release()


class Lens(Strict):
    column: str = Field("", max_length=80)
    value: str = Field("", max_length=160)
    app: str = Field("", max_length=64)
    mapping: dict[str, str] = Field(default_factory=dict, max_length=80)


@router.put("/{key}/filter", dependencies=write)
def grist_filter(key: Key, p: Lens, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        if source(db, user.id, key).provider != "grist":
            raise HTTPException(404)
        if any(max(len(k), len(v)) > 80 for k, v in p.mapping.items()):
            raise HTTPException(422)
        locked(db, user.id, "lens:" + key).data = p.model_dump()
        return p


class Club(Strict):
    action: Literal["select", "target", "quote", "question", "remove"]
    revision: str = Field("", max_length=64)
    title: str = Field("", max_length=180)
    text: str = Field("", max_length=1000)
    start: int = Field(1, ge=1, le=99999)
    end: int = Field(1, ge=1, le=99999)
    page: int = Field(1, ge=1, le=99999)
    id: str = Field("", max_length=64)


def load_club(db, uid, owner, key):
    room = existing(db, owner, key)
    role = space_view(room, uid)["role"]
    return room, dict(room.data.get("club", dict(revision="", history=[])), role=role)


@router.post("/{key}/club/{owner}/{room}", dependencies=write)
def club(key: Key, owner: int, room: Key, p: Club, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        if source(db, user.id, key).provider != "booklore":
            raise HTTPException(404)
        pref = locked(db, user.id, "lens:" + key)
        row, data = load_club(db, user.id, owner, room)
        if p.action == "select":
            pref.data = dict(owner=owner, room=room)
            return data
        role = data.pop("role")
        if role == "view":
            raise HTTPException(403)
        if p.revision != data["revision"]:
            raise HTTPException(409, "모임에 변경이 있습니다. 다시 선택하세요.")
        h = data["history"]
        if p.action == "target":
            if not p.title.strip() or p.start > p.end or len(h) >= 30:
                raise HTTPException(422, "범위 또는 모임 한도 30회를 확인하세요.")
            h = [
                dict(id=new_id(), title=p.title, start=p.start, end=p.end, items=[]),
                *h,
            ]
        elif p.action == "remove":
            if role != "owner":
                raise HTTPException(403)
            h = [r for r in h if r["id"] != p.id]
        else:
            if (
                not h
                or not h[0]["start"] <= p.page <= h[0]["end"]
                or not p.text.strip()
                or len(h[0]["items"]) >= 60
            ):
                raise HTTPException(
                    422, "읽기 범위와 내용, 회차당 60건 한도를 확인하세요."
                )
            head = h[0]
            h[0] = dict(
                head,
                items=[
                    *head["items"],
                    dict(
                        id=new_id(),
                        kind=p.action,
                        text=p.text,
                        page=p.page,
                        by=user.username,
                    ),
                ],
            )
        result = dict(history=h, revision=new_id())
        row.data = {**row.data, "club": result}
        pref.data = dict(owner=owner, room=room)
        return dict(result, role=role)


CAP = 8 * 1024**2


def pdf_upload(c, files, pages):
    boundary = "dock-" + secrets.token_hex(20)
    out = bytearray()
    for i, raw in enumerate(files):
        out.extend(
            f'--{boundary}\r\nContent-Disposition: form-data; name="fileInput"; filename="{i:02}.pdf"\r\nContent-Type: application/pdf\r\n\r\n'.encode()
        )
        out.extend(raw)
        out.extend(b"\r\n")
    if pages:
        out.extend(
            f'--{boundary}\r\nContent-Disposition: form-data; name="pageNumbers"\r\n\r\n{pages}\r\n'.encode()
        )
    out.extend(f"--{boundary}--\r\n".encode())
    headers = {"Content-Type": "multipart/form-data; boundary=" + boundary}
    if c.secret:
        headers["X-API-KEY"] = c.secret
    op = "rearrange-pages" if pages else "merge-pdfs"
    return c.exchange(
        "/api/v1/general/" + op,
        headers=headers,
        body=bytes(out),
        mode="bytes",
        accept="application/pdf",
        cap=CAP,
    )


def process_pdf(c, raw, sizes, operation, pages):
    from ..content.forge import read_file

    def describe(data):
        if not data.startswith(b"%PDF-"):
            raise HTTPException(422, "PDF 파일을 확인하세요.")
        desc = read_file("pages", 1, data)
        return dict(size=len(data), pages=[s[:90] for s in desc["chapters"]])

    files = []
    idx = 0
    for n in sizes:
        files.append(raw[idx : idx + n])
        idx += n
    originals = [describe(f) for f in files]
    count = sum(len(v["pages"]) for v in originals)
    if count > 250:
        raise HTTPException(422, "전체 250쪽까지 지원합니다.")
    if operation == "merge":
        batches = [list(range(1, count + 1))]
    else:
        if not re.fullmatch(
            r"\d{1,3}([,-]\d{1,3})*(;\d{1,3}([,-]\d{1,3})*){0,5}", pages
        ):
            raise HTTPException(422, "페이지 번호와 범위를 확인하세요.")
        batches = []
        for part in pages.split(";"):
            batch = []
            for block in part.split(","):
                ends = block.split("-")
                a, b = int(ends[0]), int(ends[-1])
                if (
                    len(ends) > 2
                    or not 1 <= a <= b <= count
                    or len(batch) + b - a >= count
                ):
                    raise HTTPException(422, "쪽수 범위를 확인하세요.")
                batch.extend(range(a, b + 1))
            batches.append(batch)
        numbers = [n for b in batches for n in b]
        if len(numbers) != len(set(numbers)) or (operation == "split") != (
            len(batches) > 1
        ):
            raise HTTPException(
                422, "중복 없이 입력하고 분리할 파일은 세미콜론으로 구분하세요."
            )
    results = []
    total = 0
    for batch in batches:
        result = pdf_upload(
            c, files, ",".join(map(str, batch)) if operation != "merge" else ""
        )
        total += len(result)
        if total > CAP:
            raise HTTPException(413, "결과 합계가 8 MiB를 넘습니다.")
        metadata = describe(result)
        if len(metadata["pages"]) != len(batch):
            raise HTTPException(502, "서버가 반환한 쪽수가 요청과 다릅니다.")
        results.append(
            dict(**metadata, order=batch, data=base64.b64encode(result).decode())
        )
    return dict(originals=originals, results=results)


@router.post("/{key}/pdf", dependencies=write)
async def pdf(
    key: Key,
    request: Request,
    operation: Literal["merge", "order", "split"],
    lengths: str,
    pages: str = "",
    user: User = Depends(require_user),
):
    if (
        not re.fullmatch(r"[1-9]\d{0,6}(,[1-9]\d{0,6}){0,7}", lengths)
        or len(pages) > 1200
    ):
        raise HTTPException(422)
    sizes = list(map(int, lengths.split(",")))
    if sum(sizes) > CAP:
        raise HTTPException(413)
    if (operation == "merge") != (len(sizes) > 1):
        raise HTTPException(422)
    with SessionLocal() as db:
        k, _, c = connection(db, user.id, key)
        if k != "stirlingpdf":
            raise HTTPException(404)
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > sum(sizes):
            raise HTTPException(413)
        data.extend(chunk)
    if len(data) != sum(sizes):
        raise HTTPException(422)
    if not slots.acquire(blocking=False):
        raise HTTPException(429)
    try:
        return await run_in_threadpool(
            process_pdf, c, bytes(data), sizes, operation, pages
        )
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            502, "문서 변환에 실패했습니다. PDF 처리 서버와 범위를 확인하세요."
        ) from None
    finally:
        slots.release()
