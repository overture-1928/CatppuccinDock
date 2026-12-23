import test from "node:test";
import assert from "node:assert/strict";
import { parseCalendar, uniqueTasks } from "../src/features/calendar/calendarImport.js";
import { taskCalendar } from "../src/shared/lib/planner.js";
const wrap = (...parts) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...parts, "END:VCALENDAR"].join("\r\n");
const event = (time, ...other) => ["BEGIN:VEVENT", "SUMMARY:메모", time, ...other, "END:VEVENT"].join("\r\n");

test("read back locally exported Korean dates, priorities and escaped punctuation", () => {
  const task = { name: "일정; 회의, 자료\\준비" + "한글".repeat(33), due: "2028-02-29", important: true };
  const result = parseCalendar(taskCalendar([{ ...task, id: "id" }]));
  assert.deepEqual(result, { rows: [{ ...task, timed: false }], skipped: {} });
  assert.deepEqual(uniqueTasks([...result.rows, ...result.rows], []), result.rows);
  assert.deepEqual(uniqueTasks(result.rows, [{ ...task, done: true }]), []);
});
test("UTC, floating dates and named zones are resolved to task days", () => {
  const data = parseCalendar(
    wrap(
      event("DTSTART:20261231T183000Z"),
      event("DTSTART:20261231T183000"),
      event("DTSTART;TZID=America/New_York:20260701T130000"),
      event("DTSTART;TZID=America/New_York:20260308T023000"),
      event("DTSTART;TZID=Unknown/Clock:20261231T230000"),
      event("DTSTART:20260229"),
    ),
  );
  assert.deepEqual(
    data.rows.map((r) => r.due),
    ["2027-01-01", "2026-12-31", "2026-07-02"],
  );
  assert.equal(data.skipped["날짜·시간대 확인 필요"], 3);
});
test("prefer task due date, ignore attachments, alarms, recurrence and cancelled events", () => {
  const field = "DTSTART:20261231";
  const data = parseCalendar(
    wrap(
      "BEGIN:VTODO",
      field,
      "SUMMARY:점검",
      "DUE:20270104",
      "ATTACH:https://ignore.invalid/",
      "BEGIN:VALARM",
      "SUMMARY:제외",
      "END:VALARM",
      "END:VTODO",
      event(field, "RRULE:FREQ=DAILY"),
      event(field, "STATUS:CANCELLED"),
    ),
  );
  assert.deepEqual(data.rows, [{ name: "점검", important: false, due: "2027-01-04", timed: false }]);
  assert.equal(data.skipped["반복 일정"], 1);
  assert.equal(data.skipped["완료·취소"], 1);
});
test("do not import partially read and malformed calendars", () => {
  for (const input of [
    "not a calendar",
    "BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Test",
    wrap("BEGIN:VEVENT", "END:VTODO"),
  ])
    assert.throws(() => parseCalendar(input));
});

import { planEvents } from "../src/features/calendar/eventImport.js";
test("keep timed events with their duration, skip all-day dates, malformed spans and recurrences", () => {
  const result = parseCalendar(
    wrap(
      event("DTSTART:20270801T160000Z", "DTEND:20270801T174500Z"),
      event("DTSTART;TZID=America/New_York:20270703T140000", "DURATION:PT1H15M"),
      event("DTSTART:20270830T121000"),
      event("DTSTART:20270830"),
      event("DTSTART:20270830T090000", "DTEND:20270830T080000"),
      event("DTSTART:20270830T090000", "RRULE:FREQ=MONTHLY"),
    ),
    "Asia/Seoul",
    true,
  );
  assert.deepEqual(
    result.rows.map((r) => [r.due, r.time, r.minutes, r.assumed]),
    [
      ["2027-08-02", "01:00", 105, false],
      ["2027-07-04", "03:00", 75, false],
      ["2027-08-30", "12:10", 60, true],
    ],
  );
  assert.equal(result.skipped["종일 일정"], 1);
  assert.equal(result.skipped["소요 시간 확인 필요"], 1);
  assert.equal(result.skipped["반복 일정"], 1);
});
test("review overlaps against existing recurrence, midnight spans and the file itself", () => {
  const existing = [
    { title: "회의", day: "2028-02-22", time: "09:00", minutes: 60, repeat: "매주" },
    { title: "점검", day: "2028-02-28", time: "23:30", minutes: 120, repeat: "한 번" },
  ];
  const row = (name, time) => ({ name, time, due: "2028-02-29", minutes: 30 });
  const rows = [
    row("회의", "09:00"),
    row("중복", "09:30"),
    row("경계", "10:00"),
    row("밤", "01:10"),
    row("일", "14:00"),
    row("이", "14:15"),
    row("이", "14:15"),
  ];
  const result = planEvents(rows, existing);
  assert.deepEqual(
    result.available.map((r) => r.name),
    ["중복", "경계", "밤", "일", "이"],
  );
  assert.deepEqual(new Set([...result.conflicts].map((r) => r.name)), new Set(["밤", "중복", "일", "이"]));
});

test("monthly overlap clamps the 31st only on a shorter month's final day", () => {
  const event = { title: "마감", day: "2027-01-31", time: "16:00", minutes: 60, repeat: "매월" };
  const rows = ["2026-02-28", "2027-02-27", "2027-02-28", "2027-03-30"].map((due) => ({
    due,
    time: "16:30",
    name: "검토",
    minutes: 30,
  }));
  assert.deepEqual([...planEvents(rows, [event]).conflicts], [rows[2]]);
});
