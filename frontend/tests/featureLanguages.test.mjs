import test from "node:test";
import assert from "node:assert/strict";
import { deskSections } from "../src/features/dock/panels/sections.js";
import { sections } from "../src/features/dock/tools/sections.js";
import { names, opsNames } from "../src/features/studio/lab/LabNavigation.js";
import { english, translatedError, tr } from "../src/shared/lib/locale.js";
import { matchFeature } from "../src/features/dock/insights/features.js";
import { searchSettings } from "../src/features/settings/settingsSearch.js";
import { formatDate } from "../src/shared/lib/clock.js";

test("module section labels have readable English menu entries", () => {
  const titles = [deskSections, sections].flatMap((source) => Object.values(source).flatMap(Object.keys));
  titles.push(...Object.values(names).flat(), ...Object.values(opsNames).flat());
  for (const key of titles.filter((v) => /[가-힣]/.test(v))) {
    assert.ok(english[key], key);
    assert.doesNotMatch(english[key], /[가-힣]/, key);
  }
});

test("both languages lead to the same action, with account-specific dates and help", (t) => {
  const saved = globalThis.document;
  t.after(() => {
    if (saved) globalThis.document = saved;
    else delete globalThis.document;
  });
  globalThis.document = { documentElement: { lang: "en" } };
  const original = "개인 기록 결산집";
  const entry = { original, label: tr(original), section: tr("자료") };
  assert.equal(entry.label, "Personal yearbook");
  for (const q of ["결산집", "yearbook"]) assert.ok(matchFeature(entry, q));
  const where = [{ id: "backup", name: "백업 · 가져오기" }];
  const first = searchSettings(where, "encrypted backup")[0];
  assert.equal(first.anchor, "export");
  assert.doesNotMatch(first.description, /[가-힣]/);
  assert.equal(translatedError("수정 권한이 필요합니다.", 403), "You do not have access.");
  const day = new Date("2027-02-13T19:00:00Z");
  assert.match(formatDate(day), /February 14/);
  globalThis.document.documentElement.lang = "ko";
  assert.equal(tr(original), original);
  assert.match(formatDate(day), /2월 14일/);
});
