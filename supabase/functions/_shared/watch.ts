// Buildings you're watching: any new listing at one is worth an alert, whether or not it passes
// your criteria. Pure, so ingest, the app and the tests share it. A building is its street address,
// tidied ("566 Sterling Place" is "566 sterling pl"), with any unit dropped.

import { tidy } from "./dedupe.ts";

/** The building part of an address: "566 Sterling Place #3B, Brooklyn, NY 11238" is "566 sterling pl". */
export function buildingKey(address: string | null | undefined): string | null {
  if (!address) return null;
  let s = address.split(",")[0];                                     // drop ", Brooklyn, NY"
  s = s.replace(/\s*(#|\b(apt|apartment|unit|suite|ph|fl|floor)\b\.?\s).*$/i, ""); // drop the unit
  const key = tidy(s);
  return /^\d/.test(key) ? key : null;                               // a building has a number
}

/** How to show a building: the street address as written, without the unit or the town. */
export function buildingLabel(address: string): string {
  return address.split(",")[0].replace(/\s*(#|\b(apt|apartment|unit|suite|ph|fl|floor)\b\.?\s).*$/i, "").replace(/\s+/g, " ").trim();
}

/** The watch (if any) a listing's address belongs to. */
export function watchFor<W extends { building_key: string }>(address: string | null | undefined, watches: W[]): W | null {
  const k = buildingKey(address);
  return k ? watches.find((w) => w.building_key === k) ?? null : null;
}
