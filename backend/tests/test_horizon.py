import unittest

import test_desk
from test_auth import HEADERS


class SiteTests(unittest.TestCase):
    setUp = test_desk.DeskTests.setUp
    setup_owner = test_desk.DeskTests.setup_owner
    tearDown = test_desk.DeskTests.tearDown
    put = test_desk.DeskTests.put
    read = test_desk.DeskTests.read
    member = test_desk.DeskTests.member

    def post(self, path, data):
        return self.client.post("/api/" + path, json=data, headers=HEADERS)

    def links(self):
        return self.client.get("/api/portal").json()["tabs"][0]["categories"]

    def test_sites(self):
        k = self.links()[0]["links"][0]["id"]

        def save(url):
            return self.put(utility={"sites": {k: [dict(url=url, name="주소")]}})

        for link in [
            "javascript:eval()",
            "https://foo:pass@test.org/",
            "https://{value}.org/",
            "https://host\\@example.net",
        ]:
            self.assertEqual(save(link).status_code, 422)
        save("https://example.test/tasks/{value}").raise_for_status()
        self.assertEqual(
            self.member().get("/api/hub/desk").json()["prefs"]["utility"]["sites"], {}
        )
        self.assertEqual(
            self.put(utility={"ranking": {"a": "missing"}}).status_code, 409
        )

    def test_relocation(self):
        a, b = self.links()[:2]
        first = a["links"][0]
        path = "bookmarks/" + first["id"]
        alias = self.post(path + "/aliases", dict(category_id=b["id"])).json()
        self.put(utility=dict(local_aliases=[alias["id"]])).raise_for_status()
        self.client.put(
            "/api/bookmarks/" + alias["id"],
            headers=HEADERS,
            json=dict(
                category_id=b["id"], name="separate", url="https://example.test/old"
            ),
        ).raise_for_status()
        self.assertEqual(self.client.get("/api/" + path).json()["name"], first["name"])
        changes = {
            k: dict(
                before="https://example.test/old",
                after="https://new.test/tasks?p=1#list",
            )
            for k in (first["id"], alias["id"])
        }
        method = "hub/sites/relocate"
        other = self.member()
        self.assertEqual(
            other.post(
                "/api/" + method, json=dict(changes=changes), headers=HEADERS
            ).status_code,
            409,
        )
        self.assertEqual(
            self.post(
                method, dict(changes={first["id"]: changes[first["id"]]})
            ).status_code,
            409,
        )
        result = self.post(method, dict(changes=changes))
        result.raise_for_status()
        self.assertEqual(self.post(method, dict(changes=changes)).status_code, 409)
        self.assertEqual(
            self.client.get("/api/" + path).json()["url"],
            "https://new.test/tasks?p=1#list",
        )
        self.post(
            "trash/" + result.json()["undo_id"] + "/restore", {}
        ).raise_for_status()
        self.assertEqual(
            self.client.get("/api/" + path).json()["url"], "https://example.test/old"
        )
        from app.db.session import SessionLocal
        from app.db.models import DockHub

        with SessionLocal() as db:
            group = db.query(DockHub).first().settings["aliases"][alias["id"]]
        self.post(
            "hub/sites/" + alias["id"] + "/detach", {"group": group}
        ).raise_for_status()
        self.post(
            method, dict(changes={first["id"]: changes[first["id"]]})
        ).raise_for_status()

    def test_create_with_input_url_is_atomic(self):
        category = self.links()[0]
        data = dict(category_id=category["id"], name="issue", url="https://example.org")
        invalid = self.post("bookmarks", dict(data, input_url="https://{value}.org"))
        self.assertEqual(invalid.status_code, 422)
        self.assertEqual(len(self.links()[0]["links"]), len(category["links"]))
        url = "https://example.org/ticket/{value}"
        link = self.post("bookmarks", dict(data, input_url=url))
        link.raise_for_status()
        item = self.client.get("/api/hub/desk").json()["prefs"]["utility"]["sites"][
            link.json()["id"]
        ][0]
        self.assertEqual(item, dict(name="issue", url=url, primary=True))

    def test_record_call_does_not_expose_another_accounts_records(self):
        record = dict(id="row", title="열린 문서", body="test", section="개발")
        self.client.put(
            "/api/workspace/wiki",
            headers=HEADERS,
            json=dict(revision="", records=[record]),
        ).raise_for_status()
        self.put(utility=dict(calls={"호출": "wiki:row"})).raise_for_status()
        item = self.post("hub/library", dict(q="호출")).json()["items"][0]
        self.assertTrue(item["called"])
        self.assertEqual(item["path"], "개발")
        other = self.member()
        self.assertEqual(
            other.post("/api/hub/library", headers=HEADERS, json=dict(q="호출")).json()[
                "items"
            ],
            [],
        )

    def test_room_annotations_and_followup_grants(self):
        reader = self.member()
        url = "/api/hub/rooms"
        note = dict(kind="차트 주석", title="작업", annotation=dict(at=1000, end=2000))
        task = dict(
            kind="후속 작업", at=2000, body="점검", assignee="reader", due="2026-12-20"
        )
        case = dict(
            kind="장애 대응",
            title="사건",
            incident=dict(
                id="abc",
                service="공개명",
                at=1500,
                problem="접속",
                lead="a",
                log=[task],
            ),
        )
        data = dict(title="on-call", entries=[note, case])
        self.assertEqual(
            self.post(
                "hub/rooms",
                dict(title="a", entries=[dict(note, annotation=dict(at=2, end=1))]),
            ).status_code,
            422,
        )
        task["due"] = "2026-02-31"
        self.assertEqual(self.post("hub/rooms", data).status_code, 422)
        task["due"] = "2026-12-20"
        room = self.post("hub/rooms", data).json()
        edit_url = url + f"/{room['owner']}/{room['key']}"
        self.assertEqual(reader.get(url).json(), [])

        def save(body, client=self.client):
            return client.put(
                edit_url, headers=HEADERS, json=dict(body, revision=room["revision"])
            )

        self.assertEqual(save(data, reader).status_code, 404)
        room = save(dict(data, members={"reader": "view"})).json()
        self.assertEqual(
            reader.get(url).json()[0]["entries"][0]["annotation"]["end"], 2000
        )
        self.assertEqual(save(data, reader).status_code, 403)
        room = save(dict(data, members={"reader": "edit"})).json()
        task["done"] = True
        save(data, reader).raise_for_status()
        self.assertEqual(save(data).status_code, 409)
        self.assertTrue(
            self.client.get(url).json()[0]["entries"][1]["incident"]["log"][0]["done"]
        )

    def test_pdf_bounded_pages_and_manual_ranges(self):
        import base64, io
        from pypdf import PdfReader, PdfWriter

        writer = PdfWriter()
        for _ in range(4):
            writer.add_blank_page(width=200, height=200)
        data = io.BytesIO()
        writer.write(data)

        def request(path):
            return self.client.post(
                "/api/hub/forge/read/" + path, content=data.getvalue(), headers=HEADERS
            )

        self.assertEqual(request("pages").json()["chapters"], [""] * 4)
        for starts in ["0,1", "1,2,2", "1,5", "2,3", "1,4,3", "abc"]:
            self.assertEqual(request("split?starts=" + starts).status_code, 422)
        chunks = request("split?starts=1,2,4").json()["chunks"]
        self.assertEqual(
            [len(PdfReader(io.BytesIO(base64.b64decode(v))).pages) for v in chunks],
            [1, 2, 1],
        )

    def test_ocr_words(self):
        from PIL import Image, ImageDraw, ImageFont
        import io

        image = Image.new("RGB", (900, 200), "white")
        ImageDraw.Draw(image).text(
            (20, 30),
            "Reading Sample 2026",
            fill="black",
            font=ImageFont.load_default(size=65),
        )
        data = io.BytesIO()
        image.save(data, "PNG")
        res = self.client.post(
            "/api/hub/forge/read/ocr", content=data.getvalue(), headers=HEADERS
        )
        res.raise_for_status()
        body = res.json()
        self.assertTrue(body["words"])
        self.assertTrue(body["preview"])
        for left, right, x, y, w, h in body["words"]:
            self.assertTrue(body["text"][left:right])
            self.assertLessEqual(x + w, 1.001)
            self.assertLessEqual(y + h, 1.001)

    def test_study_owner_and_revision(self):
        reader = self.member()
        url = "/api/hub/study"
        mark = dict(
            source="file", id="abc", title="처음", quote="인용", start=3, at=125
        )
        document = dict(
            source="article",
            id="article",
            title="점검",
            assignee="관리자",
            due="2027-01-31",
        )

        def save():
            return self.client.put(
                url,
                json=dict(quotes={"qid": mark}, reviews={"rid": document}),
                headers=HEADERS,
            )

        mark["color"] = "사라진 색"
        self.assertEqual(save().status_code, 422)
        del mark["color"]
        save().raise_for_status()
        self.assertEqual(save().status_code, 409)
        self.assertEqual(reader.get(url).json()["quotes"], {})
        self.assertEqual(reader.get(url).json()["reviews"], {})
        self.assertEqual(
            self.client.get(url).json()["reviews"]["rid"]["due"], "2027-01-31"
        )

    def test_regions_and_wiki_alias_conflict(self):
        from app.modules.hub.content.library import region_text
        from unittest.mock import patch

        rule = {"start": "가격표", "stop": "끝", "numbers": True}
        self.assertEqual(region_text("메뉴 가격표 품목 12,300원 끝", rule), "12,300")
        self.assertIsNone(region_text("가격표 가격표 123 끝", rule))
        key = self.links()[0]["links"][0]["id"]
        path = "hub/pages/" + key
        with patch(
            "app.modules.hub.content.library.scrape",
            return_value=("메뉴 가격표 상품 1원 끝", []),
        ):
            self.post(path, {}).raise_for_status()
        self.client.put(
            "/api/" + path + "/region", json=rule, headers=HEADERS
        ).raise_for_status()
        config = self.client.get("/api/hub").json()
        config["settings"]["extra"]["watchPages"] = [key]
        self.client.put(
            "/api/hub",
            json={"settings": config["settings"], "revision": config["revision"]},
            headers=HEADERS,
        ).raise_for_status()
        with patch(
            "app.modules.hub.content.library.scrape",
            return_value=("새 메뉴 가격표 다른 문구 1원 끝 추가", []),
        ):
            self.assertFalse(self.post(path + "/watch", {}).json()["changed"])
        self.client.put(
            "/api/" + path + "/region", json=rule, headers=HEADERS
        ).raise_for_status()
        with patch(
            "app.modules.hub.content.library.scrape",
            return_value=("새 메뉴 가격표 다른 문구 2원 끝", []),
        ):
            self.assertTrue(self.post(path + "/watch", {}).json()["changed"])
        record = dict(
            id="r1", title="서버", body="문서", section="메모", aliases=["기존 서버"]
        )
        second = dict(id="r2", title="기존 서버", body="다른 문서", section="메모")
        res = self.client.put(
            "/api/workspace/wiki",
            headers=HEADERS,
            json={"revision": "", "records": [record, second]},
        )
        self.assertEqual(res.status_code, 422)

    def test_resume_verify_and_account_isolation(self):
        import hashlib

        viewer = self.member()
        data = b"doc" * 400000
        url = "/api/hub/transfers"
        cfg = dict(
            name="doc",
            album="local",
            size=len(data),
            digest=hashlib.sha256(data).hexdigest(),
        )
        upload = self.post("hub/transfers", cfg).json()
        pos = upload["chunk"]
        path = url + "/" + upload["id"]

        def send(n, raw, client=self.client):
            return client.put(path + "/" + str(n), content=raw, headers=HEADERS)

        self.assertEqual(send(0, data[:pos], viewer).status_code, 404)
        self.assertEqual(send(0, data[: pos - 2]).status_code, 422)
        send(0, data[:pos]).raise_for_status()
        send(0, data[:pos]).raise_for_status()
        self.assertEqual(
            self.client.post(path + "/finish", headers=HEADERS).status_code, 409
        )
        retry = self.post("hub/transfers", cfg).json()
        self.assertEqual(retry["parts"], [0])
        self.assertEqual(retry["id"], upload["id"])
        send(1, b"x" * (len(data) - pos)).raise_for_status()
        self.assertEqual(
            self.client.post(path + "/finish", headers=HEADERS).status_code, 422
        )
        send(1, data[pos:]).raise_for_status()
        item = self.client.post(path + "/finish", headers=HEADERS).json()
        self.assertEqual(item["digest"], cfg["digest"])
        self.assertEqual(self.client.get(url, headers=HEADERS).json(), [])
        self.assertEqual(
            self.client.get("/api/hub/forge/files/" + item["id"]).content, data
        )
        self.assertEqual(
            viewer.get("/api/hub/forge/files/" + item["id"]).status_code, 404
        )

    def test_assets_tracking_and_reversible_cleanup(self):
        viewer = self.member()

        def upload(name):
            return self.client.post(
                "/api/hub/forge/files?album=local&name=" + name,
                content=b"document",
                headers=HEADERS,
            ).json()["id"]

        first = upload("v1.txt")
        second = upload("v2.txt")
        cfg = dict(
            groups={
                "manual": dict(
                    name="guide",
                    versions=[first, second],
                    places={"wiki:desk": first, "project:main": None},
                )
            }
        )
        path = "/api/hub/assets"
        self.assertEqual(viewer.put(path, json=cfg, headers=HEADERS).status_code, 422)
        latest = self.client.put(path, json=cfg, headers=HEADERS)
        latest.raise_for_status()

        def discard():
            return self.client.delete("/api/hub/forge/files/" + first, headers=HEADERS)

        self.assertEqual(discard().status_code, 409)
        self.assertEqual(self.post("hub/assets/usage", {}).json()["candidates"], [])
        self.assertEqual(
            self.post("hub/assets/" + first + "/isolate", {}).status_code, 409
        )
        self.client.put(
            path, json={"revision": latest.json()["revision"]}, headers=HEADERS
        ).raise_for_status()
        self.assertEqual(len(self.post("hub/assets/usage", {}).json()["candidates"]), 2)
        self.post("hub/assets/" + first + "/isolate", {}).raise_for_status()
        self.assertEqual(discard().status_code, 409)
        self.post(
            "hub/assets/" + first + "/isolate?restore=true", {}
        ).raise_for_status()
        discard().raise_for_status()

    def test_archive_data_and_relations(self):
        import io, zipfile, json

        def put(path, d):
            self.client.put(
                "/api/" + path, headers=HEADERS, json={"revision": "", **d}
            ).raise_for_status()

        doc = dict(
            id="wiki1",
            title="=danger",
            body="<script>Hi</script> [[누락]]",
            section="test",
        )
        put(
            "workspace/wiki", dict(records=[doc, dict(doc, id="other", title="secret")])
        )
        put(
            "workspace/calendar",
            dict(
                records=[
                    dict(
                        id="m1",
                        title="검토" * 40,
                        day="2026-01-31",
                        time="12:00",
                        minutes=30,
                        repeat="매월",
                        exceptions={"2026-02-28": None},
                    )
                ]
            ),
        )
        project = dict(name="A", items=["wiki:wiki1", "wiki:missing"])
        put("hub", dict(settings=dict(extra=dict(projects=[project]))))
        f = self.client.post(
            "/api/hub/forge/files?album=local&name=abc.txt",
            headers=HEADERS,
            content=b"test",
        ).json()["id"]
        put(
            "hub/assets",
            dict(
                groups={
                    "file": dict(name="file", versions=[f], places={"project:A": None})
                }
            ),
        )
        body = dict(projects=["A"], apps=["calendar"], files=True)
        path = "hub/collection/"
        check = self.post(path + "inspect", body)
        check.raise_for_status()
        self.assertEqual(len(check.json()["warnings"]), 2)
        self.assertEqual(
            self.member()
            .post("/api/" + path + "inspect", json=body, headers=HEADERS)
            .status_code,
            422,
        )
        with zipfile.ZipFile(io.BytesIO(self.post(path + "export", body).content)) as z:
            self.assertNotIn(b"<script>", z.read("index.html"))
            self.assertIn(b"'=danger", z.read("tables/wiki.csv"))
            self.assertIn(b"EXDATE:20260228T120000", z.read("calendar.ics"))
            self.assertIn(b"BYSETPOS=1", z.read("calendar.ics"))
            self.assertTrue(
                all(len(line) <= 75 for line in z.read("calendar.ics").splitlines())
            )
            self.assertEqual(z.read("files/" + f + ".bin"), b"test")
            self.assertNotIn("wiki:other", json.loads(z.read("manifest.json"))["rows"])
            self.assertIn(b"project:A", z.read("relations.csv"))
            self.assertIn(b"danger", z.read("wiki/wiki1.md"))
        with zipfile.ZipFile(
            io.BytesIO(self.post(path + "export", dict(projects=["A"])).content)
        ) as z:
            self.assertFalse(any(k.startswith("files/") for k in z.namelist()))

    def test_live_status_does_not_publish_sensitive_fields_or_foreign_links(self):
        import time
        from app.db.models import ServiceMonitor
        from app.db.session import SessionLocal

        visitor = self.member()
        link = self.links()[0]["links"][0]
        with SessionLocal.begin() as db:
            monitor = ServiceMonitor(
                name="private alias",
                detail="local logs",
                revision="123",
                link_url=link["url"],
                check_url="http://10.0.0.1",
                history=[
                    {"at": time.time(), "state": state}
                    for state in ("auth", "down", "unknown")
                ],
            )
            db.add(monitor)
            db.flush()
            uid = monitor.id
        data = dict(aliases={link["id"]: "서버"}, notice="점검")
        path = "/api/hub/status-page"
        self.assertEqual(visitor.put(path, headers=HEADERS, json=data).status_code, 422)

        def publish(body):
            resp = self.client.put(path, headers=HEADERS, json=body)
            resp.raise_for_status()
            return resp.json()["token"]

        token = publish(data)

        def view():
            return visitor.get("/api/hub/public", headers={"X-Dock-Share": token})

        self.assertEqual(
            view().json(),
            dict(live=True, notice="점검", items=[dict(name="서버", uptime=50)]),
        )
        with SessionLocal.begin() as db:
            db.get(ServiceMonitor, uid).history = [dict(at=time.time(), state="up")]
        self.assertIsNone(publish(dict(data, notice="완료")))
        self.assertEqual(
            view().json(),
            dict(live=True, notice="완료", items=[dict(name="서버", uptime=100)]),
        )
        publish(dict(data, rotate=True))
        self.assertEqual(view().status_code, 404)
        self.assertEqual(
            self.post(
                "hub/shares",
                dict(
                    title="wall",
                    wall=True,
                    days=1,
                    links=[dict(name=link["name"], url=link["url"])],
                    widgets=[dict(name="w", text="ok")],
                ),
            ).status_code,
            422,
        )

    def test_monitored_steps_are_ordered_and_stop_at_failure(self):
        import time
        from unittest.mock import patch
        from app.db.models import ServiceMonitor
        from app.db.session import SessionLocal

        links = self.links()[0]["links"][:3]
        with SessionLocal.begin() as db:
            for l in links:
                db.add(
                    ServiceMonitor(
                        name=l["name"],
                        revision="1",
                        link_url=l["url"],
                        check_url=l["url"],
                        history=[],
                    )
                )
        path = "/api/hub/fleet"
        cfg = dict(
            paths={"dock": dict(name="경로", steps=[l["id"] for l in links])},
            copies={"a": dict(name="a", disk="raid", at=int(time.time()), hours=1)},
        )
        self.assertEqual(
            self.client.put(
                path,
                headers=HEADERS,
                json=dict(cfg, copies={"a": dict(cfg["copies"]["a"], parent="a")}),
            ).status_code,
            422,
        )
        self.client.put(path, headers=HEADERS, json=cfg).raise_for_status()
        self.assertEqual(
            self.client.put(path, headers=HEADERS, json=cfg).status_code, 409
        )
        with patch(
            "app.services.monitoring.check_url",
            side_effect=[
                dict(state="up", http_status=200),
                dict(state="down", http_status=503),
            ],
        ) as check:
            run = self.post("hub/fleet/run/dock", {})
            run.raise_for_status()
            self.assertEqual([s["ok"] for s in run.json()["steps"]], [True, False])
            self.assertEqual(
                [c.args[0] for c in check.call_args_list], [l["url"] for l in links[:2]]
            )
            self.assertEqual(self.post("hub/fleet/run/dock", {}).status_code, 429)
        self.assertEqual(self.member().get(path).json()["runs"], [])

    def test_cluster_history_retains_identity_across_node_move(self):
        import test_proxmox as pve
        from unittest.mock import patch
        from app.db.session import SessionLocal
        from app.db.models import ServiceIntegration

        row = pve.ProxmoxTests.create(self)
        client = pve.FakePVE()
        id = row["id"]
        with patch.object(pve.Client, "request", side_effect=client.request):
            for node in ("pve1", "pve2"):
                client.resources[2].update(node=node, maxcpu=4, mem=100, cpu=0.5)
                with SessionLocal.begin() as db:
                    db.get(ServiceIntegration, id).next_check = 0
                self.client.post(
                    pve.ROOT + "/" + id + "/refresh", headers=HEADERS
                ).raise_for_status()
        path = "/api/hub/fleet/history?server=" + id
        log = self.client.get(path).json()
        self.assertEqual(log["entries"][0]["changes"]["node"], ["pve1", "pve2"])
        self.assertEqual(log["entries"][0]["key"], "qemu/100")
        self.assertEqual(sum(v[0] for v in log["stats"]["qemu/100"].values()), 2)
        self.assertEqual(self.member().get(path).status_code, 404)

    def test_event_dedupe_versions_shadow_preview_and_repair(self):
        base = "/api/hub/graphs"
        nodes = [
            dict(id="n", kind="task", text="Once {value}", next="x"),
            dict(id="x", kind="discord", text="Fail"),
        ]
        graph = dict(id="a", name="Flow", dedupe=60, nodes=nodes)

        def save(rev):
            result = self.client.put(
                base,
                headers=HEADERS,
                json=dict(graphs=[graph], labels={"a": "review"}, revision=rev),
            )
            result.raise_for_status()
            return result.json()["revision"]

        rev = save("")
        candidate = dict(graph, nodes=[dict(id="q", kind="task", text="dry only")])
        self.client.put(
            base + "/compare/a",
            headers=HEADERS,
            json=dict(revision=rev, candidate=candidate),
        ).raise_for_status()
        first = self.post(
            "hub/graphs/a",
            dict(revision=rev, value=8, event_id="123", channel="billing"),
        ).json()
        self.assertEqual(first["versions"][0]["label"], "review")
        self.assertTrue(first["comparisons"]["a"]["history"][0]["different"])
        next = self.post(
            "hub/graphs/a", dict(revision=rev, value=9, event_id="123", channel="mail")
        ).json()
        self.assertEqual(len(next["runs"]), 1)
        self.assertEqual(next["skipped"][0]["channel"], "mail")
        run = next["runs"][0]
        self.assertTrue(run["error"])
        trace = self.post(
            "hub/graphs/test/preview", dict(graph=graph, run=run["uid"])
        ).json()[0]
        self.assertEqual(trace["trace"][0]["variables"]["value"], 8)
        self.assertEqual(trace["actions"][0]["kind"], "task")
        nodes[1].update(kind="alert", text="fixed")
        rev = save(rev)
        path = "hub/graphs/" + run["uid"]
        resumed = self.post(path, dict(revision=rev, command="retry", index=1))
        resumed.raise_for_status()
        self.assertTrue(resumed.json()["runs"][0]["done"])
        self.assertFalse(resumed.json()["runs"][0].get("error"))
        tasks = self.client.get("/api/today").json()["tasks"]
        self.assertEqual([r["name"] for r in tasks], ["Once 8"])

    def test_question_assignee_timeout_and_shared_hours(self):
        from app.modules.hub.automation.automata import process, Schedule
        from datetime import datetime, timezone

        visitor = self.member()
        root = "/api/hub/graphs"
        graph = dict(
            id="a",
            name="Approve",
            nodes=[
                dict(
                    id="a",
                    kind="ask",
                    text="Size?",
                    respondent="reader",
                    key="limit",
                    number=3,
                    next="yes",
                    no="no",
                    timeout=30,
                    expired="no",
                ),
                dict(id="yes", kind="alert", text="yes {limit}"),
                dict(id="no", kind="alert", text="no"),
            ],
        )
        settings = self.client.put(root, headers=HEADERS, json=dict(graphs=[graph]))
        settings.raise_for_status()
        rev = settings.json()["revision"]

        def ask():
            self.post("hub/graphs/a", dict(revision=rev)).raise_for_status()
            self.assertEqual(self.client.get(root + "/answers/pending").json(), [])
            return visitor.get(root + "/answers/pending").json()[0]

        q = ask()
        answer = dict(owner=q["owner"], run=q["run"], token=q["token"], value=4)
        path = root + "/answers/reply"
        self.assertEqual(
            self.client.post(path, headers=HEADERS, json=answer).status_code, 409
        )
        visitor.post(path, headers=HEADERS, json=answer).raise_for_status()
        self.assertEqual(
            visitor.post(path, headers=HEADERS, json=answer).status_code, 409
        )
        self.assertEqual(
            self.client.get(root).json()["runs"][0]["trace"][-1]["text"], "yes 4"
        )
        q = ask()
        process(q["owner"], q["until"] + 5)
        self.assertEqual(
            self.client.get(root).json()["runs"][0]["trace"][-1]["text"], "no"
        )
        c = Schedule(
            name="night",
            zone="UTC",
            closed=["2026-12-18"],
            extra=["2026-12-19"],
            leave=[["2026-12-17", "2026-12-17"]],
        )
        self.assertEqual(
            c.next_at(datetime(2026, 12, 17, 11, tzinfo=timezone.utc).timestamp()),
            datetime(2026, 12, 19, 9, tzinfo=timezone.utc).timestamp(),
        )
        self.assertEqual(
            len(
                self.post(
                    "hub/graphs/schedule/next", dict(calendar=c.model_dump(mode="json"))
                ).json()["times"]
            ),
            8,
        )

    def test_graph_queue_lanes_and_priority(self):
        from app.modules.hub.automation.automata import Graph, ordered, create

        d = {"runs": []}
        graphs = {}
        for i in range(7):
            g = Graph(
                id="g" + str(i),
                name="queued",
                nodes=[dict(id="x", kind="alert")],
                lane="slow" if i in (0, 6) else "lane" + str(i),
                priority=i,
                cooldown=60,
            )
            graphs[g.id] = g
            create(d, g, 0, 100)
        self.assertEqual(
            [r["id"] for r in ordered(d, graphs, 100)], ["g6", "g5", "g4", "g3", "g2"]
        )
        self.assertEqual(len(d["queue"]), 2)
        self.assertEqual(d["queue"][d["runs"][-1]["uid"]]["at"], 160)

    def test_primary_window_relay_and_seen_stop(self):
        from unittest.mock import patch
        import time
        from app.db.models import DockRecord, User
        from app.db.session import SessionLocal
        from app.modules.hub.automation import delivery
        from app.modules.hub import worker

        self.put(
            utility=dict(
                primary_delay=20, retry_delay=10, failover=dict(discord="ntfy")
            )
        ).raise_for_status()
        now = time.time()
        with SessionLocal.begin() as db:
            uid = db.query(User).first().id
            db.add(
                DockRecord(
                    user_id=uid, key="channel-ntfy", secret="authorized", data={}
                )
            )

        def pulse(id, **extra):
            r = self.post("hub/delivery/pulse", dict(device=id, **extra))
            r.raise_for_status()
            return r.json()["items"]

        pulse("tablet", touched=True)
        pulse("pc", touched=True)
        with SessionLocal.begin() as db:
            id = worker.event(db, uid, "alarm", "observable")
            self.assertTrue(delivery.record(db, uid, "discord", "observable", id, True))
        self.assertFalse(pulse("tablet"))
        self.assertEqual(pulse("pc")[0]["id"], id)
        self.assertFalse(pulse("pc", delivered=[id]))
        with patch("app.modules.hub.automation.delivery.time.time", return_value=now + 25):
            self.assertEqual(pulse("tablet")[0]["id"], id)
        self.post("hub/seen", {}).raise_for_status()
        with patch("app.modules.hub.automation.flows.deliver") as send:
            delivery.retry(now + 25)
            send.assert_not_called()
            with SessionLocal.begin() as db:
                id = worker.event(db, uid, "alarm", "second")
                delivery.record(db, uid, "discord", "second", id, True)
            delivery.retry(now + 40)
            delivery.retry(now + 41)
            send.assert_called_once_with("ntfy", "authorized", "second")
        history = self.client.get("/api/hub/delivery").json()
        self.assertIn("원본 확인", str(history))
        self.assertIn("우선 창 표시", str(history))
        self.assertNotIn("authorized", str(history))
        self.assertNotIn(
            "observable", str(self.member().get("/api/hub/delivery").json())
        )

    def test_typed_ranges_and_search_baseline(self):
        from app.db.models import AppDocument, User, DockEvent
        from app.db.session import SessionLocal

        with SessionLocal.begin() as db:
            uid = db.query(User).first().id
            db.add(
                AppDocument(
                    user_id=uid,
                    app="ledger",
                    count=1,
                    records=[
                        dict(
                            id="r",
                            title="집 서버 교체",
                            category="장비",
                            day="2026-05-01",
                            kind="지출",
                            amount=75000,
                        )
                    ],
                )
            )
            db.add(
                DockEvent(
                    user_id=uid,
                    recipient="private",
                    kind="alarm",
                    message="비공개 백업 실패",
                )
            )
        body = dict(
            kind="money",
            low=70000,
            high=80000,
            after="2026-04-01",
            before="2026-05-01",
            phrase="집 지출",
        )
        self.assertEqual(self.post("hub/lenses", body).json()["total"], 1)
        self.assertEqual(
            self.post("hub/lenses", dict(body, low=76000)).json()["total"], 0
        )
        self.assertEqual(
            self.post("hub/lenses", dict(body, low=99000)).status_code, 422
        )
        self.assertEqual(
            self.post("hub/lenses", dict(phrase="비공개 백업")).json()["total"], 0
        )
        layout = self.client.get("/api/dashboard/layout").json()
        w = dict(
            widget_type="hub.view",
            title="내 검색",
            config=dict(lens=body),
            layout=dict(x=0, y=0, w=5, h=4),
        )
        res = self.client.put(
            "/api/dashboard/layout",
            json=dict(layout, widgets=[*layout["widgets"], w]),
            headers=HEADERS,
        )
        key = next(r["id"] for r in res.json()["widgets"] if r["title"] == "내 검색")
        path = "/api/hub/lenses/" + key
        empty = self.client.get(path).json()
        change = dict(signature=empty["signature"], rows={"r": "교체"})
        self.assertTrue(
            self.client.post(path, json=change, headers=HEADERS).json()["at"]
        )
        self.assertEqual(
            self.client.post(path, json=change, headers=HEADERS).status_code, 409
        )
        other = self.member()
        self.assertEqual(other.get(path).status_code, 404)
        self.assertEqual(
            other.post("/api/hub/lenses", json=body, headers=HEADERS).json()["total"], 0
        )

    def test_compare_browser_folders_names_and_preserve_absent(self):
        def preview(name, folder, other):
            file = f'<DL><DT><H3>{folder}</H3><DL><DT><A HREF="https://example.test/a">{name}</A><DT><A HREF="https://example.test/{other}">{other}</A></DL></DL>'
            return self.post("browser-bookmarks/preview", dict(html=file)).json()[
                "preview_id"
            ]

        initial = preview("원래 이름", "기존", "b")
        self.post(
            "browser-bookmarks/import", dict(preview_id=initial)
        ).raise_for_status()

        def imported():
            return next(
                t["categories"]
                for t in self.client.get("/api/portal").json()["tabs"]
                if t["name"] == "브라우저 북마크"
            )

        c = imported()[0]
        b = c["links"][0]
        self.client.put(
            "/api/bookmarks/" + b["id"],
            headers=HEADERS,
            json=dict(name="내 이름", url=b["url"], category_id=c["id"]),
        ).raise_for_status()
        source = preview("바깥 이름", "이동", "c")
        response = self.post(
            "browser-bookmarks/compare", dict(preview_id=source)
        ).json()
        self.assertTrue(response["changes"][0]["delta"]["name"]["conflict"])
        body = dict(preview_id=source, apply=True, revision=response["revision"])
        self.assertEqual(self.post("browser-bookmarks/compare", body).status_code, 422)
        self.post(
            "browser-bookmarks/compare", dict(body, choices={"0.name": False})
        ).raise_for_status()
        groups = {c["name"]: [b["name"] for b in c["links"]] for c in imported()}
        self.assertEqual(groups["기존"], ["b"])
        self.assertCountEqual(groups["이동"], ["내 이름", "c"])
        self.assertEqual(self.post("browser-bookmarks/compare", body).status_code, 409)

    def test_subscription_alias_and_revocation(self):
        from app.db.models import SharedLink
        from app.db.session import SessionLocal

        with SessionLocal.begin() as db:
            links = [
                SharedLink(
                    name=f"구독{i}",
                    url=f"https://collection.test/{i}",
                    source_name="구독",
                    published=True,
                )
                for i in range(3)
            ]
            links[-1].access_mode = "restricted"
            db.add_all(links)
            db.flush()
            ids = [b.id for b in links]
        member = self.member()

        def categories():
            return [
                c
                for t in member.get("/api/portal").json()["tabs"]
                for c in t["categories"]
            ]

        def subscribed():
            return [
                b
                for c in categories()
                for b in c["links"]
                if "collection.test" in b["url"]
            ]

        dest = categories()[0]["id"]
        data = dict(name="가족", links=[ids[0], ids[2]])
        admin = "admin/library/collections"
        key = self.post(admin, data).json()["id"]
        path = "/api/library/collections/" + key
        self.assertEqual(
            member.post("/api/" + admin, json=data, headers=HEADERS).status_code, 403
        )
        self.assertEqual(
            member.get("/api/library/collections").json()[0]["links"], ids[:1]
        )
        member.post(path, json={"category": dest}, headers=HEADERS).raise_for_status()
        b = subscribed()[0]
        member.put(
            "/api/bookmarks/" + b["id"],
            json=dict(name="내 별칭", url=b["url"], category_id=dest),
            headers=HEADERS,
        ).raise_for_status()
        self.client.put(
            "/api/admin/library/" + ids[0],
            json=dict(name="새 이름", published=True),
            headers=HEADERS,
        ).raise_for_status()
        revision = self.client.get("/api/library/collections").json()[0]["revision"]
        self.post(
            admin, dict(data, id=key, links=ids, revision=revision)
        ).raise_for_status()
        self.assertCountEqual([b["name"] for b in subscribed()], ["내 별칭", "구독1"])
        self.client.put(
            "/api/admin/library/" + ids[1],
            json=dict(name="회수", published=False),
            headers=HEADERS,
        ).raise_for_status()
        member.post(
            path, json=dict(leave=True, keep=True), headers=HEADERS
        ).raise_for_status()
        self.client.put(
            "/api/admin/library/" + ids[0],
            json=dict(name="회수", published=False),
            headers=HEADERS,
        ).raise_for_status()
        self.assertEqual([b["name"] for b in subscribed()], ["내 별칭"])

    def test_engineering_revision_data_and_provider_contracts(self):
        from unittest.mock import Mock
        from app.modules.hub.infrastructure.engineering import reviews
        from app.modules.hub.infrastructure.remote import Action

        path = "/api/hub/engineering"
        initial = self.client.get(path).json()
        one = dict(id="a", sha="abcd", project="dock", at=123, tests={"hello": "pass"})

        def put(**data):
            return self.client.put(path, json={**initial, **data}, headers=HEADERS)

        self.assertEqual(put(jobs=[dict(one, errors=10, requests=5)]).status_code, 422)
        secret = dict(
            id="key", project="dock", environment="계약", key="API_TOKEN", kind="비밀"
        )
        self.assertEqual(
            put(contracts=[dict(secret, value="forbidden")]).status_code, 422
        )
        self.assertEqual(
            put(contracts=[dict(secret, version="private")]).status_code, 422
        )
        self.assertEqual(put(jobs=[one], contracts=[secret]).status_code, 200)
        self.assertEqual(put(jobs=[]).status_code, 409)
        self.assertFalse(self.member().get(path).json()["jobs"])
        for kind in ("github", "gitea", "gitlab"):
            c = Mock(secret="only-for-transport")
            conf = {"scope": "me/demo"}
            item = {
                "title": "change",
                "iid": 12,
                "number": 12,
                "requested_reviewers": [{"login": "me"}],
                "html_url": "https://example.test/review",
                "head": {"sha": "a"},
                "sha": "a",
            }
            c.get.side_effect = [dict(login="me", username="me"), [item]]
            result = reviews(c, kind, conf, Action(action="reviews"))
            self.assertTrue(result["rows"][0]["assigned"])
            if kind == "gitlab":
                self.assertEqual(
                    c.get.call_args.kwargs["query"]["reviewer_username"], "me"
                )
            raw = [
                dict(
                    filename="readme", new_path="readme", patch="do not retain contents"
                )
            ]
            thread = dict(
                reviewThreads=dict(
                    nodes=[dict(isResolved=False)], pageInfo=dict(hasNextPage=False)
                )
            )
            c.exchange.return_value = dict(
                data=dict(repository=dict(pullRequest=thread))
            )
            c.get.side_effect = [
                raw,
                [
                    dict(
                        notes=[dict(resolvable=True, resolved=False)],
                        user=dict(login="me"),
                        state="REQUEST_CHANGES",
                    )
                ],
            ]
            result = reviews(c, kind, conf, Action(action="reviews", item="12"))
            self.assertEqual(result["unresolved"], 1)
            self.assertEqual(list(result["files"]), ["readme"])
            self.assertNotIn("do not retain", str(result))
            self.assertNotIn(c.secret, str(result))

    def test_planning_and_meeting_votes(self):
        reader = self.member()
        path = "/api/hub/plan"

        def save(data):
            return self.client.put(path, headers=HEADERS, json=data)

        d = dict(estimates={"a": {"kind": "연구", "planned": 30, "spent": 60}})
        self.assertEqual(save(d).json()["estimates"], d["estimates"])
        self.assertEqual(save(d).status_code, 409)
        self.assertEqual(reader.get(path).json()["estimates"], {})
        self.assertEqual(
            save(
                dict(cities=[dict(zone="UTC", start="25:00", end="10:00")])
            ).status_code,
            422,
        )
        slots = [1800000000, 1800003600]
        data = dict(title="일정", people=["reader"], minutes=30, slots=slots)
        self.assertEqual(
            self.post("hub/plan/polls", dict(data, people=["missing"])).status_code, 422
        )
        poll = self.post("hub/plan/polls", data).json()
        url = path + "/polls/" + str(poll["owner"]) + "/" + poll["key"]

        def vote(client, **kw):
            return client.put(
                url, headers=HEADERS, json=dict(revision=poll["revision"], **kw)
            )

        self.assertEqual(vote(reader, settle=slots[0]).status_code, 403)
        self.assertEqual(vote(reader, free=slots[:1], prefer=slots[1]).status_code, 422)
        row = vote(self.client, free=slots[:1], prefer=slots[0]).json()
        self.assertEqual(vote(reader, free=slots).status_code, 409)
        poll = reader.get(path + "/polls").json()[0]
        self.assertEqual(poll["revision"], row["revision"])
        self.assertNotIn("answers", poll)
        self.assertNotIn("people", poll)
        self.assertEqual(poll["answer"]["free"], [])
        self.assertEqual(vote(self.client, settle=slots[0]).status_code, 422)
        poll = vote(reader, free=slots).json()
        self.assertEqual(poll["counts"][0]["free"], 2)
        poll = vote(self.client, settle=slots[0]).json()
        self.assertEqual(vote(reader, free=[]).status_code, 409)
        self.assertEqual(
            self.client.delete(
                path + "/polls/" + poll["key"] + "?revision=" + poll["revision"],
                headers=HEADERS,
            ).status_code,
            200,
        )
        self.assertEqual(reader.get(path + "/polls").json(), [])

    def test_task_estimate_is_atomic(self):
        est = dict(kind="점검", planned=40, spent=50)
        result = self.post("today/tasks", dict(name="초안", estimate=est))
        self.assertEqual(result.status_code, 422)
        self.assertEqual(self.client.get("/api/today").json()["tasks"], [])
        result = self.post(
            "today/tasks", dict(name="초안", estimate=dict(est, spent=0))
        )
        task = result.json()["tasks"][0]
        path = "/api/today/tasks/" + task["id"]
        plan = self.client.get("/api/hub/plan").json()
        self.assertEqual(plan["estimates"][task["id"]]["spent"], 0)
        self.client.put(path, headers=HEADERS, json={"done": True})
        self.assertEqual(
            self.client.put(
                path, headers=HEADERS, json=dict(name="수정", estimate=est)
            ).status_code,
            409,
        )
        self.assertEqual(
            self.client.put(
                path,
                headers=HEADERS,
                json=dict(name="수정", estimate=est, plan_revision=plan["revision"]),
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.get("/api/hub/plan").json()["estimates"][task["id"]]["spent"],
            50,
        )
        self.assertEqual(self.member().get("/api/hub/plan").json()["estimates"], {})

    def test_board_capacity_server_guard(self):
        plan = self.client.put(
            "/api/hub/plan", headers=HEADERS, json=dict(limits={"진행": {"count": 1}})
        )
        self.assertEqual(plan.status_code, 200)
        data = [
            dict(id=k, title=k, project="개인", stage="진행", entered="2026-12-18")
            for k in ["a", "b"]
        ]
        url = "/api/workspace/kanban"
        self.assertEqual(
            self.client.put(
                url, headers=HEADERS, json=dict(records=data, revision="")
            ).status_code,
            422,
        )
        self.assertEqual(
            self.member()
            .put(url, headers=HEADERS, json=dict(records=data, revision=""))
            .status_code,
            200,
        )
        data[0]["stage"] = "검토"
        self.assertEqual(
            self.client.put(
                url, headers=HEADERS, json=dict(records=data, revision="")
            ).status_code,
            200,
        )

    def test_watch_room_grants_and_handoff(self):
        reader = self.member()
        room = self.post(
            "hub/rooms", dict(title="함께", members={"reader": "view"})
        ).json()
        url = f"/api/hub/pulse/watch/{room['owner']}/{room['key']}"
        body = dict(
            track={"title": "공개 영상", "id": "abcde12345_"}, offset=70, playing=True
        )
        self.assertEqual(reader.put(url, json=body, headers=HEADERS).status_code, 403)
        self.assertEqual(
            self.client.put(
                url,
                json=dict(body, track=dict(title="연결", id="jf:secret:private")),
                headers=HEADERS,
            ).status_code,
            422,
        )
        sent = self.client.put(url, json=body, headers=HEADERS).json()
        self.assertGreaterEqual(reader.get(url).json()["offset"], 70)
        self.assertEqual(
            self.client.put(url, json=body, headers=HEADERS).status_code, 409
        )
        self.assertEqual(
            self.client.put(
                url, json=dict(revision=sent["revision"]), headers=HEADERS
            ).json(),
            dict(revision=""),
        )
        path = "hub/studio/devices"
        self.post(path, dict(device="room", name="집", output="스피커"))
        result = self.post(
            "hub/studio/rooms",
            dict(
                device="a",
                targets=["room"],
                action="cue",
                transfer="key",
                track=body["track"],
            ),
        )
        self.assertEqual(result.status_code, 200)
        self.assertNotIn(
            "transfer", self.post(path, dict(device="a")).json()["devices"][0]
        )
        self.assertEqual(
            self.post(path, dict(device="room", name="집")).json()["command"][
                "transfer"
            ],
            "key",
        )
        self.post(
            path,
            dict(
                device="room",
                name="집",
                playing_id=body["track"]["id"],
                playing=True,
                transfer="key",
            ),
        )
        self.assertEqual(
            self.post(path, dict(device="a")).json()["devices"][0]["transfer"], "key"
        )
        self.assertEqual(
            reader.post("/api/" + path, headers=HEADERS, json=dict(device="b")).json()[
                "devices"
            ],
            [],
        )

    def test_clip_range_and_privacy(self):
        viewer = self.member()
        url = "/api/hub/study"
        sample = dict(
            kind="podcast",
            id="https://audio.example/1.mp3",
            title="책",
            group="발표",
            start=30.25,
            end=40,
            note="낭독",
            at=100,
        )
        for clip in [
            dict(sample, end=10),
            dict(sample, id="file:///a"),
            dict(sample, id="https://key@secret.example"),
            dict(sample, kind="audio"),
        ]:
            self.assertEqual(
                self.client.put(
                    url, json=dict(clips={"a": clip}), headers=HEADERS
                ).status_code,
                422,
            )
        self.assertEqual(
            self.client.put(
                url, json=dict(clips={"a": sample}), headers=HEADERS
            ).json()["clips"]["a"]["start"],
            30.25,
        )
        self.assertEqual(viewer.get(url).json()["clips"], {})

    def test_shared_expenses_reservations_rotation(self):
        reader = self.member()
        room = self.post(
            "hub/rooms", dict(title="집", members={"reader": "edit"})
        ).json()
        url = f"/api/hub/household/{room['owner']}/{room['key']}"
        state = {"revision": ""}

        def act(action, client=self.client, status=200, **data):
            response = client.post(
                url,
                headers=HEADERS,
                json=dict(action=action, revision=state["revision"], **data),
            )
            self.assertEqual(response.status_code, status, response.text)
            if status == 200:
                state.update(response.json())
                return state

        a = act("join")["me"]
        self.assertNotIn("members", reader.get(url).json())
        act("item", reader, 403, title="미가입")
        b = act("join", reader)["me"]
        bill = act(
            "bill",
            title="장보기",
            amount=101,
            paid={a: 91, b: 10},
            weights={a: 1, b: 2},
        )["bills"][0]
        self.assertEqual(sum(bill["shares"].values()), 101)
        receipt = bill["receipts"][0]
        self.assertEqual(receipt["amount"], 57)
        for _ in range(2):
            act("approve", id=receipt["id"])
        self.assertEqual(state["bills"][0]["receipts"][0]["confirmed"], [a])
        act("approve", reader, id=receipt["id"])
        self.assertEqual(state["bills"][0]["receipts"][0]["confirmed"], [a, b])
        item = act("item", title="차", before=10, after=15)["items"][0]["id"]
        reservation = act("reserve", id=item, start=10000, end=11000)["bookings"][0]
        act("reserve", reader, id=item, start=11500, end=12000)
        self.assertEqual(state["bookings"][1]["waiting"], 1)
        act("cancel", reader, 403, id=reservation["id"])
        act("cancel", id=reservation["id"])
        self.assertEqual(state["bookings"][0]["waiting"], 0)
        act("absent", reader, day="2027-01-01")
        r = act("rota", title="설거지", day="2027-01-01")["rota"][0]
        self.assertEqual(r["person"], a)
        s = act("rota", title="청소", day="2027-01-02")["rota"][0]
        self.assertEqual(s["person"], b)
        act("offer", id=r["id"], target=s["id"])
        act("accept", reader, 422, id=s["id"], target=r["id"])
        act("absent", reader, day="2027-01-01")
        act("accept", reader, id=s["id"], target=r["id"])
        self.assertEqual(state["rota"][0]["person"], a)
        self.client.put(
            f"/api/hub/rooms/{room['owner']}/{room['key']}",
            headers=HEADERS,
            json=dict(title="집", members={}, revision=room["revision"]),
        ).raise_for_status()
        self.assertEqual(reader.get(url).status_code, 404)
        self.assertEqual(len(self.client.get(url).json()["bills"]), 1)

    def test_pantry_revision_and_expiry_order(self):
        home = "/api/hub/home"
        food = dict(id="milk", name="우유", unit="ml", amount=50, due="2030-01-01")
        saved = self.client.put(
            home,
            headers=HEADERS,
            json=dict(
                foods=[food, dict(food, id="first", due="2027-01-01", amount=20)]
            ),
        ).json()
        self.assertEqual(self.member().get(home).json()["foods"], [])
        item = dict(
            title="간식",
            id="meal",
            body="굽기",
            servings=2,
            ingredients="우유 | 50 | ml\n달걀 | 3 | 개",
        )
        book = self.client.put(
            "/api/workspace/recipes",
            headers=HEADERS,
            json=dict(records=[item], revision=""),
        ).json()
        data = dict(
            version=book["revision"],
            revision=saved["revision"],
            recipe="meal",
            servings=2,
        )
        meal = self.post("hub/home/meal", data).json()
        self.assertEqual(meal["state"]["foods"], [dict(food, amount=20)])
        self.assertEqual(meal["added"], 1)
        self.assertEqual(self.post("hub/home/meal", data).status_code, 409)
        self.assertEqual(
            len(self.client.get("/api/workspace/shopping").json()["records"]), 1
        )

    def form_fixture(self):
        app = dict(
            id="farm",
            name="farm",
            view="table",
            fields=[
                dict(
                    id="name", type="text", name="title", required=True, hint="PRIVATE"
                ),
                dict(
                    id="maybe",
                    type="date",
                    name="date",
                    required=True,
                    when="name",
                    equals="date",
                ),
                dict(id="note", type="text", name="private", hidden=True),
            ],
            rows=[
                dict(id="one", values=dict(name="share", note="hidden")),
                dict(id="two", values=dict(name="other")),
            ],
        )
        self.client.put(
            "/api/hub/forge", json=dict(apps=[app]), headers=HEADERS
        ).raise_for_status()
        return self.member()

    def test_restricted_projection(self):
        other = self.form_fixture()
        path = "/api/hub/workbench/share/farm"
        body = dict(username="reader", mode="read", rows=["one"], fields=["name"])
        for patch in [dict(mode="edit"), dict(fields=["note"]), dict(rows=["missing"])]:
            self.assertEqual(
                self.client.put(
                    path, json=dict(body, **patch), headers=HEADERS
                ).status_code,
                422,
            )
        self.client.put(path, json=body, headers=HEADERS).raise_for_status()
        shared = "/api/hub/workbench/shared"
        data = other.get(shared).json()["received"][0]
        self.assertEqual(
            data["app"]["rows"], [dict(id="one", values=dict(name="share"))]
        )
        self.assertNotIn("PRIVATE", str(data))
        self.assertNotIn("note", str(data))
        self.assertEqual(
            other.put(
                shared + "/" + str(data["owner"]) + "/farm",
                headers=HEADERS,
                json=dict(revision=data["revision"], rows=[]),
            ).status_code,
            403,
        )
        grant = self.client.get("/api/hub/pulse/access").json()[0]
        self.post("hub/pulse/access", grant).raise_for_status()
        self.assertEqual(other.get(shared).json()["received"], [])

    def test_private_queue(self):
        other = self.form_fixture()
        path = "/api/hub/forms/request/farm"
        token = self.client.put(
            path,
            headers=HEADERS,
            json=dict(title="문의", days=1, limit=1, fields=["name", "maybe"]),
        ).json()["token"]
        headers = {**HEADERS, "X-Dock-Form": token}
        submit = "/api/hub/forms/send"
        self.assertNotIn("PRIVATE", other.get(submit, headers=headers).text)
        for data in [
            dict(name="date"),
            dict(name="one", maybe="2000-01-01"),
            dict(name="a", note="x"),
        ]:
            self.assertEqual(
                other.post(submit, headers=headers, json=dict(values=data)).status_code,
                422,
            )
        body = dict(values=dict(name="valid"))
        self.assertEqual(
            other.post(submit, headers=headers, json=body).json(), {"ok": True}
        )
        self.assertEqual(
            other.post(submit, headers=headers, json=body).status_code, 404
        )
        self.assertEqual(other.get(path).json(), {})
        desk = "/api/hub/forge"
        self.assertNotIn("valid", self.client.get(desk).text)
        decision = dict(id=self.client.get(path).json()["queue"][0]["id"], accept=True)
        self.client.post(path, headers=HEADERS, json=decision).raise_for_status()
        self.assertEqual(
            self.client.post(path, headers=HEADERS, json=decision).status_code, 409
        )
        self.assertEqual(
            self.client.get(desk).json()["apps"][0]["rows"][0]["values"], body["values"]
        )

    def test_assignment(self):
        other = self.form_fixture()
        path = "/api/hub/forms/stages/farm"
        policy = dict(
            fields=["name"],
            steps=[dict(title="read", handler="reader", evidence="name")],
        )
        self.client.put(path, headers=HEADERS, json=policy).raise_for_status()
        self.client.post(path + "/one", headers=HEADERS).raise_for_status()
        queue = "/api/hub/forms/assigned"
        self.assertEqual(self.client.get(queue).json(), [])
        task = other.get(queue).json()[0]
        self.assertNotIn("hidden", str(task))
        route = queue + f"/{task['owner']}/farm/{task['id']}"
        body = dict(index=0, evidence="done")
        self.assertEqual(
            self.client.post(route, headers=HEADERS, json=body).status_code, 403
        )
        self.assertEqual(
            other.post(route, headers=HEADERS, json=dict(index=0)).status_code, 422
        )
        other.post(route, headers=HEADERS, json=body).raise_for_status()
        self.assertEqual(other.get(queue).json(), [])
        self.assertEqual(other.post(route, headers=HEADERS, json=body).status_code, 403)
        self.assertEqual(
            self.client.get(path).json()["items"][0]["history"][0]["evidence"], "done"
        )

    def test_discussion_point_shift(self):
        guest = self.member()
        room = self.post(
            "hub/rooms",
            dict(
                title="team",
                entries=[dict(title="guide", kind="메모", detail="A|B\nC")],
                members=dict(reader="view"),
            ),
        ).json()
        path = f"hub/review/{room['owner']}/{room['key']}/"

        def visitor(route, **data):
            return guest.post("/api/" + path + route, headers=HEADERS, json=data)

        card = room["entries"][0]["id"]
        for index, s in enumerate(["a", "b", "another"]):
            r = visitor(
                "discuss",
                entry=card,
                revision=room["revision"],
                field="detail",
                cell=index % 2,
                note="why",
                suggestion=s,
            )
            r.raise_for_status()
            verdict = dict(id=r.json()["id"], action="accept", reason="approved")
            self.assertEqual(visitor("decide", **verdict).status_code, 403)
            if not index:
                decisions = []
            decisions.append(verdict)
        for data in decisions[:2]:
            self.post(path + "decide", data).raise_for_status()
        self.assertEqual(self.post(path + "decide", decisions[2]).status_code, 409)
        current = guest.get("/api/hub/rooms").json()[0]
        self.assertEqual(current["entries"][0]["detail"], "a|b\nC")
        self.assertEqual(visitor("point", card=card).status_code, 403)
        self.post(path + "point", dict(card=card, x=0.1, y=0.8)).raise_for_status()
        self.assertEqual(
            guest.get("/api/" + path + "point").json(),
            dict(card=card, x=0.1, y=0.8, mine=False),
        )
        body = dict(
            receiver="reader", items=[dict(id="x", kind="경보", title="message")]
        )
        sheet = self.post(path + "handoff", body).json()
        ack = dict(sheet=sheet["id"], item=0)
        self.assertEqual(self.post(path + "receipt", ack).status_code, 403)
        visitor("receipt", **ack).raise_for_status()
        self.assertEqual(self.post(path + "handoff", body).status_code, 409)
        self.client.put(
            f"/api/hub/rooms/{room['owner']}/{room['key']}",
            json=dict(
                title="team",
                entries=current["entries"],
                revision=current["revision"],
                members={},
            ),
            headers=HEADERS,
        ).raise_for_status()
        self.assertEqual(guest.get("/api/" + path + "point").status_code, 404)
        self.assertEqual(guest.get("/api/" + path[:-1]).status_code, 404)
        self.assertEqual(len(self.client.get("/api/" + path[:-1]).json()["threads"]), 3)

    def test_passage(self):
        other = self.form_fixture()
        path = "hub/passage"
        source = self.client.get("/api/" + path).json()
        password = "demo-selection-2026"
        pack = self.post(
            path + "/pack",
            dict(
                target="reader",
                password=password,
                tabs=[source["tabs"][0]["id"]],
                custom=["farm"],
            ),
        )
        pack.raise_for_status()
        preview = dict(document=pack.json(), password=password)
        self.assertEqual(self.post(path + "/preview", preview).status_code, 403)
        for i in range(2):
            plan = other.post(
                "/api/" + path + "/preview", headers=HEADERS, json=preview
            )
            plan.raise_for_status()
            apply = "/api/" + path + "/apply/" + plan.json()["id"]
            other.post(apply, headers=HEADERS).raise_for_status()
            self.assertEqual(other.post(apply, headers=HEADERS).status_code, 409)
        rows = other.get("/api/hub/forge").json()["apps"]
        self.assertEqual(len(set(a["id"] for a in rows)), 2)
        self.assertNotIn("farm", [a["id"] for a in rows])
        self.assertEqual(rows[-1]["name"], "farm · 이전")

    def test_bulk_undo_protects_later_changes(self):
        page = dict(id="book", title="A", body="original", section="책")
        widget = dict(
            widget_type="hub.view", title="results", layout=dict(x=0, y=0, w=4, h=3)
        )
        links = [dict(name=n, url="https://example.test/" + n) for n in ("one", "two")]
        doc = dict(
            tabs=[dict(name="case", categories=[dict(name="proof", links=links)])],
            widgets=[widget],
            workspace=dict(apps=dict(wiki=[page]), grids={}, widget_ids=["one"]),
        )
        preview = self.post("backups/import-preview", dict(document=doc))
        preview.raise_for_status()
        self.post(
            "backups/import",
            dict(preview_id=preview.json()["preview_id"], apply_apps=True),
        ).raise_for_status()
        route = "/api/hub/bundles"
        k = self.client.get(route).json()[0]["id"]
        path = route + "/" + k
        self.assertEqual(self.member().get(path).status_code, 404)
        possible = self.client.get(path).json()
        self.assertEqual(len(possible), 4)
        url = "/api/workspace/wiki"
        entry = self.client.get(url).json()
        entry["records"][0]["body"] = "protected"
        self.client.put(url, headers=HEADERS, json=entry).raise_for_status()
        response = self.client.post(
            path, headers=HEADERS, json=dict(ids=[i["id"] for i in possible])
        )
        self.assertEqual(response.json(), dict(restored=3, skipped=1))
        self.assertEqual(self.client.get(url).json()["records"][0]["body"], "protected")
        self.assertFalse(
            any(
                v["name"] in ("one", "two")
                for t in self.client.get("/api/portal").json()["tabs"]
                for c in t["categories"]
                for v in c["links"]
            )
        )

    def test_incremental_assembly(self):
        from app.modules.hub.content.archive import separate, assemble
        import json

        original = self.post("backups/export", dict(include_apps=True)).json()
        root, parts = separate(original)
        restored = assemble(
            dict(root=root, created=original["created_at"]),
            lambda key: json.loads(parts[key][0]),
        )
        self.assertEqual(restored, original)
        original["tabs"][0]["name"] = "other"
        _, changed = separate(original)
        self.assertEqual(len(set(changed) - set(parts)), 2)

    def test_owner_visibility_and_departure(self):
        guest = self.form_fixture()
        room = self.post(
            "hub/rooms",
            dict(
                title="shared",
                entries=[dict(title="shared doc", kind="메모", detail="access")],
                members=dict(reader="edit"),
            ),
        ).json()
        own = room["owner"]
        path = "/api/hub/steward/"
        route = path + "departure/" + str(own)
        self.assertEqual(guest.get(route).status_code, 403)
        grant = "/api/hub/workbench/share/farm"
        self.client.put(
            grant,
            headers=HEADERS,
            json=dict(username="reader", mode="read", rows=["one"], fields=["name"]),
        ).raise_for_status()
        report = self.client.get(route).json()
        item = next(v for v in report["shared"] if v["kind"] == "room")
        uid = item["editors"][0]["uid"]
        self.assertNotIn(
            "hidden", self.client.get(path + f"visibility/app/farm/{uid}").text
        )
        self.assertEqual(
            guest.get(path + f"visibility/app/farm/{uid}").status_code, 404
        )

        def move(kind):
            row = next(
                v for v in self.client.get(route).json()["shared"] if v["kind"] == kind
            )
            return self.client.post(
                route,
                headers=HEADERS,
                json=dict(id=row["id"], kind=kind, rev=row["rev"], target=uid),
            )

        self.assertEqual(move("app").status_code, 409)
        move("room").raise_for_status()
        self.assertEqual(guest.get("/api/hub/rooms").json()[0]["role"], "owner")
        self.assertEqual(self.client.get("/api/hub/rooms").json(), [])
        self.client.put(
            grant, headers=HEADERS, json=dict(username="reader", mode="edit")
        ).raise_for_status()
        move("app").raise_for_status()
        self.assertEqual(guest.get("/api/hub/forge").json()["apps"][0]["id"], "farm")
        self.assertEqual(self.client.get("/api/hub/forge").json()["apps"], [])

    def test_shared_diagnostics(self):
        import time

        guest = self.member()
        self.form_window = time.time()
        data = self.post(
            "hub/steward/diagnostic",
            dict(start=self.form_window - 4500, end=self.form_window + 3),
        )
        data.raise_for_status()
        self.assertNotIn("test-owner", data.text)
        self.assertNotIn("http", data.text)
        self.assertEqual(
            self.post(
                "hub/steward/diagnostic", dict(start=0, end=time.time())
            ).status_code,
            422,
        )
        self.post("hub/steward/capacity", dict(days=30, raw=True)).raise_for_status()
        path = "/api/hub/steward/capacity"
        self.assertEqual(self.client.get(path).json()["history"][0]["days"], 30)
        self.assertEqual(guest.get(path).json()["history"], [])

    def test_plugin_sandbox_and_cohort_rollback(self):
        path = "hub/steward/"
        endpoint = "/api/" + path
        other = self.member()
        body = dict(
            type="service",
            name="pilot",
            url="https://example.test",
            path="data.count",
            shape={"count": "number"},
        )
        original = self.client.get("/api/hub").json()
        trial = self.post(path + "plugin-trial", dict(candidate=body)).json()
        self.assertTrue(trial["registered"] and trial["removed"])
        self.assertEqual(original, self.client.get("/api/hub").json())
        self.client.put(
            "/api/hub",
            json=dict(revision=original["revision"], settings=dict(plugins=[body])),
            headers=HEADERS,
        ).raise_for_status()
        changed = dict(
            candidate={**body, "version": "1.2.0", "shape": {"total": "number"}}
        )
        self.assertTrue(self.post(path + "plugin-trial", changed).json()["issues"])
        out = self.post(
            path + "plugin-trial", dict(**changed, rename=dict(count="total"))
        ).json()
        self.assertTrue(out["upgrade"])
        self.assertEqual(out["migrated"], dict(total=42))
        self.assertEqual(
            self.post(
                path + "plugin-trial",
                {"candidate": {**body, "permissions": ["read-files"]}},
            ).status_code,
            422,
        )
        self.assertEqual(other.get(endpoint + "trials").status_code, 403)
        opts = self.client.get(endpoint + "trials").json()["options"]
        target = next(
            opt["id"]
            for opt in opts
            if opt["name"].startswith("reader") and not opt["id"].startswith("user-")
        )
        enable = dict(key="check", targets=[target])
        self.assertEqual(
            other.post(endpoint + "trials", headers=HEADERS, json=enable).status_code,
            403,
        )
        self.post(path + "trials", enable).raise_for_status()
        self.assertEqual(self.post(path + "trials", enable).status_code, 409)
        self.assertEqual(
            self.client.get("/api/hub/feed").json()["trials"]["features"], []
        )
        self.assertEqual(
            other.get("/api/hub/feed").json()["trials"]["features"], ["check"]
        )
        signal = dict(key="check", result="error")
        other.post(endpoint + "signal", headers=HEADERS, json=signal).raise_for_status()
        r = self.client.get(endpoint + "trials").json()["policies"]["check"]
        self.assertEqual(r["error"], 1)
        self.post(
            path + "trials", dict(key="check", undo=True, revision=r["revision"])
        ).raise_for_status()
        self.assertEqual(
            other.post(endpoint + "signal", headers=HEADERS, json=signal).status_code,
            403,
        )

    def test_usage_shapes_low_quota_and_account(self):
        from app.integrations.transport import Client
        from app.integrations.usage import observe_headers
        from app.db.models import ServiceIntegration
        from app.db.session import SessionLocal
        from unittest.mock import patch

        other = self.member()
        base = "integrations/jsonapi"
        row = self.post(
            base, dict(name="CPU", base_url="https://example.test", scope="data.cpu")
        ).json()
        key = row["id"]
        usage = "/api/hub/usage/" + key
        path = "/api/dashboard/layout"
        data = self.client.get(path).json()
        data["widgets"] = [
            dict(
                widget_type="jsonapi.summary",
                integration_id=key,
                layout=dict(x=x, y=0, w=4, h=3),
            )
            for x in (0, 4)
        ]
        a, b = self.client.put(path, headers=HEADERS, json=data).json()["widgets"]

        def query(w):
            return self.post(base + "/" + key + "/refresh?widget_id=" + w["id"], {})

        def clear():
            with SessionLocal.begin() as db:
                r = db.get(ServiceIntegration, key)
                r.result = {}

        def read(client, path, **kw):
            client.requests += 1

            class Headers:
                status = 200

                def getheader(self, k):
                    return {
                        "RateLimit-Remaining": "2",
                        "RateLimit-Limit": "20",
                        "RateLimit-Reset": "300",
                    }.get(k)

            observe_headers(client, Headers())
            return {"data": {"cpu": 12, "unit": "%", "password": "hidden"}}

        with patch.object(Client, "get", read):
            query(a).raise_for_status()
            query(b).raise_for_status()
        result = self.client.get(usage).json()
        self.assertEqual(result["counts"], [1, 0, 1])
        self.assertEqual(result["quota"]["left"], 2)
        self.assertNotIn("password", str(result))
        self.assertEqual(result["shape"]["data.cpu"]["unit"], "%")
        policy = dict(revision=result["revision"], reserve=2, priority=[a["id"]])
        self.assertEqual(other.get(usage).status_code, 404)
        self.assertEqual(
            other.put(usage, json=policy, headers=HEADERS).status_code, 404
        )
        self.assertEqual(
            self.client.put(
                usage, json={**policy, "priority": ["not-a-card"]}, headers=HEADERS
            ).status_code,
            422,
        )
        self.client.put(usage, json=policy, headers=HEADERS).raise_for_status()
        self.assertEqual(
            self.client.put(usage, json=policy, headers=HEADERS).status_code, 409
        )
        clear()
        with patch.object(
            Client, "get", return_value={"data": {"usage": 31, "unit": "%"}}
        ) as fetch:
            self.assertEqual(query(b).status_code, 429)
            self.assertEqual(query(a).status_code, 502)
            fetch.assert_called_once()
        result = self.client.get(usage).json()
        self.assertIn("data.usage", result["shape"])
        self.assertIn("data.cpu", result["baseline"])
        clear()
        with patch.object(
            Client, "get", return_value={"data": {"cpu": 31, "unit": "W"}}
        ):
            query(a).raise_for_status()
        result = self.client.get(usage).json()
        self.assertEqual(result["shape"]["data.cpu"]["unit"], "W")
        self.assertEqual(result["baseline"]["data.cpu"]["unit"], "%")
        self.client.put(
            usage,
            json=dict(**policy, version=result["version"], accept=result["at"]),
            headers=HEADERS,
        ).raise_for_status()
        self.assertEqual(self.client.get(usage).json()["baseline"], result["shape"])

    def test_habitat_bounds_private_layout_and_linked_measurements(self):
        from unittest.mock import patch
        from app.integrations.transport import Client

        client = self.member()
        url = "/api/hub/habitat"
        room = dict(id="bed", name="침실", x=2, y=0, width=60, height=50)

        def put(home, who=self.client):
            return who.put(url, headers=HEADERS, json=home)

        base = dict(rooms=[room])
        self.assertEqual(put(dict(rooms=[{**room, "width": 100}])).status_code, 422)
        link = self.post(
            "integrations/jsonapi",
            dict(name="전력", base_url="https://meter.test", scope="watts"),
        ).json()
        sensor = dict(
            id="plug", name="침실 전력", type="watts", zone="bed", service=link["id"]
        )
        body = dict(
            **base, sensors=[sensor], readings=[dict(sensor="plug", at=155, value=12)]
        )
        self.assertEqual(put(body, client).status_code, 404)
        with patch.object(Client, "get", return_value={"watts": 32}):
            self.post(
                "integrations/jsonapi/" + link["id"] + "/refresh", {}
            ).raise_for_status()
        out = put(body)
        out.raise_for_status()
        self.assertEqual(out.json()["live"]["plug"][-1][1], 32)
        self.assertEqual(put(body).status_code, 409)
        self.assertFalse(client.get(url).json()["home"]["sensors"])
        self.assertEqual(
            put({**out.json()["home"], "image": "missing"}).status_code, 404
        )

    def test_shared_appliances_notify_only_enrolled_people(self):
        reader = self.member()
        room = self.post(
            "hub/rooms", dict(title="가전", members={"reader": "edit"})
        ).json()
        url = f"/api/hub/household/{room['owner']}/{room['key']}"

        def act(client, action, **kwargs):
            result = client.post(
                url,
                headers=HEADERS,
                json=dict(
                    action=action, revision=client.get(url).json()["revision"], **kwargs
                ),
            )
            result.raise_for_status()
            return result.json()

        a = act(self.client, "join")["me"]
        b = act(reader, "join")["me"]
        alerts = act(
            self.client, "appliance", id="dry", target=b, title="건조기", start=123
        )
        self.assertNotIn("alerts", alerts["appliances"][0])

        def seen(client):
            return next(
                item["seen"]
                for item in client.get("/api/hub/feed").json()["events"]
                if "건조기" in item["message"]
            )

        self.assertFalse(seen(reader))
        act(reader, "collected", id="dry", target=a)
        self.assertTrue(seen(self.client))
        self.assertTrue(seen(reader))

    def test_room_guide_controls_are_scoped_rotatable_and_expire(self):
        import time
        from unittest.mock import patch
        from app.integrations.transport import Client
        from app.db.session import SessionLocal
        from app.db.models import DockRecord
        from sqlalchemy import select
        from fastapi.testclient import TestClient
        from app.main import app

        guest = TestClient(app)
        url = "/api/hub/stay"
        conf = dict(
            name="Lamp",
            scope="light.room",
            base_url="https://house.test",
            token="private-access",
        )
        link = self.post("integrations/homeassistant", conf).json()
        room = dict(
            id="room", name="침실", guide="문을 닫으세요", x=0, y=0, width=50, height=50
        )
        base = dict(
            rooms=[room],
            sensors=[
                dict(
                    id="lamp",
                    zone="room",
                    name="독서등",
                    type="light",
                    service=link["id"],
                )
            ],
        )
        home = self.client.put("/api/hub/habitat", json=base, headers=HEADERS).json()[
            "home"
        ]
        body = dict(
            room="room",
            revision=home["revision"],
            sensors=["lamp"],
            expires=int(time.time()) + 3600,
        )
        invite = self.post("hub/stay", body).json()
        token = {**HEADERS, "X-Dock-Guest": invite["token"]}
        out = guest.get(url + "/guest", headers=token)
        out.raise_for_status()
        self.assertNotIn("private-access", out.text)
        self.assertNotIn("light.room", out.text)
        self.assertNotIn(link["id"], out.text)
        did = out.json()["devices"][0]["id"]

        def cmd(command):
            return guest.post(
                url + "/guest", headers=token, json=dict(id=did, command=command)
            )

        with patch.object(Client, "exchange", return_value=None) as send:
            self.assertEqual(cmd("media_play").status_code, 403)
            cmd("turn_on").raise_for_status()
            self.assertEqual(cmd("turn_off").status_code, 429)
            send.assert_called_once()
            self.assertEqual(send.call_args.args[0], "/api/services/light/turn_on")
            self.assertIn(b"light.room", send.call_args.kwargs["body"])
        self.client.put(
            "/api/integrations/homeassistant/" + link["id"],
            headers=HEADERS,
            json={**conf, "scope": "light.study"},
        ).raise_for_status()
        self.assertFalse(guest.get(url + "/guest", headers=token).json()["devices"])
        self.assertEqual(cmd("turn_off").status_code, 403)
        with SessionLocal.begin() as db:
            r = db.scalar(
                select(DockRecord).where(DockRecord.key == "stay:" + invite["id"])
            )
            r.data = {**r.data, "expires": time.time() - 1}
        self.assertEqual(guest.get(url + "/guest", headers=token).status_code, 404)
        self.assertEqual(cmd("turn_on").status_code, 404)

    def test_reading_services_and_confined_selection(self):
        from unittest.mock import patch
        from app.integrations.transport import Client
        from xml.etree.ElementTree import fromstring

        other = self.member()

        def create(kind, **kw):
            payload = {"name": "test", "base_url": "https://reader.test"}
            if kind != "kiwix":
                payload["token"] = "confidential-123"
            res = self.post("integrations/" + kind, {**payload, **kw})
            res.raise_for_status()
            return res.json()["id"]

        def summary(kind, key):
            response = self.post(f"integrations/{kind}/{key}/refresh", {})
            response.raise_for_status()
            self.assertNotIn("confidential-123", response.text)
            return response.json()

        key = create("readeck")
        data = [
            dict(
                id="r1",
                title="Article",
                reading_time=18,
                read_progress=50,
                url="https://reader.test/article",
            ),
            dict(id="r2", read_progress=100),
        ]
        with patch.object(Client, "get", return_value=data) as fetch:
            self.assertEqual(
                summary("readeck", key)["metrics"], {"unread": 1, "minutes": 9}
            )
            self.assertEqual(fetch.call_args.kwargs["auth"], "Bearer confidential-123")
        body = dict(action="article", key="r1")
        url = "hub/catalogue/" + key
        with patch.object(
            Client, "exchange", return_value=b"<p>hello</p><script>hidden</script>"
        ) as req:
            self.assertEqual(
                other.post("/api/" + url, json=body, headers=HEADERS).status_code, 404
            )
            self.assertEqual(self.post(url, {**body, "key": "../r2"}).status_code, 422)
            self.assertEqual(self.post(url, body).json()["text"], "hello")
            req.assert_called_once()
            self.assertEqual(req.call_args.args[0], "/api/bookmarks/r1/article")
        with patch.object(Client, "get", return_value=[dict(text="cool")]):
            self.assertEqual(
                self.post(url, dict(action="quotes", key="r1")).json()["quotes"],
                ["cool"],
            )
        kind = "zotero"
        key = create(kind, scope="users/37/ABCD1234")
        with patch.object(
            Client,
            "get",
            return_value=[
                dict(
                    key="X",
                    citation="<b>Jones</b>",
                    data=dict(itemType="book", title="Title", DOI="123"),
                ),
                dict(key="Y", data=dict(itemType="note", note="text")),
            ],
        ) as fetch:
            result = summary(kind, key)
            self.assertEqual(result["metrics"]["notes"], 1)
            self.assertEqual(result["records"][0]["citation"], "Jones")
            self.assertEqual(
                fetch.call_args.args[0], "/users/37/collections/ABCD1234/items"
            )
        key = create("kiwix")
        xml = fromstring(
            '<feed xmlns="urn:atom"><entry><id>file</id><title>Test</title><updated>2026-03-11</updated></entry></feed>'
        )
        with patch.object(Client, "exchange", return_value=xml):
            self.assertEqual(summary("kiwix", key)["metrics"]["date"], "2026-03-11")
        search = fromstring(
            "<rss><channel><item><title>Pinned</title><link>/content/A</link></item><item><link>https://other.test/content/B</link></item></channel></rss>"
        )
        with patch.object(Client, "exchange", return_value=search) as request:
            result = self.post(
                "hub/catalogue/" + key, dict(action="search", term="word")
            ).json()
            self.assertEqual(len(result["records"]), 1)
            self.assertEqual(request.call_args.kwargs["query"]["pattern"], "word")
        key = create("miniflux")
        with patch.object(
            Client,
            "get",
            return_value=dict(
                entries=[
                    dict(id=i, title="a", content="<p>hi</p>", feed=dict(title=n))
                    for i, n in enumerate(["Alpha", "Beta"])
                ]
            ),
        ) as fetch:
            self.assertEqual(summary("miniflux", key)["metrics"]["sources"], 2)
            self.assertEqual(
                fetch.call_args.kwargs["headers"]["X-Auth-Token"], "confidential-123"
            )

    def connected_service(self, kind, client=None, **opts):
        res = (client or self.client).post(
            "/api/integrations/" + kind,
            headers=HEADERS,
            json=dict(name="연동 시험", base_url="https://source.test", **opts),
        )
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()["id"]

    def collected(self, kind, key):
        r = self.post(f"integrations/{kind}/{key}/refresh", {})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertNotIn("contract-test-only", r.text)
        return r.json()

    def test_document_services_and_restricted_club(self):
        from unittest.mock import patch
        from app.integrations.transport import Client
        from xml.etree.ElementTree import fromstring

        reader = self.member()
        token = "contract-test-only"
        key = self.connected_service("booklore", scope="link", token=token)
        room = self.post(
            "hub/rooms", dict(title="책", members={"reader": "view"})
        ).json()
        path = f"/club/{room['owner']}/{room['key']}"
        url = f"hub/catalogue/{key}" + path
        r = self.post(url, dict(action="target", title="봄", start=5, end=10))
        self.assertEqual(r.status_code, 200, r.text)
        body = dict(
            action="question", text="무슨 계절?", page=4, revision=r.json()["revision"]
        )
        self.assertEqual(self.post(url, body).status_code, 422)
        body["page"] = 8
        self.assertEqual(self.post(url, body).status_code, 200)
        self.assertEqual(self.post(url, body).status_code, 409)
        self.assertEqual(
            reader.post("/api/" + url, json=body, headers=HEADERS).status_code, 404
        )
        other = self.connected_service("booklore", reader, scope="read", token=token)
        self.assertEqual(
            reader.post(
                "/api/hub/catalogue/" + other + path, json=body, headers=HEADERS
            ).status_code,
            403,
        )
        with patch.object(
            Client,
            "exchange",
            return_value=fromstring("<feed><entry><title>봄</title></entry></feed>"),
        ):
            self.assertEqual(
                self.collected("booklore", key)["metrics"]["target"], "5–10쪽"
            )
        gid = self.connected_service("grist", scope="abc/Table1", token=token)
        with patch.object(
            Client,
            "get",
            return_value=dict(
                records=[dict(id=n, fields={"API_key": "no", "n": n}) for n in range(4)]
            ),
        ):
            self.assertEqual(self.collected("grist", gid)["metrics"]["count"], 4)
        self.client.put(
            "/api/hub/catalogue/" + gid + "/filter",
            headers=HEADERS,
            json=dict(column="n", value="1"),
        ).raise_for_status()
        data = self.collected("grist", gid)
        self.assertNotIn("API_key", str(data))
        self.assertEqual(data["metrics"]["match"], 1)
        did = self.connected_service("documenso", token=token)
        r = dict(
            signingStatus="NOT_SIGNED",
            sendStatus="SENT",
            email="secret@test",
            token=token,
            expiresAt="2027-01-01",
        )
        with patch.object(
            Client,
            "get",
            return_value=dict(
                data=[dict(title="계약", status="PENDING", recipients=[r])]
            ),
        ):
            result = self.collected("documenso", did)
            self.assertNotIn("secret@test", str(result))
            self.assertEqual(result["metrics"]["due"], "2027-01-01")

    def test_document_note_attachment_and_version(self):
        from unittest.mock import patch
        from app.integrations.transport import Client

        f, n, r = ["a" * 32, "b" * 32, "c" * 32]
        key = self.connected_service("joplin", scope=f, token="contract-test-only")
        path = "hub/catalogue/" + key
        note = dict(
            id=n, title="현장", body="기록", parent_id=f, updated_time=1723000000000
        )
        resource = dict(items=[dict(id=r, title="사진", mime="image/jpeg")])
        with patch.object(Client, "get", return_value=dict(items=[note])) as fetch:
            self.assertEqual(self.collected("joplin", key)["metrics"]["notes"], 1)
            self.assertIn("/folders/" + f, fetch.call_args.args[0])
        with patch.object(Client, "get", return_value={**note, "parent_id": "other"}):
            self.assertEqual(
                self.post(path, dict(action="note", key=n)).status_code, 502
            )
        with (
            patch.object(Client, "get", side_effect=[note, resource] * 3),
            patch.object(
                Client, "exchange", return_value=b"\xff\xd8\xffdata"
            ) as download,
        ):
            self.assertEqual(
                self.post(path, dict(action="note", key=n)).json()["photos"][0]["id"], r
            )
            self.assertEqual(
                self.post(path, dict(action="photo", key=n, term=f)).status_code, 502
            )
            download.assert_not_called()
            self.assertEqual(
                self.post(path, dict(action="photo", key=n, term=r)).status_code, 200
            )
        k = self.connected_service("hedgedoc", scope="meeting")
        with patch.object(
            Client,
            "get",
            side_effect=[
                dict(revision=[dict(time=1723000000000, length=220)]),
                dict(content="초안"),
            ],
        ):
            t = self.collected("hedgedoc", k)["records"][0]["id"]
            self.assertEqual(
                self.post("hub/catalogue/" + k, dict(action="snapshot", key=t)).json()[
                    "text"
                ],
                "초안",
            )

    def test_document_pdf_actions_and_copy(self):
        import io
        from pypdf import PdfWriter
        from unittest.mock import patch
        from app.integrations.transport import Client

        def pdf(n):
            out = io.BytesIO()
            w = PdfWriter()
            for _ in range(n):
                w.add_blank_page(100, 100)
            w.write(out)
            return out.getvalue()

        key = self.connected_service(
            "stirlingpdf", bearer=True, token="contract-test-only"
        )
        a, b = pdf(1), pdf(2)

        def convert(op, files, pages=""):
            return self.client.post(
                "/api/hub/catalogue/" + key + "/pdf",
                params=dict(
                    operation=op,
                    lengths=",".join(str(len(v)) for v in files),
                    pages=pages,
                ),
                headers=HEADERS,
                content=b"".join(files),
            )

        with patch.object(
            Client, "exchange", side_effect=[dict(status="UP"), a, a, b, b]
        ) as send:
            self.assertEqual(
                self.collected("stirlingpdf", key)["metrics"]["status"], "UP"
            )
            self.assertEqual(convert("order", [b], "1,3").status_code, 422)
            self.assertEqual(len(convert("split", [b], "1;2").json()["results"]), 2)
            self.assertIn(b"pageNumbers", send.call_args.kwargs["body"])
            self.assertEqual(convert("merge", [a, a]).status_code, 200)
            self.assertEqual(send.call_args.kwargs["body"].count(b"fileInput"), 2)
            self.assertEqual(
                convert("order", [b], "2,1").json()["results"][0]["order"], [2, 1]
            )
        file = self.client.post(
            "/api/hub/forge/files?project=tests&album=test&name=copy.pdf",
            content=a,
            headers=HEADERS,
        ).json()
        groups = self.client.get("/api/hub/assets").json()["groups"]
        self.assertEqual(
            next(iter(groups.values()))["places"]["project:tests"], file["id"]
        )

    def test_operational_services_timing_lag_index_and_cost(self):
        from unittest.mock import patch
        from app.integrations.transport import Client

        token = "contract-test-only"
        key = self.connected_service("healthchecks", token=token)
        date = "2025-01-01T10:30:00Z"
        checks = dict(
            checks=[
                dict(
                    name="backup",
                    uuid="a" * 36,
                    status="up",
                    last_ping=date,
                    next_ping=date,
                )
            ]
        )
        with patch.object(
            Client,
            "get",
            side_effect=[checks, checks, dict(pings=[dict(type="success", date=date)])],
        ):
            data = self.collected("healthchecks", key)
            self.assertNotIn("a" * 36, str(data))
            self.assertEqual(data["metrics"]["late"], 1)
            code = data["records"][0]["id"]
            r = self.post("hub/catalogue/" + key, dict(action="pings", key=code))
            self.assertEqual(len(r.json()["times"]), 1)
            self.assertEqual(
                len(self.client.get(f"/api/hub/catalogue/{key}/samples/{code}").json()),
                1,
            )
        key = self.connected_service("rabbitmq", scope="john", token=token)
        with patch.object(
            Client,
            "get",
            return_value=dict(
                items=[
                    dict(
                        vhost="/",
                        name="main",
                        messages_ready=180,
                        message_stats=dict(
                            publish_details={"rate": 5}, ack_details={"rate": 8}
                        ),
                    )
                ]
            ),
        ):
            self.assertEqual(self.collected("rabbitmq", key)["metrics"]["rate"], 8)
        key = self.connected_service("kafka")
        data = b'kafka_consumergroup_lag{consumergroup="g",partition="0",topic="a"} 18\nkafka_consumergroup_lag{topic="a",consumergroup="g",partition="1"} 2\n'
        with patch.object(Client, "exchange", return_value=data):
            self.assertEqual(self.collected("kafka", key)["metrics"]["lag"], 20)
        key = self.connected_service("meilisearch", token=token)
        with patch.object(
            Client,
            "get",
            side_effect=[
                dict(total=2),
                dict(
                    total=1,
                    results=[
                        dict(
                            uid=1,
                            status="failed",
                            indexUid="notes",
                            type="indexUpdate",
                            enqueuedAt=date,
                        )
                    ],
                ),
                dict(results=[]),
            ],
        ):
            self.assertEqual(
                self.collected("meilisearch", key)["metrics"]["recent"], "notes"
            )
        key = self.connected_service("opencost")
        with patch.object(
            Client,
            "get",
            return_value=dict(
                data=[
                    {"a/books/demo": {"totalCost": 1.2}, "a/__idle__": {"totalCost": 2}}
                ]
            ),
        ):
            data = self.collected("opencost", key)
            self.assertEqual(data["metrics"]["total"], 3.2)
            self.assertEqual(data["metrics"]["idle"], 2)
            self.assertEqual(data["records"][1]["project"], "demo")

    def test_operational_cluster_coverage_and_dag(self):
        from unittest.mock import patch
        from app.integrations.transport import Client

        token = "contract-test-only"
        key = self.connected_service("velero", scope="velero", token=token)
        backup = dict(
            metadata=dict(name="today"),
            spec=dict(includedNamespaces=["main"]),
            status=dict(phase="Completed"),
        )
        workloads = [
            dict(
                metadata=dict(name="app", namespace=ns),
                spec=dict(template=dict(spec=dict())),
            )
            for ns in ["main", "other"]
        ]
        with patch.object(
            Client,
            "get",
            side_effect=[
                dict(items=[backup]),
                dict(items=workloads),
                dict(items=[]),
                dict(items=[]),
            ],
        ):
            rows = self.collected("velero", key)
            self.assertEqual(rows["metrics"]["miss"], 1)
            self.assertEqual(rows["records"][0]["namespace"], "other")
        key = self.connected_service("rollouts", scope="main", token=token)
        rollout = dict(
            metadata=dict(uid="1", name="web"),
            spec=dict(replicas=5),
            status=dict(
                phase="Paused",
                updatedReplicas=2,
                pauseConditions=[dict(reason="Pause")],
            ),
        )
        run = dict(
            metadata=dict(ownerReferences=[dict(uid="1")]),
            status=dict(
                metricResults=[dict(name="latency", measurements=[dict(value="66")])]
            ),
        )
        with patch.object(
            Client, "get", side_effect=[dict(items=[rollout]), dict(items=[run])]
        ):
            rows = self.collected("rollouts", key)
            self.assertEqual(rows["metrics"]["progress"], 40)
            self.assertEqual(rows["records"][0]["analysis"][0]["last"], "66")
        key = self.connected_service("airflow", scope="daily", token=token)
        runs = dict(
            dag_runs=[
                dict(state="failed", dag_run_id="daily__2025-12-01T00:00:00+00:00"),
                dict(state="success", end_date="2025-11-30T19:00:00Z"),
            ]
        )
        tasks = dict(
            task_instances=[
                dict(task_id="extract", state="failed"),
                dict(task_id="load", state="upstream_failed"),
            ]
        )
        with patch.object(
            Client,
            "get",
            side_effect=[
                runs,
                tasks,
                dict(tasks=[dict(task_id="extract", downstream_task_ids=["load"])]),
            ],
        ):
            v = self.collected("airflow", key)
            self.assertEqual(v["records"][0]["delayed"], ["load"])

    def test_operational_storage_growth_and_projections(self):
        from unittest.mock import patch
        from app.integrations.transport import Client
        from app.db.models import DockRecord, ServiceIntegration
        from app.db.session import SessionLocal
        from app.modules.hub.infrastructure.observations import record

        token = "contract-test-only"
        key = self.connected_service("clickhouse", scope="default", token=token)
        with patch.object(
            Client,
            "get",
            side_effect=[
                dict(
                    data=[
                        dict(database="prod", table="foo", disk=100, raw=120, packed=80)
                    ]
                ),
                dict(data=[dict(tbl="prod.foo", n=7)]),
            ],
        ) as fetch:
            result = self.collected("clickhouse", key)
            self.assertEqual(result["records"][0]["queries"], 7)
            self.assertTrue(
                all(c.kwargs["query"]["readonly"] == 1 for c in fetch.call_args_list)
            )
        with SessionLocal.begin() as db:
            svc = db.get(ServiceIntegration, key)
            svc.checked_at += 3600
            result["records"][0]["size"] += 2**20
            record(db, svc, result)
            self.assertEqual(result["metrics"]["growth"], 1)
            self.assertEqual(result["metrics"]["table"], "prod.foo")
            self.assertIsNotNone(db.get(DockRecord, (svc.user_id, "samples:" + key)))
        key = self.connected_service("garage", token=token)
        with patch.object(
            Client,
            "get",
            side_effect=[
                dict(
                    knownNodes=1,
                    connectedNodes=1,
                    status="healthy",
                    partitionsAllOk=256,
                ),
                dict(
                    nodes=[
                        dict(
                            id="a",
                            hostname="test",
                            isUp=True,
                            dataPartition={"total": 2**32, "available": 2**30},
                        )
                    ]
                ),
                [dict(id="foo")],
                dict(
                    globalAliases=["demo"],
                    objects=80,
                    bytes=1200,
                    keys=[dict(name="admin", accessKeyId=token)],
                ),
            ],
        ):
            result = self.collected("garage", key)
            self.assertNotIn("accessKeyId", str(result))
            self.assertEqual(result["metrics"]["capacity"], 4)
            self.assertEqual(result["records"][-1]["objects"], 80)

    def test_life_workshop_printer_and_project_parts(self):
        from unittest.mock import patch
        from app.integrations.transport import Client

        token = "contract-test-only"
        other = self.member()
        key = self.connected_service("homebox", token=token)
        with patch.object(
            Client,
            "get",
            return_value=dict(
                total=1,
                items=[
                    dict(id="nut", name="너트", quantity=2, location={"name": "실험실"})
                ],
            ),
        ):
            self.assertEqual(
                self.collected("homebox", key)["records"][0]["location"], "실험실"
            )
        path = "/api/hub/life/" + key + "/parts"
        data = dict(project="PC", parts=[dict(id="nut", title="너트", need=3)])
        self.assertEqual(other.put(path, json=data, headers=HEADERS).status_code, 404)
        self.client.put(path, json=data, headers=HEADERS).raise_for_status()
        self.assertEqual(self.collected("homebox", key)["metrics"]["shortage"], 1)
        key = self.connected_service("octoprint", token=token)
        data = dict(
            state="Printing",
            job=dict(
                file=dict(name="test.gcode"), filament={"tool0": {"length": 3456}}
            ),
            progress=dict(printTimeLeft=600, completion=73),
        )
        with patch.object(Client, "get", return_value=data):
            self.assertEqual(self.collected("octoprint", key)["metrics"]["left"], 10)
        self.post(
            "hub/life/" + key + "/job",
            dict(title="3d", material="PLA", length=4, minutes=26),
        ).raise_for_status()
        self.assertEqual(
            self.collected("octoprint", key)["records"][0]["jobs"][0]["material"], "PLA"
        )

    def test_life_vehicle_exercises_and_shared_meals(self):
        from unittest.mock import patch
        from app.integrations.transport import Client
        from datetime import datetime, timezone

        day = datetime.now(timezone.utc).date().isoformat()
        token = "contract-test-only"
        key = self.connected_service("lubelogger", token=token, scope="12")
        with patch.object(
            Client,
            "get",
            side_effect=[
                [dict(odometer=10000, date=day, description="oil")],
                [dict(date=day, odometer=9800, cost="10")],
                [],
                [],
                [],
            ],
        ):
            self.assertEqual(
                self.collected("lubelogger", key)["metrics"]["distance"], 200
            )
        key = self.connected_service("wger", token=token, scope="2")
        with patch.object(
            Client,
            "get",
            side_effect=[
                [dict(date=day, slots=[dict(exercises=[12])])],
                dict(results=[dict(exercise=12, repetitions=10, date=day, routine=2)]),
                dict(name="Run", equipment=[dict(name="band")]),
            ],
        ):
            data = self.collected("wger", key)
            self.assertEqual(data["metrics"]["week"], 1)
            self.assertEqual(data["records"][0]["gear"], ["band"])
        key = self.connected_service("tandoor", token=token, scope="UTC")
        with patch.object(
            Client,
            "get",
            side_effect=[
                [dict(recipe=4, id=2, servings=2, from_date=day + "T14:00:00Z")],
                dict(
                    name="cake",
                    working_time=40,
                    steps=[dict(ingredients=[dict(food=dict(name="flour"), amount=4)])],
                ),
            ],
        ):
            self.assertEqual(
                self.collected("tandoor", key)["metrics"]["start"], "13:20"
            )
        viewer = self.member()
        room = self.post(
            "hub/rooms", dict(title="공유", members=dict(reader="view"))
        ).json()
        path = f"/api/hub/life/shopping/{room['owner']}/{room['key']}"
        p = dict(id="a", title="샌드위치", items=["빵 2개"])
        self.assertEqual(viewer.put(path, json=p, headers=HEADERS).status_code, 403)
        result = self.client.put(path, json=p, headers=HEADERS).json()
        self.assertEqual(
            self.client.put(path, json=p, headers=HEADERS).status_code, 409
        )
        self.client.put(
            path,
            json={**p, "items": ["빵 4개"], "revision": result["revision"]},
            headers=HEADERS,
        ).raise_for_status()
        self.assertEqual(
            viewer.get(path).json()["batches"],
            [dict(id="a", title="샌드위치", items=["빵 4개"])],
        )

    def test_life_transit_binary_json_and_station(self):
        from unittest.mock import patch
        import time, json
        from app.integrations.transport import Client
        from app.modules.sources.transit import trips

        def integer(n):
            return bytes([n]) if n < 128 else bytes([128 | n % 128]) + integer(n >> 7)

        def msg(k, b):
            return integer(k * 8 + 2) + integer(len(b)) + b

        ts = int(time.time() + 7200)
        raw = msg(
            2,
            msg(
                3,
                msg(1, msg(5, b"Bus"))
                + msg(2, msg(4, b"A") + msg(2, b"\x10" + integer(ts))),
            ),
        )
        self.assertEqual(list(trips(raw))[0][1][0][:2], ("A", ts))
        data = dict(
            entity=[
                dict(
                    tripUpdate=dict(
                        trip={"routeId": "Bus"},
                        stopTimeUpdate=[dict(stopId="A", arrival=dict(time=str(ts)))],
                    )
                )
            ]
        )
        for value in [raw, json.dumps(data).encode()]:
            key = self.connected_service("transit", scope="A/5/Asia/Seoul")
            with patch.object(Client, "exchange", return_value=value):
                self.assertEqual(
                    self.collected("transit", key)["records"][0]["leave"], ts - 300
                )
        key = self.connected_service("station")
        with patch.object(
            Client,
            "get",
            return_value=dict(
                stations=[dict(name="A", outTemp=4, forecast=1, dateTime=1)]
            ),
        ):
            rows = self.collected("station", key)
            self.assertEqual(rows["metrics"]["gap"], 3)
            self.assertEqual(rows["metrics"]["late"], 1)

    def test_media_link_captions_audio_signatures_and_movies(self):
        from unittest.mock import patch
        from app.integrations.transport import Client
        from app.modules.sources.media_links import playback

        token = "contract-test-only"
        tube = self.connected_service("tubearchivist", token=token)
        item = dict(
            youtube_id="abcdefghijk",
            title="영상",
            player=dict(duration=200, position=80),
            channel=dict(channel_id="UC1"),
            media_url="/media/videos/UC1/abcdefghijk.mp4",
            subtitles=[dict(lang="ko")],
        )
        with (
            patch.object(
                Client, "get", side_effect=[dict(data=[item]), dict(data=item)]
            ),
            patch.object(
                Client,
                "exchange",
                return_value="WEBVTT\n\n00:01:11.500 --> 00:01:14.000\n테스트 자막".encode(),
            ),
        ):
            self.assertEqual(
                self.collected("tubearchivist", tube)["metrics"]["left"], 2
            )
            result = self.post(
                "hub/catalogue/" + tube,
                dict(action="captions", key=item["youtube_id"], term="자막"),
            )
            self.assertEqual(result.json()["matches"][0]["at"], 71.5)
        koel = self.connected_service("koel", token=token)
        with patch.object(
            Client,
            "get",
            side_effect=[
                dict(data=[dict(id=10, name="육지")]),
                [dict(id="abcd", title="노래", artist_name="가수", album_id=10)],
            ],
        ):
            self.assertEqual(self.collected("koel", koel)["metrics"]["album"], "육지")
            result = self.post("hub/catalogue/" + koel, dict(action="songs", key="10"))
            self.assertEqual(result.json()["tracks"][0]["id"], "abcd")
        c = Client(dict(base_url="https://media.test/", allow_private=False), token)
        with patch.object(
            Client,
            "get",
            return_value={"url": "https://foreign.test/play/abcd?token=x"},
        ):
            with self.assertRaises(Exception):
                playback(c, "koel", "abcd")
        with patch.object(
            Client,
            "get",
            return_value={"url": "https://media.test/play/abcd?signature=fixture"},
        ):
            self.assertEqual(
                playback(c, "koel", "abcd"),
                ("/play/abcd", [("signature", "fixture")], None),
            )
        other = self.member()
        self.assertEqual(
            other.get("/api/hub/desk/library/koel/" + koel + "/abcd").status_code, 404
        )
        self.assertEqual(
            self.client.get("/api/hub/desk/library/koel/" + tube + "/abcd").status_code,
            404,
        )
        jelly = self.connected_service("jellyfin", token=token)
        with patch.object(
            Client,
            "get",
            side_effect=[
                dict(Id="private-user"),
                dict(
                    Items=[
                        dict(
                            Type="Movie",
                            Name="봄",
                            UserData=dict(Played=True),
                            Id="private-film",
                        )
                    ]
                ),
            ],
        ):
            res = self.post("hub/catalogue/" + jelly, dict(action="screen"))
            self.assertTrue(res.json()["movies"][0]["watched"])
            self.assertNotIn("private", res.text)

    def test_media_link_ballots_require_every_editor(self):
        reader = self.member()
        room = self.post(
            "hub/rooms", dict(title="모임", members={"reader": "edit"})
        ).json()
        path = f"/api/hub/life/screening/{room['owner']}/{room['key']}"

        def save(client, rev, **data):
            resp = client.put(path, json=dict(revision=rev, **data), headers=HEADERS)
            self.assertEqual(resp.status_code, 200, resp.text)
            return resp.json()

        a = save(self.client, "", title="야구", times=[1810000000, 1811000000])
        b = save(self.client, a["revision"], title="축구", times=[1811000000])
        ids = [v["id"] for v in b["movies"]]
        state = save(
            reader, b["revision"], vote=ids[0], seen=[ids[1]], times=[1811000000]
        )
        self.assertFalse(state["common"])
        mine = self.client.get(path).json()
        self.assertEqual(mine["mine"], {})
        self.assertNotIn("ballots", mine)
        state = save(
            self.client, state["revision"], vote=ids[0], times=[1810000000, 1811000000]
        )
        self.assertEqual(state["common"], [1811000000])
        self.assertEqual(state["movies"][0]["votes"], 2)
        self.assertEqual(state["movies"][1]["seen"], 1)
        self.assertEqual(
            reader.put(
                path, json=dict(revision=state["revision"], reset=True), headers=HEADERS
            ).status_code,
            403,
        )

    def test_bundles_are_private_typed_and_saved_atomically(self):
        reader = self.member()
        path = "/api/hub/projects"
        point = dict(
            id="restore",
            name="work",
            positions=[dict(app="ledger", title="내역", offset=230)],
            drafts=[dict(app="asset", id="x", shape="[]", values={"a": "draft"})],
            comparison=dict(hours=6, target="demo", when="2026-11-25T10:30"),
        )
        action = dict(
            id="act",
            name="steps",
            app="asset",
            shape="[]",
            steps=[
                dict(
                    mode="new",
                    original="record",
                    changes=[dict(field="value", value="foo", parameter=True)],
                )
            ],
        )

        def save(v):
            return self.client.put(path, headers=HEADERS, json=v)

        self.assertEqual(save(dict(points=[point, point])).status_code, 422)
        p = dict(points=[point], examples=[action])
        out = save(p)
        self.assertEqual(out.status_code, 200, out.text)
        self.assertEqual(reader.get(path).json()["points"], [])
        self.assertEqual(
            self.client.get(path).json()["examples"][0]["steps"], action["steps"]
        )
        self.assertEqual(save(p).status_code, 409)

    def test_portal(self):
        from app.db.models import SharedLink
        from app.db.session import SessionLocal

        reader = self.member()
        with SessionLocal.begin() as db:
            links = [
                SharedLink(
                    name=f"공용{i}",
                    url=f"https://collection.test/{i}",
                    source_name="독",
                    published=True,
                )
                for i in range(4)
            ]
            links[-1].access_mode = "restricted"
            db.add_all(links)
            db.flush()
            a, b, c, d = [v.id for v in links]
        url = "/api/admin/library/portal"
        sections = [
            dict(id="core", title="공통", links=[a, d]),
            dict(id="opt", title="선택", flexible=True, links=[b]),
            dict(id="staff", title="관리", users=[1], links=[c]),
        ]

        def publish(revision=""):
            res = self.client.put(
                url,
                headers=HEADERS,
                json=dict(name="집", sections=sections, revision=revision),
            )
            res.raise_for_status()
            return res.json()["revision"]

        rev = publish()
        path = "/api/library/portals"

        def view():
            return reader.get(path).json()[0]

        data = view()
        self.assertEqual([s["id"] for s in data["sections"]], ["core", "opt"])
        self.assertNotIn(d, str(data))

        def apply(**kw):
            return reader.put(
                path + "/" + str(data["owner"]),
                headers=HEADERS,
                json=dict(revision=rev, **kw),
            )

        self.assertEqual(apply(accept=True, hidden=[a]).status_code, 403)
        apply(accept=True, aliases={b: "집"}).raise_for_status()
        self.assertEqual(apply(accept=True).status_code, 409)
        sections[0]["title"] = "공지"
        rev = publish(rev)
        self.assertEqual(view()["applied"][0]["title"], "공통")
        self.assertEqual(view()["aliases"], {b: "집"})
        with SessionLocal.begin() as db:
            db.get(SharedLink, b).published = False
        self.assertNotIn(b, str(view()))
        apply(accept=True, current=view()["current"]).raise_for_status()
        self.assertEqual(view()["applied"][0]["title"], "공지")

    def test_tickets(self):
        from app.db.models import AppDocument
        from app.db.session import SessionLocal

        other = self.form_fixture()
        path = "/api/hub/forms/request/farm"
        token = self.client.put(
            path,
            headers=HEADERS,
            json=dict(title="신청", days=1, limit=2, fields=["name", "maybe"]),
        ).json()["token"]
        answers = [
            other.post(
                "/api/hub/forms/send",
                headers={**HEADERS, "X-Dock-Form": token},
                json=dict(tracking=True, values=dict(name=v)),
            ).json()
            for v in ["private", "private2"]
        ]

        def track(i=0):
            return other.get(
                "/api/hub/forms/track", headers={"X-Dock-Ticket": answers[i]["token"]}
            )

        self.assertEqual(set(track().json()), {"stage", "number", "expires"})
        self.assertNotEqual(track().json()["number"], track(1).json()["number"])
        for v in self.client.get(path).json()["queue"]:
            self.client.post(
                path,
                headers=HEADERS,
                json=dict(id=v["id"], accept=v["number"] == answers[0]["number"]),
            ).raise_for_status()
        self.assertEqual(track(1).json()["stage"], "반려")
        self.assertEqual(track().json()["stage"], "승인")
        desk = "/api/hub/forms/tickets/farm"
        self.assertEqual(other.get(desk).json(), [])
        row = next(r for r in self.client.get(desk).json() if r["stage"] == "승인")

        def dispatch(**kw):
            return self.client.put(
                desk + "/" + row["id"],
                headers=HEADERS,
                json=dict(
                    revision=row["revision"], title="설치", date="2027-07-02", **kw
                ),
            )

        self.assertEqual(dispatch(asset="missing").status_code, 404)
        result = dispatch()
        result.raise_for_status()
        self.assertEqual(dispatch().status_code, 409)
        self.assertEqual(track().json()["stage"], "대기")
        with SessionLocal.begin() as db:
            board = db.query(AppDocument).filter_by(app="kanban").one()
            board.records = [dict(v, stage="완료") for v in board.records]
            self.assertEqual(
                db.query(AppDocument).filter_by(app="calendar").one().records[0]["id"],
                result.json()["event"],
            )
        self.assertEqual(track().json()["stage"], "완료")
        row["revision"] = result.json()["revision"]
        dispatch(revoke=True).raise_for_status()
        self.assertEqual(track().status_code, 404)

    def test_bulletin(self):
        reader = self.member()
        space = self.post(
            "hub/rooms", dict(title="LAN", members={"reader": "edit"})
        ).json()
        suffix = "/" + str(space["owner"]) + "/" + space["key"]
        url = "/api/hub/bulletin" + suffix

        def post(*changes):
            return reader.put(url, json=dict(edits=changes), headers=HEADERS)

        n = dict(title="메모", text="old", kind="공지", state="안내", id="a")
        original = post(n).json()["items"][0]
        new = dict(n, revision=original["revision"], text="online")
        post(new).raise_for_status()
        res = post(dict(new, text="offline"), dict(n, id="b")).json()
        self.assertEqual(res["conflicts"], ["a"])
        self.assertCountEqual([v["text"] for v in res["items"]], ["old", "online"])
        path = "/api/hub/rooms" + suffix

        def change(space, members):
            return self.client.put(
                path,
                headers=HEADERS,
                json=dict(revision=space["revision"], title="LAN", members=members),
            ).json()

        view = change(space, {"reader": "view"})
        self.assertEqual(len(reader.get(url).json()["items"]), 2)
        self.assertEqual(post(n).status_code, 403)
        change(view, {})
        self.assertEqual(reader.get(url).status_code, 404)
        self.assertEqual(post(n).status_code, 404)

    def test_code_teams(self):
        from unittest.mock import Mock
        from app.modules.hub.infrastructure.engineering import reviews
        from app.modules.hub.infrastructure.remote import Action

        c = Mock(secret="test")
        for provider, key in [
            ("github", "requested_teams"),
            ("gitea", "requested_reviewers_teams"),
        ]:
            a = {"number": 9, "title": "A", key: [dict(id=3, name="ops")]}
            b = {"number": 10, "title": "B", key: [dict(id=7, name="ops")]}
            direct = {
                "number": 11,
                "title": "C",
                "requested_reviewers": [dict(login="viewer")],
            }

            def run(teams):
                c.get.side_effect = [dict(login="viewer"), [a, b, direct], teams]
                return reviews(
                    c, provider, dict(scope="user/project"), Action(action="reviews")
                )

            data = run([dict(id=3)])
            self.assertEqual(
                [v["title"] for v in data["rows"] if v["assigned"]], ["A", "C"]
            )
            self.assertEqual(data["rows"][0]["teams"], ["ops"])
            self.assertTrue(c.get.call_args.args[0].endswith("/user/teams"))
            limited = run(OSError())
            self.assertTrue(limited["teams_partial"])
            self.assertEqual(
                [v["title"] for v in limited["rows"] if v["assigned"]], ["C"]
            )
