"""Allowlisted edits to existing resources. Approval binds the target, full state and exact diff."""

import difflib
import hashlib
import json
import re
import time
import yaml
from fastapi import HTTPException
from app.core.security import cipher
from app.db.models import DockRecord
from .gitplan import load_safe


def check(ok):
    if not ok:
        raise HTTPException(
            422,
            "대상과 YAML을 확인하세요. 기존 이미지, 복제 수 또는 서비스 포트만 변경할 수 있습니다.",
        )


def image(value):
    check(
        isinstance(value, str)
        and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,250}", value)
        and ".." not in value
    )
    return value


def digest(value):
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, default=str).encode()
    ).hexdigest()


def compose_edit(raw, doc, changes):
    # Change only the scalar image nodes. Keep comments, quoting of unrelated
    # values, extension fields, environment interpolation and service order.
    def nodes(obj):
        check(isinstance(obj, yaml.MappingNode))
        return {key.value: value for key, value in obj.value}

    services = nodes(nodes(yaml.compose(raw, Loader=yaml.SafeLoader))["services"])
    edits = []
    for name, value in changes.items():
        node = nodes(services[name])["image"]
        check(isinstance(node, yaml.ScalarNode) and node.style not in ("|", ">"))
        edits.append((node.start_mark.index, node.end_mark.index, json.dumps(value)))
    for start, end, replacement in sorted(edits, reverse=True):
        raw = raw[:start] + replacement + raw[end:]
    check(load_safe(raw) == doc)
    return raw


def release(db, uid, c, k, conf, key, rev, p):
    name = p.item
    check(re.fullmatch("[a-z0-9][a-z0-9.-]{0,126}", name) and ".." not in name)
    scope = conf.get("scope") or "default"
    auth = {"auth": "Bearer " + c.secret}

    def send(path, body, query=None, method="PUT"):
        return c.exchange(
            path,
            method=method,
            headers={"Content-Type": "application/json", **auth.get("headers", {})},
            auth=auth.get("auth"),
            body=json.dumps(body).encode(),
            query=query,
            mode="empty",
        )

    saved = db.get(DockRecord, (uid, "release:" + key))
    identity = [k, rev, name, p.question]
    previous = None
    if saved and saved.data.get("identity") == identity and saved.secret:
        previous = json.loads(cipher().decrypt(saved.secret.encode()))
    if k == "portainer":
        check(name.isdigit())
        auth = {"headers": {"X-API-Key": c.secret}}
        stack = c.get("/api/stacks/" + name, **auth)
        check(
            stack["Type"] == 2
            and str(stack["EndpointId"]) == scope
            and not stack.get("GitConfig")
            and not stack.get("AdditionalFiles")
        )
        raw = c.get("/api/stacks/" + name + "/file", **auth)["StackFileContent"]
        check(len(raw) < 120000)
        doc = load_safe(raw)
        services = doc["services"]
        before = {
            "services": {
                a: {"image": b["image"]}
                for a, b in services.items()
                if b.get("image") and not b.get("build")
            }
        }
        check(before["services"])
        version = [raw, stack.get("Env"), stack.get("UpdateDate")]
    elif k == "kubernetes":
        kind = p.question
        check(kind in ("Deployment", "Service"))
        path = (
            f"/apis/apps/v1/namespaces/{scope}/deployments/"
            if kind == "Deployment"
            else f"/api/v1/namespaces/{scope}/services/"
        ) + name
        doc = c.get(path, **auth)
        check(
            doc["metadata"]["name"] == name
            and doc["metadata"]["namespace"] == scope
            and doc["kind"] == kind
        )
        version = doc["metadata"]["resourceVersion"]
        spec = doc["spec"]
        if kind == "Deployment":
            containers = spec["template"]["spec"]["containers"]
            before = {
                "replicas": spec.get("replicas", 1),
                "images": {a["name"]: a["image"] for a in containers},
            }
        else:
            before = {"ports": [a["port"] for a in spec["ports"]]}
    else:
        path = "/api/v1/applications/" + name
        doc = c.get(path, **auth)
        check(doc["metadata"]["name"] == name and not doc["spec"].get("sources"))
        version = doc["metadata"]["resourceVersion"]
        sync = doc["status"]["sync"]
        check(re.fullmatch("[a-fA-F0-9]{7,64}", sync.get("revision", "")))
        before = {"revision": sync["revision"], "sync": False}
    text = yaml.safe_dump(before, sort_keys=False)
    if not p.context and not p.flag:
        return {
            "text": text,
            "restore": yaml.safe_dump(previous, sort_keys=False)
            if previous and k == "portainer"
            else "",
        }
    target = load_safe(p.context)
    check(
        isinstance(target, dict) and target.keys() == before.keys() and target != before
    )
    if k == "portainer":
        check(
            isinstance(target["services"], dict)
            and target["services"].keys() == before["services"].keys()
        )
        changes = {}
        for a, b in target["services"].items():
            check(isinstance(b, dict) and list(b) == ["image"])
            if b != before["services"][a]:
                services[a]["image"] = changes[a] = image(b["image"])
        body = {
            "StackFileContent": compose_edit(raw, doc, changes),
            "Env": stack.get("Env") or [],
            "Prune": False,
            "PullImage": True,
        }
    elif k == "kubernetes":
        if kind == "Deployment":
            check(
                type(target["replicas"]) is int
                and 0 <= target["replicas"] <= 500
                and isinstance(target["images"], dict)
                and target["images"].keys() == before["images"].keys()
            )
            spec["replicas"] = target["replicas"]
            for v in containers:
                v["image"] = image(target["images"][v["name"]])
        else:
            check(
                isinstance(target["ports"], list)
                and len(target["ports"]) == len(spec["ports"])
            )
            for v, n in zip(spec["ports"], target["ports"]):
                check(type(n) is int and 1 <= n <= 65535)
                v["port"] = n
        doc.pop("status", None)
        doc["metadata"].pop("managedFields", None)
    else:
        check(target == {**before, "sync": True} and target["sync"] is True)
    token = digest(
        [identity, version, after := yaml.safe_dump(target, sort_keys=False)]
    )
    if not p.flag:
        if k == "kubernetes":
            send(path, doc, {"dryRun": "All"})
        if not saved:
            saved = DockRecord(user_id=uid, key="release:" + key)
            db.add(saved)
        saved.data = {**(saved.data or {}), "review": token}
        saved.at = time.time()
        return {
            "review": token,
            "diff": "".join(
                difflib.unified_diff(
                    text.splitlines(True), after.splitlines(True), "현재", "적용 후"
                )
            ),
        }
    if (
        not saved
        or time.time() - saved.at > 300
        or saved.data.get("review") != token
        or p.cursor != token
    ):
        raise HTTPException(
            409, "검토 시간이 지났거나 구성이 바뀌었습니다. 다시 비교하세요."
        )
    if k == "kubernetes":
        send(path, doc)
    elif k == "argocd":
        send(
            path + "/sync",
            {"revision": before["revision"], "prune": False},
            method="POST",
        )
    else:
        send("/api/stacks/" + name, body, {"endpointId": scope})
    saved.secret = (
        cipher().encrypt(json.dumps(before).encode()).decode()
        if k == "portainer"
        else ""
    )
    saved.data = {"identity": identity}
    saved.at = time.time()
    return {"ok": True}
