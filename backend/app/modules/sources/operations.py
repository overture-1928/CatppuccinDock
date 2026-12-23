"""Operational services use bounded read-only requests, with secrets kept server-side."""

from collections import defaultdict
from datetime import datetime, timezone
from urllib.parse import quote
import hashlib
import json
import math
import re
import time

from app.integrations.transport import ServiceError
from .linked import card, plain, safe_url
from .additional import basic

KINDS = {
    "healthchecks",
    "rabbitmq",
    "kafka",
    "meilisearch",
    "opencost",
    "clickhouse",
    "velero",
    "rollouts",
    "airflow",
    "garage",
}


def stamp(s):
    if not s:
        return None
    try:
        return (
            datetime.fromisoformat(s.replace("Z", "+00:00"))
            .astimezone(timezone.utc)
            .timestamp()
        )
    except (TypeError, ValueError, OverflowError):
        return None


def ref(s):
    return hashlib.sha256(str(s).encode()).hexdigest()[:24]


def checks(c):
    return c.get("/api/v3/checks/", headers={"X-Api-Key": c.secret})["checks"]


def check_id(v):
    return ref(v.get("unique_key") or v.get("uuid") or v.get("slug"))


def heartbeat(c):
    now = time.time()
    rows = []
    for v in checks(c):
        nxt = stamp(v.get("next_ping"))
        rows.append(
            dict(
                id=check_id(v),
                title=plain(v.get("name") or v.get("slug")),
                last=stamp(v.get("last_ping")),
                next=nxt,
                state=plain(v["status"]),
                late=bool(nxt and nxt < now and v["status"] != "paused"),
                logs=bool(v.get("uuid")),
            )
        )
    rows.sort(key=lambda r: (not r["late"], r["next"] or math.inf))
    return card(c, dict(late=sum(v["late"] for v in rows), checks=len(rows)), rows)


def queues(c, scope):
    data = c.get(
        "/api/queues/detailed",
        auth=basic(scope, c.secret),
        query=dict(page=1, page_size=100, sort="messages_ready", sort_reverse="true"),
    )
    rows = []
    for q in data.get("items", []) if isinstance(data, dict) else data:
        stats = q.get("message_stats", {})
        rates = [
            stats.get(k + "_details", {}).get("rate")
            for k in ("publish", "deliver_get", "ack", "deliver_no_ack", "get_no_ack")
        ]
        incoming, delivery, ack, no_ack, no_get = rates
        drain = delivery if ack is None else ack + (no_ack or 0) + (no_get or 0)
        rows.append(
            dict(
                title=plain(q["vhost"] + " · " + q["name"]),
                ready=int(q.get("messages_ready") or 0),
                inflight=int(q.get("messages_unacknowledged") or 0),
                incoming=incoming,
                delivery=delivery,
                drain=drain,
                estimate=ack is None,
            )
        )
    rows.sort(key=lambda r: -r["ready"])
    top = rows[0] if rows else {}
    return card(
        c,
        dict(
            queue=top.get("title", "—"),
            backlog=top.get("ready", 0),
            rate=top.get("drain") if top.get("drain") is not None else "—",
        ),
        rows,
    )


def lag(c, auth):
    raw = c.exchange("/metrics", auth=auth, mode="bytes", accept="text/plain").decode()
    groups = defaultdict(list)
    for line in raw.splitlines():
        if not line.startswith("kafka_consumergroup_lag{"):
            continue
        labels, sep, val = line.rpartition("}")
        if not sep or not val.strip():
            continue
        tags = {
            k: json.loads(v)
            for k, v in re.findall(r'(\w+)=("(?:[^"\\]|\\.)*")', labels)
        }
        n = float(val.split()[0])
        if not math.isfinite(n) or n < 0:
            continue
        name = tags["consumergroup"][:120]
        groups[name].append(
            dict(topic=tags["topic"][:120], part=tags["partition"][:24], lag=int(n))
        )
    rows = [
        dict(
            title=g,
            total=sum(p["lag"] for p in parts),
            count=len(parts),
            active=sum(p["lag"] > 0 for p in parts),
            parts=sorted(parts, key=lambda p: -p["lag"])[:40],
        )
        for g, parts in groups.items()
    ]
    rows.sort(key=lambda r: -r["total"])
    return card(
        c,
        dict(
            group=rows[0]["title"] if rows else "—",
            lag=rows[0]["total"] if rows else 0,
            groups=len(rows),
        ),
        rows,
    )


def tables(c, scope):
    def select(sql):
        return c.get(
            "/",
            auth=basic(scope, c.secret),
            query=dict(
                query=sql + " FORMAT JSON",
                readonly=1,
                max_execution_time=4,
                max_result_rows=200,
            ),
        )["data"]

    items = select(
        "SELECT database, table, sum(bytes_on_disk) AS disk, sum(data_uncompressed_bytes) AS raw, sum(data_compressed_bytes) AS packed FROM system.parts WHERE active AND database != 'system' GROUP BY database, table ORDER BY disk DESC LIMIT 80"
    )
    try:
        counts = {
            q["tbl"]: int(q["n"])
            for q in select(
                "SELECT arrayJoin(tables) AS tbl, count() AS n FROM system.query_log WHERE type='QueryFinish' AND event_date >= yesterday() AND event_time >= now() - INTERVAL 24 HOUR GROUP BY tbl ORDER BY n DESC LIMIT 200"
            )
        }
    except ServiceError:
        counts = None
    rows = []
    for v in items:
        name = v["database"] + "." + v["table"]
        rows.append(
            dict(
                id=ref(name),
                title=plain(name),
                size=int(v["disk"]),
                raw=int(v["raw"]),
                packed=int(v["packed"]),
                queries=counts.get(name) if counts is not None else None,
            )
        )
    return card(
        c,
        dict(
            table="기준 수집 중", growth="—", size=sum(r["size"] for r in rows) / 2**30
        ),
        rows,
    )


def index_jobs(c, auth):
    def tasks(states, limit):
        return c.get(
            "/tasks",
            auth=auth,
            query=dict(
                limit=limit,
                statuses=states,
                types="documentAdditionOrUpdate,documentDeletion,indexCreation,indexUpdate,indexDeletion",
            ),
        )

    pending = tasks("enqueued,processing", 1)
    failed = tasks("failed", 10)
    done = tasks("succeeded", 60)
    rows = []
    for t in failed["results"] + done["results"]:
        rows.append(
            dict(
                id=str(t["uid"]),
                title=plain(t.get("indexUid") or "—"),
                state=t["status"],
                kind=plain(t["type"]),
                queued=stamp(t["enqueuedAt"]),
                ended=stamp(t.get("finishedAt")),
                error=plain((t.get("error") or {}).get("code")),
            )
        )
    return card(
        c,
        dict(
            waiting=int(pending["total"]),
            failed=int(failed["total"]),
            recent=rows[0]["title"] if failed["results"] else "—",
        ),
        rows,
    )


def costs(c, auth):
    result = c.get(
        "/allocation",
        auth=auth,
        query=dict(
            window="24h",
            aggregate="cluster,namespace,label:project",
            includeIdle="true",
            shareIdle="false",
            accumulate="true",
        ),
    )
    values = defaultdict(float)
    for part in result["data"]:
        for key, v in part.items():
            p = v.get("properties") or {}
            bits = key.split("/")
            cluster = p.get("cluster") or bits[0]
            idle = "__idle__" in key
            ns = p.get("namespace") or (bits[1] if len(bits) > 1 else "미배분")
            group = (p.get("labels") or {}).get("project") or (
                bits[2] if len(bits) > 2 else "미지정"
            )
            values[cluster, ns, group, idle] += float(v["totalCost"])
    rows = []
    totals = defaultdict(float)
    for (cluster, ns, group, idle), n in values.items():
        totals[cluster] += n
        rows.append(
            dict(
                title=plain(cluster),
                namespace=plain(ns),
                project=plain(group),
                idle=idle,
                cost=n,
            )
        )
    rows.sort(key=lambda r: -r["cost"])
    return card(
        c,
        dict(
            cluster=max(totals, key=totals.get) if totals else "—",
            total=sum(totals.values()),
            idle=sum(r["cost"] for r in rows if r["idle"]),
        ),
        rows,
    )


def allowed(resource, only, exclude):
    return not set(resource).intersection(exclude or []) and (
        not only or "*" in only or set(resource).intersection(only)
    )


def backups(c, auth, scope):
    def read(path):
        data = c.get(path, auth=auth, query={"limit": 400})
        if (data.get("metadata") or {}).get("continue"):
            raise ServiceError("대상 400개를 초과해 누락 여부를 확정할 수 없습니다.")
        return data["items"]

    items = read(f"/apis/velero.io/v1/namespaces/{scope}/backups")
    complete = [
        b
        for b in items
        if (b.get("status") or {}).get("phase") == "Completed"
        and (stamp(b["status"].get("expiration")) or math.inf) > time.time()
    ]
    complete.sort(
        key=lambda v: v["status"].get("completionTimestamp", ""), reverse=True
    )
    rows = []
    for kind in ("deployments", "statefulsets", "daemonsets"):
        for obj in read("/apis/apps/v1/" + kind):
            m = obj["metadata"]
            ns = m["namespace"]
            volumes = [
                v["name"]
                for v in obj["spec"]["template"]["spec"].get("volumes", [])
                if v.get("persistentVolumeClaim")
            ]
            volumes.extend(
                v["metadata"]["name"]
                for v in obj["spec"].get("volumeClaimTemplates", [])
            )
            candidate = None
            unknown = False
            if m.get("labels", {}).get("velero.io/exclude-from-backup") != "true":
                for b in complete:
                    s = b["spec"]
                    if not allowed(
                        [ns], s.get("includedNamespaces"), s.get("excludedNamespaces")
                    ):
                        continue
                    if not allowed(
                        [kind, kind + ".apps"],
                        s.get("includedNamespaceScopedResources")
                        or s.get("includedResources"),
                        s.get("excludedNamespaceScopedResources")
                        or s.get("excludedResources"),
                    ):
                        continue
                    if (stamp(m.get("creationTimestamp")) or 0) > (
                        stamp(b["status"].get("startTimestamp")) or math.inf
                    ):
                        continue
                    selector = s.get("labelSelector") or {}
                    if any(
                        m.get("labels", {}).get(k) != v
                        for k, v in selector.get("matchLabels", {}).items()
                    ):
                        continue
                    if selector.get("matchExpressions") or s.get("orLabelSelectors"):
                        unknown = True
                        continue
                    candidate = b
                    break
            state = "범위 안" if candidate else "조건 확인" if unknown else "대상 누락"
            volume = "해당 없음" if not volumes else "확인 필요"
            if candidate and volumes:
                spec = candidate["spec"]
                if not allowed(
                    ["persistentvolumeclaims"],
                    spec.get("includedNamespaceScopedResources")
                    or spec.get("includedResources"),
                    spec.get("excludedNamespaceScopedResources")
                    or spec.get("excludedResources"),
                ):
                    volume = "PVC 제외"
                elif spec.get("defaultVolumesToFsBackup") or spec.get(
                    "defaultVolumesToRestic"
                ):
                    volume = "파일 백업 설정"
                elif spec.get("snapshotVolumes") is False:
                    volume = "스냅샷 꺼짐"
                else:
                    volume = "스냅샷 대상"
            rows.append(
                dict(
                    title=m["name"],
                    namespace=ns,
                    kind=kind,
                    volume=volume,
                    claims=volumes[:8],
                    status=state,
                    backup=candidate["metadata"]["name"] if candidate else "",
                    ended=stamp(candidate["status"].get("completionTimestamp"))
                    if candidate
                    else None,
                    snapshots=candidate["status"].get("volumeSnapshotsCompleted")
                    if candidate
                    else None,
                )
            )
    rows.sort(key=lambda r: (r["status"] == "범위 안", r["namespace"]))
    return card(
        c,
        dict(
            miss=sum(r["status"] == "대상 누락" for r in rows),
            unknown=sum(r["status"] == "조건 확인" for r in rows),
            total=len(rows),
        ),
        rows,
    )


def rollouts(c, auth, scope):
    path = f"/apis/argoproj.io/v1alpha1/namespaces/{scope}/"
    items = c.get(path + "rollouts", auth=auth)["items"]
    try:
        runs = c.get(path + "analysisruns", auth=auth, query={"limit": 100})["items"]
    except ServiceError:
        runs = []
    rows = []
    for item in items:
        m = item["metadata"]
        s = item.get("status") or {}
        desired = int(item.get("spec", {}).get("replicas", 1))
        reason = ", ".join(str(v["reason"]) for v in s.get("pauseConditions", []))
        a = m.get("annotations") or {}
        commit = (
            a.get("org.opencontainers.image.revision")
            or a.get("git-commit")
            or m.get("labels", {}).get("commit")
            or ""
        )
        source = safe_url(a.get("org.opencontainers.image.source"))
        commit_url = safe_url(a.get("commit-url")) or (
            source.removesuffix(".git") + "/commit/" + commit
            if source and re.fullmatch("[a-fA-F0-9]{7,64}", commit)
            else ""
        )
        current = s.get("currentPodHash")
        analysis = []
        for run in runs:
            meta = run["metadata"]
            if not m.get("uid") or not any(
                v.get("uid") == m["uid"] for v in meta.get("ownerReferences", [])
            ):
                continue
            if (
                current
                and (meta.get("labels") or {}).get("rollouts-pod-template-hash")
                != current
            ):
                continue
            for metric in (run.get("status") or {}).get("metricResults", []):
                samples = metric.get("measurements", [])
                analysis.append(
                    dict(
                        title=plain(metric["name"]),
                        phase=plain(metric.get("phase")),
                        last=plain(samples[-1].get("value"), 60) if samples else "",
                    )
                )
        rows.append(
            dict(
                title=m["name"],
                phase=plain(s.get("phase")),
                step=s.get("currentStepIndex"),
                ready=int(s.get("readyReplicas", 0)),
                desired=desired,
                progress=round(int(s.get("updatedReplicas", 0)) * 100 / desired)
                if desired
                else "—",
                weight=(
                    ((s.get("canary") or {}).get("weights") or {}).get("canary") or {}
                ).get("weight"),
                reason=plain(reason or s.get("message")),
                commit=plain(commit),
                url=commit_url,
                analysis=analysis[:10],
            )
        )
    rows.sort(key=lambda r: r["phase"] == "Healthy")
    top = rows[0] if rows else {}
    return card(
        c,
        dict(
            name=top.get("title", "—"),
            progress=top.get("progress", "—"),
            pause=top.get("reason") or top.get("phase") or "—",
        ),
        rows,
    )


def airflow(c, auth, scope):
    path = f"/api/v2/dags/{scope}/dagRuns"
    runs = c.get(path, auth=auth, query=dict(limit=50, order_by="-start_date"))[
        "dag_runs"
    ]
    bad = [r for r in runs if r["state"] == "failed"]
    good = next((r["end_date"] for r in runs if r["state"] == "success"), None)
    rows = []
    if bad:
        run = bad[0]["dag_run_id"]
        if run in (".", "..") or not re.fullmatch(r"[a-zA-Z0-9.:+_~-]{1,250}", run):
            raise ValueError
        data = c.get(
            path + "/" + quote(run, safe="") + "/taskInstances",
            auth=auth,
            query=dict(limit=100),
        )
        tasks = c.get(f"/api/v2/dags/{scope}/tasks", auth=auth, query=dict(limit=100))[
            "tasks"
        ]
        downstream = {v["task_id"]: v.get("downstream_task_ids", []) for v in tasks}
        states = {t["task_id"]: t for t in data["task_instances"]}
        for name, t in states.items():
            if t["state"] not in ("failed", "upstream_failed", "up_for_retry"):
                continue
            seen = set()
            stack = list(downstream.get(name, []))
            while stack:
                nxt = stack.pop()
                if nxt in seen:
                    continue
                seen.add(nxt)
                stack.extend(downstream.get(nxt, []))
            rows.append(
                dict(
                    title=name,
                    state=t["state"],
                    run=run,
                    at=stamp(t.get("end_date")),
                    delayed=[
                        n
                        for n in sorted(seen)
                        if (states.get(n) or {}).get("state")
                        in ("upstream_failed", None, "queued", "scheduled")
                    ][:30],
                )
            )
    return card(
        c,
        dict(
            dag=scope if bad else "—",
            failed=len(bad),
            success=good[:16] if good else "—",
        ),
        rows,
    )


def garage(c, auth):
    health = c.get("/v2/GetClusterHealth", auth=auth)
    stats = dict(
        nodes=health["knownNodes"],
        online=health["connectedNodes"],
        healthy=int(health["status"] == "healthy"),
        available="—",
        capacity="—",
        replicas=health.get("partitionsAllOk", "—"),
    )
    rows = [
        dict(
            kind="replicas",
            state=health["status"],
            total=health.get("partitions"),
            all=health.get("partitionsAllOk"),
            quorum=health.get("partitionsQuorum"),
        )
    ]
    try:
        nodes = c.get("/v2/GetClusterStatus", auth=auth).get("nodes", [])
        disks = [v["dataPartition"] for v in nodes if v.get("dataPartition")]
        if disks:
            stats.update(
                available=sum(v["available"] for v in disks) / 2**30,
                capacity=sum(v["total"] for v in disks) / 2**30,
            )
        rows.extend(
            dict(
                kind="node",
                title=plain(v.get("hostname") or v["id"][:10]),
                up=v["isUp"],
                available=(v.get("dataPartition") or {}).get("available"),
            )
            for v in nodes[:20]
        )
    except ServiceError:
        rows.append(dict(kind="notice", title="노드 상세 권한을 확인하세요."))
    try:
        buckets = c.get("/v2/ListBuckets", auth=auth)
        if isinstance(buckets, list):
            for v in buckets[:10]:
                k = v["id"]
                b = c.get("/v2/GetBucketInfo", auth=auth, query={"id": k})
                rows.append(
                    dict(
                        kind="bucket",
                        title=plain((b.get("globalAliases") or [k[:14]])[0]),
                        id=ref(k),
                        objects=int(b["objects"]),
                        size=int(b["bytes"]),
                        pending=b.get("unfinishedUploads", 0),
                    )
                )
            if len(buckets) > 10:
                rows.append(dict(kind="notice", title="첫 10개 버킷만 조회했습니다."))
    except ServiceError:
        rows.append(
            dict(kind="notice", title="버킷 상세 조회 권한과 응답 시간을 확인하세요.")
        )
    return card(c, stats, rows)


def summary(c, conf):
    k = conf["platform"]
    scope = conf.get("scope", "")
    auth = "Bearer " + c.secret if c.secret else None
    return {
        "healthchecks": lambda: heartbeat(c),
        "rabbitmq": lambda: queues(c, scope),
        "kafka": lambda: lag(c, auth),
        "meilisearch": lambda: index_jobs(c, auth),
        "clickhouse": lambda: tables(c, scope),
        "opencost": lambda: costs(c, auth),
        "velero": lambda: backups(c, auth, scope),
        "rollouts": lambda: rollouts(c, auth, scope),
        "airflow": lambda: airflow(c, auth, scope),
        "garage": lambda: garage(c, auth),
    }[k]()


def logs(c, key):
    check = next(v for v in checks(c) if check_id(v) == key)
    uuid = check["uuid"]
    if not re.fullmatch("[a-fA-F0-9-]{36}", uuid):
        raise ValueError
    items = c.get(f"/api/v3/checks/{uuid}/pings/", headers={"X-Api-Key": c.secret})[
        "pings"
    ]
    return dict(
        times=[stamp(v["date"]) for v in items if v.get("type") == "success"][:40]
    )
