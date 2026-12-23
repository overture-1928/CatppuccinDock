"""Owner-scoped actions for the dock. Only named operations with provider-specific paths."""

import re
import struct
import time
from datetime import date, timedelta
from typing import Literal
from urllib.parse import quote, unquote

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from app.api.dependencies import require_mutation_header, require_user
from app.core.security import cipher
from app.db.models import ServiceIntegration, User
from app.db.session import SessionLocal
from app.integrations.readings import slots
from app.integrations.transport import Client, ServiceError
from app.modules.sources.additional import basic
from app.modules.sources.network import list_files, s3, subsonic

from ..worker import event

router = APIRouter(
    prefix="/api/hub/remote", dependencies=[Depends(require_mutation_header)]
)


class Action(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal[
        "check_step","inventory_detail","release","dashboard","invoke","explore","attach","dropfile","operate","inspect","album","inbox","reply","mailfile","classify","upload","mkdir","publishlink","cpudetail","coverage","smart","mail","configuration","containers",
        "logs","follow",
        "window",
        "start",
        "stop",
        "restart",
        "files",
        "preview",
        "models",
        "ask",
        "events",
        "snapshot",
        "songs",
        "audio",
        "meals",
        "recipe",
        "groceries",
        "notifications",
        "browse",
        "sync",
        "silence",
        "listen",
        "discover",
        "find","device","inventory","fields","reviews",
    ]
    flag: bool = False
    item: str = Field("", max_length=1500)
    bucket: str = Field("", pattern=r"^(?:[a-z0-9][a-z0-9.-]{1,61}[a-z0-9])?$")
    cursor: str = Field("", max_length=2048)
    revision: str = Field("", max_length=64)
    question: str = Field("", max_length=2000)
    context: str = Field("", max_length=10000)
    at: int = Field(0, ge=0, le=253402300799)
    payload: str=Field("",max_length=1400000)
    minutes: int = Field(15, ge=1, le=1440)
    confirm: str = Field("", max_length=250)


def docker_logs(raw):
    pos = 0
    lines = []
    while (
        pos + 8 <= len(raw)
        and raw[pos] in (0, 1, 2)
        and raw[pos + 1 : pos + 4] == b"\0\0\0"
    ):
        length = struct.unpack_from(">I", raw, pos + 4)[0]
        pos += 8
        lines.append(raw[pos : pos + length])
        pos += length
    return (b"".join(lines) if lines else raw).decode(errors="replace")[-60000:]


def docker(c, conf, p, rev, controls, signature=None):
    base = "/api/endpoints/" + conf["scope"] + "/docker" if conf.get("scope") else ""
    kw = (
        {"headers": {"X-API-Key": c.secret}}
        if base
        else {"auth": "Bearer " + c.secret if c.secret else None}
    )
    rows = c.get(base + "/containers/json", query={"all": "1"}, **kw)
    items = [
        dict(
            id=r["Id"],
            name=(r.get("Names") or [r["Id"]])[0].lstrip("/"),
            image=r.get("Image", ""),
            digest=r.get("ImageID", ""),
            project=(r.get("Labels") or {}).get("com.docker.compose.project","")[:128],
            service=(r.get("Labels") or {}).get("com.docker.compose.service","")[:128],
            state=r["State"],
            status=r.get("Status", ""),
        )
        for r in rows
        if re.fullmatch("[a-f0-9]{64}", r["Id"])
    ]
    if p.action=="check_step":
        row=next((r for r in items if r["id"]==p.item),None)
        if not controls or p.revision!=rev or not row:raise HTTPException(409,"상태 확인 대상이 변경됐습니다.")
        if row["state"]=="running":
            stats=c.get(base+"/containers/"+p.item+"/stats",query={"stream":"false","one-shot":"true"},**kw)
            row.update(memory=stats.get("memory_stats",{}).get("usage"),cpu=stats.get("cpu_stats",{}).get("cpu_usage",{}).get("total_usage"))
        return row
    if p.action == "configuration":
        selected=[v for v in items if not p.item or v["id"]==p.item][:12]
        for v in selected:
            try:
                detail=c.get(base+"/containers/"+v["id"]+"/json",**kw)
                if signature:
                    from ..workspace.studio_tools import fingerprint
                    v["env"]=fingerprint((detail.get("Config") or {}).get("Env"),signature)
                v["keys"]=[key for line in (detail.get("Config") or {}).get("Env") or [] if "=" in line and re.fullmatch("[a-zA-Z_][a-zA-Z0-9_]{0,99}",key:=line.split("=",1)[0])][:100]
                host=detail["HostConfig"]
                v.update(memory=host.get("Memory",0),cpu=host.get("NanoCpus",0),restart=host.get("RestartPolicy",{}).get("Name",""),network=host.get("NetworkMode",""),ports=sorted((host.get("PortBindings") or {}).keys())[:40],mounts=sorted(m.get("Destination","") for m in detail.get("Mounts",[]))[:40])
            except Exception:
                v["incomplete"]=True
            v.pop("status",None)
        return dict(rows=selected,total=len(items))
    if p.action == "containers":
        return dict(rows=items, controls=controls, revision=rev)
    match = next((r for r in items if p.item == r["id"]), None)
    if not match or p.revision != rev:
        raise HTTPException(
            409, "연결이나 컨테이너가 변경되었습니다. 목록을 새로 고치세요."
        )
    path = base + "/containers/" + p.item + "/" + p.action
    if p.action=="follow":
        from starlette.responses import StreamingResponse
        return StreamingResponse(follow(c,base+"/containers/"+p.item+"/logs",kw),media_type="application/octet-stream",headers={"Cache-Control":"no-store","X-Accel-Buffering":"no","X-Content-Type-Options":"nosniff"})
    if p.action == "logs":
        raw = c.exchange(
            path,
            query=dict(stdout=1, stderr=1, timestamps=1, tail=150),
            mode="bytes",
            accept="*/*",
            **kw,
        )
        return {"content": docker_logs(raw)}
    if (
        not controls
        or p.action not in ("start", "stop", "restart")
        or p.confirm != match["name"]
    ):
        raise HTTPException(403, "제어 권한, 연결 설정과 컨테이너 이름을 확인하세요.")
    if (p.action == "start" and match["state"] not in ("created", "exited")) or (
        p.action != "start" and match["state"] != "running"
    ):
        raise HTTPException(409, "컨테이너 상태가 변경되었습니다.")
    c.exchange(
        path,
        method="POST",
        body=b"",
        mode="empty",
        query={} if p.action == "start" else {"t": 5},
        **kw,
    )
    return {"done": True}


def binary(data, mime="application/octet-stream"):
    return Response(
        data,
        media_type=mime,
        headers={
            "Cache-Control": "no-store, private",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "attachment",
        },
    )


def perform(c, kind, conf, p):
    action, item = p.action, p.item
    scope = conf.get("scope", "")
    auth = "Bearer " + c.secret if c.secret else None
    if kind=="glances" and action=="cpudetail":
        import math
        def number(n):
            return round(n,2) if type(n) in (int,float) and math.isfinite(n) else None
        cores=c.get("/api/4/percpu",auth=auth)
        procs=c.get("/api/4/processlist",auth=auth)
        names=sorted(procs,key=lambda r:number(r.get("cpu_percent")) or 0,reverse=True)
        return dict(cores=[number(v.get("total",v.get("percent"))) for v in cores[:256]],
                    processes=[dict(name=str(r.get("name") or "—")[:60],cpu=number(r.get("cpu_percent")),memory=number(r.get("memory_percent"))) for r in names[:15]])
    if kind=="pbs" and action=="coverage":
        if not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}",item):
            raise ServiceError("데이터스토어 이름이 필요합니다.")
        data=c.get(f"/api2/json/admin/datastore/{item}/snapshots",auth="PBSAPIToken "+scope+":"+c.secret)["data"]
        latest={}
        for r in data:
            if r["backup-type"] in ("vm","ct"):
                key=r["backup-type"]+"/"+str(r["backup-id"])
                latest[key]=max(latest.get(key,0),r["backup-time"])
        return {"copies":latest}
    if kind=="omv" and action=="smart":
        from app.modules.sources.homelab import smart
        return smart(c,item)
    if kind=="imap" and action=="mail":
        from app.modules.sources.extended import mail
        metrics,items=mail(c,scope,True)
        return dict(metrics=metrics,items=items)
    if kind == "loki" and action == "window" and p.at:
        from app.modules.sources.adapters import loki

        return loki(
            c,
            conf,
            {
                "start": (p.at - p.minutes * 60) * 10**9,
                "end": (p.at + p.minutes * 60) * 10**9,
            },
        )
    if kind in ("minio", "webdav") and action in ("files", "preview"):
        if (
            item.startswith("/")
            or "\\" in item
            or "%" in item
            or any(x in (".", "..") for x in unquote(item).split("/"))
            or any(ord(x) < 32 for x in item)
            or ".." in p.bucket
        ):
            raise HTTPException(422, "지원하지 않는 파일 경로입니다.")
        if action == "files" and (not item or item.endswith("/")):
            return list_files(c, kind, scope, p.bucket, item, p.cursor)
        if action == "preview" and item and not item.endswith("/"):
            if kind == "webdav":
                return binary(
                    c.exchange(
                        "/" + quote(item, safe="/"),
                        auth=basic(scope, c.secret),
                        mode="bytes",
                        accept="*/*",
                        cap=8 * 1024**2,
                    )
                )
            if p.bucket:
                return binary(s3(c, scope, p.bucket, item, download=True))
    if kind == "frigate":
        if action == "events":
            return {
                "items": [
                    {
                        k: r.get(k)
                        for k in ("id", "label", "camera", "start_time", "has_snapshot")
                    }
                    for r in c.get("/api/events", auth=auth, query={"limit": 30})
                ]
            }
        if action == "snapshot" and re.fullmatch(r"[a-zA-Z0-9._-]{3,130}", item):
            return binary(
                c.exchange(
                    "/api/events/" + item + "/snapshot.jpg",
                    auth=auth,
                    accept="image/jpeg",
                    mode="image",
                ),
                "image/jpeg",
            )
    if kind == "navidrome":
        if action == "songs":
            data = subsonic(
                c,
                scope,
                "search3",
                query=item[:150],
                songCount=50,
                artistCount=0,
                albumCount=0,
            )
            return {
                "items": [
                    {k: r.get(k) for k in ("id", "title", "artist", "duration")}
                    for r in data["searchResult3"].get("song", [])
                ]
            }
        if action == "audio" and item:
            data = subsonic(c, scope, "stream", id=item, format="mp3", maxBitRate=192)
            if data.lstrip()[:1] in (b"{", b"<"):
                raise ServiceError("음원 재생 권한을 확인하세요.")
            return binary(data, "audio/mpeg")
    if kind == "mealie":
        if action == "meals":
            plans = c.get(
                "/api/households/mealplans",
                auth=auth,
                query={
                    "startDate": date.today().isoformat(),
                    "endDate": (date.today() + timedelta(days=6)).isoformat(),
                    "perPage": 100,
                },
            )["items"]
            lists = c.get(
                "/api/households/shopping/lists", auth=auth, query={"perPage": 50}
            )["items"]
            recipes = c.get(
                "/api/recipes", auth=auth, query={"perPage": 60, "search": item[:100]}
            )["items"]
            return dict(
                plans=[
                    dict(
                        date=r["date"],
                        title=(r.get("recipe") or {}).get("name") or r.get("title"),
                    )
                    for r in plans
                ],
                lists=[dict(id=r["id"], name=r["name"]) for r in lists],
                recipes=[dict(id=r["slug"], name=r["name"]) for r in recipes],
            )
        if re.fullmatch(r"[\w-]{1,180}", item):
            if action == "recipe":
                r = c.get("/api/recipes/" + quote(item, safe=""), auth=auth)
                return dict(
                    title=r["name"],
                    servings=max(1, int(float(r.get("recipeServings") or 1))),
                    ingredients="\n".join(
                        i.get("display") or i.get("originalText") or i.get("note") or ""
                        for i in r.get("recipeIngredient", [])
                    ),
                    body="\n".join(
                        x.get("text") or "" for x in r.get("recipeInstructions", [])
                    ),
                )
            if action == "groceries":
                data = c.get("/api/households/shopping/lists/" + item, auth=auth)
                return {
                    "items": [
                        dict(
                            title=(v.get("food") or {}).get("name")
                            or v.get("note")
                            or v.get("display")
                            or "항목",
                            quantity=str(v.get("quantity") or 1)
                            + " "
                            + ((v.get("unit") or {}).get("name") or ""),
                            done=bool(v.get("checked")),
                            shop=data["name"],
                        )
                        for v in data["listItems"]
                        if not v.get("checked")
                    ]
                }
    if kind in ("github", "gitea") and action == "notifications":
        rows = c.get(
            ("/api/v1" if kind == "gitea" else "")
            + "/repos/"
            + scope
            + "/notifications",
            auth=auth,
            headers={"User-Agent": "CatppuccinDock"},
            query={"per_page": 50} if kind == "github" else {"limit": 50},
        )
        return {
            "items": [
                dict(
                    id=str(r["id"]),
                    title=r["subject"]["title"],
                    kind=r["subject"]["type"],
                    at=r.get("updated_at"),
                )
                for r in rows
            ]
        }
    raise HTTPException(422, "이 연결에서 지원하지 않는 요청입니다.")


@router.post("/{key}")
def remote(key: str, p: Action, user: User = Depends(require_user)):
    return execute_request(key,p,user)


def execute_request(key,p,user,signature=None):
    from app.modules.registry import registry

    mutating = p.action in ("start", "stop", "restart")
    if not slots.acquire(blocking=False):
        raise HTTPException(429, "조회가 많습니다. 잠시 후 다시 시도하세요.")
    try:
        with SessionLocal.begin() as db:
            row = db.scalar(
                select(ServiceIntegration)
                .where(
                    ServiceIntegration.user_id == user.id, ServiceIntegration.id == key
                )
                .with_for_update()
            )
            if (
                not row
                or row.provider in registry.disabled
                or not row.config.get("enabled")
            ):
                raise HTTPException(404, "활성 연결을 찾지 못했습니다.")
            conf, kind, rev = row.config, row.provider, row.revision
            secret = (
                cipher().decrypt(row.token_encrypted.encode()).decode()
                if row.token_encrypted
                else ""
            )
            controls = bool(conf.get("manage") and secret and user.role == "admin")
            if mutating:
                if (
                    kind not in ("docker", "portainer")
                    or not controls
                    or p.revision != rev
                ):
                    raise HTTPException(403, "연결에서 관리자 제어를 허용하세요.")
                if row.action_until > time.time():
                    raise HTTPException(409, "이미 처리 중입니다.")
                row.action_until = time.time() + 15
            client = Client(conf, secret)
            if p.action=="release":
                from .releases import release
                if not controls or kind not in ("kubernetes","argocd","portainer") or (p.flag and (p.revision!=rev or p.confirm!=conf["name"])):
                    raise HTTPException(403,"관리자 제어와 연결 이름을 확인하세요.")
                if p.flag and row.action_until>time.time():raise HTTPException(409,"이미 처리 중입니다.")
                result=release(db,user.id,client,kind,conf,key,rev,p)
                if p.flag:row.action_until=time.time()+5
                return dict(result,revision=rev)
            if p.action=="invoke":
                from ..integrations.unified_sources import operate
                if not controls or p.revision!=rev or p.confirm!=conf["name"]:raise HTTPException(403,"권한과 연결 이름을 확인하세요.")
                if row.action_until>time.time():raise HTTPException(409,"잠시 후 다시 시도하세요.")
                outcome=operate(client,kind,p)
                row.action_until=time.time()+3
                event(db,user.id,"activity",conf["name"]+" · "+("Wake-on-LAN" if kind=="homeassistant" else "MCP · "+p.item[:100]))
                return outcome
            if p.action in ("attach","dropfile","operate"):
                from ..integrations.endpoints import mutate
                if not controls or p.revision!=rev or p.confirm!=conf["name"]:
                    raise HTTPException(403,"관리자 동작 권한과 연결을 확인하세요.")
                if row.action_until>time.time():raise HTTPException(409,"잠시 후 다시 시도하세요.")
                result=mutate(client,kind,conf,p)
                row.action_until=time.time()+2
                row.result={}
                event(db,user.id,"activity",conf["name"]+" · "+p.action)
                return binary(result,"image/png") if isinstance(result,bytes) else result
            if p.action in ("reply","classify","upload","mkdir","publishlink"):
                from ..automation.mailbox import update
                if not controls or p.revision!=rev or p.confirm!=conf["name"]:raise HTTPException(403,"관리자 동작 권한과 연결 이름을 확인하세요.")
                if row.action_until>time.time():raise HTTPException(409,"잠시 후 다시 시도하세요.")
                result=update(client,kind,conf,p)
                row.action_until=time.time()+2
                event(db,user.id,"activity",conf["name"]+" · "+p.action)
                return result
            if p.action=="album":
                from ..integrations.connector import album
                if kind!="immich" or not controls or p.revision!=rev or p.confirm!=conf["name"]:raise HTTPException(403,"관리자 동작 권한과 연결 이름을 확인하세요.")
                result=album(client,p)
                event(db,user.id,"activity",conf["name"]+" · 앨범 편집")
                return result
            if p.action=="device":
                from app.modules.sources.platforms import controls as execute_device
                op=p.question or "list"
                if op!="list":
                    if not controls or p.revision!=rev or p.confirm!=conf["name"]:raise HTTPException(403,"관리자 권한과 연결 이름을 확인하세요.")
                    if row.action_until>time.time():raise HTTPException(409,"처리 중입니다.")
                    row.action_until=time.time()+2
                    row.result={}
                    event(db,user.id,"activity",f"{conf['name']} · {p.item[:80]} · {op[:10]}")
                return dict(rows=execute_device(client,kind,conf.get("scope",""),op,p.item),controls=controls,revision=rev)
            if p.action in ("browse", "sync", "silence", "listen", "discover", "find"):
                from ..portability.exchange import execute

                writing = p.action in ("sync", "silence")
                if writing and (
                    p.revision != rev
                    or p.confirm != conf["name"]
                    or not secret
                    or (p.action == "silence" and user.role != "admin")
                ):
                    raise HTTPException(
                        403, "연결 이름과 권한을 확인하고 새로고침하세요."
                    )
                result = execute(client, kind, conf, p)
                if writing:
                    row.result = {}
                    event(db, user.id, "activity", f"{conf['name']} · {p.action}")
                if isinstance(result, dict):
                    result["revision"] = rev
                return result
            if mutating:
                result = docker(client, conf, p, rev, controls)
                row.action_until = time.time() + 2
                row.result = {}
                event(
                    db,
                    user.id,
                    "activity",
                    f"{conf['name']} · {p.confirm} · {p.action}",
                )
                return result
        if p.action in ("inbox","mailfile") and kind=="imap":
            from ..automation.mailbox import read
            result=read(client,conf["scope"],p)
            return binary(result) if isinstance(result,bytes) else dict(result,revision=rev)
        if p.action=="files" and kind in ("webdav","minio"):
            return dict(perform(client,kind,conf,p),revision=rev)
        if p.action=="inventory_detail":
            from ..integrations.inspections import inspect_service
            return dict(inspect_service(client,kind,conf,p),revision=rev,controls=controls)
        if p.action=="dashboard":
            from ..integrations.unified_sources import dashboard
            if kind=="kubernetes" and p.cursor and user.role!="admin":raise HTTPException(403,"로그는 관리자만 조회할 수 있습니다.")
            return dict(dashboard(client,kind,conf,p),revision=rev,controls=controls)
        if p.action=="explore":
            from ..integrations.endpoints import explore
            if p.question=="capabilities":
                return dict(revision=rev,controls=controls,name=conf["name"],provider=kind)
            answer=explore(client,kind,conf,p)
            if kind=="changedetection" and not p.item:
                from ..automation.linkup import notify_changes
                with SessionLocal.begin() as db:
                    current=db.get(ServiceIntegration,key,with_for_update=True)
                    if current and current.user_id==user.id and current.revision==rev:
                        notify_changes(db,current,{v["id"]:v["at"] for v in answer["items"]})
            return dict(answer,revision=rev,controls=controls)
        if p.action=="inspect":
            from ..integrations.connector import inspect
            return dict(inspect(client,kind,conf,p),revision=rev)
        if p.action in ("models","ask"):
            from ..content.assistant import legacy
            return legacy(user.id,client,kind,p)
        if p.action == "reviews":
            from .engineering import reviews
            return reviews(client,kind,conf,p)
        if p.action in ("inventory","fields"):
            from ..workspace.studio import inventory
            return inventory(client,kind,conf,p)
        if kind in ("docker", "portainer"):
            return docker(client, conf, p, rev, controls, signature)
        result=perform(client, kind, conf, p)
        if kind=="imap" and p.action=="mail":
            from ..workspace.plus import ingest
            with SessionLocal.begin() as db:
                ingest(db,user.id,"메일",[r["title"] for r in result["items"]])
        return result
    except HTTPException:
        raise
    except ServiceError as exc:
        raise HTTPException(502, str(exc)) from None
    except Exception:
        raise HTTPException(502, "서비스 연결과 응답 형식을 확인하세요.") from None
    finally:
        slots.release()

def follow(client,path,kw):
    """Stream a bounded window of Docker frames. A new window rechecks the session and container."""
    if not slots.acquire(blocking=False):
        yield "서버가 바쁩니다.".encode()
        return
    try:
        client.response_timeout=12
        with client.response(path,query=dict(stdout=1,stderr=1,timestamps=1,follow=1,tail=100),accept="*/*",**kw) as response:
            if response.status!=200:
                yield "로그 조회 권한과 드라이버를 확인하세요.".encode()
                return
            buf=bytearray()
            total=0
            deadline=time.monotonic()+55
            while time.monotonic()<deadline and total<4*1024**2:
                data=response.read1(32768)
                if not data:break
                total+=len(data)
                buf.extend(data)
                while buf:
                    if buf[0] not in (0,1,2):
                        yield bytes(buf)
                        buf.clear()
                        break
                    if len(buf)<8:break
                    n=struct.unpack_from(">I",buf,4)[0]
                    if n>1048576:return
                    if len(buf)<n+8:break
                    yield bytes(buf[8:n+8])
                    del buf[:8+n]
    except TimeoutError:
        return
    except Exception:
        yield "로그 스트림이 중단됐습니다.".encode()
    finally:
        slots.release()

