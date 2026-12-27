// Search: is a listing you found somewhere already in Stoop? Paste a StreetEasy link, or type part of
// an address ("1060 pacific 305"). Pure, so it's tested on its own. Listings still for rent are all on
// the phone already; off-market ones are asked for from the database (api.findListings) with the same key.


// the address tidying is shared with the duplicate check (supabase/functions/_shared/dedupe.ts)
import { tidy } from "../../supabase/functions/_shared/dedupe.ts";
export { tidy };

export interface SearchKey {
  /** a StreetEasy link's path, e.g. "/building/tensixty-pacific/305", lower case */
  path: string | null;
  /** the listing number in a /rental/12345 link */
  id: string | null;
  /** the words typed, tidied the way addresses are (see tidy) */
  words: string[];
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
