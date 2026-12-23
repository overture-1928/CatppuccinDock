import unittest
from unittest.mock import patch
import test_bridge
from app.integrations.transport import Client
from app.modules.hub.workspace.studio import field_paths
from app.modules.custom.module import Canvas
from app.modules.sources.platforms import transmission


class Nova(unittest.TestCase):
    setUp = test_bridge.BridgeTests.setUp
    tearDown = test_bridge.BridgeTests.tearDown
    setup_owner = test_bridge.BridgeTests.setup_owner
    req = test_bridge.BridgeTests.req
    connect = test_bridge.BridgeTests.connect

    def test_studio(self):
        cfg = self.req("hub/studio")
        cfg["groups"] = [
            {"name": "test", "tabs": [{"url": "https://example.org", "title": "A"}]}
        ]
        self.req("hub/studio", cfg, method="PUT")
        self.req("hub/studio", cfg, 409, "PUT")
        self.assertEqual(self.req("hub/studio")["groups"][0]["name"], "test")
        self.req("hub/studio/devices", dict(device="desk", name="PC"))
        self.req(
            "hub/studio/devices",
            dict(device="phone", target="desk", command="calendar"),
        )
        self.assertEqual(
            self.req("hub/studio/devices", dict(device="desk", name="PC"))["command"][
                "action"
            ],
            "calendar",
        )
        self.assertIsNone(
            self.req("hub/studio/devices", dict(device="desk", name="PC"))["command"]
        )
        self.req("hub/studio/clipboard", dict(text="draft"))
        self.assertEqual(
            self.req("hub/studio/clipboard", {})["items"][0]["text"], "draft"
        )
        self.assertFalse(self.req("hub/studio/clipboard", {"remove": "all"})["items"])
        a = self.req("workspace/wiki")
        a["records"].append(dict(id="a", title="test", body="body", section="s"))
        b = self.req("workspace/wiki", a, method="PUT")
        b["records"] = []
        self.req("workspace/wiki", b, method="PUT")
        self.assertEqual(
            self.req("hub/studio/versions/app/wiki")["items"][0]["data"][0]["body"],
            "body",
        )

    def test_explicit_memory_alias_and_preflight_route(self):
        key=self.connect("ollama",bearer=True)
        settings=self.req("hub/ai")["settings"]
        settings.update(remember=True,facts=[dict(id="f",text="오스트리아",until="2099-01-01"),dict(id="old",text="expired",until="2001-01-01")],
            terms=[dict(alias="작업방",meaning="연구실")],
            routes={"compare":dict(server=key,model="a",ceiling=0.001)},prices={"ollama/a":[100.0,1.0]})
        self.req("hub/ai",settings,method="PUT")
        body=dict(server=key,thread="t",question="작업방 상태",expand=True,model="a",mode="compare",context="token=hidden",facts=["f"])
        with patch.object(Client,"exchange",return_value=dict(message=dict(content="ok"),prompt_eval_count=5,eval_count=2)) as send:
            view=self.req("hub/ai/preview",body)
            self.assertIn("오스트리아",view["context"])
            self.assertNotIn("hidden",view["context"])
            self.assertIn("연구실",view["question"])
            self.assertGreater(view["cost"],view["cap"])
            self.req("hub/ai/ask",body,403)
            self.req("hub/ai/ask",dict(body,facts=["old"]),409)
            settings["routes"]["compare"]["ceiling"]=2
            self.req("hub/ai",settings,method="PUT")
            self.req("hub/ai/ask",dict(body,model="other"),403)
            self.req("hub/ai/ask",dict(body,digest=view["digest"]),409)
            current=self.req("hub/ai/preview",body)
            send.assert_not_called()
            self.req("hub/ai/ask",dict(body,digest=current["digest"]))
            send.assert_called_once()
        self.assertEqual(self.req("hub/ai")["history"][0]["facts"],["f"])

    def test_assistant(self):
        key = self.connect("ollama", bearer=True)
        self.req(
            "hub/ai/documents",
            dict(title="기록", text="이번 주 서버를 확장하고 있습니다. token=hidden"),
        )
        search = dict(scopes=["documents"], question="서버")
        self.req("hub/ai/search", search, 403)
        cfg = self.req("hub/ai")["settings"]
        cfg.update(
            remember=True,
            scopes=[
                "documents",
                "bookmarks",
                "apps",
                "tasks",
                "servers",
                "events",
                "notes",
                "pages",
            ],
            prices={"ollama/a": [1, 2]},
        )
        self.req("hub/ai", cfg, method="PUT")
        data = self.req("hub/ai/search", {**search, "scopes": cfg["scopes"]})
        self.assertIn("확장", str(data))
        self.assertNotIn("hidden", str(data))
        body = dict(
            server=key, thread="t", question="점검", model="a", context="token=hidden"
        )
        with patch.object(
            Client,
            "exchange",
            return_value=dict(
                message=dict(content="answer"), prompt_eval_count=6, eval_count=1
            ),
        ) as req:
            self.assertEqual(self.req("hub/ai/ask", body)["text"], "answer")
            self.assertNotIn(b"hidden", req.call_args.kwargs["body"])
        state = self.req("hub/ai")
        self.assertEqual(state["history"][0]["text"], "answer")
        self.assertAlmostEqual(state["usage"]["ollama/a"]["cost"], 0.000008)
        self.req("hub/ai", {**cfg, "local": True, "remember": False}, method="PUT")
        self.req("hub/ai/ask", body, 403)
        self.assertFalse(self.req("hub/ai")["history"])

    def test_draft_fields_schedule_and_revocation(self):
        import time
        from datetime import datetime, timezone
        from app.modules.hub.workspace.studio import process
        from app.db.models import ServiceIntegration
        from app.db.session import SessionLocal

        with patch.object(
            Client, "exchange", return_value={"status": {"jobs": 7, "token": "private"}}
        ):
            reply = self.req(
                "hub/studio/fields", dict(name="draft", base_url="https://server.test")
            )
            self.assertEqual(reply["rows"], [dict(name="status.jobs", state="int")])
        server = self.connect("ollama", bearer=True)
        self.connect("jenkins", scope="user")
        now = time.time()
        at = datetime.fromtimestamp(now, timezone.utc).strftime("%H:%M")
        rule = dict(
            id="daily",
            server=server,
            time=at,
            zone="UTC",
            model="m",
            prompt="보고",
            channel="dock",
        )
        self.req("hub/studio", {"rules": [rule]}, 403, "PUT")
        self.req("hub/ai", {"scopes": ["servers"]}, method="PUT")
        self.req("hub/studio", {"rules": [rule]}, method="PUT")
        with SessionLocal() as db:
            uid = db.get(ServiceIntegration, server).user_id
        with patch.object(
            Client, "exchange", return_value={"message": {"content": "정상"}}
        ) as call:
            process(uid, now)
            process(uid, now + 1)
            self.assertEqual(call.call_count, 1)
            self.req("hub/ai", {"scopes": []}, method="PUT")
            process(uid, now + 86400)
            self.assertEqual(call.call_count, 1)
            self.req(
                "hub/ai/ask",
                dict(
                    question="요약",
                    scopes=["servers"],
                    model="m",
                    server=server,
                    thread="t",
                ),
                403,
            )

    def test_devices(self):
        key = self.connect("jenkins", scope="operator", manage=True)
        path = "hub/remote/" + key
        with patch.object(
            Client,
            "exchange",
            return_value={"jobs": [{"name": "demo", "color": "blue"}]},
        ):
            listed = self.req(path, {"action": "device"})
            self.assertEqual(listed["rows"][0]["name"], "demo")
            action = dict(
                action="device",
                item="demo",
                question="build",
                revision=listed["revision"],
            )
            self.req(path, action, 403)
            self.req(path, {**action, "confirm": "테스트"})
        self.assertEqual(
            [r["name"] for r in field_paths({"rows": [{"v": 2, "secret": "token"}]})],
            ["rows.0.v"],
        )
        with patch.object(
            Client,
            "exchange",
            side_effect=[
                "session",
                {"result": "success", "arguments": {"torrents": []}},
            ],
        ) as send:
            self.assertEqual(
                transmission(
                    Client(
                        dict(base_url="https://host.test", allow_private=False), "pass"
                    ),
                    "foo",
                ),
                [],
            )
            self.assertEqual(
                send.call_args.kwargs["headers"]["X-Transmission-Session-Id"], "session"
            )
        Canvas.model_validate(
            {
                "blocks": [
                    dict(
                        kind="text",
                        label="top",
                        page="Main",
                        format="table",
                        content="a|b",
                        jump="Bottom",
                    ),
                    dict(
                        kind="text",
                        label="bottom",
                        page="Bottom",
                        content="x",
                        action="refresh",
                    ),
                ]
            }
        )


class ProviderChecks(unittest.TestCase):
    def test_registered_platform_payloads(self):
        from xml.etree.ElementTree import fromstring
        from app.modules.sources.adapters import ADAPTERS, FIELDS
        from app.modules.sources.module import NAMES

        cases = {
            "jenkins": [{"jobs": [{"name": "demo", "color": "blue_anime"}]}],
            "flux": [{"items": [{"metadata": {"name": "demo"}}]}],
            "longhorn": [
                {
                    "data": [
                        {
                            "name": "vol",
                            "robustness": "healthy",
                            "state": "attached",
                            "size": "512",
                        }
                    ]
                }
            ],
            "ceph": [
                {
                    "osd_map": {"num_osds": 3, "num_up_osds": 2},
                    "df": {"stats": {"total_bytes": 10, "total_used_bytes": 2}},
                    "health": {"status": "ok"},
                }
            ],
            "openwrt": [
                {
                    "result": [
                        0,
                        {
                            "memory": {"total": 100, "free": 15},
                            "load": [32],
                            "uptime": 60,
                        },
                    ]
                }
            ],
            "mikrotik": [[{"name": "eth0", "running": "true", "rx-byte": "5"}]],
            "mosquitto": [],
            "zigbee": [],
            "wazuh": [
                {"data": {"connection": {"active": 6, "disconnected": 1, "total": 7}}}
            ],
            "crowdsec": [[{"type": "ban"}]],
            "backrest": [{"repos": [{}], "plans": [{"id": "daily"}]}],
            "duplicati": [
                [{"Backup": {"Name": "test", "Metadata": {"LastBackupDate": "today"}}}]
            ],
            "jdownloader": [
                {"data": [{"name": "archive", "bytesLoaded": 5, "bytesTotal": 10}]}
            ],
            "transmission": [
                {
                    "result": "success",
                    "arguments": {
                        "torrents": [
                            {
                                "name": "a",
                                "status": 4,
                                "percentDone": 0.5,
                                "rateDownload": 1024,
                            }
                        ]
                    },
                }
            ],
            "prowlarr": [[{"name": "demo", "enable": True}], []],
            "komga": [{"totalElements": 2, "content": [{"name": "demo"}]}, [{}]],
            "calibre": [fromstring("<feed><entry><title>demo</title></entry></feed>")],
            "talk": [
                {"ocs": {"data": [{"displayName": "channel", "unreadMessages": 1}]}}
            ],
            "forgeactions": [
                {"workflow_runs": [{"name": "build", "status": "running"}]}
            ],
            "n8n": [{"data": [{"workflowId": 4, "status": "waiting"}]}],
            "gemini": [
                {
                    "models": [
                        {
                            "supportedGenerationMethods": ["generateContent"],
                            "name": "models/test",
                        }
                    ]
                }
            ],
            "openai": [{"data": [{"id": "demo"}]}],
            "claude": [{"data": [{"id": "demo"}]}],
        }
        for k, returns in cases.items():
            with (
                self.subTest(name=k),
                patch.object(Client, "exchange", side_effect=returns),
                patch(
                    "app.modules.sources.platforms.mqtt",
                    return_value='{"state":"ON"}' if k == "zigbee" else "123",
                ),
            ):
                self.assertIn(k, NAMES)
                client = Client(
                    {"base_url": "https://host.test", "allow_private": False},
                    "never-surface-me",
                )
                result = ADAPTERS[k](client, {"platform": k, "scope": "demo"}, {})
                self.assertNotIn(client.secret, str(result))
                self.assertTrue(result["metrics"])
                self.assertFalse(set(result["metrics"]) - FIELDS[k])

    def test_model_responses(self):
        from app.modules.hub.content.assistant import prompt

        answers = {
            "ollama": {"message": {"content": "ok"}},
            "openwebui": {"choices": [{"message": {"content": "ok"}}]},
            "openai": {
                "output": [{"content": [{"type": "output_text", "text": "ok"}]}]
            },
            "gemini": {"candidates": [{"content": {"parts": [{"text": "ok"}]}}]},
            "claude": {"content": [{"type": "text", "text": "ok"}]},
        }
        for key, value in answers.items():
            with (
                self.subTest(provider=key),
                patch.object(Client, "exchange", return_value=value) as req,
            ):
                client = Client(
                    {"base_url": "https://host.test", "allow_private": False},
                    "never-surface-me",
                )
                self.assertEqual(
                    prompt(client, key, "model", "summarize", "token=abcd", [])[0], "ok"
                )
                self.assertNotIn(b"abcd", req.call_args.kwargs["body"])
                self.assertNotIn(client.secret.encode(), req.call_args.kwargs["body"])
