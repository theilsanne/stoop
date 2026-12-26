import { test } from "node:test";
import assert from "node:assert/strict";
import { matches, searchKey, searchable, tidy } from "../app/src/search.ts";

const row = { source_id: "5193789", url: "https://streeteasy.com/building/tensixty-pacific/305", address: "1060 Pacific Street", unit: "#305", neighborhood: "Crown Heights" };

test("addresses match however they're typed", () => {
  for (const q of ["1060 pacific", "1060 Pacific St #305", "pacific 305", "crown 1060", "1060 PACIFIC STREET"]) {
    assert.ok(matches(row, searchKey(q)), q);
  }
  assert.ok(!matches(row, searchKey("1061 pacific")));
  assert.ok(!matches(row, searchKey("pacific 306")));
  assert.equal(tidy("249 Willoughby Avenue, #10E"), "249 willoughby ave 10e");
  assert.equal(tidy("5th Avenue"), "5 ave");
});

test("a StreetEasy link finds its listing", () => {
  assert.ok(matches(row, searchKey("https://streeteasy.com/building/tensixty-pacific/305?featured=1")));
  assert.ok(matches(row, searchKey("streeteasy.com/building/tensixty-pacific/305/")));
  assert.ok(!matches(row, searchKey("https://streeteasy.com/building/tensixty-pacific/306")));
  assert.ok(matches({ ...row, url: "https://streeteasy.com/rental/5193789" }, searchKey("check this https://streeteasy.com/rental/5193789")));
});

test("too little to search", () => {
  assert.ok(!searchable(searchKey("10")));
  assert.ok(searchable(searchKey("106")));
  assert.ok(searchable(searchKey("https://streeteasy.com/rental/1")));
});
