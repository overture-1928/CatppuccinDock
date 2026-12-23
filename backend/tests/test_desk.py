import unittest
import time
from datetime import date
from unittest.mock import patch
import test_auth
import test_today
from test_auth import HEADERS
from app.modules.hub.workspace import desk

path = "/api/hub/desk"
tasks = "/api/today/tasks"


class DeskTests(unittest.TestCase):
    tearDown = test_auth.AuthenticationTests.tearDown
    setup_owner = test_auth.AuthenticationTests.setup_owner
    member = test_today.TodayTests.member

    def setUp(self):
        test_auth.AuthenticationTests.setUp(self)
        self.setup_owner()

    def read(self):
        r = self.client.get(path)
        r.raise_for_status()
        return r.json()

    def put(self, **changes):
        return self.client.put(
            path, headers=HEADERS, json={**self.read()["prefs"], **changes}
        )

    def test_rules(self):
        def create(name):
            rows = self.client.post(tasks, headers=HEADERS, json={"name": name}).json()[
                "tasks"
            ]
            return next(t["id"] for t in rows if t["name"] == name)

        a, b = create("a"), create("b")
        self.assertEqual(
            self.put(plans={a: {"after": [b]}, b: {"after": [a]}}).status_code, 422
        )
        self.put(
            plans={b: {"after": [a], "cycle": "after", "every": 3}}
        ).raise_for_status()

        def done(k, value=True):
            return self.client.put(
                tasks + "/" + k, headers=HEADERS, json={"done": value}
            )

        self.assertEqual(done(b).status_code, 409)
        undo = self.client.delete(tasks + "/" + a, headers=HEADERS).json()["undo_id"]
        self.assertEqual(self.read()["prefs"]["plans"][b]["after"], [])
        self.client.post(
            "/api/trash/" + undo + "/restore", headers=HEADERS
        ).raise_for_status()
        self.assertEqual(self.read()["prefs"]["plans"][b]["after"], [a])
        done(a).raise_for_status()
        done(b).raise_for_status()
        done(b, False).raise_for_status()
        self.assertEqual(len(done(b).json()["tasks"]), 3)
        self.assertEqual(len(self.read()["completed"]), 2)
        self.assertEqual(
            desk.next_due(
                desk.Plan(cycle="month", monthday=31), date(2028, 1, 31), None
            ),
            date(2028, 2, 29),
        )

    def test_reminders(self):
        key = self.client.get("/api/portal").json()["tabs"][0]["categories"][0][
            "links"
        ][0]["id"]
        other = self.member()
        now = int(time.time()) - 1
        self.put(
            links={"tmp": {"name": "test", "url": "https://example.org", "until": now}},
            reminders={"r": {"at": now, "label": "test", "bookmark": key}},
        ).raise_for_status()
        self.assertEqual(self.put(revision="").status_code, 409)
        self.assertEqual(other.get(path).json()["prefs"]["reminders"], {})
        desk.tick()
        desk.tick()
        view = self.read()
        self.assertFalse(view["prefs"]["reminders"] or view["prefs"]["links"])
        self.assertEqual(sum(e["message"] == "알림 · test" for e in view["events"]), 1)
        self.client.post(
            "/api/bookmark-tools/" + key + "/visit", headers=HEADERS
        ).raise_for_status()
        self.assertEqual(self.read()["opened"], [key])
        self.client.delete(
            "/api/bookmark-tools/recent", headers=HEADERS
        ).raise_for_status()
        self.assertEqual(self.read()["opened"], [])

    def test_media(self):
        self.assertEqual(
            self.client.post(
                path + "/certificate/missing", headers=HEADERS
            ).status_code,
            404,
        )
        with patch("app.modules.hub.workspace.desk_media.connection") as connection:
            client = connection.return_value
            client.secret = "test"
            client.url.hostname = "example.org"
            client.certificate.return_value = {"notAfter": "Oct 10 01:02:03 2030 GMT"}
            self.assertEqual(
                self.client.post(path + "/certificate/s", headers=HEADERS).json()[
                    "host"
                ],
                "example.org",
            )
            client.get.return_value = {
                "Items": [
                    {"Id": "a1", "Type": "Audio", "Name": "track"},
                    {"Id": "../", "Type": "Audio"},
                ]
            }
            self.assertEqual(
                [
                    i["id"]
                    for i in self.client.post(
                        path + "/audio/s", json={"query": "test"}, headers=HEADERS
                    ).json()
                ],
                ["jf:s:a1"],
            )
            url = path + "/audio/s/a1"
            self.assertEqual(
                self.client.get(url, headers={"Range": "bytes=0-1,3-4"}).status_code,
                416,
            )
            response = client.response.return_value.__enter__.return_value
            response.status = 206
            response.getheader.side_effect = {
                "Content-Type": "audio/mpeg",
                "Content-Range": "bytes 0-1/3",
            }.get
            response.read.side_effect = [b"ab", b""]
            self.assertEqual(
                self.client.get(url, headers={"Range": "bytes=0-1"}).content, b"ab"
            )
            response.getheader.side_effect = {"Content-Type": "text/html"}.get
            self.assertEqual(self.client.get(url).status_code, 502)

    def test_invalid_smart_plan_and_stale_ai_draft_do_not_modify_bookmarks(self):
        first, second = self.client.get("/api/portal").json()["tabs"][0]["categories"][
            :2
        ]
        key = first["links"][0]["id"]
        self.assertEqual(
            self.put(
                links={
                    "x": {
                        "url": "https://u:p@example.org",
                        "until": int(time.time() + 10),
                        "name": "x",
                    }
                }
            ).status_code,
            422,
        )
        self.assertEqual(
            self.put(plans={"unknown": {"cycle": "month"}}).status_code, 409
        )
        draft = dict(
            action="move",
            ids=[key],
            category_id=second["id"],
            expected_categories={key: second["id"]},
        )
        path = "/api/bookmark-tools/bulk"
        self.assertEqual(
            self.client.post(path, json=draft, headers=HEADERS).status_code, 409
        )
        draft["expected_categories"][key] = first["id"]
        self.client.post(path, json=draft, headers=HEADERS).raise_for_status()

    def test_no_cross_user_bookmark_alarm(self):
        link = self.client.get("/api/portal").json()["tabs"][0]["categories"][0][
            "links"
        ][0]
        other = self.member()
        payload = {
            "reminders": {
                "k": {
                    "bookmark": link["id"],
                    "at": int(time.time() + 120),
                    "label": "test",
                }
            }
        }
        self.assertEqual(
            other.put(path, json=payload, headers=HEADERS).status_code, 404
        )
        self.assertFalse(other.get(path).json()["prefs"]["reminders"])


class ImportTests(unittest.TestCase):
    tearDown = DeskTests.tearDown
    setup_owner = DeskTests.setup_owner
    setUp = DeskTests.setUp
    read = DeskTests.read
    put = DeskTests.put

    def test_replace_restore(self):
        def post(url, **data):
            r = self.client.post("/api/" + url, headers=HEADERS, json=data)
            self.assertEqual(r.status_code, 200, r.text[:255])
            return r.json()

        a = post("today/tasks", name="a")["tasks"][0]["id"]
        self.put(
            plans={a: {"cycle": "week"}},
            meetings={"test": {"tasks": [a]}},
            groups={"one": {"name": "one"}},
        ).raise_for_status()
        doc = post("backups/export", include_apps=True, include_today=True)
        p = post("backups/import-preview", document=doc)
        self.assertEqual(p["sections"]["personal"], 3)
        undo = post(
            "backups/import",
            preview_id=p["preview_id"],
            mode="replace",
            sections=["personal"],
        )["undo_id"]
        prefs = self.read()["prefs"]
        b = prefs["meetings"]["test"]["tasks"][0]
        self.assertNotEqual(a, b)
        self.assertEqual(prefs["plans"][b]["cycle"], "week")
        post("trash/" + undo + "/restore")
        self.assertIn(a, self.read()["prefs"]["plans"])
