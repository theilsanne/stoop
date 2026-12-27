import { test } from "node:test";
import assert from "node:assert/strict";
import { findDupes, linkPath, sameListing } from "../supabase/functions/_shared/dedupe.ts";

const scraped = { id: "s1", source_id: "5193789", url: "https://streeteasy.com/building/tensixty-pacific/305", address: "1060 Pacific Street", unit: "#305" };

test("a hand-added listing with the same StreetEasy link is the same listing", () => {
  assert.ok(sameListing({ source_id: "x", url: "streeteasy.com/building/tensixty-pacific/305/?utm=1", address: null, unit: null }, scraped));
  assert.ok(sameListing({ source_id: "x", url: "https://streeteasy.com/rental/5193789", address: null, unit: null }, scraped));
  assert.equal(linkPath("https://www.zillow.com/x"), null);
});

test("or the same address and unit, however they're written", () => {
  assert.ok(sameListing({ source_id: "x", url: "", address: "1060 Pacific St", unit: "Apt 305" }, scraped));
  assert.ok(!sameListing({ source_id: "x", url: "", address: "1060 Pacific St", unit: "306" }, scraped)); // another flat
  assert.ok(!sameListing({ source_id: "x", url: "", address: "1060 Pacific St", unit: "" }, scraped)); // no unit: can't be sure
  assert.ok(!sameListing({ source_id: "x", url: "", address: "1062 Pacific St", unit: "305" }, scraped));
});

test("findDupes pairs each hand-added listing with its scraped twin", () => {
  const added = [
    { id: "m1", source_id: "m1", url: "", address: "1060 pacific street", unit: "305" },
    { id: "m2", source_id: "m2", url: "", address: "5 Elsewhere Ave", unit: "1" },
  ];
  assert.deepEqual(findDupes(added, [scraped]), [["m1", "s1"]]);
});
