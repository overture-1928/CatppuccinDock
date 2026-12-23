import time
import unittest
from unittest.mock import Mock
from datetime import timezone
from sqlalchemy import select
import test_bridge
from app.db.models import DockEvent, DockRecord, TodayTask, User
from app.db.session import SessionLocal
from app.modules.hub.workspace import plus
from app.modules.hub.infrastructure import remote
from app.modules.sources.adapters import ADAPTERS, FIELDS


class PlusTests(unittest.TestCase):
    base = test_bridge.BridgeTests
    setUp = base.setUp
    tearDown = base.tearDown
    setup_owner = base.setup_owner
    req = base.req
    connect = base.connect

    def test_new_providers(self):
        fixtures = {
            "lxd": {"metadata": [{"name": "web", "status": "Running"}]},
            "pdm": {"data": [{"resources": [{"id": "r", "status": "online"}]}]},
            "zerotier": [{"config": {"authorized": True}, "online": True}],
            "tempo": {"traces": [{"durationMs": 42}]},
            "openobserve": {"list": [{"stream_type": "logs", "name": "audit"}]},
            "gatus": [{"name": "web", "results": [{"success": True}]}],
            "nexus": [{"type": "hosted", "name": "packages"}],
            "dependencytrack": [{"name": "dock", "active": True}],
            "musicassistant": [{"name": "kitchen", "playback_state": "playing"}],
            "lidarr": {"records": [], "totalRecords": 0},
            "readarr": {"records": [], "totalRecords": 0},
            "immichkiosk": b"OK",
            "karakeep": {"bookmarks": [{"archived": True, "favourited": False}]},
            "smartthings": {"items": [{"name": "lamp", "roomId": "1"}]},
            "iobroker": {"val": True, "ack": True},
            "deconz": {"1": {"name": "lamp", "state": {"on": True, "reachable": True}}},
            "tuya": None,
        }
        for kind, doc in fixtures.items():
            with self.subTest(kind=kind):
                c = Mock(secret="unshared")
                c.get.return_value = c.exchange.return_value = doc
                if kind == "tuya":
                    c.get.side_effect = [
                        dict(success=True, result=dict(access_token="token")),
                        dict(success=True, result=[dict(code="switch_1", value=True)]),
                    ]
                data = ADAPTERS[kind](c, dict(platform=kind, scope="demo/demo"), {})
                self.assertEqual(set(data["metrics"]), FIELDS[kind])
                self.assertNotIn(c.secret, str(data))

    def test_approval_once(self):
        graph = dict(
            id="flow",
            name="review",
            approval=True,
            nodes=[dict(id="a", kind="set", key="test", number=7)],
        )
        rev = self.req("hub/graphs", dict(graphs=[graph]), method="PUT")["revision"]
        for approved in [False, True]:
            run = self.req("hub/graphs/flow", dict(revision=rev))["runs"][0]
            self.assertTrue(run["awaiting"])
            self.assertEqual(run["count"], 0)
            entry = self.req("hub/plus/reviews")[0]
            p = dict(owner=entry["owner"], run=entry["run"], approve=approved)
            self.req("hub/plus/reviews", p)
            self.req("hub/plus/reviews", p, 409)
            result = self.req("hub/graphs")["runs"][0]
            self.assertTrue(result["done"])
            self.assertEqual(result["count"], int(approved))

    def test_service_review_requires_every_effect(self):
        g = dict(id="case", name="actions", approval=True, nodes=[
            dict(id="a", kind="task", text="점검표", next="b"),
            dict(id="b", kind="alert", text="알림"),
        ])
        rev = self.req("hub/graphs", dict(graphs=[g]), method="PUT")["revision"]
        self.req("hub/graphs/case", dict(revision=rev))
        entry = self.req("hub/plus/reviews")[0]
        self.assertEqual([r["kind"] for r in entry["effects"]], ["task", "alert"])
        self.assertNotIn("점검표", str(entry))
        decision = dict(owner=entry["owner"], run=entry["run"], approve=True)
        self.req("hub/plus/reviews", dict(decision, reviewed=["a"]), 409)
        self.assertTrue(self.req("hub/graphs")["runs"][0]["awaiting"])
        self.req("hub/plus/reviews", dict(decision, reviewed=["b", "a"]))
        first = self.req("hub/graphs")["runs"][0]
        self.assertFalse(first["awaiting"])
        # The scheduler yields after each side effect.
        plus.automata.process(entry["owner"], time.time())
        result = self.req("hub/graphs")["runs"][0]
        self.assertTrue(result["done"])
        self.assertEqual(result["count"], 2)

    def test_fleet_dates_and_revision(self):
        path = "hub/wave/fleet"
        old = self.req(path)
        item = dict(id="server", name="NAS", installed="2026-02-03", visits=[
            dict(day="2026-03-12", id="part", kind="부품 교체", note="disk")])
        self.req(path, dict(old, equipment=[dict(item, due="2024-03-11")]), 422, "PUT")
        self.req(path, dict(old, equipment=[item]), method="PUT")
        self.assertEqual(self.req(path)["equipment"][0]["visits"], item["visits"])
        self.req(path, old, 409, "PUT")

    def test_argo_inspection_keeps_deployment_dates(self):
        from app.modules.hub.integrations import inspections
        from unittest.mock import patch
        history = [dict(revision="abc", deployedAt="2026-10-03T09:30:00Z")]
        record = dict(metadata=dict(name="app"), status=dict(history=history))
        with patch.object(inspections, "get", return_value=dict(items=[record])):
            result = inspections.inspect_service(None, "argocd", {}, Mock(question=""))
            self.assertEqual(result["deployments"][0], dict(app="app", at=history[0]["deployedAt"], revision="abc"))
            self.assertFalse(inspections.inspect_service(None, "argocd", {}, Mock(question="other"))["rows"])

    def test_preferences_rules_and_limits(self):
        opt = self.req("hub/plus")["prefs"]
        opt["rules"] = {
            "a": {
                "source": "메일",
                "contains": "보고",
                "folder": "업무",
                "action": "할 일",
            }
        }
        opt["rules"]["0"] = {**opt["rules"]["a"], "priority": 1, "action": "보관"}
        opt["skins"] = {"기본": {"color": "#aabbcc"}}
        opt["retention"] = {"inbox": 1, "activity": 7}
        self.req("hub/plus", opt, method="PUT")
        self.req("hub/plus", opt, 409, method="PUT")
        with SessionLocal.begin() as db:
            uid = db.scalar(select(User.id))
            db.add(DockEvent(user_id=uid, kind="activity", at=1, message="expired"))
            plus.ingest(db, uid, "메일", ["보고 1", "ignored", "보고 1"])
        self.assertEqual(len(self.req("hub/plus/inbox")), 1)
        with SessionLocal.begin() as db:
            plus.maintain(db, db.get(DockRecord, (uid, "plus")), time.time() + 100000)
            self.assertEqual(
                len(
                    list(
                        db.scalars(select(TodayTask).where(TodayTask.name == "보고 1"))
                    )
                ),
                1,
            )
            self.assertIsNone(
                db.scalar(select(DockEvent.id).where(DockEvent.message == "expired"))
            )
        self.assertFalse(self.req("hub/plus/inbox"))
        self.assertTrue(
            self.req("hub/plus/qr", dict(url="https://example.org"))[
                "image"
            ].startswith("data:image/png")
        )
        self.req("hub/plus/qr", dict(url="javascript:bad"), 422)
        self.req(
            "hub/plus",
            dict(backups={"a": "https://user:secret@example.org"}),
            422,
            method="PUT",
        )

    def test_market_no_connection(self):
        server = self.connect("nexus", scope="viewer")
        d = self.req("dashboard/layout")
        w = dict(
            title="Nexus",
            widget_type="custom.canvas",
            layout=dict(x=0, y=0, w=5, h=4),
            config=dict(
                blocks=[dict(kind="nexus", server=server, label="전체", field="repos")]
            ),
        )
        result = self.req(
            "dashboard/layout", dict(revision=d["revision"], widgets=[w]), method="PUT"
        )
        key = result["widgets"][0]["id"]
        self.req("hub/plus/market", dict(widget=key))
        data = self.req("hub/plus/market")
        self.assertEqual(data[0]["blocks"][0]["field"], "repos")
        self.assertNotIn(server, str(data))
        self.req("hub/plus/market", dict(widget=key,release="둘째 판"))
        published=self.req("hub/plus/market/"+key)
        self.assertEqual(len(published),2)
        self.assertNotEqual(published[0]["version"],published[1]["version"])
        self.assertEqual(published[0]["release"],"둘째 판")
        self.assertNotIn(server,str(published))
        self.assertNotIn("versions",self.req("hub/plus/market")[0])
        self.req("hub/plus/market/" + key, method="DELETE")
        self.assertEqual(self.req("hub/plus/market"), [])

    def test_analysis_and_coverage(self):
        now = time.time()
        data = plus.deviation(
            Mock(
                config={"name": "cpu"},
                state={"value": 75},
                history={
                    "month": [[now - 604800, 50, 2, 2], [now - 1209600, 100, 4, 4]]
                },
            ),
            timezone.utc,
            now,
        )
        self.assertEqual(data["delta"], 200)
        c = Mock(secret="never")
        c.get.return_value = {
            "data": [
                {"backup-id": 11, "backup-type": "vm", "backup-time": t}
                for t in (321, 100)
            ]
        }
        v = remote.perform(
            c, "pbs", {"scope": "test"}, remote.Action(action="coverage", item="main")
        )
        self.assertEqual(v["copies"], {"vm/11": 321})
        with self.assertRaises(remote.ServiceError):
            remote.perform(
                c,
                "pbs",
                {"scope": "test"},
                remote.Action(action="coverage", item="../bad"),
            )
