import unittest

import test_auth as legacy
from test_auth import HEADERS


EMPTY = {"tags": [], "note": ""}
START = {"tags": ["개발", "업무"], "note": "기준"}


class AnnotationTests(unittest.TestCase):
    tearDown = legacy.AuthenticationTests.tearDown
    setup_owner = legacy.AuthenticationTests.setup_owner

    def setUp(self):
        legacy.AuthenticationTests.setUp(self)
        self.setup_owner()
        self.payload = {
            "category_id": self.category()["id"], "name": "개발 문서", "url": "https://docs.test/",
            "icon": "world", "annotation": {"before": EMPTY, "after": START},
        }

    def category(self):
        return self.client.get("/api/portal").json()["tabs"][0]["categories"][0]

    def create(self):
        res = self.client.post("/api/bookmarks", headers=HEADERS, json=self.payload)
        self.assertEqual(res.status_code, 200, res.text)
        self.key = res.json()["id"]
        self.path = "/api/bookmarks/" + self.key

    def edit(self, before, after, name="개발 문서"):
        data = {**self.payload, "name": name, "annotation": {"before": before, "after": after}}
        return self.client.put(self.path, headers=HEADERS, json=data)

    def restore(self, key):
        return self.client.post("/api/trash/" + key + "/restore?reversible=true", headers=HEADERS)

    def values(self):
        ex = self.client.get("/api/hub").json()["settings"]["extra"]
        return {"tags": ex["tags"].get(self.key, []), "note": ex["notes"].get(self.key, "")}

    def test_annotation_and_bookmark_rollback_together(self):
        before = self.category()
        self.payload["annotation"]["before"] = {"note": "stale", "tags": []}
        result = self.client.post("/api/bookmarks", headers=HEADERS, json=self.payload)
        self.assertEqual(result.status_code, 409)
        self.assertEqual(self.category(), before)
        self.payload["annotation"] = {"before": EMPTY, "after": {"tags": ["가"*31], "note": ""}}
        self.assertEqual(self.client.post("/api/bookmarks", headers=HEADERS, json=self.payload).status_code, 422)
        self.assertEqual(self.category(), before)

    def test_limits_on_the_hub_also_rollback_create(self):
        state = self.client.get("/api/hub").json()
        state.pop("discord")
        state["settings"]["extra"]["notes"] = {str(i): "test" for i in range(500)}
        self.assertEqual(self.client.put("/api/hub", headers=HEADERS, json=state).status_code, 200)
        before = self.category()
        result = self.client.post("/api/bookmarks", headers=HEADERS, json=self.payload)
        self.assertEqual(result.status_code, 422)
        self.assertEqual(self.category(), before)

    def test_modified_field_only_with_undo_redo(self):
        self.create()
        self.assertEqual(self.values(), START)
        tags = {**START, "tags": ["문서"]}
        note = {**START, "note": "모바일 작성"}
        self.assertEqual(self.edit(START, note).status_code, 200)
        result = self.edit(START, tags)
        self.assertEqual(result.status_code, 200, result.text)
        merged = {**tags, "note": note["note"]}
        self.assertEqual(self.values(), merged)
        undo = self.restore(result.json()["undo_id"])
        self.assertEqual(undo.status_code, 200, undo.text)
        self.assertEqual(self.values(), note)
        redo = self.restore(undo.json()["inverse"])
        self.assertEqual(redo.status_code, 200, redo.text)
        self.assertEqual(self.values(), merged)
        self.assertEqual(self.edit(merged, EMPTY).status_code, 200)
        self.assertEqual(self.values(), EMPTY)
        extra = self.client.get("/api/hub").json()["settings"]["extra"]
        for key in ("notes", "tags"):
            self.assertNotIn(self.key, extra[key])

    def test_stale_edit_and_stale_undo_leave_both_values_alone(self):
        self.create()
        note = {**START, "note": "수정"}
        first = self.edit(START, note, "제목")
        self.assertEqual(first.status_code, 200)
        stale = self.edit(START, EMPTY, "이전 제목")
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.headers["X-Dock-Issue"], "annotation-conflict")
        self.assertEqual(self.values(), note)
        self.assertEqual(self.edit(note, EMPTY, "제목").status_code, 200)
        self.assertEqual(self.restore(first.json()["undo_id"]).status_code, 409)
        self.assertEqual(self.values(), EMPTY)
        self.assertEqual(self.client.get(self.path).json()["name"], "제목")

    def test_old_editor_keeps_notes_and_cannot_overwrite_hub_revision(self):
        previous = self.client.get("/api/hub").json()
        previous.pop("discord")
        self.create()
        self.assertEqual(self.client.put("/api/hub", headers=HEADERS, json=previous).status_code, 409)
        self.payload.pop("annotation")
        self.assertEqual(self.client.put(self.path, headers=HEADERS, json=self.payload).status_code, 200)
        self.assertEqual(self.values(), START)
        self.assertNotIn("annotation", self.client.get(self.path).json())
