import base64
from unittest import TestCase
from unittest.mock import MagicMock, patch

import test_bridge
from app.integrations.transport import Client
from app.modules.hub.integrations.endpoints import collect, explore, mutate
from app.modules.hub.infrastructure.remote import Action
from app.modules.hub.automation.linkup import numeric
from fastapi import HTTPException


class LinkupTests(TestCase):
    setUp = test_bridge.BridgeTests.setUp
    setup_owner = test_bridge.BridgeTests.setup_owner
    tearDown = test_bridge.BridgeTests.tearDown
    connect = test_bridge.BridgeTests.connect
    req = test_bridge.BridgeTests.req

    def test_books(self):
        path = "hub/wave/linkup"
        b = dict(id="1", name="n", link="b", auto=True, target="demo", server="s")
        self.req(path, dict(bindings=[b, b]), 422, "PUT")
        ok = self.req(path, dict(bindings=[b]), method="PUT")
        self.assertEqual(self.req(path), ok)
        self.req(path, dict(bindings=[]), 409, "PUT")
        path = "hub/wave/operations-map"
        a = dict(id="a", name="db", kind="DB")
        z = dict(id="z", name="ui", kind="프록시", needs=["a"])
        unit = dict(id="u", name="u", rack="lab", size=2, bottom=1, watts=10, temp=23)
        self.req(path, dict(nodes=[dict(a, needs=["z"]), z]), 422, "PUT")
        self.req(path, dict(rack=[unit, dict(unit, id="v", bottom=2)]), 422, "PUT")
        self.req(path, dict(nodes=[a, z], rack=[unit]), method="PUT")
        self.req(
            "hub/wave/config-history",
            dict(versions=[dict(id="f", name="env", at=1, content="a=1")]),
            method="PUT",
        )

        self.req(
            "hub/wave/config-history",
            dict(versions=[dict(id="f", name="env", at=1, content="TOKEN = fake")]),
            422,
            "PUT",
        )

    def test_manifest(self):
        body = dict(source='{"skin":{"radius":20}}')
        review = self.req("hub/wave/manifest", body)
        self.assertTrue(review["diff"])
        self.assertIsNone(self.req("hub/wave/dock")["skin"])
        self.req("hub/wave/manifest", dict(body, digest=review["digest"]))
        self.assertEqual(self.req("hub/wave/dock")["skin"]["radius"], 20)
        frame = dict(
            pages=["top"], parts=[dict(id="dial", kind="dial", x=0, y=0, w=80, h=25)]
        )
        body = dict(
            frame,
            sizes={"small": frame},
            rule=dict(warn=50, error=80, screens={"주의": 0}),
            repeat=0,
        )
        self.req("hub/wave/validate-design", body)
        body["rule"]["warn"] = 95
        self.req("hub/wave/validate-design", body, 422)

    def test_live_providers(self):
        for k, scope, response, key, num in [
            ("netbird", "", [dict(connected=True, ip="10.0.0.1")], "online", 1),
            (
                "cnpg",
                "db",
                dict(
                    items=[
                        dict(
                            metadata=dict(name="db"),
                            spec=dict(instances=3),
                            status=dict(
                                currentPrimary="a",
                                readyInstances=3,
                                instancesStatus=dict(healthy=["a", "b", "c"]),
                            ),
                        )
                    ]
                ),
                "replicas",
                2,
            ),
            (
                "keycloak",
                "master",
                [dict(clientId="console", active="3", offline="1")],
                "active",
                3,
            ),
            (
                "wakapi",
                "",
                dict(data=dict(total_seconds=3600, projects=[])),
                "hours",
                1,
            ),
            (
                "changedetection",
                "",
                {"a" * 32: dict(title="test", last_changed=100, viewed=False)},
                "watches",
                1,
            ),
        ]:
            with (
                self.subTest(kind=k),
                patch.object(Client, "get", return_value=response),
            ):
                server = self.connect(k, scope=scope)
                path = "hub/remote/" + server
                data = self.req(path, dict(action="explore"))
                self.assertEqual(data["metrics"][key], num)
                self.assertNotIn("fixture-only", str(data))
                self.assertEqual(
                    self.req("integrations/" + k + "/" + server + "/refresh", {})[
                        "metrics"
                    ][key],
                    num,
                )
                self.assertEqual(
                    next(
                        r for r in self.req("hub/feed")["services"] if r["id"] == server
                    )["metrics"][key],
                    num,
                )
                if k == "changedetection":
                    response["a" * 32]["last_changed"] = 101
                    self.req(path, dict(action="explore"))
                    self.req(path, dict(action="explore"))
                    self.assertEqual(
                        sum(
                            "웹 감시 변경" in x["message"]
                            for x in self.req("hub/feed")["events"]
                        ),
                        1,
                    )

    def test_control(self):
        with (
            patch.object(Client, "get", return_value=dict(state="off")),
            patch.object(Client, "exchange", return_value=[]) as send,
        ):
            server = self.connect("homeassistant", scope="switch.lamp", manage=True)
            path = "hub/remote/" + server
            data = self.req(path, dict(action="explore"))
            op = dict(
                action="operate",
                item="switch.lamp",
                question="on",
                revision=data["revision"],
                confirm="테스트",
            )
            self.req(path, dict(op, revision="old"), 403)
            self.req(path, dict(op, item="switch.different"), 422)
            self.req(path, dict(op, question="unknown"), 422)
            send.assert_not_called()
            self.req(path, op)
            self.assertEqual(send.call_args.args[0], "/api/services/switch/turn_on")
            disabled = self.connect("immich")
            self.req("hub/remote/" + disabled, dict(action="dropfile"), 403)


class ConnectorTests(TestCase):
    def test_summary(self):
        self.assertEqual(
            numeric(
                {
                    "x": dict(at=1, data=dict(metrics={"a": 8, "secret": "hidden"})),
                    "y": dict(at=2, data=dict(metrics={"a": 7})),
                }
            ),
            {"a": 7},
        )
        c = MagicMock(secret="test")
        c.get.return_value = dict(
            results=[
                dict(title="x", url="javascript:alert()"),
                dict(title="y", url="https://example.org"),
            ]
        )
        self.assertEqual(len(collect(c, "searxng", {}, "foo")["items"]), 1)
        g = collect(
            c,
            "guacamole",
            dict(scope="mysql/1", base_url="https://example.org/guacamole"),
        )
        self.assertTrue(g["items"][0]["url"].endswith("/#/client/MQBjAG15c3Fs"))
        c.get.return_value = dict(tag_name="v3", body="notes")
        self.assertEqual(
            explore(c, "github", dict(scope="a/b"), Action(action="explore"))["tag"],
            "v3",
        )

    def test_kube(self):
        c = MagicMock(secret="test")

        def many(*items):
            return dict(items=list(items), metadata={})

        def row(name, ns="test", **kw):
            return dict(
                metadata=dict(name=name, namespace=ns, labels={"app": "dock"}), **kw
            )

        c.get.side_effect = [
            many(row("pod", status=dict(phase="Running"))),
            many(
                row("svc", spec=dict(selector=dict(app="dock"))),
                row("other", "dev", spec=dict(selector=dict(app="dock"))),
            ),
            many(row("deploy", spec=dict(selector=dict(matchLabels=dict(app="dock"))))),
        ]
        p = explore(c, "kubernetes", dict(scope="test"), Action(action="explore"))[
            "items"
        ][0]
        self.assertEqual(p["deploy"], ["deploy"])
        self.assertEqual(p["services"], ["svc"])

    def test_uploads(self):
        c = MagicMock(secret="test")
        png = b"\x89PNG\r\n\x1a\n"

        def upload(k, data):
            return mutate(
                c,
                k,
                {},
                Action(
                    action="dropfile",
                    item="test.file",
                    payload=base64.b64encode(data).decode(),
                ),
            )

        with self.assertRaises(HTTPException):
            upload("immich", b"bad")
        c.get.return_value = {"major": 3}
        upload("immich", png)
        self.assertNotIn(b"deviceId", c.exchange.call_args.kwargs["body"])
        c.get.return_value = {"major": 2}
        upload("immich", png)
        self.assertIn(b"deviceId", c.exchange.call_args.kwargs["body"])
        self.assertIn(b"assetData", c.exchange.call_args.kwargs["body"])
        c.exchange.return_value = png
        self.assertEqual(upload("stirlingpdf", b"%PDF-1.7"), png)
        self.assertIn(b"fileInput", c.exchange.call_args.kwargs["body"])
        c.get.return_value = [dict(id="kb", name="My docs")]
        c.exchange.side_effect = [dict(id="file"), {}]
        mutate(c, "openwebui", {}, Action(action="attach", item="kb", context="# Dock"))
        self.assertEqual(c.exchange.call_args.args[0], "/api/v1/knowledge/kb/file/add")
