"""Adapters shared by service widgets and the owner's interactive views."""

import ipaddress
import time
from datetime import date, timedelta
from urllib.parse import quote, unquote, urlencode, urlsplit

from app.integrations.transport import ServiceError
from app.services.monitoring import safe_addresses, secure_tls_context

from .additional import basic


def internal(client, port):
    if not client.private or client.url.port != port:
        raise ServiceError("데이터베이스의 내부 주소와 포트를 확인하세요.")
    addresses = safe_addresses(client.url.hostname, port, True)
    if not all(ipaddress.ip_address(a).is_private for a in addresses):
        raise ServiceError("내부망 연결만 지원합니다.")
    return addresses


def postgres(c, scope):
    import psycopg

    user, dbname = scope.split("/")
    address = internal(c, 5432)[0]
    tls = c.url.scheme == "https"
    try:
        with psycopg.connect(
            user=user,
            dbname=dbname,
            host=c.url.hostname,
            hostaddr=address,
            port=5432,
            password=c.secret,
            connect_timeout=4,
            sslmode="verify-full" if tls else "disable",
            **({"sslrootcert": "system"} if tls else {}),
            gssencmode="disable",
            options="-c default_transaction_read_only=on -c statement_timeout=3000 -c search_path=pg_catalog",
        ) as db:
            rows = db.execute("""SELECT numbackends, pg_database_size(datname)/1073741824.0,
                    xact_commit,xact_rollback,tup_returned,
                    (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND pid<>pg_backend_pid()),
                    (SELECT coalesce(max(extract(epoch FROM clock_timestamp()-query_start)),0)
                        FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND pid<>pg_backend_pid())
                    FROM pg_stat_database WHERE datname=current_database()""").fetchone()
            if not rows:
                raise ServiceError("조회할 수 있는 데이터베이스가 없습니다.")
            return dict(
                zip(
                    "sessions size commits rollbacks reads active slow".split(),
                    map(float, rows),
                )
            )
    except psycopg.Error:
        raise ServiceError(
            "데이터베이스 주소, TLS 및 통계 조회 권한을 확인하세요."
        ) from None


def redis(c, scope):
    addresses = internal(c, 6379)
    with c.connect(addresses, 6379) as conn:
        with (
            (
                secure_tls_context().wrap_socket(conn, server_hostname=c.url.hostname)
                if c.url.scheme == "https"
                else conn
            ) as sock,
            sock.makefile("rb") as stream,
        ):

            def send(*args):
                data = [str(v).encode() for v in args]
                sock.sendall(
                    b"*%d\r\n" % len(data)
                    + b"".join(b"$%d\r\n" % len(v) + v + b"\r\n" for v in data)
                )
                return stream.readline(256).strip()

            if send("AUTH", scope, c.secret) != b"+OK":
                raise ServiceError("Redis 사용자와 인증 정보를 확인하세요.")
            head = send("INFO")
            if not head.startswith(b"$") or not 0 < int(head[1:]) <= 262144:
                raise ServiceError("INFO 조회 권한을 확인하세요.")
            values = dict(
                line.split(":", 1)
                for line in stream.read(int(head[1:])).decode().splitlines()
                if ":" in line
            )
            hits = int(values["keyspace_hits"])
            total = hits + int(values["keyspace_misses"])
            return dict(
                memory=int(values["used_memory"]) / 2**20,
                clients=int(values["connected_clients"]),
                ratio=hits * 100 / total if total else None,
                evicted=int(values["evicted_keys"]),
            )


def subsonic(c, user, action, **params):
    # OpenSubsonic accepts form POST. Never put credentials in the request URL.
    if c.url.scheme != "https":
        raise ServiceError("Navidrome의 HTTPS 주소를 설정하세요.")
    auth = {"u": user, "p": c.secret} if user else {"apiKey": c.secret}
    form = dict(v="1.16.1", c="CatppuccinDock", f="json", **params, **auth)
    request = dict(
        method="POST", body=urlencode(form).encode("ascii"),
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    path = "/rest/" + action + ".view"
    if action == "stream":
        return c.exchange(
            path, **request, mode="bytes", cap=32 * 1024**2, accept="audio/*"
        )
    data = c.exchange(path, **request)["subsonic-response"]
    if data.get("status") != "ok":
        raise ServiceError("Navidrome 계정과 Subsonic API 권한을 확인하세요.")
    return data


def s3(c, scope, bucket="", key="", query=None, download=False, upload=None):
    from urllib.parse import urlencode

    from botocore.auth import S3SigV4Auth
    from botocore.awsrequest import AWSRequest
    from botocore.credentials import Credentials

    access, region, *fixed = scope.split("/")
    if fixed and bucket != fixed[0]:
        raise ServiceError("연결에 등록한 버킷만 조회할 수 있습니다.")
    path = "/" + quote(bucket, safe="") + ("/" + quote(key, safe="/") if bucket else "")
    url = c.url.geturl().rstrip("/") + path
    search = urlencode(query or {}, quote_via=quote)
    req = AWSRequest(method="PUT" if upload is not None else "GET", url=url + ("?" + search if search else ""),data=upload)
    if upload is not None:
        req.headers["If-None-Match"]="*"
    S3SigV4Auth(Credentials(access, c.secret), "s3", region).add_auth(req)
    if upload is not None:
        return c.exchange(path,headers=dict(req.headers),method="PUT",body=upload,mode="bytes",cap=8192)
    return c.exchange(
        path,
        query=query,
        headers=dict(req.headers),
        mode="bytes" if download else "xml",
        accept="*/*",
        cap=(8 if download else 2) * 1024**2,
    )


def list_files(c, kind, scope, bucket="", prefix="", cursor=""):
    if kind == "webdav":
        path = "/" + quote(prefix, safe="/")
        xml = c.exchange(
            path,
            auth=basic(scope, c.secret),
            method="PROPFIND",
            mode="xml",
            accept="application/xml",
            headers={"Depth": "1", "Content-Type": "application/xml"},
            body=b'<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>',
        )
        root = unquote(c.url.path.rstrip("/") + path).rstrip("/") + "/"
        rows = []
        for el in xml:
            full = unquote(urlsplit(el.findtext("{DAV:}href") or "").path)
            if not full.startswith(root):
                continue
            name = full[len(root) :].strip("/")
            if not name or "/" in name or name in (".", ".."):
                continue
            folder = el.find(".//{DAV:}collection") is not None
            rows.append(
                dict(
                    name=name,
                    folder=folder,
                    key=prefix + name + ("/" if folder else ""),
                    size=int(el.findtext(".//{DAV:}getcontentlength") or 0),
                )
            )
        return dict(rows=rows[:1000], truncated=len(rows) > 1000)
    selected = scope.split("/")[2:]
    if not bucket:
        names = selected or [
            r.text for r in s3(c, scope).findall(".//{*}Bucket/{*}Name")
        ]
        return dict(rows=[dict(name=v, bucket=v, folder=True) for v in names[:1000]])
    query = {"list-type": 2, "prefix": prefix, "delimiter": "/", "max-keys": 500}
    if cursor:
        query["continuation-token"] = cursor
    root = s3(c, scope, bucket, query=query)
    rows = []
    for tag, key, folder in [
        ("CommonPrefixes", "Prefix", True),
        ("Contents", "Key", False),
    ]:
        for el in root.findall("{*}" + tag):
            name = el.findtext("{*}" + key)
            if name and name != prefix:
                rows.append(
                    dict(
                        name=name[len(prefix) :].rstrip("/"),
                        key=name,
                        folder=folder,
                        size=int(el.findtext("{*}Size") or 0),
                    )
                )
    return dict(rows=rows, cursor=root.findtext("{*}NextContinuationToken"))


def models(c, kind):
    auth = "Bearer " + c.secret if c.secret else None
    if kind == "ollama":
        return [
            (r["name"], r.get("size", 0))
            for r in c.get("/api/tags", auth=auth)["models"]
        ]
    return [(r["id"], 0) for r in c.get("/api/models", auth=auth)["data"]]


def collect_network(c, conf, options):
    from .adapters import optional, summary

    kind, scope = conf["platform"], conf.get("scope", "")
    auth = "Bearer " + c.secret if c.secret else None

    def get(path, **query):
        return c.get(path, auth=auth, query=query)

    extra = []
    if kind == "postgresql":
        return summary(postgres(c, scope))
    if kind == "redis":
        return summary(redis(c, scope))
    if kind == "jellyseerr":
        token = {"X-Api-Key": c.secret}
        q = c.get(
            "/api/v1/request",
            headers=token,
            query={"take": 20, "skip": 0, "sort": "added"},
        )
        counts = (
            optional(lambda: c.get("/api/v1/request/count", headers=token), extra) or {}
        )
        rows = q["results"]
        for row in rows:
            m = row.get("media", {})
            extra.append(
                f"{m.get('mediaType', '')} #{m.get('tmdbId', '')} · "
                + {1: "대기", 2: "승인", 3: "거절"}.get(row["status"], "기타")
            )
        return summary(
            dict(
                requests=q["pageInfo"]["results"],
                pending=counts.get("pending"),
                approved=counts.get("approved", sum(v["status"] == 2 for v in rows)),
                declined=counts.get("declined", sum(v["status"] == 3 for v in rows)),
            ),
            extra,
        )
    if kind == "plex":

        def container(path):
            return c.get(path, headers={"X-Plex-Token": c.secret})["MediaContainer"]

        libs = container("/library/sections").get("Directory", [])
        streams = container("/status/sessions").get("Metadata", [])
        states = [s.get("Player", {}).get("state", "") for s in streams]
        return summary(
            dict(
                libraries=len(libs),
                playing=states.count("playing"),
                paused=states.count("paused"),
            ),
            [f"{s['title']} · {t}" for s, t in zip(streams, states)]
            + [s["title"] for s in libs],
        )
    if kind == "navidrome":
        artists = subsonic(c, scope, "getArtists")["artists"].get("index", [])
        albums = subsonic(c, scope, "getAlbumList2", type="newest", size=20)[
            "albumList2"
        ].get("album", [])
        live = subsonic(c, scope, "getNowPlaying")["nowPlaying"].get("entry", [])
        return summary(
            dict(
                artists=sum(len(r.get("artist", [])) for r in artists),
                albums=len(albums),
                playing=len(live),
            ),
            [v.get("title") or v.get("name") for v in live + albums],
        )
    if kind == "webdav":
        listing = list_files(c, kind, scope)
        rows = listing["rows"]
        return summary(
            dict(
                folders=sum(r["folder"] for r in rows),
                files=sum(not r["folder"] for r in rows),
                size=sum(r["size"] for r in rows) / 2**20,
            ),
            [r["name"] for r in rows]
            + (["최대 1000개"] if listing["truncated"] else []),
        )
    if kind == "minio":
        buckets = list_files(c, kind, scope)["rows"]
        count = size = partial = 0
        for i, b in enumerate(buckets[:8]):
            root = s3(c, scope, b["bucket"], query={"list-type": 2, "max-keys": 1000})
            n = len(root.findall("{*}Contents"))
            used = sum(int(v.text) for v in root.findall("{*}Contents/{*}Size"))
            more = root.findtext("{*}IsTruncated") == "true"
            count += n
            size += used
            partial += more
            extra.append(
                f"{b['bucket']} · {n}{'+' if more else ''}개 · {used / 2**20:.1f} MiB"
            )
            if time.monotonic() >= c.deadline - 1:
                break
        return summary(
            dict(
                buckets=len(buckets),
                objects=count,
                size=size / 2**30,
                partial=partial + len(buckets) - len(extra),
            ),
            extra,
        )
    if kind == "gitea":
        path = "/api/v1/repos/" + scope
        repo = get(path)
        pulls = optional(lambda: get(path + "/pulls", state="open", limit=50), extra)
        actions = optional(lambda: get(path + "/actions/runs", limit=50), extra)
        runs = (
            actions.get("workflow_runs", actions.get("runs", []))
            if isinstance(actions, dict)
            else actions
        ) or []
        return summary(
            dict(
                issues=repo["open_issues_count"],
                pulls=repo.get(
                    "open_pr_counter", len(pulls) if pulls is not None else None
                ),
                runs=len(runs) if actions is not None else None,
                failed=sum(r.get("conclusion") in ("failure", "failed") for r in runs)
                if actions is not None
                else None,
            ),
            extra
            + [r["title"] for r in (pulls or [])[:10]]
            + [
                str(r.get("name", "")) + " · " + str(r.get("status")) for r in runs[:10]
            ],
        )
    if kind == "frigate":
        cameras = get("/api/stats")["cameras"]
        events = get("/api/events", limit=20)
        return summary(
            dict(
                cameras=len(cameras),
                events=len(events),
                fps=sum(v["process_fps"] for v in cameras.values()),
            ),
            [f"{r['camera']} · {r['label']}" for r in events],
            events=[
                {
                    k: r.get(k)
                    for k in ("id", "label", "camera", "start_time", "has_snapshot")
                }
                for r in events
            ],
        )
    if kind == "speedtest":
        data = get("/api/v1/results", per_page=30)["data"]
        rows = [r for r in data if r.get("download") is not None]
        if not rows:
            raise ServiceError("완료된 속도 측정 결과가 없습니다.")

        def convert(r):
            # The API may expose raw bps or preformatted Mbps.
            def speed(key):
                value = r.get(key + "_bits", r.get(key))
                return float(str(value).split()[0]) / (
                    1e6
                    if key + "_bits" in r or float(str(value).split()[0]) >= 100000
                    else 1
                )

            return dict(
                down=speed("download"),
                up=speed("upload"),
                ping=float(str(r["ping"]).split()[0]),
                at=str(r.get("created_at", "")),
            )

        points = sorted([convert(v) for v in rows[:30]], key=lambda r: r["at"])
        return summary(
            dict(
                samples=len(points),
                **{k: points[-1][k] for k in ("down", "up", "ping")},
            ),
            [
                f"{r['at'][:16]} · ↓{r['down']:.1f} ↑{r['up']:.1f}"
                for r in reversed(points)
            ],
            points=points,
        )
    if kind == "mealie":
        recipes = get("/api/recipes", perPage=10)
        plans = get(
            "/api/households/mealplans",
            startDate=date.today().isoformat(),
            endDate=(date.today() + timedelta(days=6)).isoformat(),
            perPage=50,
        )
        lists = get("/api/households/shopping/lists", perPage=40)
        return summary(
            dict(recipes=recipes["total"], plans=plans["total"], lists=lists["total"]),
            [
                r["date"]
                + " · "
                + ((r.get("recipe") or {}).get("name") or r.get("title") or "메뉴")
                for r in plans["items"]
            ]
            + [r["name"] for r in recipes["items"]],
        )
    if kind in ("ollama", "openwebui"):
        rows = models(c, kind)
        return summary(
            {
                "models": len(rows),
                **(
                    {"size": sum(r[1] for r in rows) / 2**30}
                    if kind == "ollama"
                    else {}
                ),
            },
            [r[0] for r in rows],
        )
    if kind == "traefik":
        routers = get("/api/http/routers")
        services = get("/api/http/services")
        return summary(
            dict(
                routers=len(routers),
                services=len(services),
                errors=sum(r.get("status") != "enabled" for r in routers + services),
                tls=sum("tls" in r for r in routers),
            ),
            [f"{r['name']} → {r['service']} · {r['status']}" for r in routers],
        )
    raise ServiceError("등록되지 않은 서비스입니다.")
