#!/usr/bin/env python3
"""Rehearse a candidate with generated data, two API replicas and an isolated restore."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection, HTTPException
from http.cookies import SimpleCookie
import json
from math import ceil
from pathlib import Path
import re
import signal
from subprocess import run
import threading
import time

if __package__:
    from .run_e2e import ROOT, exclusive_stack, stack_config, terminate
else:
    from run_e2e import ROOT, exclusive_stack, stack_config, terminate


LEADER = """
SELECT host(a.client_addr) FROM pg_locks l JOIN pg_stat_activity a USING(pid)
WHERE l.locktype='advisory' AND l.granted AND l.classid=80902027
AND l.objid=1 AND l.objsubid=2 AND a.application_name='dock-jobs'
"""
# Stable fields only. Session, activity and background metrics continue to change.
FIXTURES = """
SELECT json_build_array(
 (SELECT json_agg(row(id,username,role,active) ORDER BY id) FROM dock_users),
 (SELECT json_agg(row(id,user_id,category_id,name,url,position) ORDER BY id) FROM dock_bookmarks),
 (SELECT json_agg(row(user_id,"values") ORDER BY user_id) FROM dock_personal_preferences)
)
"""
MEDIA = """
from app.services.media import storage
import os
import secrets
live = storage.client()
archive = storage._client("http://archive:3900", "garage", os.environ["ARCHIVE_ID"],
                          os.environ["ARCHIVE_SECRET"], "dock-archive")
if storage.configuration()[-1] != "browser-test":
    raise RuntimeError("Expected test bucket")
source = dict(Bucket="browser-test", Key="browser-test/check")
backup = dict(Bucket="dock-archive", Key="probe/check")
restored = dict(Bucket="browser-test", Key="browser-test/restored")
content = secrets.token_bytes(65536)
live.put_object(**source, Body=content)
archive.put_object(**backup, Body=live.get_object(**source)["Body"].read())
live.put_object(**restored, Body=archive.get_object(**backup)["Body"].read())
if live.get_object(**restored)["Body"].read() != content:
    raise RuntimeError("Object restore mismatch")
"""


def stats(samples, elapsed):
    times = sorted(ms for ok, ms in samples if ok)
    def percentile(q):
        return round(times[ceil(len(times)*q)-1], 1) if times else None
    return dict(requests=len(samples), failures=len(samples)-len(times),
                seconds=round(elapsed, 2), success_per_second=round(len(times)/elapsed, 1),
                p95_ms=percentile(.95), p99_ms=percentile(.99))


class Rehearsal:
    def __init__(self, port, *, recovery=True):
        self.project, self.env, self.compose = stack_config(port, recovery=recovery)
        if recovery:
            self.compose += ["-f", "deploy/compose/compose.replicas.yml"]
        self.port = port
        self.cookie = ""
        self.result = {}

    def command(self, *args, data=None, capture=True):
        return run(args, input=data, cwd=ROOT, env=self.env, check=True,
                   stdout=-1 if capture else None, timeout=300).stdout

    def sql(self, query, restore=False):
        service, user = ("rehearsal", "rehearsal") if restore else ("database", "browser_test")
        return self.command(*self.compose, "exec", "-T", service, "psql", "-XAt",
                            "-v", "ON_ERROR_STOP=1", "-U", user, "-c", query).decode().strip()

    def request(self, path, payload=None, cookie=None, expect=200, method=None):
        conn = HTTPConnection("127.0.0.1", self.port, timeout=6)
        try:
            headers = {"Cookie": self.cookie if cookie is None else cookie,
                       "X-CatppuccinDock": "1", "Content-Type": "application/json"}
            conn.request(method or ("POST" if payload else "GET"), "/api/"+path,
                         json.dumps(payload) if payload else None, headers)
            response = conn.getresponse()
            content = response.read()
            if response.status != expect or not re.fullmatch(
                    "[a-f0-9]{32}", response.getheader("X-Request-ID", "")):
                raise RuntimeError(f"Unexpected status or request id on {path} ({response.status})")
            jar = SimpleCookie()
            for name, value in response.getheaders():
                if name.lower() == "set-cookie":
                    jar.load(value)
            session = jar.get("catppuccindock_session")
            return (session.OutputString(attrs=[]) if session else ""), json.loads(content)
        finally:
            conn.close()

    def seed(self):
        self.cookie, _ = self.request("auth/setup", dict(username=self.env["E2E_USERNAME"],
            password=self.env["E2E_PASSWORD"], setup_code=self.env["ADMIN_SETUP_CODE"]))
        member = dict(username="release-member", password=self.env["E2E_PASSWORD"])
        self.request("admin/users", member)
        session, _ = self.request("auth/login", member, cookie="")
        if not session or not self.cookie or session == self.cookie:
            raise RuntimeError("Expected independent owner and member sessions")
        self.sessions = [self.cookie, session]
        self.request("admin/users", cookie=session, expect=403)
        self.request("admin/users", cookie="", expect=401)
        self.request("admin/users")
        self.result["roles_verified"] = True

    def mixed(self):
        # Separate users issue concurrent writes and immediately observe their own portal.
        rounds = 30

        def exercise(i):
            cookie = self.sessions[i]
            for n in range(rounds):
                label = f"fixture-{i}-{n}"
                self.request("account/preferences", {"weather_location": label},
                             cookie=cookie, method="PUT")
                _, portal = self.request("portal", cookie=cookie)
                if portal["temperature"]["location"] != label:
                    raise RuntimeError("Read-after-write or account isolation failed")
            return label

        with ThreadPoolExecutor(max_workers=2) as pool:
            self.expected = list(pool.map(exercise, range(2)))
        self.result["mixed"] = dict(accounts=2, writes=rounds*2, verified_reads=rounds*2)

    def verify_sessions(self):
        for cookie, expected in zip(self.sessions, self.expected, strict=True):
            _, portal = self.request("portal", cookie=cookie)
            if portal["temperature"]["location"] != expected:
                raise RuntimeError("Account state changed during failover")

    def restore(self):
        before = self.sql(FIXTURES)
        users, bookmarks, preferences = json.loads(before)
        if len(users) != 2 or not bookmarks or len(preferences) != 2:
            raise RuntimeError("Incomplete fixtures")
        start = time.monotonic()
        dump = self.command(*self.compose, "exec", "-T", "database", "pg_dump",
                            "-U", "browser_test", "-Fc", "--no-acl", "--no-owner", "browser_test")
        self.command(*self.compose, "exec", "-T", "rehearsal", "pg_restore", "--exit-on-error",
                     "--single-transaction", "--no-owner", "--no-acl", "-U", "rehearsal",
                     "-d", "rehearsal", data=dump)
        if self.sql(FIXTURES, True) != before:
            raise RuntimeError("Restored data mismatch")
        self.command(*self.compose, "exec", "-T", "backend", "python", "-", data=MEDIA.encode())
        self.result["restore"] = dict(users=len(users), bookmarks=len(bookmarks),
                                      media_bytes=65536, seconds=round(time.monotonic()-start, 2))

    def sample(self):
        start = time.monotonic()
        try:
            self.request("portal")
            success = True
        except (HTTPException, OSError, RuntimeError, ValueError):
            success = False
        return success, (time.monotonic()-start)*1000

    def load(self, clients, seconds):
        start = time.monotonic()
        def probe():
            samples = []
            while time.monotonic() < start+seconds:
                samples.append(self.sample())
                time.sleep(.05)
            return samples
        with ThreadPoolExecutor(max_workers=clients) as pool:
            work = [pool.submit(probe) for _ in range(clients)]
        self.result["load"] = dict(clients=clients, **stats(
            [s for task in work for s in task.result()], time.monotonic()-start))

    def leader(self, exclude=None):
        deadline = time.monotonic()+25
        while time.monotonic() < deadline:
            address = self.sql(LEADER)
            if address and address != exclude:
                return address
            time.sleep(.4)
        raise RuntimeError("No elected scheduler within 25 seconds")

    def replicas(self):
        ids = self.command(*self.compose, "ps", "-q", "backend").decode().split()
        if len(ids) != 2 or not all(re.fullmatch("[0-9a-f]{12,64}", cid) for cid in ids):
            raise RuntimeError("Expected two running test API replicas")
        result = {}
        for container in json.loads(self.command("docker", "inspect", *ids)):
            labels = container["Config"]["Labels"]
            if (labels.get("com.docker.compose.project") != self.project or
                    labels.get("com.docker.compose.service") != "backend"):
                raise RuntimeError("Refusing to stop an unrelated container")
            for network in container["NetworkSettings"]["Networks"].values():
                for key in ("IPAddress", "GlobalIPv6Address"):
                    if network.get(key):
                        result[network[key]] = container["Id"]
        return result

    def failover(self):
        leader = self.leader()
        replicas = self.replicas()
        target = replicas[leader]
        stop = threading.Event()
        samples = []

        def probe():
            while not stop.is_set():
                samples.append(self.sample())
                stop.wait(.1)

        start = time.monotonic()
        with ThreadPoolExecutor(max_workers=1) as pool:
            work = pool.submit(probe)
            try:
                self.command("docker", "stop", "--time", "15", target)
                successor = self.leader(leader)
                if replicas[successor] == target:
                    raise RuntimeError("Standby did not take over")
                takeover = time.monotonic()-start
                self.verify_sessions()
                self.command("docker", "start", target)
                self.command(*self.compose, "up", "--wait", "--wait-timeout", "90",
                             "--no-build", "--pull", "never", "--no-recreate", "-d", capture=False)
                if self.leader() != successor:
                    raise RuntimeError("Scheduler changed unexpectedly")
                if len(set(self.replicas().values())) != 2:
                    raise RuntimeError("Replica failed to rejoin")
                self.verify_sessions()
            finally:
                stop.set()
                work.result()
        self.result["failover"] = dict(takeover_seconds=round(takeover, 2),
                                       **stats(samples, time.monotonic()-start))

    def execute(self, clients, seconds, cycles=1):
        print(f"Starting disposable project {self.project}", flush=True)
        try:
            self.command(*self.compose, "up", "-d", "--no-build", "--pull", "never", "--wait",
                         "--wait-timeout", "150", capture=False)
            self.seed()
            self.mixed()
            self.restore()
            self.result["failovers"] = []
            for index in range(cycles):
                if index:
                    # Vary the phase relative to DNS expiry and election polling.
                    time.sleep(index % 3 + .1)
                self.failover()
                self.result["failovers"].append(self.result.pop("failover"))
            self.load(clients, seconds)
            self.result["images"] = sorted(set(self.command(*self.compose, "images", "-q").decode().split()))
            return self.result
        finally:
            self.command(*self.compose, "down", "--volumes", "--remove-orphans", capture=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=18091)
    parser.add_argument("--clients", type=int, default=6)
    parser.add_argument("--seconds", type=int, default=30)
    parser.add_argument("--cycles", type=int, choices=range(1, 11), default=3)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    if not 1 <= args.clients <= 16 or not 5 <= args.seconds <= 86400:
        parser.error("Choose 1–16 clients and 5–86400 seconds.")
    if args.report and args.report.exists():
        parser.error("Report exists. Choose an unused path.")
    with exclusive_stack():
        report = Rehearsal(args.port).execute(args.clients, args.seconds, args.cycles)
    output = json.dumps(report, indent=2)
    print(output)
    if args.report:
        with args.report.open("x") as file:
            print(output, file=file)
    return int(any(step["failures"] or not step["requests"]
                   for step in (report["load"], *report["failovers"])))


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, terminate)
    raise SystemExit(main())
