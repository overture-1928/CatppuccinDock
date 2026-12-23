import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarDate, calendarStep, dueChoices, monthDays } from '../src/shared/lib/calendar.js';
test('calendar follows the configured time zone across midnight', () => {
  const instant = new Date('2026-12-31T16:00:00Z');
  assert.deepEqual(calendarDate(instant, 'Asia/Seoul'), { year: 2027, month: 1, day: 1 });
  assert.deepEqual(calendarDate(instant, 'America/New_York'), { year: 2026, month: 12, day: 31 });
});
test('calendar includes leap day and full Sunday-first weeks', () => {
  const days = monthDays(2024, 2);
  assert.equal(days.length, 42);
  assert.equal(days[0].key, '2024-01-28');
  assert.equal(days.filter(day => day.month === 2).length, 29);
  assert.ok(days.some(day => day.key === '2024-02-29'));
  assert.equal(new Set(days.map(day => day.key)).size, 42);
});
test('calendar cells span year boundaries without duplicate dates', () => {
  assert.equal(monthDays(2027, 1)[0].key, '2026-12-27');
  assert.ok(monthDays(2026, 12).some(day => day.year === 2027 && day.month === 1));
});

test('calendar grid keeps four-digit years from a date input', () => {
  assert.ok(monthDays(12, 2).some(day => day.key === '0012-02-29'));
});

test('calendar keyboard movement preserves days where possible and bounds the year', () => {
  assert.equal(calendarStep("2028-01-31", "PageDown"), "2028-02-29");
  assert.equal(calendarStep("2028-02-29", "PageUp", true), "2027-02-28");
  assert.equal(calendarStep("2026-12-31", "ArrowRight"), "2027-01-01");
  assert.equal(calendarStep("2026-12-31", "Home"), "2026-12-27");
  assert.equal(calendarStep("2026-12-31", "End"), "2027-01-02");
  assert.equal(calendarStep("0001-01-01", "ArrowUp"), "0001-01-01");
  assert.equal(calendarStep("9999-12-31", "PageDown"), "9999-12-31");
  assert.equal(calendarStep("2028-02-29", "Tab"), null);
});

test('quick due dates follow the portal day and never duplicate Monday', () => {
  assert.deepEqual(dueChoices("2026-12-31").map(([,day]) => day), ["2026-12-31","2027-01-01","2027-01-04",""]);
  assert.deepEqual(dueChoices("2026-12-27").map(([,day]) => day), ["2026-12-27","2026-12-28",""]);
  assert.deepEqual(dueChoices("2026-12-28").map(([,day]) => day), ["2026-12-28","2026-12-29","2027-01-04",""]);
});
