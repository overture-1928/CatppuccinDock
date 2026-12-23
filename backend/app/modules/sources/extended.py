"""Read-only, bounded inventory readers. Never return raw configuration or messages."""

import imaplib
import json
import re
import time
from email import policy
from email.parser import BytesHeaderParser
from email.utils import parsedate_to_datetime
from urllib.parse import quote

from app.integrations.transport import ServiceError
from app.services.monitoring import safe_addresses, secure_tls_context


def inbox(c,limit=512*1024):
    class Inbox(imaplib.IMAP4_SSL):
        budget = limit

        def read(self, size):
            if size > self.budget or time.monotonic() >= c.deadline:
                raise ServiceError("메일 응답 한도 초과")
            self.budget -= size
            return super().read(size)

        def readline(self):
            if self.budget <= 0 or time.monotonic() >= c.deadline:
                raise ServiceError("메일 응답 한도 초과")
            line = super().readline()
            self.budget -= len(line)
            return line

        def _create_socket(self, timeout):
            raw = c.connect(safe_addresses(c.url.hostname, 993, c.private), 993)
            try:
                return secure_tls_context().wrap_socket(
                    raw, server_hostname=c.url.hostname
                )
            except Exception:
                raw.close()
                raise

    return Inbox(c.url.hostname,993,timeout=6)


def mail(c, username, headers=False):
    with inbox(c) as box:
        box.login(username, c.secret)
        ok, data = box.status("INBOX", "(MESSAGES UNSEEN)")
        if ok != "OK":
            raise ServiceError("받은편지함을 열 수 없습니다.")
        counters = dict(re.findall(r"(MESSAGES|UNSEEN) (\d+)", data[0].decode()))
        total = int(counters["MESSAGES"])
        items = []
        if total and headers:
            ok, res = box.select("INBOX", readonly=True)
            if ok != "OK":
                raise ServiceError("받은편지함을 열 수 없습니다.")
            n = int(res[0])
            if n:
                box.sock.settimeout(max(0.1, c.deadline - time.monotonic()))
                ok, parts = box.fetch(
                    f"{max(1, n - 24)}:{n}",
                    "(BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)]<0.4096>)",
                )
                if ok != "OK":
                    raise ServiceError("메일 제목을 확인할 수 없습니다.")
                for part in parts:
                    if not isinstance(part, tuple):
                        continue
                    msg = BytesHeaderParser(policy=policy.default).parsebytes(
                        part[1][:4096]
                    )
                    try:
                        stamp = parsedate_to_datetime(str(msg["Date"])).timestamp()
                    except (TypeError, ValueError, OverflowError):
                        stamp = 0
                    items.append(
                        dict(
                            title=str(msg.get("Subject", "제목 없음"))[:256],
                            sender=str(msg.get("From", ""))[:200],
                            at=stamp,
                        )
                    )
        return dict(total=total, unseen=int(counters["UNSEEN"])), items


def read_extended(c, conf, opts):
    from .adapters import summary

    k = conf["platform"]
    scope = conf.get("scope", "")
    auth = "Bearer " + c.secret if c.secret else None

    def post(path, body, headers=None):
        return c.exchange(
            path,
            auth=None if headers else auth,
            body=json.dumps(body).encode(),
            headers={"Content-Type": "application/json", **(headers or {})},
        )

    if k == "imap":
        return summary(mail(c, scope)[0])
    if k == "vcenter":
        r = c.get("/api/vcenter/vm", headers={"vmware-api-session-id": c.secret})
        return summary(
            dict(
                virtual=len(r),
                running=sum(i["power_state"] == "POWERED_ON" for i in r),
                memory=sum(i.get("memory_size_MiB", 0) for i in r),
            ),
            [i["name"] for i in r],
        )
    if k == "incus":
        r = c.get("/1.0/instances", query={"recursion": "1"}, auth=auth)["metadata"]
        return summary(
            dict(virtual=len(r), running=sum(i["status"] == "Running" for i in r)),
            [i["name"] for i in r],
        )
    if k == "xcp":
        if not re.fullmatch(r"[\w.=%+/-]+", c.secret):
            raise ServiceError("XO 토큰을 확인하세요.")
        r = c.get(
            "/rest/v0/vms",
            query={"fields": "name_label,power_state"},
            headers={"Cookie": "authenticationToken=" + c.secret},
        )
        return summary(
            dict(virtual=len(r), running=sum(i["power_state"] == "Running" for i in r)),
            [i["name_label"] for i in r],
        )
    if k == "unraid":
        r = post(
            "/graphql",
            {"query": "{ array { state disks { name status } } }"},
            {"x-api-key": c.secret},
        )["data"]["array"]
        return summary(
            dict(
                disks=len(r["disks"]),
                offline=sum(i["status"] not in ("DISK_OK", "OK") for i in r["disks"]),
                state=r["state"],
            ),
            [i["name"] for i in r["disks"]],
        )
    if k == "synology":
        r = c.get(
            "/webapi/entry.cgi",
            query={
                "api": "SYNO.Core.System.Utilization",
                "method": "get",
                "version": "1",
                "_sid": c.secret,
            },
        )["data"]
        return summary(
            dict(
                cpu=float(r["cpu"]["user_load"]) + float(r["cpu"]["system_load"]),
                memory=float(r["memory"]["real_usage"]),
            )
        )
    if k == "qnap":
        r = c.exchange(
            "/cgi-bin/management/manaRequest.cgi",
            query={"subfunc": "sysinfo", "hd": "no", "multicpu": "1", "sid": c.secret},
            mode="xml",
            accept="application/xml",
        )
        free = r.findtext(".//free_memory")
        return summary(
            dict(
                cpu=float(r.findtext(".//cpu_usage").strip("% ")),
                memory=float(free.split()[0]) if free else None,
            )
        )
    if k == "zabbix":
        r = post(
            "/api_jsonrpc.php",
            dict(
                jsonrpc="2.0",
                id=1,
                method="problem.get",
                params=dict(output=["name", "severity"], limit=100),
            ),
        )["result"]
        return summary(
            dict(problems=len(r), high=sum(int(i["severity"]) >= 4 for i in r)),
            [i["name"] for i in r],
        )
    if k == "sonar":
        r = c.get(
            "/api/measures/component",
            auth=auth,
            query={"component": scope, "metricKeys": "bugs,coverage,ncloc"},
        )["component"]
        return summary(
            {i["metric"]: float(i["value"]) for i in r["measures"] if "value" in i}
        )
    if k == "sentry":
        r = c.get(
            "/api/0/organizations/" + quote(scope, safe="") + "/issues/",
            auth=auth,
            query={"query": "is:unresolved", "limit": "100"},
        )
        return summary(
            dict(issues=len(r), events=sum(int(i["count"]) for i in r)),
            [i["title"] for i in r],
        )
    if k == "bookstack":
        books, pages = [
            c.get("/api/" + p, auth="Token " + c.secret, query={"count": 25})
            for p in ("books", "pages")
        ]
        return summary(
            dict(books=books["total"], pages=pages["total"]),
            [i["name"] for i in books["data"]],
        )
    if k == "outline":
        r = post("/api/documents.list", {"limit": 25})
        return summary(
            dict(documents=r.get("pagination", {}).get("total", len(r["data"]))),
            [i["title"] for i in r["data"]],
        )
    if k == "esphome":
        r = c.get("/devices", auth=auth)["configured"]
        return summary(
            dict(
                devices=len(r),
                updates=sum(
                    bool(
                        i.get("current_version")
                        and i.get("deployed_version")
                        and i["current_version"] != i["deployed_version"]
                    )
                    for i in r
                ),
            ),
            [i["name"] for i in r],
        )
    if k == "nodered":
        r = c.get("/flows", auth=auth, headers={"Node-RED-API-Version": "v2"})["flows"]
        tabs = [i for i in r if i["type"] == "tab"]
        return summary(
            dict(
                flows=len(tabs),
                nodes=len(r) - len(tabs),
                disabled=sum(bool(i.get("disabled")) for i in tabs),
            ),
            [i.get("label", "") for i in tabs],
        )
    raise ServiceError("지원하지 않는 서비스입니다.")
