import { test } from "node:test";
import assert from "node:assert/strict";
import { changedScores, stable } from "../supabase/functions/_shared/scorediff.ts";

const row = (id: string, score: number, per: unknown = { a: { score, passes: true } }) =>
  ({ listing_id: id, score, passes: true, near_miss: false, failed: [] as string[], per_person: per, computed_at: "now" });

test("unchanged scores aren't rewritten, even when Postgres hands jsonb back with its keys reordered", () => {
  const saved = [{ listing_id: "1", score: 80, passes: true, near_miss: false, failed: [], per_person: { a: { passes: true, score: 80 } } }];
  assert.deepEqual(changedScores([row("1", 80)], saved), []);
});

test("a changed score, a new listing and a changed reason are written", () => {
  const saved = [
    { listing_id: "1", score: 80, passes: true, near_miss: false, failed: [], per_person: { a: { score: 80, passes: true } } },
    { listing_id: "3", score: 70, passes: true, near_miss: false, failed: ["rent"], per_person: { a: { score: 70, passes: true } } },
  ];
  const out = changedScores([row("1", 81), row("2", 50), row("3", 70)], saved).map((r) => r.listing_id);
  assert.deepEqual(out, ["1", "2", "3"]);
});

test("stable ignores key order but not array order", () => {
  assert.equal(stable({ b: 1, a: [1, 2] }), stable({ a: [1, 2], b: 1 }));
  assert.notEqual(stable([1, 2]), stable([2, 1]));
});
