import io
import json
import unittest
from unittest.mock import Mock, patch
from xml.etree.ElementTree import fromstring
from zipfile import ZipFile

import test_bridge
from app.modules.hub.content.forge import merge
from app.modules.sources.adapters import ADAPTERS, FIELDS
from app.modules.sources.extended import read_extended
from fastapi import HTTPException


class Forge(unittest.TestCase):
    setUp = test_bridge.BridgeTests.setUp
    tearDown = test_bridge.BridgeTests.tearDown
    setup_owner = test_bridge.BridgeTests.setup_owner
    req = test_bridge.BridgeTests.req

    def test_build_and_clip(self):
        path = "hub/forge"
        d = self.req(path)
        d["apps"] = [
            dict(
                name="수량",
                id="count",
                view="cards",
                fields=[
                    dict(id="q", name="수량", type="number"),
                    dict(id="v", name="금액", type="formula", option="A*100"),
                ],
                rows=[dict(id="one", values=dict(q="17"))],
            )
        ]
        result = self.req(path, d, method="PUT")
        self.req(path, d, 409, "PUT")
        self.assertEqual(result, self.req(path))
        result["apps"][0]["fields"][1]["option"] = "B+2"
        self.req(path, result, 422, "PUT")
        self.assertIsInstance(self.req(path + "/index"), list)

    def test_files(self):
        from test_auth import HEADERS

        data = b"private file"
        res = self.client.post(
            "/api/hub/forge/files?name=export.txt&album=desk",
            headers=HEADERS,
            content=data,
        )
        self.assertEqual(res.status_code, 200, res.text)
        path = "hub/forge/files/" + res.json()["id"]
        self.assertEqual(self.req("hub/forge/files")[0]["size"], len(data))
        self.assertEqual(self.client.get("/api/" + path).content, data)
        self.req(path, method="DELETE")
        self.req(path, code=404)
        self.assertEqual(self.req("hub/forge/files"), [])

    def test_durable_condition_delay_and_retry(self):
        from app.db.models import DockProbe, User
        from app.db.session import SessionLocal
        from app.modules.hub.automation.automata import process

        with SessionLocal.begin() as db:
            uid = db.query(User).first().id
            db.add(
                DockProbe(
                    id="cpu",
                    user_id=uid,
                    config={},
                    state={"value": 95, "active": True},
                )
            )
        g = dict(
            id="load",
            name="high",
            trigger="cpu",
            nodes=[
                dict(id="x", kind="wait", number=90, next="y"),
                dict(id="y", kind="discord", text="high", retries=1),
            ],
        )
        self.req("hub/graphs", dict(graphs=[g]), method="PUT")
        process(uid, 400)
        process(uid, 480)
        current = self.req("hub/graphs")["runs"]
        self.assertEqual(len(current), 1)
        self.assertEqual(current[0]["due"], 490)
        process(uid, 500)
        self.assertEqual(self.req("hub/graphs")["runs"][0]["attempt"], 1)
        process(uid, 540)
        self.assertTrue(self.req("hub/graphs")["runs"][0]["error"])
        process(uid, 600)
        self.assertEqual(len(self.req("hub/graphs")["runs"]), 1)

    def test_model_modes_and_permissions(self):
        key = test_bridge.BridgeTests.connect(self, "ollama", bearer=True)
        g = dict(
            id="gate",
            name="model",
            server=key,
            model="cpu",
            nodes=[dict(id="x", kind="ai", text="value {value}")],
        )
        self.req("hub/graphs", dict(graphs=[g]), 422, "PUT")
        cfg = self.req("hub/ai")["settings"]
        cfg["scopes"] = ["servers"]
        self.req("hub/ai", cfg, method="PUT")
        revision = self.req("hub/graphs", dict(graphs=[g]), method="PUT")["revision"]
        with patch(
            "app.modules.hub.content.assistant.prompt", return_value=("answer", 42, 10, False)
        ) as prompt:
            for mode in ("app", "flow", "routines", "weekly", "monthly"):
                reply = self.req(
                    "hub/ai/ask",
                    dict(
                        server=key, thread="t", model="cpu", question="test", mode=mode
                    ),
                )
                self.assertEqual(reply["text"], "answer")
            self.req("hub/graphs/gate", dict(revision=revision, value=80))
            self.assertEqual(prompt.call_count, 6)
            cfg["scopes"] = []
            self.req("hub/ai", cfg, method="PUT")
            result = self.req("hub/graphs/gate", dict(revision=revision, value=90))
            self.assertIn("error", result["runs"][0])
            self.assertEqual(prompt.call_count, 6)

    def test_watch_only_fields(self):
        key = test_bridge.BridgeTests.connect(self, "docker", bearer=True)
        with patch("app.integrations.transport.Client.get") as get:
            get.side_effect = [
                [dict(Id="a" * 64, Names=["/api"], Image="app:v1", State="running")],
                {"HostConfig": {"Memory": 512}, "Config": {"Env": ["PRIVATE"]}},
            ]
            data = self.req("hub/forge/watch/" + key, dict(enabled=True, capture=True))
            self.assertEqual(data[key]["records"][0]["data"]["rows"][0]["memory"], 512)
            self.assertNotIn("PRIVATE", str(data))
        self.req("hub/forge/watch/" + key, dict(enabled=False))

    def test_graph(self):
        path = "hub/graphs"
        g = dict(
            id="one",
            name="test",
            nodes=[
                dict(id="n", kind="if", number=50, next="r"),
                dict(id="r", kind="repeat", number=2, next="s", no="t"),
                dict(id="s", kind="set", key="amount", number=4, next="r"),
                dict(id="t", kind="alert", text="result {amount}"),
            ],
        )
        p = self.req(path, dict(graphs=[g]), method="PUT")
        trace = self.req(path + "/test/preview", dict(graph=g, value=80))[0]["trace"]
        self.assertEqual(trace[-1]["text"], "result 4")
        self.assertEqual(
            len(self.req(path + "/test/preview", dict(graph=g, value=40))[0]["trace"]),
            1,
        )
        r = self.req(path + "/one", dict(revision=p["revision"], value=80))["runs"][0]
        self.assertTrue(r["done"])
        self.assertEqual(r["trace"][-1]["text"], "result 4")
        g["nodes"][0]["next"] = "absent"
        self.req(path, dict(graphs=[g], revision=p["revision"]), 422, "PUT")

    def test_collab(self):
        room = self.req(
            "hub/rooms",
            dict(title="live", entries=[dict(title="공동", kind="메모", detail="abc")]),
        )
        path = f"hub/forge/live/{room['owner']}/{room['key']}"
        p = dict(index=0, base="abc", title="공동")
        self.req(path, {**p, "text": "abcz"}, method="PUT")
        r = self.req(path, {**p, "text": "qabc"}, method="PUT")
        self.assertEqual(r["entries"][0]["detail"], "qabcz")
        with self.assertRaises(HTTPException):
            merge("x", "y", "z")

    def test_restore(self):
        d = self.req("backups/export", dict(include_apps=True, include_today=True))
        result = self.req("hub/forge/read/restore", dict(document=d, password=""))
        self.assertGreater(result["bookmarks"], 0)
        self.assertEqual(
            self.req("backups/export", dict(include_apps=True, include_today=True))[
                "tabs"
            ],
            d["tabs"],
        )
        self.req("hub/forge/read/restore", dict(document={}, password=""), 422)

    def test_newtab(self):
        content = self.client.get("/api/hub/extension?newtab=true")
        self.assertEqual(content.status_code, 200)
        with ZipFile(io.BytesIO(content.content)) as z:
            self.assertIn("start.js", z.namelist())
            self.assertIn("chrome_url_overrides", json.loads(z.read("manifest.json")))

    def test_extension_from_reproducible_source_archive(self):
        import os
        from pathlib import Path
        from tempfile import TemporaryDirectory

        from app.modules.hub.workspace import operations

        source = Path(operations.__file__).parent / "extension"
        with TemporaryDirectory() as folder:
            directory = Path(folder) / "extension"
            directory.mkdir()
            for asset in source.iterdir():
                if asset.is_file():
                    target = directory / asset.name
                    target.write_bytes(asset.read_bytes())
                    os.utime(target, (0, 0))
            with patch.object(operations, "__file__", str(directory.parent / "operations.py")):
                for newtab in (False, True):
                    with self.subTest(newtab=newtab):
                        res = self.client.get("/api/hub/extension", params={"newtab": newtab})
                        self.assertEqual(res.status_code, 200)
                        with ZipFile(io.BytesIO(res.content)) as archive:
                            self.assertIsNone(archive.testzip())
                            self.assertEqual(archive.read("popup.js"), (source / "popup.js").read_bytes())
                            manifest = json.loads(archive.read("manifest.json"))
                            self.assertEqual("chrome_url_overrides" in manifest, newtab)
                            self.assertEqual("start.html" in archive.namelist(), newtab)
                            self.assertEqual("start.js" in archive.namelist(), newtab)


class Readers(unittest.TestCase):
    def test_adapters(self):
        cases = dict(
            vcenter=[dict(power_state="POWERED_ON", name="vm")],
            incus=dict(metadata=[dict(name="a", status="Running")]),
            xcp=[dict(name_label="a", power_state="Running")],
            unraid=dict(
                data=dict(
                    array=dict(
                        disks=[dict(name="disk1", status="DISK_OK")], state="STARTED"
                    )
                )
            ),
            synology=dict(
                data=dict(
                    cpu=dict(user_load=14, system_load=5), memory=dict(real_usage=4)
                )
            ),
            qnap=fromstring("<root><cpu_usage>33%</cpu_usage></root>"),
            zabbix=dict(result=[dict(name="warn", severity=5)]),
            sonar=dict(component=dict(measures=[dict(metric="ncloc", value="54")])),
            sentry=[dict(title="error", count="3")],
            bookstack=dict(total=3, data=[dict(name="book")]),
            outline=dict(data=[dict(title="doc")]),
            esphome=dict(configured=[dict(name="lamp")]),
            nodered=dict(flows=[dict(type="tab", label="x", password="private")]),
            imap={},
        )
        self.assertEqual(
            set(cases), {k for k, v in ADAPTERS.items() if v is read_extended}
        )
        for k, sample in cases.items():
            with (
                self.subTest(k=k),
                patch(
                    "app.modules.sources.extended.mail",
                    return_value=({"total": 1, "unseen": 0}, []),
                ),
            ):
                c = Mock(secret="token")
                c.get.return_value = c.exchange.return_value = sample
                result = ADAPTERS[k](c, dict(platform=k, scope="test"), {})
                self.assertTrue(set(result["metrics"]) <= FIELDS[k])
                self.assertNotIn("private", str(result))
