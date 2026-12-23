import test from "node:test";
import assert from "node:assert/strict";
import { readingSchedule, readingState, refreshable } from "../src/features/widgets/readingPolicy.js";

const sample = (state) => ({ state, meta: { dockReading: true } });
test("cached warnings and transport errors delay retries from every trigger", () => {
  const now = Date.now();
  for (const query of [
    sample({ data: { _warning: "failed", _last_good: 10, _retry_in: 45 }, dataUpdatedAt: now }),
    sample({ error: { retryAfter: now + 45000 } }),
  ]) {
    const policy = readingSchedule(10000, false);
    assert.equal(readingState(query, now + 44999).waiting, true);
    assert.equal(readingState(query, now + 45000).waiting, false);
    assert.equal(refreshable(query), false);
    assert.equal(refreshable(query, true), false);
    assert.equal(policy.retryOnMount(query), false);
    assert.equal(policy.refetchOnReconnect(query), false);
    assert.equal(policy.refetchOnMount(query), false);
    assert.ok(policy.refetchInterval(query) > 40000);
  }
});
test("failed-only retry skips successful and unrelated reads as well as ongoing work", () => {
  assert.equal(refreshable(sample({ data: { status: "ok" } }), true), false);
  assert.equal(refreshable({ state: { error: {} } }, true), false);
  assert.equal(refreshable(sample({ error: { retryAfter: 1 } }), true), true);
  assert.equal(refreshable(sample({ data: { error: "failed" }, fetchStatus: "fetching" })), false);
  assert.equal(refreshable(sample({ data: { error: "failed" } }), true), true);
});
test("pause suppresses automated updates, explicit refresh can still run", () => {
  const query = sample({ data: {} });
  const policy = readingSchedule(30000, true);
  assert.equal(policy.refetchInterval(query), false);
  assert.equal(policy.refetchOnMount(query), false);
  assert.equal(policy.refetchOnReconnect(query), false);
  assert.equal(refreshable(query), true);
  assert.equal(readingSchedule(30000, false).refetchInterval(query), 30000);
});
