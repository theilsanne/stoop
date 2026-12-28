import { test } from "node:test";
import assert from "node:assert/strict";
import { buildingKey, watchFor } from "../supabase/functions/_shared/watch.ts";

test("an address and its units all come down to the building", () => {
  const k = "566 sterling pl";
  for (const a of ["566 Sterling Place", "566 Sterling Pl.", "566 Sterling Place #3B", "566 Sterling Place Apt 2",
    "566 Sterling Place, Brooklyn, NY 11238", "566 sterling place unit 4F"]) assert.equal(buildingKey(a), k, a);
});

test("other buildings, and addresses without a number, don't match", () => {
  assert.notEqual(buildingKey("568 Sterling Place"), "566 sterling pl");
  assert.notEqual(buildingKey("566 Park Place"), "566 sterling pl");
  assert.equal(buildingKey("Sterling Place"), null);
  assert.equal(buildingKey(""), null);
});

test("watchFor finds the watch a listing is in", () => {
  const w = [{ id: "w1", building_key: "566 sterling pl" }];
  assert.equal(watchFor("566 Sterling Place #1R", w)?.id, "w1");
  assert.equal(watchFor("1060 Pacific Street", w), null);
});
