import unittest
from unittest.mock import Mock, patch
import test_workbench
from app.modules.sources.adapters import ADAPTERS, FIELDS
from app.services.backups import open_document
from app.modules.hub.portability import lab
from app.db.models import DockRecord
from app.db.session import SessionLocal
from sqlalchemy import select


class LabTests(unittest.TestCase):
    base = test_workbench.WorkbenchTests
    setUp = base.setUp
    tearDown = base.tearDown
    setup_owner = base.setup_owner
    req = base.req
    connect = base.connect
    desk = base.desk

    def test_fields(self):
        data = {
            "cockpit": b'{"service":"cockpit"}',
            "webmin": b"<title>Webmin</title>",
            "casaos": {
                "data": {"cpu": {"percent": 20}, "mem": {"used": 20, "total": 100}}
            },
            "cosmos": [{"State": "running"}],
            "harvester": {
                "items": [
                    {
                        "metadata": {"name": "vm"},
                        "status": {"printableStatus": "Running"},
                    }
                ]
            },
            "victorialogs": {"hits": [{"values": ["3"]}]},
            "signoz": {"data": {"rules": [{"state": "firing"}]}},
            "woodpecker": [{"active": True}],
            "drone": [{"active": False}],
            "runners": [{"status": "online"}],
            "restic": [{"time": "2026-01-01T00:00:00Z"}],
            "borg": {"archives": [{"start": "2026-01-01T00:00:00"}]},
            "kopia": [{"startTime": "2026-01-01T00:00:00Z"}],
            "tautulli": {"response": {"data": {"stream_count": 3}}},
            "ersatztv": b"#EXTM3U\n#EXTINF: test",
            "kanboard": {"result": [{"name": "a", "is_active": "1"}]},
            "plane": {"results": [{"name": "a"}]},
            "firefly": {
                "data": [
                    {
                        "attributes": {
                            "active": False,
                            "currency_code": "KRW",
                            "name": "account",
                        }
                    }
                ]
            },
            "homebridge": [{"status": "up"}],
            "openhab": [{"statusInfo": {"status": "ONLINE"}}],
            "shelly": {"switch:0": {"apower": 300, "aenergy": {"total": 2400}}},
            "netbox": {"count": 1, "results": [{"status": {"value": "active"}}]},
            "headscale": {"nodes": [{"online": True}]},
            "alloy": None,
        }
        for key, doc in data.items():
            with self.subTest(key=key):
                c = Mock(secret="test-only")
                c.get.return_value = c.exchange.return_value = doc
                if key == "alloy":
                    c.exchange.side_effect = [
                        b"ready",
                        b'alloy_component_controller_components{health="unhealthy"} 1',
                    ]
                result = ADAPTERS[key](c, dict(platform=key, scope="test"), {})
                self.assertEqual(set(result["metrics"]), FIELDS[key])
                self.assertNotIn(c.secret, str(result))

    def test_schedule_and_restore(self):
        cfg = {"days": 1, "keep": 1, "password": "temporary-fixture-2026", "run": True}
        item = self.req("hub/lab/backups", cfg, method="PUT")
        self.assertNotIn(cfg["password"], str(item))
        b = self.req("hub/lab/backups/" + item["entries"][0]["id"])
        self.assertEqual(open_document(b, cfg["password"])["format"], "CatppuccinDock")
        with SessionLocal.begin() as db:
            plan = db.scalar(
                select(DockRecord).where(DockRecord.key == "backup-schedule")
            )
            plan.data = {**plan.data, "next": 1}
        lab.tick()
        items = self.req("hub/lab/backups")["entries"]
        self.assertEqual(len(items), 1)
        self.assertNotEqual(items, item["entries"])
        self.req("hub/lab/backups/" + item["entries"][0]["id"], code=404)
        self.req("hub/lab/reports", dict(days=7), method="PUT")
        self.assertEqual(self.req("hub/lab/reports")["items"][0]["days"], 7)

    def test_capture_and_draft(self):
        for kind in ["calendar", "task"]:
            self.req(
                "hub/lab/capture",
                dict(kind=kind, day="2026-12-25", name="서버 점검", hour="15:00"),
            )
        self.assertEqual(len(self.req("hub/lab/search?q=점검")), 2)
        old = self.req("hub/lab/draft", dict(body="old"), method="PUT")
        self.req("hub/lab/draft", dict(body="stale"), method="PUT", code=409)
        self.req(
            "hub/lab/draft", dict(body="new", revision=old["revision"]), method="PUT"
        )
        self.assertEqual(self.req("hub/lab/draft")["body"], "new")

    def test_timing_rebind(self):
        a = self.connect("coolify")
        b = self.req(
            "integrations/coolify",
            dict(name="new", base_url="https://replacement.test", token="secret"),
        )["id"]
        d = self.req("dashboard/layout")
        w = dict(
            title="status",
            widget_type="coolify.summary",
            integration_id=a,
            layout=dict(x=0, y=0, w=5, h=4),
            config={},
        )
        self.req(
            "dashboard/layout",
            dict(revision=d["revision"], widgets=d["widgets"] + [w]),
            method="PUT",
        )
        with patch("app.integrations.transport.Client.get", return_value=[]):
            self.req("integrations/coolify/" + a + "/refresh", {})
        self.assertTrue(any(i["count"] for i in self.req("hub/lab/health")["checks"]))
        p = dict(source=a, target=b)
        preview = self.req("hub/lab/rebind", p)
        self.assertTrue(preview["changes"])
        self.req("hub/lab/rebind", dict(**p, revision="stale"), 409)
        self.req("hub/lab/rebind", dict(**p, revision=preview["revision"]))
        self.assertEqual(
            self.req("dashboard/layout")["widgets"][-1]["integration_id"], b
        )
        self.req("hub/lab/rebind", dict(**p, revision=preview["revision"]), 409)

    def test_template_and_settings(self):
        self.desk()
        d = self.req("dashboard/layout")
        self.req(
            "dashboard/layout",
            dict(
                revision=d["revision"],
                widgets=[
                    dict(
                        title="memo",
                        widget_type="personal.note",
                        layout=dict(x=0, y=0, w=5, h=4),
                        config=dict(text="sensitive"),
                    )
                ],
            ),
            method="PUT",
        )
        t = self.req("hub/lab/templates")
        self.assertNotIn("sensitive", str(t))
        self.assertEqual(t["apps"][0]["rows"], [])
        self.req("hub/lab/templates", t)
        self.assertEqual(len(self.req("dashboard/layout")["widgets"]), 2)
        h = self.req("hub")
        self.req(
            "hub",
            dict(
                settings={**h["settings"], "focus": not h["settings"]["focus"]},
                revision=h["revision"],
            ),
            method="PUT",
        )
        self.assertTrue(self.req("hub/lab/settings"))

    def test_steps(self):
        g = self.req(
            "hub/graphs",
            dict(
                graphs=[
                    dict(
                        id="g",
                        name="debug",
                        nodes=[
                            dict(kind="set", key="x", number=7, id="a", next="b"),
                            dict(kind="alert", id="b"),
                        ],
                    )
                ]
            ),
            method="PUT",
        )
        rev = g["revision"]
        r = self.req("hub/graphs/g", dict(debug=True, revision=rev))["runs"][0]
        self.assertTrue(r["paused"])
        path = "hub/graphs/" + r["uid"]
        one = self.req(path, dict(command="step", revision=rev))["runs"][0]
        self.assertEqual(one["variables"]["x"], 7)
        self.assertTrue(one["paused"])
        self.req(path, dict(command="step", revision=rev), 409)
        self.assertTrue(
            self.req(path, dict(command="continue", index=1, revision=rev))["runs"][0][
                "done"
            ]
        )
