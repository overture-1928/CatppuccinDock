import json
from unittest import TestCase
from unittest.mock import MagicMock, patch
import test_bridge
from app.modules.hub.automation import jobfile
from app.modules.hub.integrations.unified import Replay, simulate, deviation
from app.modules.hub.integrations.unified_sources import metadata, dashboard, mcp
from app.modules.hub.infrastructure.remote import Action
from app.db.session import SessionLocal
from app.db.models import DockRecord, DockProbe
from sqlalchemy import select
from app.integrations.transport import Client


class UnifiedTests(TestCase):
    setUp = test_bridge.BridgeTests.setUp
    setup_owner = test_bridge.BridgeTests.setup_owner
    tearDown = test_bridge.BridgeTests.tearDown
    req = test_bridge.BridgeTests.req
    connect = test_bridge.BridgeTests.connect

    def test_books(self):
        path = "hub/wave/linkup"
        service = dict(
            id="a",
            name="Media",
            link="b",
            servers=["x"],
            assets=["s"],
            widgets=["w"],
            preview=True,
        )
        d = dict(
            id="d",
            name="work",
            automatic=True,
            start="21:00",
            end="05:00",
            tiles=["music"],
        )
        self.req(path, dict(profiles=[service, dict(service, id="c")]), 422, "PUT")
        self.req(path, dict(desktops=[dict(d, end="")]), 422, "PUT")
        b = self.req(path, dict(profiles=[service], desktops=[d]), method="PUT")
        self.assertEqual(self.req(path), b)
        group = dict(
            id="comp",
            name="test",
            design=dict(
                pages=["Main"],
                parts=[dict(id="box", kind="value", x=0, y=0, w=40, h=60)],
            ),
        )
        self.assertEqual(
            self.req("hub/wave/parts", dict(groups=[group]), method="PUT")["groups"][0][
                "id"
            ],
            "comp",
        )

    def test_capacity(self):
        path = "hub/wave/capacity"
        p = dict(id="a", name="pool", cpu=2, ram=6, disk=12)
        a = dict(p, pool="a", start="2026-02-01T00:00", end="2026-02-03T00:00")
        b = dict(a, id="b", start="2026-02-02T00:00", end="2026-02-04T00:00")
        self.req(path, dict(pools=[p], holds=[a, b]), 422, "PUT")
        b["start"] = a["end"]
        self.req(path, dict(pools=[p], holds=[a, b]), method="PUT")
        self.req(path, dict(pools=[p]), 409, "PUT")

    def test_versions(self):
        path = "hub/wave/packages"
        doc = dict(format="dock-widgets-1", slots=[], widgets=[dict(title="A")])

        def save(d, rev="", code=200):
            return self.req(
                path, dict(name="test", source=json.dumps(d), revision=rev), code
            )

        save(dict(doc, token="secret"), code=422)
        a = save(doc)
        save(doc, a["revision"], 409)
        b = save(dict(doc, skin={}), a["revision"])
        self.assertEqual([v["version"] for v in b["items"]], [2, 1])
        self.assertEqual(
            len(
                self.req(
                    path + "/" + b["items"][0]["id"] + "?revision=" + b["revision"],
                    method="DELETE",
                )["items"]
            ),
            1,
        )

    def test_spec(self):
        path = "hub/wave/spec"
        doc = dict(
            kind="compose",
            source="services:\n  web:\n    image: app:v2\n    environment:\n      DB_KEY: sensitive",
        )
        out = self.req(path, doc)
        self.assertNotIn("sensitive", str(out))
        self.assertEqual(out["items"][0]["keys"], ["DB_KEY"])
        self.req(path, dict(doc, source="services: &a [*a]"), 422)
        self.req(
            path,
            dict(
                kind="kubernetes",
                source="kind: Pod\nspec:\n  containers:\n  - name: worker\n    image: app",
            ),
        )

    def test_jobs(self):
        path = "hub/wave/jobs"
        step = dict(
            id="b" * 64,
            name="web",
            state="running",
            image="nginx",
            service="web",
            project="demo",
        )
        response = dict(controls=True, rows=[step], revision="a")
        body = dict(
            server="s", name="demo", action="restart", items=[step["id"]], revision="a"
        )
        with patch.object(jobfile, "execute_request", return_value=response) as execute:
            j = self.req(path, body)
            target = path + "/" + j["id"]
            self.req(target, dict(action="approve", confirm="no"), 409)
            jobfile.tick()
            self.assertEqual(execute.call_count, 1)
            self.req(target, dict(action="approve", confirm="demo"))
            jobfile.tick()
            jobfile.tick()
            self.assertEqual(execute.call_count, 2)
            self.assertEqual(execute.call_args.args[1].confirm, "web")
            self.assertEqual(self.req(path)["items"][0]["state"], "complete")
            j = self.req(path, body)
            self.req(path + "/" + j["id"], dict(action="cancel"))
            jobfile.tick()
            self.assertEqual(execute.call_count, 3)
            with SessionLocal.begin() as db:
                owner = db.scalar(
                    select(DockRecord.user_id).where(DockRecord.key == jobfile.QUEUE)
                )
                db.add(
                    DockProbe(
                        id="p", user_id=owner, config={"name": "stalled"}, state={}
                    )
                )
            j = self.req(path, dict(body, probe="p"))
            self.req(path + "/" + j["id"], dict(action="approve", confirm="demo"))
            import time

            with SessionLocal.begin() as db:
                db.get(DockProbe, "p").state = {"active": True, "at": time.time()}
            jobfile.tick()
            jobfile.tick()
            self.assertEqual(execute.call_count, 5)
            self.assertEqual(self.req(path)["items"][0]["state"], "armed")

    def test_automatic_alert(self):
        from app.modules.hub.integrations.unified import learn

        c = MagicMock(id="s", user_id=1, config={"name": "server"})
        db = MagicMock()
        db.get.return_value.data = {
            "signals": [dict(server="s", field="latency", threshold=3.5)]
        }
        series = {str(n): {"latency": [1, 1]} for n in range(8)}
        series["8"] = {"latency": [100, 1]}
        with patch("app.modules.hub.worker.event") as send:
            state = learn(db, c, series, "8", {})
            self.assertEqual(learn(db, c, series, "8", state), state)
            self.assertEqual(send.call_count, 1)

    def test_control_rechecks_server_revision(self):
        key = self.connect("docker", manage=True, bearer=True)
        path = "hub/wave/jobs"
        cid = "b" * 64
        with (
            patch.object(
                Client,
                "get",
                return_value=[{"Id": cid, "Names": ["/web"], "State": "running"}],
            ),
            patch.object(Client, "exchange") as send,
        ):
            info = self.req("hub/remote/" + key, dict(action="containers"))
            plan = dict(
                server=key,
                name="demo",
                action="restart",
                items=[cid],
                revision=info["revision"],
            )
            job = self.req(path, plan)
            self.req(path + "/" + job["id"], dict(action="approve", confirm="demo"))
            from app.db.models import ServiceIntegration

            with SessionLocal.begin() as db:
                db.get(ServiceIntegration, key).revision = "updated"
            jobfile.tick()
            self.assertEqual(self.req(path)["items"][0]["state"], "failed")
            send.assert_not_called()

    def test_device_widgets(self):
        key = self.connect("homeassistant", scope="light.lounge", manage=True)
        widget = dict(
            title="Lights",
            widget_type="custom.canvas",
            layout=dict(x=0, y=0, w=6, h=5),
            config=dict(
                blocks=[
                    dict(server=key, kind="homeassistant", field="value", label="light")
                ],
                free=dict(
                    width=480,
                    height=84,
                    pages=["home"],
                    parts=[
                        dict(
                            id="part0",
                            kind="switch",
                            index=0,
                            label="Living room",
                            x=8,
                            y=8,
                            w=220,
                            h=60,
                        )
                    ],
                ),
            ),
        )
        doc = dict(source=json.dumps(dict(widgets=[widget])))
        preview = self.req("hub/wave/manifest", doc)
        self.req("hub/wave/manifest", dict(doc, digest=preview["digest"]))
        with patch.object(Client, "exchange", return_value=[]) as send:
            p = "hub/remote/" + key
            req = dict(action="invoke", item="11:22:33:44:55:66", confirm="테스트")
            self.req(p, req, 403)
            send.assert_not_called()
            caps = self.req(p, dict(action="explore", question="capabilities"))
            self.req(p, dict(req, revision=caps["revision"]))
            self.assertEqual(
                send.call_args.args[0], "/api/services/wake_on_lan/send_magic_packet"
            )

    def test_connections(self):
        self.connect("mcp", manage=True)
        self.connect("openbao", scope="kv/demo")
        key = self.connect("jsonapi", scope="a", bearer=True)
        with patch.object(
            Client, "get", return_value=dict(a=1, b={"c": 3}, token=40, t="ignore")
        ):
            out = self.req("hub/remote/" + key, dict(action="dashboard"))
            self.assertEqual(
                out["items"], [dict(name="a", value=1), dict(name="b.c", value=3)]
            )
        w = dict(
            title="demo",
            widget_type="hub.fields",
            layout=dict(x=0, y=0, w=6, h=4),
            config={"server": key, "fields": [dict(name="A", path="a")]},
        )
        doc = dict(source=json.dumps(dict(widgets=[w])))
        preview = self.req("hub/wave/manifest", doc)
        self.req("hub/wave/manifest", dict(doc, digest=preview["digest"]))


class Providers(TestCase):
    def test_metadata(self):
        c = MagicMock(secret="hidden")
        c.get.side_effect = [
            {
                "data": {
                    "current_version": 2,
                    "updated_time": "now",
                    "custom_metadata": {"field": "private"},
                }
            },
            {"data": {"ttl": 50}},
        ]
        out = metadata(c, "kv/demo")
        self.assertNotIn("private", str(out))
        self.assertEqual(c.get.call_args_list[0].args[0], "/v1/kv/metadata/demo")

    def test_mcp(self):
        c = MagicMock(secret="hidden")
        r = c.response.return_value.__enter__.return_value
        r.status = 200
        r.getheader.return_value = ""
        r.read.side_effect = [
            json.dumps(dict(id=i, result=v)).encode()
            for i, v in [
                (1, dict(protocolVersion="2025-06-18", capabilities={"tools": {}})),
                (3, dict(tools=[dict(name="check")])),
                (4, dict(content=[dict(text="ok")])),
            ]
        ]
        self.assertEqual(
            mcp(c, Action(action="invoke", item="check"), True)["text"], "ok"
        )

    def test_sources(self):
        c = MagicMock(secret="hidden")
        c.get.return_value = dict(
            dashboard=dict(title="cpu", panels=[dict(id=1, targets=[dict(expr="up")])])
        )
        self.assertEqual(
            dashboard(c, "grafana", {"scope": "uid"}, Action(action="dashboard"))[
                "items"
            ][0]["expr"],
            "up",
        )
        c.get.return_value = dict(
            data=[dict(remote="one", resources=[dict(name="db", status="running")])]
        )
        self.assertEqual(
            dashboard(c, "pdm", {"scope": "a"}, Action(action="dashboard"))["items"][0][
                "cluster"
            ],
            "one",
        )

    def test_simulation(self):
        g = {
            "id": "a",
            "name": "test",
            "nodes": [
                dict(id="i", kind="if", number=10, next="z"),
                dict(id="z", kind="alert", text="test"),
            ],
        }
        p = Replay(graph=g, server="s", field="cpu", cooldown=4000)
        run = simulate(p, [(0, 8), (3600, 30), (7200, 41)])["items"]
        self.assertEqual([v["skip"] for v in run], [False, False, True])
        self.assertGreater(deviation([3] * 8 + [300])["score"], 3.5)
