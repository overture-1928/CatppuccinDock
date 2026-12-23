import time
import unittest
from unittest.mock import patch
import test_desk
from test_auth import HEADERS
from app.db.session import SessionLocal
from app.db.models import WidgetInstance, User, DockRecord
from app.modules.hub.workspace import orbit
from sqlalchemy import select


class OrbitTests(unittest.TestCase):
    tearDown = test_desk.DeskTests.tearDown
    setup_owner = test_desk.DeskTests.setup_owner
    member = test_desk.DeskTests.member
    setUp = test_desk.DeskTests.setUp
    read = test_desk.DeskTests.read
    put = test_desk.DeskTests.put

    def post(self, path, p=None, code=200, method="POST"):
        res = self.client.request(method, "/api/hub/" + path, json=p, headers=HEADERS)
        self.assertEqual(res.status_code, code, res.text[:300])
        return res.json()

    def test_worker_status_admin(self):
        with patch(
            "app.services.background_jobs.status", return_value=[{"name": "test"}]
        ):
            self.assertEqual(
                self.post("ops", method="GET")["workers"], [{"name": "test"}]
            )
            self.assertNotIn("workers", self.member().get("/api/hub/ops").json())

    def test_feature_pins(self):
        pins = ["운영/실측 전력과 전기요금", "자료/미디어 이어보기"]
        self.put(feature_pins=pins + pins).raise_for_status()
        self.assertEqual(self.read()["prefs"]["feature_pins"], pins)
        self.assertEqual(
            self.member().get("/api/hub/desk").json()["prefs"]["feature_pins"], []
        )
        self.assertEqual(self.put(feature_pins=["x"] * 9).status_code, 422)

    def test_widget_history(self):
        with SessionLocal.begin() as db:
            uid = db.scalar(select(User.id))
            db.add(
                WidgetInstance(
                    id="widget-1",
                    user_id=uid,
                    widget_type="monitoring.status",
                    schema_version=1,
                    enabled=True,
                    title="test",
                    config={},
                    layout={},
                )
            )
        at = int(time.time() // 300) * 300
        url = "orbit/history"
        point = dict(id="widget-1-55", values={"CPU": 42}, at=at)
        self.post(url, dict(points=[point]), 409)
        self.put(history_sync=True).raise_for_status()
        self.post(url, dict(points=[point]))
        self.post(url, dict(points=[dict(point, at=at + 1)]))
        self.post(url, dict(points=[dict(point, id="missing-55")]), 422)
        self.post(url, dict(points=[dict(point, at=at - 700000)]), 422)
        self.assertEqual(
            self.post(url, method="GET")["series"],
            {"widget-1-55": [[at + 1, {"CPU": 42}]]},
        )
        other = self.member()
        self.assertEqual(other.get("/api/hub/" + url).json()["series"], {})
        with SessionLocal.begin() as db:
            old = db.get(DockRecord, (uid, "chart:widget-1:55"))
            old.key = "chart:widget-1"
        self.post(
            url,
            dict(
                points=[
                    dict(point, id="widget-1-77", at=at - 120),
                    dict(point, at=at - 300),
                ]
            ),
        )
        self.post(url, dict(points=[dict(point, at=at, values={"CPU": 30})]))
        result = self.post(url, method="GET")["series"]
        self.assertEqual(len(result), 2)
        self.assertEqual(
            result[point["id"]], [[at - 300, {"CPU": 42}], [at + 1, {"CPU": 42}]]
        )
        self.put(history_local=["widget-1"]).raise_for_status()
        self.assertEqual(
            self.post(url, dict(points=[dict(point, at=at + 5)]))["count"], 0
        )
        self.post(url + "?widget=widget_1", method="DELETE")
        self.assertEqual(self.post(url, method="GET")["series"], result)
        self.post(url + "?widget=widget-1", method="DELETE")
        self.assertEqual(self.post(url, method="GET")["series"], {})
        self.put(history_local=[]).raise_for_status()
        self.post(url, dict(points=[point]))
        self.post(url, method="DELETE")
        self.assertEqual(self.post(url, method="GET")["series"], {})

    def test_safe_replay(self):
        graph = dict(
            id="alert",
            name="Test",
            nodes=[
                dict(id="a", kind="if", number=20, next="b"),
                dict(id="b", kind="task", text="test"),
            ],
        )
        result = self.post(
            "orbit/replay",
            dict(graph=graph, series=[[1, 0], [2, 30], [5, 30], [25, 35]], cooldown=10),
        )
        self.assertEqual(
            (result["fired"], result["ignored"], result["actions"]), (2, 1, {"task": 2})
        )
        self.assertEqual(self.client.get("/api/today").json()["tasks"], [])
        self.assertEqual(
            self.client.post(
                "/api/hub/orbit/quality/upload", headers=HEADERS, content=b"x"
            ).status_code,
            422,
        )
        self.post("orbit/quality", dict(failed=0, loss=101), 422)
        self.post("orbit/quality", dict(failed=2, down=3.5))
        self.assertEqual(self.post("orbit/quality", method="GET")[0]["down"], 3.5)
        self.post("orbit/quality", dict(label="wifi", failed=0, down=8))
        self.post("orbit/quality?label=", method="DELETE")
        self.assertEqual(
            [r["label"] for r in self.post("orbit/quality", method="GET")], ["wifi"]
        )
        self.post("orbit/quality", method="DELETE")
        self.assertFalse(self.post("orbit/quality", method="GET"))

    def test_media(self):
        path = "orbit/continue"
        p = dict(id="jf:jelly:abc", title="test", kind="video", position=12, length=119)
        self.post(path, p, method="PUT")
        self.post(path, dict(p, id="javascript:bad", kind="podcast"), 422, "PUT")
        self.assertEqual(self.post(path, method="GET")[0]["position"], 12)
        self.assertEqual(self.member().get("/api/hub/" + path).json(), [])
        self.post(path, dict(p, position=119), method="PUT")
        self.assertEqual(self.post(path, method="GET"), [])
        self.post("desk/video/no", dict(query=""), 404)

    def test_media_history_controls(self):
        from app.modules.hub.workspace import plus

        url = "orbit/continue"

        def prefs(**kwargs):
            value = self.post("plus", method="GET")["prefs"]
            self.post("plus", dict(value, **kwargs), method="PUT")

        book = dict(kind="book", id="ABCDEFGHIJK", position=2, length=4, title="Book")
        music = dict(book, kind="youtube", title="Clip")
        for item in (book, music):
            self.post(url, item, method="PUT")
        self.assertEqual(len(self.post(url, method="GET")), 2)
        prefs(paused_media=["book"])
        self.assertTrue(self.post(url, dict(book, position=3), method="PUT")["paused"])
        self.post(url + "?kind=youtube", method="DELETE")
        rows = self.post(url, method="GET")
        self.assertEqual([(r["kind"], r["position"]) for r in rows], [("book", 2)])
        self.post(url, dict(book, remove=True), method="PUT")
        self.assertEqual(self.post(url, method="GET"), [])
        prefs(paused_media=[])
        self.post(url, music, method="PUT")
        with SessionLocal.begin() as db:
            uid = db.scalar(select(User.id))
            row = db.get(DockRecord, (uid, "orbit-positions"))
            row.data = {
                "items": [dict(row.data["items"][0], at=time.time() - 8 * 86400)]
            }
        prefs(retention={"media": 7})
        self.assertEqual(self.post(url, method="GET"), [])
        self.post(url, book, method="PUT")
        with SessionLocal.begin() as db:
            plus.maintain(
                db, db.get(DockRecord, (uid, "plus")), time.time() + 8 * 86400
            )
        self.assertEqual(self.post(url, method="GET"), [])
        self.post(url + "?kind=other", None, 422, method="DELETE")

    def test_rooms(self):
        for k in ("a", "b"):
            self.post("studio/devices", dict(device=k, name="speaker"))
        p = dict(
            device="sender",
            targets=["a", "b"],
            action="cue",
            track=dict(id="jf:music:abc", title="music"),
            offset=23,
        )
        self.post("studio/rooms", dict(p, targets=["a", "missing"]), 409)
        self.post(
            "studio/rooms", dict(p, track=dict(id="file:local", title="bad")), 422
        )
        self.assertEqual(self.post("studio/rooms", p)["count"], 2)
        for k in ("a", "b"):
            self.assertEqual(
                self.post("studio/devices", dict(device=k, name="speaker"))["command"][
                    "offset"
                ],
                23,
            )
            self.assertIsNone(
                self.post("studio/devices", dict(device=k, name="speaker"))["command"]
            )

    def test_podcast_alert(self):
        url = "https://example.org/rss"
        p = dict(url=url, enabled=True)
        self.post("orbit/podcasts", p, 404)
        with SessionLocal.begin() as db:
            uid = db.scalar(select(User.id))
            r = orbit.locked(db, uid, "forge")
            r.data = {"stations": [dict(title="series", url=url, podcast=True)]}
        self.post("orbit/podcasts", p)
        with patch(
            "app.modules.hub.content.forge.podcast",
            return_value=[dict(name="one", url="https://example.org/1")],
        ) as fetch:
            orbit.podcast_tick()
            self.assertEqual(fetch.call_count, 1)
            for i in range(2):
                with SessionLocal.begin() as db:
                    db.get(DockRecord, (uid, "episode:" + orbit.digest(url))).at = 0
                fetch.return_value = [dict(name="two", url="https://example.org/2")]
                orbit.podcast_tick()
        events = self.post("feed", method="GET")["events"]
        self.assertEqual(
            sum(e["message"] == "새 에피소드 · series · two" for e in events), 1
        )
        self.post("orbit/podcasts", dict(p, enabled=False))
        self.assertEqual(self.post("orbit/podcasts", method="GET"), [])

    def test_forecast_rollover(self):
        from datetime import date
        from app.modules.hub.automation.briefing import calculate, renewal

        today = date(2028, 1, 31)
        sub = dict(id="a", title="구독", cycle="월간", first="2027-01-31", amount=700)
        docs = dict(
            subscriptions=[sub],
            ledger=[
                dict(
                    title="구독",
                    day="2028-01-31",
                    category="구독",
                    kind="지출",
                    amount=700,
                ),
                dict(
                    title="예산",
                    day="2028-01-01",
                    category="구독",
                    kind="예산",
                    amount=800,
                ),
            ],
        )
        result = calculate(docs, today, 80)
        self.assertEqual((result["available"], result["pending"]), (-700, 0))
        self.assertEqual([r["day"] for r in result["future"]], ["2028-02-29"])
        self.assertEqual(result["levels"][0]["percent"], 87.5)
        self.assertEqual(
            renewal("2024-02-29", "연간", date(2025, 2, 1)), date(2025, 2, 28)
        )
        docs["ledger"].append(dict(docs["ledger"][0], day="2028-02-29"))
        self.assertEqual(calculate(docs, today, 80)["future"], [])

    def test_briefing_account_and_delivery_changes(self):
        from app.modules.hub.workspace import desk

        self.client.put(
            "/api/workspace/assets",
            headers=HEADERS,
            json=dict(
                revision="",
                records=[
                    dict(id="s", title="전지", location="책상", quantity=0, minimum=2)
                ],
            ),
        ).raise_for_status()
        cfg = {"kinds": ["stock", "parcels"], "after": "00:00"}
        p = dict(name="물품", number="01234", carrier="택배", status="배송 중")
        self.put(briefing=cfg, parcels={"test": p}).raise_for_status()
        self.assertEqual(
            self.post("orbit/briefing", method="GET")["events"][0]["kind"], "stock"
        )
        self.assertEqual(
            self.member().get("/api/hub/orbit/briefing").json()["events"], []
        )
        self.put(parcels={"test": dict(p, status="배송 완료")}).raise_for_status()
        rev = self.read()["prefs"]["revision"]
        with SessionLocal.begin() as db:
            uid = db.scalar(select(User.id).order_by(User.id))
            db.get(DockRecord, (uid, "desk")).at = 0
        desk.tick()
        self.assertEqual(self.read()["prefs"]["revision"], rev)
        msgs = [
            e["message"]
            for e in self.post("feed", method="GET")["events"]
            if e["message"].startswith("생활 알림")
        ]
        self.assertEqual(len(msgs), 2)
        self.assertTrue(any("배송 완료" in v for v in msgs))
        self.assertTrue(any("전지" in v for v in msgs))
        self.put(briefing={}).raise_for_status()
        with SessionLocal() as db:
            self.assertIsNone(db.get(DockRecord, (uid, "personal-notices")))
