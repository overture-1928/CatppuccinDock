import unittest
import struct
from unittest.mock import Mock, patch
import test_bridge
from test_auth import HEADERS
from app.db.models import DockRecord, User
from app.db.session import SessionLocal
from app.modules.hub.infrastructure import remote
from app.modules.hub.workspace import workbench
from app.modules.sources.adapters import ADAPTERS, FIELDS
from fastapi import HTTPException


class WorkbenchTests(unittest.TestCase):
    setUp = test_bridge.BridgeTests.setUp
    tearDown = test_bridge.BridgeTests.tearDown
    setup_owner = test_bridge.BridgeTests.setup_owner
    req = test_bridge.BridgeTests.req
    connect = test_bridge.BridgeTests.connect

    def desk(self):
        d = self.req("hub/forge")
        d["apps"] = [
            dict(
                id="gear",
                name="장비",
                fields=[
                    dict(id="name", name="이름", type="text", required=True, wide=True)
                ],
                view="table",
                rows=[dict(id="r", values={"name": "NAS"})],
            )
        ]
        d["boards"] = [
            dict(
                id="board",
                name="홈",
                blocks=[dict(id="k", name="집계", kind="app", ref="gear")],
            )
        ]
        return self.req("hub/forge", d, method="PUT")

    def graph(self):
        return self.req(
            "hub/graphs",
            dict(
                graphs=[
                    dict(
                        id="rule",
                        app="gear",
                        change="add",
                        name="작업",
                        nodes=[dict(kind="task", id="n", text="추가")],
                    )
                ]
            ),
            method="PUT",
        )

    def test_bundle(self):
        self.desk()
        self.graph()
        pwd = "workbench-test-password"
        r = self.client.post(
            "/api/hub/forge/files?name=one.txt&album=test",
            headers=HEADERS,
            content=b"example",
        )
        key = r.json()["id"]
        links = self.req("hub/assets", dict(groups={"v": dict(name="manual", versions=[key], places={"wiki:abc": None})}), method="PUT")
        study = self.req("hub/study", dict(quotes={"q": dict(source="wiki", id="abc", title="Test", start=0, quote="Citation", at=123)}), method="PUT")
        opts = dict(include_files=True, include_apps=True)
        self.req("backups/export", opts, 422)
        backup = self.req("backups/export", dict(**opts, encrypted=True, password=pwd))
        self.assertNotIn("one.txt", str(backup))
        checked = self.req(
            "hub/forge/read/restore", dict(document=backup, password=pwd)
        )
        self.assertTrue(checked["extended"])
        self.req("hub/assets", dict(revision=links["revision"]), method="PUT")
        self.req("hub/study", dict(revision=study["revision"]), method="PUT")
        self.req("hub/forge/files/" + key, method="DELETE")
        d = self.req("hub/forge")
        self.req("hub/forge", dict(d, apps=[], boards=[]), method="PUT")
        p = self.req("backups/import-preview", dict(document=backup, password=pwd))
        self.assertEqual(p["sections"], dict(apps=1, boards=1, files=1, flows=1))
        self.req(
            "backups/import",
            dict(
                preview_id=p["preview_id"],
                sections=["apps", "flows", "files"],
                sections_only=True,
                mode="replace",
            ),
        )
        self.assertEqual(self.req("hub/forge")["apps"][0]["id"], "gear")
        self.assertEqual(self.req("hub/graphs")["graphs"][0]["app"], "")
        self.assertEqual(
            self.client.get("/api/hub/forge/files/" + key).content, b"example"
        )
        self.assertEqual(self.req("hub/assets")["groups"], links["groups"])
        self.assertEqual(self.req("hub/study")["quotes"], study["quotes"])
        self.assertTrue(self.req("hub/workbench/history")["desk"])

    def test_share_and_graph(self):
        d = self.desk()
        self.graph()
        with SessionLocal.begin() as db:
            uid = db.query(User).first().id
            u = User(username="reader", role="member", active=True)
            db.add(u)
            db.flush()
            other = u.id
        user = User(id=other, username="reader", role="member")
        path = "hub/workbench/share/gear"
        rows = d["apps"][0]["rows"] + [dict(id="r2", values={"name": "SSD"})]
        data = workbench.Update(revision=d["revision"], rows=rows)
        for mode in ("read", "edit", "remove"):
            self.req(path, dict(username="reader", mode=mode), method="PUT")
            if mode == "edit":
                workbench.edit(uid, "gear", data, user)
                self.assertEqual(
                    self.req("hub/graphs")["runs"][0]["variables"]["value"], 1
                )
                with self.assertRaises(HTTPException) as e:
                    workbench.edit(uid, "gear", data, user)
                self.assertEqual(e.exception.status_code, 409)
            else:
                with self.assertRaises(HTTPException) as e:
                    workbench.edit(uid, "gear", data, user)
                self.assertEqual(e.exception.status_code, 403)
        self.assertFalse(workbench.shared(user)["received"])
        self.assertEqual(len(self.req("hub/forge")["apps"][0]["rows"]), 2)

    def test_sheet(self):
        table = [["이름", "수량"], ["장비 & <값>", "2"], ["=A1", "9"]]
        for fmt in ("csv", "xlsx"):
            res = self.client.post(
                "/api/hub/sheets/" + fmt, headers=HEADERS, json={"data": table}
            )
            self.assertEqual(res.status_code, 200)
            r = self.client.post(
                "/api/hub/sheets/read", content=res.content, headers=HEADERS
            )
            self.assertEqual(r.json()[:2], table[:2])
            self.assertEqual(r.json()[2][0], "'=A1" if fmt == "csv" else "=A1")

    def test_providers(self):
        fixtures = {
            "coolify": [{"name": "app", "status": "running:healthy"}],
            "dokploy": [
                dict(name="project", environments=[dict(applications=[1], compose=[2])])
            ],
            "komodo": [dict(name="test", info=dict(state="Ok"))],
            "omv": dict(
                response=[dict(model="disk", overallstatus="GOOD", temperature=34)]
            ),
            "checkmk": dict(value=[dict(id="server")]),
            "seafile": [dict(name="files", size=1024)],
            "photoprism": dict(count=dict(photos=10, videos=1, albums=3)),
            "grocy": dict(expired_products=[], missing_products=[], due_products=[1]),
            "pfsense": dict(data=[dict(descr="wan", enable=True)]),
            "omada": dict(result=dict(data=[dict(name="ap", status=10)], totalRows=1)),
        }
        for k, fixture in fixtures.items():
            with self.subTest(kind=k):
                c = Mock(secret="private")
                c.get.return_value = c.exchange.return_value = fixture
                out = ADAPTERS[k](c, dict(platform=k, scope="ctrl/site"), {})
                self.assertEqual(set(out["metrics"]), FIELDS[k])
                self.assertNotIn("private", str(out))
                self.connect(
                    k,
                    scope={
                        "checkmk": "user",
                        "omada": "ctrl/site",
                        "komodo": "key",
                    }.get(k, ""),
                )

    def test_projects(self):
        key = self.connect("docker", bearer=True)
        row = dict(
            Id="a" * 64,
            State="running",
            Labels={
                "com.docker.compose.project": "home",
                "com.docker.compose.service": "web",
            },
        )
        with patch.object(remote.Client, "get", return_value=[row]):
            self.assertEqual(
                self.req("hub/remote/" + key, dict(action="containers"))["rows"][0][
                    "project"
                ],
                "home",
            )
            self.req("hub/forge/watch/" + key, dict(capture=True, enabled=False))
        stamp = self.req("hub/forge/watch")[key]["records"][0]["at"]
        self.req("hub/forge/watch/" + key + "/review", dict(at=stamp, approve=True))
        self.req("hub/forge/watch/" + key + "/review", dict(at=1, approve=False), 409)
        self.assertEqual(self.req("hub/workbench/report/" + key)["incidents"], [])
        self.assertEqual(self.req("hub/workbench/impact/" + key), [])
        with SessionLocal() as db:
            self.assertTrue(
                db.query(DockRecord)
                .filter_by(key="watch:" + key)
                .first()
                .data["records"][0]["review"]["approve"]
            )

    def test_stream(self):
        from contextlib import nullcontext

        c = Mock()
        s = Mock(status=200)
        raw = struct.pack(">BxxxI", 1, 5) + b"hello"
        s.read1.side_effect = [raw[:4], raw[4:10], raw[10:], b""]
        c.response.return_value = nullcontext(s)
        self.assertEqual(b"".join(remote.follow(c, "/logs", {})), b"hello")

    def test_comparison_scoped_to_last_unchanged_endpoint(self):
        from app.db.models import ServiceIntegration
        from app.modules.hub.content import library
        import time

        key = self.connect("coolify")
        path = "integrations/coolify/" + key
        now = time.time()

        def observe(at, apps):
            with SessionLocal.begin() as db:
                row = db.get(ServiceIntegration, key)
                library.observe(
                    db, row, {"metrics": {"apps": apps, "name": "ignored"}}, at
                )

        observe(now - 75 * 3600, 99)
        observe(now - 30, 5)
        self.req(path, dict(name="수정", base_url="https://host.test"), method="PUT")
        waiting = self.req("hub/observations")
        self.assertNotIn(key, waiting["series"])
        self.assertEqual(waiting["comparisons"][key]["before"][0][1], {"apps": 5})
        observe(now + 30, 8)
        result = self.req("hub/observations")
        self.assertEqual(result["series"][key][0][1], {"apps": 8})
        self.assertEqual(result["comparisons"], waiting["comparisons"])
        self.assertEqual(len(result["comparisons"][key]["before"]), 1)
        self.req(
            path,
            dict(name="다른 서버", base_url="https://other.test", token="fixture-only"),
            method="PUT",
        )
        observe(now + 60, 10)
        self.assertNotIn(key, self.req("hub/observations")["comparisons"])

    def test_metric_and_incident_lifecycle(self):
        from app.db.models import ServiceIntegration
        from app.modules.hub import worker
        from app.modules.hub.content import library
        import time

        key = self.connect("coolify")
        with SessionLocal.begin() as db:
            row = db.get(ServiceIntegration, key)
            now = time.time()
            library.observe(db, row, {"metrics": {"apps": 3}}, now)
            worker.connection_event(db, row, "unavailable")
            row.error = "unavailable"
            db.flush()
            library.observe(db, row, {"metrics": {"apps": 5}}, now)
            worker.connection_event(db, row, "")
        report = self.req("hub/workbench/report/" + key)
        self.assertEqual(next(iter(report["series"].values()))["apps"], [8, 2, 5])
        self.assertTrue(report["incidents"][0]["end"])
        self.req("integrations/coolify/" + key, method="DELETE")
        with SessionLocal() as db:
            self.assertFalse(
                db.query(DockRecord).filter_by(key="incidents:" + key).first()
            )

    def test_smart(self):
        from app.modules.sources.homelab import smart

        c = Mock(secret="fixture")
        devices = dict(
            response=[dict(devicename="nvme", canonicaldevicefile="/dev/nvme0n1")]
        )
        c.exchange.side_effect = [
            devices,
            devices,
            dict(response="Sensitive\nPower On Hours: 1,248\nPercentage Used: 38%"),
        ]
        k = smart(c, "")["items"][0]["id"]
        result = smart(c, k)
        self.assertEqual((result["hours"], result["wear"]), (1248, 38))
        self.assertNotIn("Sensitive", str(result))
