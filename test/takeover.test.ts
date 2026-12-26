import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanUrl, readPost, siteName, warningSigns, webUrl } from "../app/src/takeover.ts";

const HOODS = ["Crown Heights", "Prospect Heights", "Bedford-Stuyvesant", "Prospect Lefferts Gardens"];
const read = (t: string) => readPost(t, HOODS, "2026-12-25");

test("a typical takeover post", () => {
  const p = read(`Lease takeover in Crown Heights! 2BR/1BA at 812 Sterling Pl, Apt 3R. $3,200/month, security deposit $3,200.
Available February 1. Lease ends August 31, 2027. No broker fee, cats ok, dishwasher. Landlord has approved the assignment.
https://www.facebook.com/marketplace/item/123456/?ref=share`);
  assert.equal(p.price, 3200);
  assert.equal(p.beds, 2);
  assert.equal(p.baths, 1);
  assert.equal(p.address, "812 Sterling Pl");
  assert.equal(p.unit, "#3R");
  assert.equal(p.neighborhood, "Crown Heights");
  assert.equal(p.available_date, "2027-02-01");
  assert.equal(p.no_fee, true);
  assert.deepEqual(p.amenities, { dishwasher: true, pets_allowed: true });
  assert.deepEqual(p.takeover, { kind: "assignment", lease_end: "2027-08-31", landlord: "says" });
  assert.equal(p.url, "https://www.facebook.com/marketplace/item/123456/");
});

test("a sublet, with a month for an end date and a nickname for the neighborhood", () => {
  const p = read("Subletting my bed-stuy studio, rent is $2100, move in now, sublet runs through July 2027. No pets");
  assert.equal(p.beds, 0);
  assert.equal(p.price, 2100);
  assert.equal(p.neighborhood, "Bedford-Stuyvesant");
  assert.equal(p.available_date, "2026-12-25");
  assert.equal(p.amenities.pets_allowed, false);
  assert.deepEqual(p.takeover, { kind: "sublet", lease_end: "2027-07-31", landlord: "unknown" });
});

test("the deposit isn't read as the rent, and dates in numbers work", () => {
  const p = read("Deposit $4,000. $2,850 per month. lease ends 6/30/27, available 3/1");
  assert.equal(p.price, 2850);
  assert.equal(p.takeover?.lease_end, "2027-06-30");
  assert.equal(p.available_date, "2027-03-01");
});

test("what the post doesn't say stays unknown, garden level included", () => {
  const p = read("Two bedroom near the park, message me");
  assert.equal(p.beds, 2);
  for (const k of ["price", "address", "neighborhood", "available_date", "no_fee", "takeover", "url"] as const) assert.equal(p[k], null, k);
  assert.deepEqual(p.amenities, {});
  assert.equal(read("Garden level 1 bed").amenities.not_garden_level, false);
  assert.equal("not_garden_level" in read("Near the Botanic Garden").amenities, false);
});

test("bedroom counts and distances aren't read as addresses", () => {
  assert.equal(read("2 bedroom on Sterling Place").address, null);
  assert.equal(read("5 minutes from Franklin Ave").address, null);
  assert.equal(read("at 1047 Bergen Street #2").address, "1047 Bergen Street");
});

test("a landlord who won't agree isn't read as agreeing", () => {
  assert.equal(read("Lease takeover. Landlord has not approved anyone yet").takeover?.landlord, "unknown");
});

test("only web links are kept, and tracking is dropped where it's safe to", () => {
  assert.equal(webUrl("javascript:alert(1)"), null);
  assert.equal(webUrl("not a link"), null);
  assert.equal(cleanUrl("https://newyork.craigslist.org/brk/sub/d/x/77.html?a=1#b"), "https://newyork.craigslist.org/brk/sub/d/x/77.html");
  assert.equal(cleanUrl("https://www.facebook.com/story.php?story_fbid=1&id=2"), "https://www.facebook.com/story.php?story_fbid=1&id=2");
  assert.equal(siteName("https://m.facebook.com/x"), "Facebook");
  assert.equal(siteName("https://notfacebook.com/x"), "notfacebook.com");
});

const pool = [3000, 3200, 3300, 3400, 3500].map((price, i) => ({ price, beds: 2, neighborhood: "Crown Heights", address: `${i} A St`, unit: "#1" }));
const at = (price: number) => ({ price, beds: 2, neighborhood: "Crown Heights", address: "9 B St", unit: null });

test("a rent far below similar listings is flagged, a fair one isn't", () => {
  assert.deepEqual(warningSigns("", at(1900), pool), ["Rent is 42% below similar listings ($3,300)"]);
  assert.deepEqual(warningSigns("", at(2900), pool), []);
  assert.deepEqual(warningSigns("", at(1900), pool.slice(0, 3)), []); // too few to compare with
});

test("the usual scam lines are flagged", () => {
  const s = warningSigns("I'm out of the country so I can’t show it. Send the deposit by zelle before viewing and I'll mail the keys. Need a copy of your passport.", at(3000), []);
  assert.deepEqual(s, ["Mentions paying by Zelle", "Wants money before you see it", "Poster says they're away", "Won't show it in person", "Asks for ID or your Social Security number up front"]);
});

test("the same apartment at another rent is flagged", () => {
  assert.deepEqual(warningSigns("", { ...at(2900), address: "2 A St.", unit: "1" }, pool), ["Same apartment is listed elsewhere at $3,300"]);
});
