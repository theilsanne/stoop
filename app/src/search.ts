// Search: is a listing you found somewhere already in Stoop? Paste a StreetEasy link, or type part of
// an address ("1060 pacific 305"). Pure, so it's tested on its own. Listings still for rent are all on
// the phone already; off-market ones are asked for from the database (api.findListings) with the same key.

export interface SearchKey {
  /** a StreetEasy link's path, e.g. "/building/tensixty-pacific/305", lower case */
  path: string | null;
  /** the listing number in a /rental/12345 link */
  id: string | null;
  /** the words typed, tidied the way addresses are (see tidy) */
  words: string[];
}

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

const urlPath = (u: string) => {
  try { return new URL(u).pathname.toLowerCase().replace(/\/+$/, ""); } catch { return null; }
};

export function searchKey(q: string): SearchKey {
  const raw = q.trim();
  const link = raw.match(/https?:\/\/\S*streeteasy\.com\S*/i)?.[0] ?? (/^(www\.)?streeteasy\.com\//i.test(raw) ? `https://${raw}` : null);
  if (link) {
    const path = urlPath(link);
    return { path, id: path?.match(/\/rental\/(\d+)/)?.[1] ?? null, words: [] };
  }
  return { path: null, id: null, words: tidy(raw).split(" ").filter(Boolean) };
}

/** Enough typed to search: a link, or three characters. */
export const searchable = (k: SearchKey) => !!k.path || k.words.join("").length >= 3;

export interface Searchable { source_id: string; url: string; address: string | null; unit: string | null; neighborhood: string | null }

/** Does this listing match? For words: each one starts a word of the address, unit or neighbourhood. */
export function matches(row: Searchable, k: SearchKey) {
  if (k.path) return (!!k.id && row.source_id === k.id) || (urlPath(row.url) ?? "").includes(k.path);
  if (!k.words.length) return false;
  const hay = tidy(`${row.address ?? ""} ${row.unit ?? ""} ${row.neighborhood ?? ""}`).split(" ");
  return k.words.every((w) => hay.some((h) => h.startsWith(w)));
}
