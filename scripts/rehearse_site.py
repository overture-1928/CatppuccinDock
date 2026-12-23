#!/usr/bin/env python3
"""Recover a disposable installation onto clean volumes, optionally on a second Docker engine."""
import argparse
from contextlib import ExitStack
import json
from pathlib import Path
import re
import signal
import time

if __package__:
    from .rehearse_release import FIXTURES, Rehearsal, exclusive_stack, terminate
else:
    from rehearse_release import FIXTURES, Rehearsal, exclusive_stack, terminate


# Only generated fixture credentials pass over stdin. Nothing is written to the checkout.
CLIENT = """
import base64, io, json, sys
from http.client import HTTPConnection
from http.cookies import SimpleCookie
from PIL import Image
from app.core.security import cipher
data = json.load(sys.stdin)

def request(path, cookie="", body=None, mime="application/json", expect=200):
    c = HTTPConnection("frontend", 8080, timeout=12)
    try:
        c.request("GET" if body is None else "POST", "/api/"+path, body, {
            "Cookie":cookie, "X-CatppuccinDock":"1", "Content-Type":mime,
            "X-File-Name":"site-test.png"
        })
        r = c.getresponse()
        raw = r.read()
        if r.status != expect:
            raise RuntimeError("Unexpected API status on "+path+": "+str(r.status))
        jar = SimpleCookie()
        for name, value in r.getheaders():
            if name.lower()=="set-cookie":
                jar.load(value)
        session = jar.get("catppuccindock_session")
        return raw, session.OutputString(attrs=[]) if session else ""
    finally:
        c.close()

if "seed" in data:
    image = io.BytesIO()
    Image.new("RGB",(24,24),"#8d72d7").save(image,format="PNG")
    raw,_ = request("uploaded-icons",data["seed"],image.getvalue(),"image/png")
    key = json.loads(raw)["id"]
    image,_ = request("uploaded-icons/"+key+"/content",data["seed"])
    print(json.dumps(dict(id=key,content=base64.b64encode(image).decode(),
                          marker=cipher().encrypt(b"dock-recovery").decode())))
else:
    if cipher().decrypt(data["marker"].encode()) != b"dock-recovery":
        raise RuntimeError("Configuration key was not restored")
    for i, name in enumerate((data["owner"],"release-member")):
        _,session = request("auth/login",body=json.dumps(dict(username=name,password=data["password"])))
        if not session:
            raise RuntimeError("Login did not issue a session")
        request("admin/users",session,expect=403 if i else 200)
        portal,_ = request("portal",session)
        if json.loads(portal)["temperature"]["location"] != data["locations"][i]:
            raise RuntimeError("Recovered account mismatch")
        if not i:
            icon,_ = request("uploaded-icons/"+data["id"]+"/content",session)
            if icon != base64.b64decode(data["content"]):
                raise RuntimeError("Restored media differs")
    print("verified")
"""

OBJECTS = """
import base64, json, sys
from app.services.media import storage
bucket = storage.configuration()[-1]
if bucket!="browser-test":
    raise RuntimeError("Not an isolated test bucket")
client = storage.client()
if sys.argv[1]=="export":
    entries = client.list_objects_v2(Bucket=bucket, MaxKeys=10)
    items = entries.get("Contents", [])
    if entries.get("IsTruncated") or not items or sum(i["Size"] for i in items)>1048576:
        raise RuntimeError("Unexpected fixture size")
    result = {}
    for item in items:
        key = item["Key"]
        result[key] = base64.b64encode(client.get_object(Bucket=bucket,Key=key)["Body"].read()).decode()
    print(json.dumps(result))
else:
    if client.list_objects_v2(Bucket=bucket, MaxKeys=1).get("Contents"):
        raise RuntimeError("Restore requires an empty bucket")
    for key, value in json.load(sys.stdin).items():
        client.put_object(Bucket=bucket, Key=key, Body=base64.b64decode(value), ContentType="image/png")
"""


class Site(Rehearsal):
    def __init__(self, port, context=None):
        super().__init__(port, recovery=False)
        self.docker = ["docker"]
        if context:
            if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}", context):
                raise ValueError("Invalid target Docker context")
            self.env.pop("DOCKER_HOST", None)
            self.env.pop("DOCKER_CONTEXT", None)
            self.docker += ["--context", context]
            self.compose = self.docker + self.compose[1:]

    def engine_id(self):
        result = self.command(*self.docker, "info", "--format", "{{.ID}}").strip()
        if not result:
            raise RuntimeError("No Docker engine id")
        return result

    def up(self, *services):
        self.command(*self.compose, "up", "-d", "--wait", "--wait-timeout", "150",
                     "--no-build", "--pull", "never", "--no-recreate", *services)

    def cleanup(self):
        self.command(*self.compose, "down", "--volumes", "--remove-orphans")

    def client(self, data):
        return self.command(*self.compose, "exec", "-T", "backend", "python", "-c", CLIENT,
                            data=json.dumps(data).encode()).strip()

    def objects(self, incoming=None):
        return self.command(*self.compose, "run", "--rm", "--no-deps", "-T", "--entrypoint", "python",
                            "backend", "-c", OBJECTS, "export" if incoming is None else "restore",
                            data=incoming)

    def outages(self):
        timings = {}
        for service in ("database", "garage", "frontend"):
            self.command(*self.compose, "stop", service)
            if service != "frontend":
                self.request("live")
                self.request("health", expect=503)
            else:
                if self.sample()[0]:
                    raise RuntimeError("Proxy unexpectedly reachable")
            start = time.monotonic()
            self.up()
            self.request("health")
            self.verify_sessions()
            timings[service] = round(time.monotonic()-start, 2)
        return timings


def rehearse(port, target_port, context):
    if context is not None and not context:
        raise ValueError("Specify a named target context")
    if port == target_port:
        raise ValueError("Use separate test ports")
    primary, recovery = Site(port), Site(target_port, context)
    different = primary.engine_id() != recovery.engine_id()
    if context and not different:
        raise RuntimeError("Target must reference a different Docker engine")
    recovery.env["AUTH_ENCRYPTION_KEY"] = primary.env["AUTH_ENCRYPTION_KEY"]
    with ExitStack() as cleanup:
        cleanup.callback(primary.cleanup)
        primary.up()
        primary.seed()
        primary.mixed()
        media = json.loads(primary.client({"seed": primary.cookie}))
        timings = primary.outages()
        primary.command(*primary.compose, "stop", "frontend", "backend")
        before = primary.sql(FIXTURES)
        dump = primary.command(*primary.compose, "exec", "-T", "database", "pg_dump",
                               "-U", "browser_test", "-Fc", "--no-acl", "--no-owner", "browser_test")
        objects = primary.objects()
        primary.command(*primary.compose, "stop", "garage", "database")
        start = time.monotonic()
        cleanup.callback(recovery.cleanup)
        recovery.up("database", "garage")
        recovery.command(*recovery.compose, "exec", "-T", "database", "pg_restore", "--exit-on-error",
                         "--single-transaction", "--no-owner", "--no-acl", "-U", "browser_test",
                         "-d", "browser_test", data=dump)
        recovery.objects(objects)
        recovery.up()
        if recovery.sql(FIXTURES) != before:
            raise RuntimeError("Database verification failed")
        verified = recovery.client(dict(media, locations=primary.expected,
                                        owner=primary.env["E2E_USERNAME"], password=primary.env["E2E_PASSWORD"]))
        if verified != b"verified":
            raise RuntimeError("Application verification failed")
        return dict(different_engines=different, restart_seconds=timings, restored_objects=len(json.loads(objects)),
                    restore_seconds=round(time.monotonic()-start, 2), accounts_verified=2,
                    key_verified=True, api_media_verified=True, source_stopped=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=18092)
    parser.add_argument("--target-port", type=int, default=18093)
    parser.add_argument("--target-context", help="A preconfigured, trusted Docker context with test images.")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    if args.report and args.report.exists():
        parser.error("Choose a new report path.")
    with exclusive_stack():
        report = json.dumps(rehearse(args.port, args.target_port, args.target_context), indent=2)
    if args.report:
        with args.report.open("x") as file:
            print(report, file=file)
    print(report)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, terminate)
    main()
