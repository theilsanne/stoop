import { test } from "node:test";
import assert from "node:assert/strict";
import { findDupes, flatKey, linkPath, planMerges, sameListing } from "../supabase/functions/_shared/dedupe.ts";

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

test("relists of the same flat merge into the newest copy still for rent", () => {
  const base = { source: "streeteasy", address: "1060 Pacific Street", unit: "#305", url: "https://streeteasy.com/building/tensixty-pacific/305" };
  const copies = [
    { ...base, id: "old", source_id: "4000001", status: "off_market", last_seen_at: "2026-11-15T00:00:00Z" },
    { ...base, id: "new", source_id: "5193789", status: "active", last_seen_at: "2026-12-27T00:00:00Z" },
    { ...base, id: "other-flat", source_id: "5000000", unit: "#306", url: "https://streeteasy.com/building/tensixty-pacific/306", status: "active", last_seen_at: "2026-12-27T00:00:00Z" },
    { id: "mine", source: "manual", source_id: "m", url: "", address: "1060 Pacific St", unit: "Apt 305", status: "active", last_seen_at: "2027-01-30T00:00:00Z" },
    { id: "takeover", source: "manual", source_id: "t", url: "", address: "1060 Pacific St", unit: "305", status: "active", last_seen_at: "2027-01-30T00:00:00Z", takeover: true },
  ];
  assert.deepEqual(planMerges(copies), [["old", "new"], ["mine", "new"]]);
});

test("no unit and no unit page: never grouped", () => {
  const c = (id: string) => ({ id, source: "streeteasy", source_id: id, url: `https://streeteasy.com/rental/${id}`, address: "12 Main St", unit: "", status: "active", last_seen_at: "2026-12-27T00:00:00Z" });
  assert.deepEqual(planMerges([c("1"), c("2")]), []);
  assert.equal(flatKey({ source_id: "x", url: "https://streeteasy.com/rental/1", address: "12 Main St", unit: "" }), null);
});
