// Spotting a listing you added by hand that a scrape has since found. Pure, so ingest, the app and
// the tests all share it. Two listings are the same when their StreetEasy links point at the same
// listing, or when the address and unit match once tidied ("1060 Pacific Street #305" is
// "1060 pacific st 305"). A unit has to match too, so two flats in one building never merge.

const SHORT: [RegExp, string][] = [
  [/\bstreet\b/g, "st"], [/\bavenue\b/g, "ave"], [/\bav\b/g, "ave"], [/\bplace\b/g, "pl"], [/\broad\b/g, "rd"],
  [/\bboulevard\b/g, "blvd"], [/\bparkway\b/g, "pkwy"], [/\bterrace\b/g, "ter"], [/\bcourt\b/g, "ct"],
  [/\beast\b/g, "e"], [/\bwest\b/g, "w"], [/\bnorth\b/g, "n"], [/\bsouth\b/g, "s"],
  [/\b(\d+)(st|nd|rd|th)\b/g, "$1"], // 5th ave = 5 ave
];

/** Lower case, no punctuation (so "#3A" is "3a"), and the usual street words shortened. */
export function tidy(s: string) {
  let t = s.toLowerCase().replace(/[#.,/()'’-]/g, " ");
  for (const [re, to] of SHORT) t = t.replace(re, to);
  return t.replace(/\s+/g, " ").trim();
}

/** A StreetEasy link's path, lower case, without a trailing slash or the query. */
export function linkPath(u: string | null | undefined) {
  if (!u || !/streeteasy\.com/i.test(u)) return null;
  try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).pathname.toLowerCase().replace(/\/+$/, "") || null; } catch { return null; }
}

/** The unit on its own ("Apt 3A", "#3a", "unit 3A" are all "3a"). */
const unitKey = (u: string | null | undefined) => tidy(u ?? "").replace(/^(apt|apartment|unit|no|number|ph)\s+/, "").replace(/\s/g, "");

export interface Comparable { source_id: string; url: string | null; address: string | null; unit: string | null }

/** Is this hand-added listing the same flat as this scraped one? */
export function sameListing(added: Comparable, scraped: Comparable) {
  const a = linkPath(added.url), s = linkPath(scraped.url);
  if (a && s && a === s) return true;
  const rentalId = a?.match(/^\/rental\/(\d+)$/)?.[1];
  if (rentalId && rentalId === scraped.source_id) return true;
  if (!added.address || !scraped.address) return false;
  return tidy(added.address) === tidy(scraped.address) && unitKey(added.unit) === unitKey(scraped.unit);
}

/** For each hand-added listing, the scraped listing it duplicates, if any: [added id, scraped id]. */
export function findDupes(added: (Comparable & { id: string })[], scraped: (Comparable & { id: string })[]): [string, string][] {
  const out: [string, string][] = [];
  for (const a of added) {
    const twin = scraped.find((s) => sameListing(a, s));
    if (twin) out.push([a.id, twin.id]);
  }
  return out;
}
