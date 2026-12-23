import unittest
from datetime import datetime, timezone
from test_auth import HEADERS
import test_desk
from app.modules.hub.automation import digest
from app.db.session import SessionLocal
from app.db.models import DockRecord, User, DockEvent
from sqlalchemy import select

root = "/api/hub/pulse/"


class PulseTests(unittest.TestCase):
    setUp = test_desk.DeskTests.setUp
    tearDown = test_desk.DeskTests.tearDown
    setup_owner = test_desk.DeskTests.setup_owner
    put = test_desk.DeskTests.put
    read = test_desk.DeskTests.read
    member = test_desk.DeskTests.member

    def test_room(self):
        guest = self.member()

        def post(path, data, client=None):
            return (client or self.client).post(path, json=data, headers=HEADERS)

        room = post(
            "/api/hub/rooms", dict(title="list", members={"reader": "edit"})
        ).json()
        queue = root + f"queue/{room['owner']}/{room['key']}"
        song = dict(id="abcde12345_", title="title")
        self.assertEqual(
            post(queue, dict(action="add", song=song), guest).json()[0]["votes"], 1
        )
        for _ in range(2):
            self.assertEqual(
                post(queue, dict(action="vote", id=song["id"])).json()[0]["votes"], 2
            )
        self.assertEqual(post(queue, dict(action="clear"), guest).status_code, 403)
        grant = self.client.get(root + "access").json()[0]
        post(root + "access", grant).raise_for_status()
        self.assertEqual(guest.get(queue).status_code, 404)
        self.assertEqual(self.client.get(queue).json()[0]["votes"], 1)
        self.assertEqual(post(root + "access", grant).status_code, 409)
        post(
            "/api/hub/rooms", dict(title="second", members={"reader": "view"})
        ).raise_for_status()
        other = next(
            r for r in guest.get("/api/hub/rooms").json() if r["title"] == "second"
        )
        self.assertEqual(
            post(
                root + f"queue/{other['owner']}/{other['key']}",
                dict(action="add", song=song),
                guest,
            ).status_code,
            403,
        )

    def test_counts(self):
        path = root + "listens"

        def play():
            return self.client.post(
                path, headers=HEADERS, json=dict(seconds=22, start=True, title="sample")
            ).json()["recorded"]

        self.assertFalse(play())
        self.put(utility={"listen": True}).raise_for_status()
        self.assertTrue(play())
        self.assertEqual(
            sum(next(iter(self.client.get(path).json().values()))["hours"]), 22
        )
        self.assertEqual(self.member().get(path).json(), {})
        self.client.delete(path, headers=HEADERS).raise_for_status()
        self.assertEqual(self.client.get(path).json(), {})
        r = self.client.get(root + "insights")
        r.raise_for_status()
        self.assertNotIn("https://", r.text)

    def test_quiet(self):
        rule = dict(enabled=True, start="22:00", end="07:00", batch=30, important=True)
        now = datetime(2026, 12, 16, 23, 30, tzinfo=timezone.utc).timestamp()
        self.assertEqual(digest.deadline(rule, "UTC", "info", now), now + 27000)
        self.assertFalse(digest.deadline(rule, "UTC", "alarm", now))
        self.put(utility={"quiet": rule}).raise_for_status()
        with SessionLocal.begin() as db:
            uid = db.scalar(select(User.id))
            self.assertTrue(digest.defer(db, uid, "info", "sample secret"))
        with SessionLocal() as db:
            row = db.scalar(
                select(DockRecord).where(DockRecord.key.startswith("pending-note:"))
            )
            self.assertNotIn("sample", str(row.data) + row.secret)
            due = row.at
        digest.flush(due)
        digest.flush(due)
        with SessionLocal() as db:
            self.assertEqual(
                len(
                    list(
                        db.scalars(
                            select(DockEvent).where(
                                DockEvent.message.contains("sample secret")
                            )
                        )
                    )
                ),
                1,
            )

    def test_forecast_and_trace(self):
        from datetime import date
        from app.modules.hub.automation import automata, briefing

        docs = dict(
            subscriptions=[
                dict(
                    id="m",
                    title="Music Co",
                    cycle="월간",
                    first="2026-12-06",
                    amount=90,
                )
            ],
            ledger=[
                dict(
                    title="Music-Co",
                    kind="지출",
                    category="구독",
                    day="2026-12-04",
                    amount=90,
                )
            ],
        )
        today = date(2026, 12, 4)
        self.assertEqual(briefing.calculate(docs, today, 0)["pending"], 90)
        self.assertEqual(briefing.calculate(docs, today, 0, True)["pending"], 0)
        graph = automata.Graph(
            id="vm",
            name="server",
            trigger="a",
            nodes=[dict(id="start", kind="if", number=20)],
        )
        run = automata.create({"runs": []}, graph, 19, 100)
        automata.step(graph, run, 101, lambda key: None, lambda n, msg: None)
        self.assertEqual(run["origin"]["type"], "probe")
        self.assertEqual(
            run["trace"][0]["condition"],
            dict(key="value", value=19, op="gt", threshold=20, passed=False),
        )

    def test_app_storage_and_log(self):
        path = "/api/workspace/ledger"
        doc = self.client.get(path).json()
        title = "not in history"
        self.client.put(
            path,
            json=dict(
                revision=doc["revision"],
                records=[
                    dict(
                        id="r",
                        title=title,
                        kind="지출",
                        category="구독",
                        day="2026-12-04",
                        amount=90,
                    )
                ],
            ),
            headers=HEADERS,
        ).raise_for_status()
        result = self.client.get(root + "insights")
        self.assertNotIn(title, result.text)
        self.assertEqual(
            next(r for r in result.json()["apps"] if r["app"] == "ledger")["count"], 1
        )
        self.assertTrue(any(v["kind"] == "앱" for v in result.json()["log"]))
        self.client.delete(root + "changes", headers=HEADERS).raise_for_status()
        self.assertEqual(self.client.get(root + "insights").json()["log"], [])
