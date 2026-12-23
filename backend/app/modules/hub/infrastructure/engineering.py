"""Per-user release evidence. No repository secrets or environment values in the journal."""

from typing import Literal, Annotated
from urllib.parse import urlsplit, quote
import json
import hashlib
import re
import time
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, model_validator
from app.db.session import SessionLocal
from app.db.models import User, DockRecord, new_id
from app.api.dependencies import require_user
from app.integrations.transport import ServiceError
from ..automation.flows import locked, write
from ..schemas import Strict, Key, Name

router = APIRouter(prefix="/api/hub/engineering")
Short = Annotated[str, Field(max_length=180)]
Path = Annotated[str, Field(max_length=320)]
Time = Annotated[int, Field(ge=0, le=253402300799)]
Seconds = Annotated[float, Field(ge=0, le=31536000, allow_inf_nan=False)]
Count = Annotated[int, Field(ge=0, le=10**12)]


class Job(Strict):
    id: Key
    project: Name
    pipeline: Short = "build"
    env: Short = "prod"
    sha: Short
    build: Short = ""
    image: Short = ""
    desired: Short = ""
    running: Short = ""
    release: Short = ""
    issue: Short = ""
    files: list[Path] = Field(default_factory=list, max_length=200)
    note: str = Field("", max_length=1600)
    links: list[Key] = Field(default_factory=list, max_length=50)
    status: Literal["success", "failed", "pending", "cancelled"] = "pending"
    tests: dict[Short, Literal["pass", "fail", "skip"]] = Field(
        default_factory=dict, max_length=500
    )
    duration: Seconds = 0
    queue: Seconds = 0
    hourly: Seconds = 0
    cache_mb: Count = 0
    hit: bool = False
    sample_minutes: int = Field(5, ge=1, le=1440)
    requests: Count = 0
    errors: Count = 0
    latency: Seconds = 0
    at: Time

    @model_validator(mode="after")
    def valid(self):
        if self.errors > self.requests or not self.sha:
            raise ValueError("빌드와 표본 수를 확인하세요.")
        return self


class ReviewRead(Strict):
    sha: Short
    at: Time
    files: dict[Path, Short] = Field(default_factory=dict, max_length=200)


class Preview(Strict):
    id: Key
    project: Name
    pr: Short
    owner: Short
    url: str = Field(max_length=1000)
    expiry: Time
    status: Literal["open", "merged", "closed"] = "open"
    deployment: Short = ""

    @model_validator(mode="after")
    def safe(self):
        u = urlsplit(self.url)
        if (
            not u.hostname
            or u.username is not None
            or u.password is not None
            or u.scheme not in ("http", "https")
        ):
            raise ValueError("시험 주소를 확인하세요.")
        return self


class Handoff(Strict):
    project: Name
    repository: str = Field("", max_length=1000)
    docs: list[Key] = Field(default_factory=list, max_length=50)
    servers: list[Key] = Field(default_factory=list, max_length=50)
    checklist: list[Short] = Field(default_factory=list, max_length=40)
    done: list[Short] = Field(default_factory=list, max_length=40)


class Window(Strict):
    id: Key
    title: Name
    start: Time
    build: Seconds
    approval: Seconds
    maintenance: Seconds
    rollback: Seconds


class Contract(Strict):
    id: Key
    project: Name
    environment: Literal["계약", "개발", "시험", "운영"]
    key: str = Field(pattern="^[a-zA-Z_][a-zA-Z0-9_.-]{0,79}$")
    kind: Literal["문자", "정수", "참거짓", "비밀", "주소"]
    version: str = Field("", max_length=32, pattern="^[a-zA-Z0-9_.-]*$")
    present: bool = True

    @model_validator(mode="after")
    def metadata_only(self):
        if self.kind == "비밀" and self.version:
            raise ValueError("비밀 항목에는 버전을 입력할 수 없습니다.")
        return self


class Book(Strict):
    contracts: list[Contract] = Field(default_factory=list, max_length=1500)
    revision: str = Field("", max_length=36)
    jobs: list[Job] = Field(default_factory=list, max_length=300)
    read: dict[str, ReviewRead] = Field(default_factory=dict, max_length=150)
    previews: list[Preview] = Field(default_factory=list, max_length=100)
    handovers: list[Handoff] = Field(default_factory=list, max_length=40)
    windows: list[Window] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def unique(self):
        if any(len(k) > 130 for k in self.read):
            raise ValueError("리뷰 키가 너무 깁니다.")
        for group in [self.jobs, self.previews, self.windows, self.contracts]:
            if len({i.id for i in group}) != len(group):
                raise ValueError("중복 식별자")
        if len({(c.project, c.key, c.environment) for c in self.contracts}) != len(
            self.contracts
        ):
            raise ValueError("중복된 환경과 키")
        if len({i.project for i in self.handovers}) != len(self.handovers):
            raise ValueError("중복 인계서")
        return self


@router.get("")
def get(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "engineering"))
        return row.data if row else Book().model_dump()


@router.put("", dependencies=write)
def save(body: Book, user: User = Depends(require_user)):
    data = body.model_dump()
    if len(json.dumps(data, ensure_ascii=False).encode()) > 2500000:
        raise HTTPException(413, "오래된 기록을 정리하세요.")
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "engineering")
        if row.data.get("revision", "") != body.revision:
            raise HTTPException(409, "다른 창에서 변경했습니다. 새로 불러오세요.")
        row.data = {**data, "revision": new_id()}
        row.at = time.time()
        return row.data


def reviews(c, platform, conf, request):
    """Only fetch from the configured project, never URLs returned by the upstream."""
    if platform not in ("github", "gitlab", "gitea"):
        raise HTTPException(422, "코드 저장소를 선택하세요.")
    scope = conf.get("scope", "")
    if any(v in (".", "..", "") for v in scope.split("/")):
        raise HTTPException(422, "저장소 경로를 확인하세요.")
    gitlab = platform == "gitlab"
    forge = platform == "gitea"
    root = "/api/v4" if gitlab else "/api/v1" if forge else ""
    auth = ("token " if forge else "Bearer ") + c.secret if c.secret else None

    def fetch(path, **query):
        return c.get(
            root + path,
            query=query,
            auth=auth,
            headers={"User-Agent": "CatppuccinDock"},
        )

    base = (
        "/projects/" + quote(scope, safe="") + "/merge_requests"
        if gitlab
        else "/repos/" + scope + "/pulls"
    )
    if not request.item:
        me = fetch("/user")
        name = me.get("username") if gitlab else me.get("login")
        if not name:
            raise ValueError("login")
        options = (
            dict(state="opened", reviewer_username=name, per_page=50)
            if gitlab
            else dict(state="open", **({"limit": 50} if forge else {"per_page": 50}))
        )
        pulls = fetch(base, **options)
        rows = []

        def requested(p):
            return (
                []
                if gitlab
                else (
                    p.get("requested_teams") or p.get("requested_reviewers_teams") or []
                )
            )

        memberships = set()
        partial = False
        if any(requested(p) for p in pulls[:50]):
            try:
                teams = fetch(
                    "/user/teams", **({"limit": 50} if forge else {"per_page": 50})
                )
                if not isinstance(teams, list):
                    raise ValueError()
                partial = len(teams) >= 50
                memberships = {
                    str(team["id"])
                    for team in teams
                    if isinstance(team, dict) and team.get("id")
                }
            except (
                ServiceError,
                KeyError,
                TypeError,
                ValueError,
                AttributeError,
                OSError,
                HTTPException,
            ):
                # A token without organization scope can still fetch individual reviews.
                partial = True
        for p in pulls[:50]:
            reviewers = p.get("requested_reviewers") or p.get("reviewers") or []
            assigned = gitlab or any(
                str(v.get("login", "")).casefold() == name.casefold()
                for v in reviewers
                if isinstance(v, dict)
            )
            matched = [
                str(t.get("name") or t.get("slug") or t["id"])[:100]
                for t in requested(p)
                if isinstance(t, dict) and str(t.get("id")) in memberships
            ]
            assigned = assigned or bool(matched)
            if not assigned and not forge:
                continue
            number = str(int(p["iid" if gitlab else "number"]))
            sha = p.get("sha") if gitlab else (p.get("head") or {}).get("sha")
            rows.append(
                dict(
                    number=number,
                    title=str(p["title"])[:160],
                    assigned=assigned,
                    teams=matched[:10],
                    sha=str(sha or "")[:120],
                    at=p.get("updated_at"),
                    url=p.get("web_url" if gitlab else "html_url", ""),
                )
            )
        return dict(
            project=scope,
            account=name,
            rows=rows,
            limited=len(pulls) >= 50,
            teams_partial=partial,
        )
    if not re.fullmatch(r"[1-9][0-9]{0,11}", request.item):
        raise HTTPException(422, "요청 번호를 확인하세요.")
    path = base + "/" + request.item
    files = fetch(
        path + ("/diffs" if gitlab else "/files"),
        **({"limit": 100} if forge else {"per_page": 100}),
    )
    fingerprints = {}
    for row in files[:100]:
        name = row.get("new_path" if gitlab else "filename")
        if not isinstance(name, str) or len(name) > 320:
            continue
        obj = {
            k: row.get(k)
            for k in [
                "sha",
                "patch",
                "diff",
                "additions",
                "deletions",
                "status",
                "previous_filename",
                "old_path",
            ]
        }
        fingerprints[name] = hashlib.sha256(
            json.dumps(obj, sort_keys=True).encode()
        ).hexdigest()
    unresolved = None
    limited = len(files) >= 100
    try:
        if gitlab:
            threads = fetch(path + "/discussions", per_page=100)
            unresolved = sum(
                any(
                    n.get("resolvable") and n.get("resolved") is False
                    for n in t.get("notes", [])
                )
                for t in threads
            )
            limited |= len(threads) >= 100
        elif forge:
            records = fetch(path + "/reviews", limit=100)
            pending = {}
            for review in records:
                author = (review.get("user") or {}).get("login")
                if (
                    author
                    and review.get("state")
                    in ("APPROVED", "REQUEST_CHANGES", "CHANGES_REQUESTED")
                    and not review.get("dismissed")
                ):
                    pending[author] = review["state"] != "APPROVED"
            if pending:
                unresolved = sum(pending.values())
            limited |= len(records) >= 100
        else:
            owner, repo = scope.split("/")
            query = "query($org:String!,$repo:String!,$pr:Int!){repository(owner:$org,name:$repo){pullRequest(number:$pr){reviewThreads(first:100){nodes{isResolved} pageInfo{hasNextPage}}}}}"
            result = c.exchange(
                "/graphql",
                auth=auth,
                headers={
                    "Content-Type": "application/json",
                    "User-Agent": "CatppuccinDock",
                },
                body=json.dumps(
                    {
                        "query": query,
                        "variables": {
                            "org": owner,
                            "repo": repo,
                            "pr": int(request.item),
                        },
                    }
                ).encode(),
            )
            threads = result["data"]["repository"]["pullRequest"]["reviewThreads"]
            unresolved = sum(row["isResolved"] is False for row in threads["nodes"])
            limited |= threads["pageInfo"]["hasNextPage"]
    except (ServiceError, KeyError, TypeError, ValueError, AttributeError, OSError):
        pass
    return dict(
        files=fingerprints, unresolved=unresolved, limited=limited, requests=forge
    )
