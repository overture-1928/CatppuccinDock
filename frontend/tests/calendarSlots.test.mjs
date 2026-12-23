import assert from "node:assert/strict";
import test from "node:test";
import { calendarReview, busyRanges } from "../src/features/calendar/calendarSlots.js";

const draft = { day: "2032-04-08", time: "09:00", minutes: 60, repeat: "한 번" };
const event = (id, change = {}) => ({ ...draft, id, ...change });
test("editing skips the same event, accepts touching boundaries and detects room for a buffer", () => {
  const rows = [event("me"), event("second", { time: "10:00" })];
  assert.equal(calendarReview(rows, draft, { omitId: "me" }).conflicts.length, 0);
  const check = calendarReview(rows, draft, { omitId: "me", buffer: 15 });
  assert.equal(check.conflicts.length, 1);
  assert.equal(check.conflicts[0].overlap, false);
  assert.ok(check.slots.includes("08:45"));
  assert.ok(check.slots.includes("11:15"));
});
test("weekly alternatives avoid all six reviewed occurrences and changes to a later occurrence", () => {
  const rows = [event("a", { repeat: "매주" }), event("b", { day: "2032-05-13", time: "10:00" })];
  const repeating = { ...draft, repeat: "매주" };
  const check = calendarReview(rows, repeating);
  assert.equal(check.days.length, 6);
  assert.equal(check.conflicts.length, 6);
  assert.ok(check.slots.includes("11:00"));
  assert.ok(!check.slots.includes("10:00"));
  for (const time of check.slots)
    assert.equal(calendarReview(rows, { ...repeating, time }).conflicts.length, 0);
  const editing = calendarReview(rows, repeating, { omitId: "a", selected: "2032-05-20" });
  assert.equal(editing.days[0], "2032-05-20");
  assert.equal(editing.conflicts.length, 0);
});
test("end-of-month schedules, cross-midnight overlaps and past times", () => {
  const monthly = { ...draft, day: "2032-01-31", repeat: "매월" };
  assert.deepEqual(calendarReview([], monthly).days.slice(0, 3), ["2032-01-31", "2032-02-29", "2032-03-31"]);
  const rows = [
    event("past", { day: "2032-04-07", time: "23:30", minutes: 90 }),
    event("future", { day: "2032-04-09", time: "00:15" }),
  ];
  const early = calendarReview(rows, { ...draft, time: "00:20" }, { today: draft.day, now: "02:03" });
  assert.equal(early.conflicts[0].sourceDay, "2032-04-07");
  assert.ok(early.slots.every((t) => t >= "02:05"));
  assert.equal(calendarReview(rows, { ...draft, time: "23:45" }).conflicts.length, 1);
  assert.equal(busyRanges(rows, draft.day).length, 1);
  assert.equal(calendarReview([event("full", { time: "00:00", minutes: 1440 })], draft).slots.length, 0);
  assert.equal(calendarReview(rows, { ...draft, day: "" }), null);
});

import { onDay, changeOccurrence, occurs } from "../src/features/apps/math.js";
import { planEvents } from "../src/features/calendar/eventImport.js";
test("monthly exceptions operate only on real dates and reopening leaves original series intact", () => {
  const base = event("a", { title: "정산", repeat: "매월", day: "2032-01-31" });
  const day = "2032-02-29";
  const patch = { title: "정산 변경", time: "14:00", place: "본사", minutes: 30 };
  const changed = changeOccurrence(base, day, patch);
  assert.equal(onDay(changed, "2032-02-28"), null);
  assert.equal(onDay(changed, day).title, patch.title);
  assert.equal(onDay(changed, "2032-03-31").title, base.title);
  assert.equal(busyRanges([changed], day)[0].from, 840);
  const skipped = changeOccurrence(changed, day, null);
  assert.equal(occurs(skipped, day), false);
  assert.deepEqual(busyRanges([skipped], day), []);
  assert.deepEqual(changeOccurrence(skipped, day, undefined), base);
  assert.equal(base.exceptions, undefined);
});
test("series checks ignore both skips and independent edits and keep six dates", () => {
  const row = event("a", {
    repeat: "매주",
    exceptions: { "2032-04-08": null, "2032-04-22": { time: "12:00", minutes: 15 } },
  });
  const { days } = calendarReview([], row);
  assert.deepEqual(days, [
    "2032-04-15",
    "2032-04-29",
    "2032-05-06",
    "2032-05-13",
    "2032-05-20",
    "2032-05-27",
  ]);
  assert.equal(calendarReview([], { ...row, day: "9999-12-31", exceptions: { "9999-12-31": null } }), null);
});
test("import checks duplicates and time conflicts against the actual occurrence", () => {
  const base = event("a", { repeat: "매주", title: "회의" });
  const day = "2032-04-15";
  const source = { name: "회의", time: "09:00", minutes: 60, due: day };
  const changed = changeOccurrence(base, day, { time: "10:00", minutes: 60, title: "대체" });
  const other = { ...source, name: "대체", time: "10:00" };
  const late = { ...source, name: "다른 일정", time: "10:30" };
  const plan = planEvents([source, other, late], [changed]);
  assert.deepEqual(plan.available, [source, late]);
  assert.deepEqual([...plan.conflicts], [late]);
  assert.equal(planEvents([source], [changeOccurrence(base, day, null)]).available.length, 1);
});
