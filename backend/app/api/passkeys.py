"""Discoverable WebAuthn credentials for accounts with local sign-in enabled."""

import hashlib
import hmac
import json
import os
import time
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fido2.server import Fido2Server, reject_cross_origin
from fido2.webauthn import (
    AttestedCredentialData,
    AuthenticationResponse,
    PublicKeyCredentialRpEntity,
    PublicKeyCredentialUserEntity,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.api.dependencies import require_mutation_header, require_user
from app.core.security import cipher, token_hash, verify_password
from app.db.models import DockRecord, LoginAttempt, User
from app.db.session import SessionLocal
from app.services.auth import COOKIE_NAME, begin_login, record_attempt
from app.services.oidc import password_login_enabled

router = APIRouter(prefix="/api/auth/passkeys")
write = [Depends(require_mutation_header)]
PREFIX = "webauthn:"
UV = UserVerificationRequirement.REQUIRED
INVALID = "패스키 인증에 실패했습니다. 다시 시도하세요."


def origin_for(request):
    configured = os.getenv("PASSKEY_ORIGIN", "").strip().rstrip("/")
    supplied = request.headers.get("origin", "")
    if (
        not configured
        and request.url.hostname == "localhost"
        and supplied.startswith(("http://localhost", "https://localhost"))
        and urlsplit(supplied).hostname == "localhost"
    ):
        configured = supplied
    parsed = urlsplit(configured)
    if (
        not parsed.hostname
        or parsed.path
        or parsed.username is not None
        or parsed.query
        or parsed.fragment
        or not (
            parsed.scheme == "https"
            or (parsed.scheme == "http" and parsed.hostname == "localhost")
        )
        or supplied != configured
        or not password_login_enabled()
    ):
        raise HTTPException(403, "등록한 포털 주소와 로그인 정책을 확인하세요.")
    return configured


def verifier(origin):
    return Fido2Server(
        PublicKeyCredentialRpEntity(
            id=urlsplit(origin).hostname, name="CatppuccinDock"
        ),
        verify_origin=lambda value: value == origin,
        verify_top_origin=reject_cross_origin,
    )


def handle(user):
    return hmac.digest(
        os.environ["AUTH_ENCRYPTION_KEY"].encode(),
        f"passkey:{user.id}:{user.created_at}".encode(),
        "sha256",
    )


def credentials(uid):
    return select(DockRecord).where(
        DockRecord.user_id == uid, DockRecord.key.startswith(PREFIX)
    )


def credential(row):
    return AttestedCredentialData(cipher().decrypt(row.secret.encode()))


def revoke(db, uid):
    db.execute(
        delete(DockRecord).where(
            DockRecord.user_id == uid, DockRecord.key.startswith(PREFIX)
        )
    )


class Password(BaseModel):
    password: str = Field(min_length=1, max_length=256)


class Registration(Password):
    name: str = Field(min_length=1, max_length=60)


class Finish(BaseModel):
    ticket: str = Field(min_length=16, max_length=4096)
    response: dict


def issue(request, origin, options, state, **scope):
    payload = dict(
        state=state,
        origin=origin,
        session=token_hash(request.cookies.get(COOKIE_NAME, "")),
        **scope,
    )
    ticket = cipher().encrypt(json.dumps(payload).encode()).decode()
    with SessionLocal.begin() as db:
        db.add(LoginAttempt(client=PREFIX + token_hash(ticket), created_at=time.time()))
    return {"options": dict(options)["publicKey"], "ticket": ticket}


def consume(request, payload, uid=None):
    origin = origin_for(request)
    with SessionLocal.begin() as db:
        deleted = db.execute(
            delete(LoginAttempt).where(
                LoginAttempt.client == PREFIX + token_hash(payload.ticket),
                LoginAttempt.created_at > time.time() - 120,
            )
        )
        if deleted.rowcount != 1:
            raise HTTPException(409, "인증 요청이 만료되었거나 이미 사용됐습니다.")
    try:
        data = json.loads(cipher().decrypt(payload.ticket.encode(), ttl=120))
    except Exception:
        raise HTTPException(403, INVALID) from None
    if (
        data.get("uid") != uid
        or data["origin"] != origin
        or data["session"] != token_hash(request.cookies.get(COOKIE_NAME, ""))
    ):
        raise HTTPException(403, INVALID)
    return verifier(origin), data


@router.get("")
def listing(user: User = Depends(require_user)):
    with SessionLocal() as db:
        rows = db.scalars(credentials(user.id))
        return dict(
            allowed=bool(user.password_hash and password_login_enabled()),
            items=[
                dict(
                    id=r.key[len(PREFIX) :],
                    name=r.data["name"],
                    created=r.data["created"],
                    last=r.data.get("last"),
                )
                for r in rows
            ],
        )


@router.post("/register", dependencies=write)
def register(request: Request, p: Registration, user: User = Depends(require_user)):
    origin = origin_for(request)
    record_attempt(request, "passkey-register")
    if not verify_password(p.password, user.password_hash):
        raise HTTPException(403, "현재 비밀번호를 확인하세요.")
    with SessionLocal() as db:
        rows = list(db.scalars(credentials(user.id)))
        if len(rows) >= 12:
            raise HTTPException(409, "패스키는 계정당 12개까지 등록할 수 있습니다.")
        options, state = verifier(origin).register_begin(
            PublicKeyCredentialUserEntity(
                id=handle(user), name=user.username, display_name=user.username
            ),
            credentials=[credential(r) for r in rows if r.data["origin"] == origin],
            resident_key_requirement=ResidentKeyRequirement.REQUIRED,
            user_verification=UV,
        )
    return issue(
        request,
        origin,
        options,
        state,
        uid=user.id,
        name=p.name,
        version=token_hash(user.password_hash),
    )


@router.post("/confirm", dependencies=write)
def confirm(request: Request, p: Finish, user: User = Depends(require_user)):
    server, scope = consume(request, p, user.id)
    try:
        auth = server.register_complete(scope["state"], p.response)
        key = auth.credential_data
        digest = hashlib.sha256(PREFIX.encode() + key.credential_id).hexdigest()
    except Exception:
        raise HTTPException(403, INVALID) from None
    try:
        with SessionLocal.begin() as db:
            current = db.get(User, user.id, with_for_update=True)
            if (
                not current
                or not current.active
                or token_hash(current.password_hash or "") != scope["version"]
            ):
                raise HTTPException(403, INVALID)
            if len(list(db.scalars(credentials(user.id)))) >= 12:
                raise HTTPException(409, "패스키 등록 한도를 확인하세요.")
            db.add(
                DockRecord(
                    user_id=user.id,
                    key=PREFIX + digest,
                    token_hash=digest,
                    secret=cipher().encrypt(bytes(key)).decode(),
                    data=dict(
                        origin=scope["origin"],
                        counter=auth.counter,
                        name=scope["name"],
                        created=int(time.time()),
                    ),
                )
            )
    except IntegrityError:
        raise HTTPException(409, "이미 등록한 패스키입니다.") from None
    return {"ok": True}


@router.post("/challenge", dependencies=write)
def challenge(request: Request):
    origin = origin_for(request)
    record_attempt(request, "passkey-login")
    options, state = verifier(origin).authenticate_begin(user_verification=UV)
    return issue(request, origin, options, state)


@router.post("/login", dependencies=write)
def login(request: Request, p: Finish, response: Response):
    server, scope = consume(request, p)
    try:
        auth = AuthenticationResponse.from_dict(p.response)
        digest = hashlib.sha256(PREFIX.encode() + auth.raw_id).hexdigest()
        with SessionLocal.begin() as db:
            row = db.scalar(
                select(DockRecord)
                .where(
                    DockRecord.token_hash == digest, DockRecord.key == PREFIX + digest
                )
                .with_for_update()
            )
            if row is None or row.data["origin"] != scope["origin"]:
                raise ValueError()
            user = db.get(User, row.user_id)
            if (
                not user
                or not user.active
                or not user.password_hash
                or auth.response.user_handle != handle(user)
            ):
                raise ValueError()
            server.authenticate_complete(scope["state"], [credential(row)], auth)
            count = auth.response.authenticator_data.counter
            previous = row.data["counter"]
            if (count or previous) and count <= previous:
                raise ValueError()
            row.data = {**row.data, "last": int(time.time()), "counter": count}
            db.expunge(user)
    except (KeyError, TypeError, ValueError, AttributeError, OverflowError, IndexError):
        raise HTTPException(403, INVALID) from None
    return begin_login(user, request, response)


@router.delete("/{key}", dependencies=write)
def remove(key: str, p: Password, request: Request, user: User = Depends(require_user)):
    record_attempt(request, "passkey-remove")
    if not verify_password(p.password, user.password_hash):
        raise HTTPException(403, "현재 비밀번호를 확인하세요.")
    with SessionLocal.begin() as db:
        row = db.get(DockRecord, (user.id, PREFIX + key))
        if not row:
            raise HTTPException(404, "등록된 패스키가 없습니다.")
        db.delete(row)
    return {"ok": True}
