import unittest
import test_desk
import test_bridge
from test_auth import HEADERS


class WaveTests(unittest.TestCase):
    setUp = test_desk.DeskTests.setUp
    setup_owner = test_desk.DeskTests.setup_owner
    tearDown = test_desk.DeskTests.tearDown
    member = test_desk.DeskTests.member

    def test_dock(self):
        url = "/api/hub/wave/dock"

        def put(**patch):
            return self.client.put(url, json=patch, headers=HEADERS)

        root = dict(id="r", category="a", title="루트")
        child = dict(id="c", category="a", title="자식", parent="r", links=["a1"])
        for folders in [
            [child],
            [dict(root, parent="c"), child],
            [root, dict(child, category="bad")],
            [dict(root, links=["a1"]), child],
        ]:
            self.assertEqual(put(folders=folders).status_code, 422)
        self.assertEqual(put(skin=dict(radius=200)).status_code, 422)
        result = put(
            folders=[root, child], slot="wiki", previews={"a1": "music"}, signals=True
        )
        result.raise_for_status()
        self.assertEqual(self.client.get(url).json(), result.json())
        self.assertEqual(put().status_code, 409)
        self.assertEqual(self.member().get(url).json()["folders"], [])

    def test_layout_import(self):
        path = "/api/hub/wave/validate-design"
        button = dict(id="b", kind="button", x=1, y=1, w=100, h=20)

        def check(**changes):
            return self.client.post(
                path,
                json={"parts": [{**button, **changes}], "pages": ["요약"]},
                headers=HEADERS,
            )

        for patch in [
            dict(action="hide", dest="none"),
            dict(action="page", to=1),
            dict(x=-1),
            dict(w=600),
            dict(color="url(foo)"),
            dict(kind="image", image="aaaa"),
        ]:
            self.assertEqual(check(**patch).status_code, 422)
        design = check().json()
        path = "/api/hub/wave/gallery"
        self.client.put(
            path,
            json={"items": [{"id": "test", "title": "샘플", "design": design}]},
            headers=HEADERS,
        ).raise_for_status()
        self.assertEqual(self.member().get(path).json()["items"], [])

    def test_inventory_and_review(self):
        url = "/api/hub/wave/atlas"

        def put(**data):
            return self.client.put(url, headers=HEADERS, json=data)

        machine = dict(name="hub", id="m", cpu=4, ram=16, role="서버")
        net = dict(id="n", name="office", cidr="192.0.2.0/24")
        wire = dict(id="w", name="wan", left="m", right="m", port="p1", target="p1")
        self.assertEqual(put(machines=[machine], wires=[wire]).status_code, 422)
        self.assertEqual(
            put(
                nets=[net],
                ips=[dict(id="a", name="DNS", net="n", ip="10.0.0.5", status="할당")],
            ).status_code,
            422,
        )
        put(machines=[machine], nets=[net]).raise_for_status()
        member = self.member()
        self.assertEqual(member.get(url).json()["nets"], [])
        cat = self.client.get("/api/portal").json()["tabs"][0]["categories"][0]["id"]

        def review(source, digest="", client=self.client):
            return client.post(
                "/api/hub/wave/manifest",
                headers=HEADERS,
                json=dict(source=source, digest=digest),
            )

        text = (
            "bookmarks:\n- name: test\n  category: "
            + cat
            + "\n  url: https://wave.example.org"
        )
        for invalid in [
            "bookmarks: []\nbookmarks: []",
            "bookmarks: &list [*list]",
            "!!python/name:os.system",
            "services: [1]",
            text.replace("https", "file"),
        ]:
            self.assertEqual(review(invalid).status_code, 422)
        plan = review(text)
        plan.raise_for_status()
        self.assertEqual(len(plan.json()["diff"]), 1)
        self.assertEqual(review(text, "bad").status_code, 409)
        self.assertEqual(review(text, client=member).status_code, 404)
        review(text, plan.json()["digest"]).raise_for_status()
        self.assertEqual(review(text).json()["diff"], [])

    def test_prices_and_isolation(self):
        from app.modules.hub.personal.personal import observe_price
        from app.db.session import SessionLocal
        from app.db.models import DockRecord
        from sqlalchemy import select

        path = "/api/hub/wave/prices"
        body = dict(prices=[dict(id="p", name="price", source="test", goal=25)])
        self.client.put(path, json=body, headers=HEADERS).raise_for_status()
        with SessionLocal.begin() as db:
            uid = db.scalar(
                select(DockRecord.user_id).where(DockRecord.key == "wave:prices")
            )
            for v in [35, 20, 20]:
                observe_price(db, uid, "test", 1797576040, v)
        self.assertEqual(
            [x["value"] for x in self.client.get(path).json()["prices"][0]["history"]],
            [35, 20],
        )
        self.assertEqual(self.member().get(path).json()["prices"], [])

    def test_price_migration_preserves_legacy_rows(self):
        from sqlalchemy import select
        from app.db.session import SessionLocal
        from app.db.models import DockRecord

        personal = "/api/hub/wave/personal"
        prices = "/api/hub/wave/prices"
        result = self.client.put(
            personal,
            json={
                "goals": [dict(id="goal", name="First", day="2026-12-18", target=100)]
            },
            headers=HEADERS,
        )
        result.raise_for_status()
        with SessionLocal.begin() as db:
            row = db.scalar(select(DockRecord).where(DockRecord.key == "wave:personal"))
            row.data = {
                **row.data,
                "prices": [
                    dict(
                        id="legacy",
                        goal=20,
                        name="item",
                        history=[dict(at=1797576040000, value=10)],
                    )
                ],
            }
        saved = self.client.get(personal).json()
        self.assertEqual(saved["goals"][0]["id"], "goal")
        self.assertNotIn("prices", saved)
        before = self.client.get(prices).json()
        self.assertEqual(before["prices"][0]["history"][0]["value"], 10)
        self.client.put(personal, json=saved, headers=HEADERS).raise_for_status()
        self.assertEqual(self.client.get(prices).json(), before)
        self.assertEqual(self.member().get(prices).json()["prices"], [])

    def test_diun(self):
        result = self.client.put(
            "/api/hub/channels/hook", json={"endpoint": "yes"}, headers=HEADERS
        )
        result.raise_for_status()
        path = "/api/hub/wave/diun"
        data = {
            "image": "example.org/app:tag",
            "status": "new",
            "digest": "sha256:abcd",
        }
        self.assertEqual(self.client.post(path, json=data).status_code, 401)
        for _ in range(2):
            self.client.post(
                path,
                json=data,
                headers={"Authorization": "Bearer " + result.json()["token"]},
            ).raise_for_status()
        self.assertEqual(len(self.client.get(path).json()["history"]), 1)
        self.assertEqual(self.member().get(path).json()["history"], [])


class ProviderTests(unittest.TestCase):
    def test_inspect(self):
        from unittest.mock import Mock
        from app.modules.hub.integrations.connector import inspect, album, summary
        from app.modules.hub.infrastructure.remote import Action

        c = Mock(secret="key")
        conf = {"scope": "vault/4"}

        def read(k, item=""):
            return inspect(c, k, conf, Action(action="inspect", item=item))

        c.get.side_effect = [
            dict(data=dict(subnet="192.0.2.0", mask="24")),
            dict(data=[dict(ip="192.0.2.2")]),
        ]
        self.assertEqual(
            summary(c, dict(conf, platform="phpipam"), {})["metrics"]["allocated"], 1
        )
        c.get.side_effect = None
        c.get.return_value = dict(
            pageInfo=dict(totalRows=200), list=[dict(price=12, password="hidden")]
        )
        self.assertEqual(read("nocodb")["items"], [dict(price=12)])
        self.assertEqual(
            summary(c, dict(platform="nocodb", scope="abc/price"), {})["metrics"][
                "average"
            ],
            12,
        )
        c.get.return_value = dict(
            data=[
                dict(
                    traceID="aa",
                    spans=[dict(operationName="SQL", startTime=1000, duration=14000)],
                )
            ]
        )
        self.assertEqual(read("jaeger", "aa")["items"][0]["duration"], 14)
        c.get.return_value = dict(
            batches=[
                dict(
                    scopeSpans=[
                        dict(
                            spans=[
                                dict(
                                    name="http",
                                    startTimeUnixNano="200",
                                    endTimeUnixNano="12000200",
                                )
                            ]
                        )
                    ]
                )
            ]
        )
        self.assertEqual(read("tempo", "ff")["items"][0]["duration"], 12)
        c.get.return_value = dict(count=1, results=[dict(id=1, display="r1")])
        for key in ["장비", "IP", "랙", "케이블"]:
            self.assertEqual(read("netbox", key)["items"][0]["name"], "r1")
        c.get.return_value = dict(ports=[dict(ifInOctets_rate=125000, ifName="eth0")])
        self.assertEqual(read("librenms")["items"][0]["rx"], 1)
        c.get.return_value = dict(
            data=dict(
                summary={
                    "dev": dict(
                        device=dict(device_name="ssd", device_status=0),
                        smart=dict(temp=25),
                    )
                }
            )
        )
        self.assertEqual(read("scrutiny")["items"][0]["temp"], 25)
        c.get.return_value = [
            dict(
                title="fix",
                user=dict(login="renovate[bot]"),
                number=1,
                head=dict(ref="dev"),
                base=dict(ref="main"),
                html_url="https://example.org",
            )
        ]
        self.assertEqual(read("renovate")["items"][0]["id"], 1)
        c.get.return_value = dict(
            bookmarks=[
                dict(id="a", content=dict(type="link", url="https://example.org"))
            ]
        )
        self.assertEqual(read("karakeep")["items"][0]["id"], "a")
        c.get.side_effect = [
            dict(results=[], total=0),
            dict(sessions=[dict(libraryId="vault/4", timeListening=250)]),
        ]
        self.assertEqual(read("audiobookshelf")["items"][0]["seconds"], 250)
        c.get.side_effect = None
        c.get.return_value = []
        c.exchange.return_value = {
            "assets": {
                "items": [dict(type="IMAGE", id="image", originalFileName="1.jpg")]
            }
        }
        self.assertEqual(read("immich")["items"][0]["name"], "1.jpg")
        c.exchange.return_value = [{"success": True}]
        key = "a" * 32
        self.assertEqual(
            album(c, Action(action="album", item=key, context=key, question="add"))[
                "done"
            ],
            1,
        )

    def test_mail_data_and_safe_writes(self):
        from unittest.mock import MagicMock, patch
        from app.modules.hub.automation import mailbox
        from app.modules.hub.infrastructure.remote import Action
        from email.message import EmailMessage
        from fastapi import HTTPException
        from app.integrations.transport import Client

        msg = EmailMessage()
        msg["From"] = "shop@example.org"
        msg["Subject"] = "Order"
        msg.set_content("Tracking 12345678")
        msg.add_attachment(
            b"example",
            maintype="application",
            subtype="octet-stream",
            filename="demo.bin",
        )
        client = Client(
            dict(base_url="https://example.org:993", allow_private=False), "fixture"
        )
        box = MagicMock()
        box.select.return_value = ("OK", [b"1"])
        box.response.return_value = ("UIDVALIDITY", [b"5"])
        box.fetch.return_value = ("OK", [(b"1 (UID 2 FLAGS (\\Seen)", msg.as_bytes())])
        box.uid.return_value = ("OK", [(b"1 (BODY[]", msg.as_bytes())])
        with patch.object(mailbox, "inbox") as connect:
            connect.return_value.__enter__.return_value = box
            user = "me@example.org"
            item = mailbox.read(client, user, Action(action="inbox"))["items"][0]
            self.assertEqual(item["flags"], ["읽음"])
            result = mailbox.read(client, user, Action(action="inbox", item=item["id"]))
            self.assertIn("12345678", result["text"])
            self.assertEqual(
                mailbox.read(client, user, Action(action="mailfile", item="5-2")),
                b"example",
            )
            with self.assertRaises(HTTPException):
                mailbox.read(client, user, Action(action="mailfile", item="6-2"))
            with self.assertRaises(HTTPException):
                mailbox.send(
                    client,
                    user,
                    Action(action="reply", item="5-2", question=user, context="reply"),
                )
            with (
                patch.object(mailbox.smtplib.SMTP_SSL, "__init__", return_value=None),
                patch.object(mailbox.smtplib.SMTP_SSL, "__exit__", return_value=None),
                patch.object(mailbox.smtplib.SMTP_SSL, "login"),
                patch.object(mailbox.smtplib.SMTP_SSL, "send_message") as send,
            ):
                mailbox.send(
                    client,
                    user,
                    Action(
                        action="reply",
                        item="5-2",
                        question=result["to"],
                        context="reply",
                    ),
                )
                self.assertEqual(
                    send.call_args.kwargs["to_addrs"], ["shop@example.org"]
                )
        with patch.object(client, "exchange", return_value=b"") as send:
            for k in ("webdav", "minio"):
                conf = dict(scope="key/us-east-1/photos" if k == "minio" else "user")
                with self.assertRaises(HTTPException):
                    mailbox.update(
                        client,
                        k,
                        conf,
                        Action(action="mkdir", bucket="photos", item="../test"),
                    )
                mailbox.update(
                    client,
                    k,
                    conf,
                    Action(
                        action="upload",
                        bucket="photos",
                        item="images/dock",
                        payload="YQ==",
                    ),
                )
                self.assertEqual(send.call_args.kwargs["headers"]["If-None-Match"], "*")
                self.assertEqual(send.call_args.kwargs["body"], b"a")
            mailbox.update(
                client,
                "karakeep",
                {},
                Action(
                    action="publishlink", item="https://example.org", question="name"
                ),
            )
            self.assertEqual(send.call_args.args[0], "/api/v1/bookmarks")


class AssistantTests(unittest.TestCase):
    setUp = test_bridge.BridgeTests.setUp
    setup_owner = test_bridge.BridgeTests.setup_owner
    tearDown = test_bridge.BridgeTests.tearDown
    req = test_bridge.BridgeTests.req
    connect = test_bridge.BridgeTests.connect

    def test_wave_authority(self):
        from app.modules.hub.content.ai_policy import WAVE_SCOPES
        from app.integrations.transport import Client
        from unittest.mock import patch

        key = self.connect("ollama", bearer=True)
        source = {"day": "2026-12-18", "mode": "capacity"}
        self.req("hub/wave/material", source, 403)
        self.req(
            "hub/ai", {"scopes": list(set().union(*WAVE_SCOPES.values()))}, method="PUT"
        )
        with patch.object(
            Client,
            "exchange",
            return_value=dict(
                message=dict(content="{}"), prompt_eval_count=12, eval_count=1
            ),
        ) as send:
            for mode, scopes in WAVE_SCOPES.items():
                if mode not in ("design", "curate"):
                    self.req("hub/wave/material", dict(source, mode=mode))
                body = dict(
                    server=key,
                    model="m",
                    thread="t",
                    context="password=private",
                    question="plan",
                    mode=mode,
                    scopes=sorted(scopes),
                )
                preview = self.req("hub/ai/preview", body)
                self.assertNotIn("private", preview["context"])
                self.req("hub/ai/ask", body, 403)
                self.req(
                    "hub/ai/ask",
                    dict(body, digest=preview["digest"], question="new"),
                    409,
                )
                self.req("hub/ai/ask", dict(body, digest=preview["digest"]))
            self.assertEqual(send.call_count, len(WAVE_SCOPES))
