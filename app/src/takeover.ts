// Listings you add by hand, mostly lease takeovers from Facebook and Craigslist: reading the details
// out of a pasted post, and spotting the usual scam signs. Pure functions, so the tests can run them.

/** assignment: the lease becomes yours. sublet: the tenant keeps it and rents to you. */
export type TakeoverKind = "assignment" | "sublet" | "unsure";
/** Has the landlord agreed? "says" = only the poster says so. */
export type LandlordOk = "unknown" | "says" | "written" | "no";

export interface Takeover { kind: TakeoverKind; lease_end: string | null; landlord: LandlordOk }

export const KIND_LABEL: Record<TakeoverKind, string> = { assignment: "Assignment", sublet: "Sublet", unsure: "Not sure" };
export const LANDLORD_LABEL: Record<LandlordOk, string> = {
  unknown: "Not asked yet", says: "Poster says yes", written: "Yes, in writing", no: "No",
};

/** What a pasted post told us. null = it didn't say. */
export interface ReadPost {
  url: string | null;
  price: number | null;
  beds: number | null;
  baths: number | null;
  address: string | null;
  unit: string | null;
  neighborhood: string | null;
  available_date: string | null;
  no_fee: boolean | null;
  amenities: Record<string, boolean>;
  /** null = reads like an ordinary listing, not a takeover */
  takeover: Takeover | null;
}

// ---------- links ----------
/** The link, if it's a real web address. Anything else (javascript:, plain words) is refused. */
export function webUrl(s: string | null | undefined): string | null {
  try {
    const u = new URL((s ?? "").trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch { return null; }
}

/** Marketplace and Craigslist links carry tracking after the "?"; without it, the same post is the same link. */
export function cleanUrl(s: string | null | undefined): string | null {
  const href = webUrl(s);
  if (!href) return null;
  const u = new URL(href);
  if (/(^|\.)craigslist\.org$/.test(u.hostname) || /\/marketplace\/item\//.test(u.pathname)) { u.search = ""; u.hash = ""; }
  return u.href;
}

/** "Facebook" for a facebook.com link: what "Open on …" says. */
export function siteName(url: string): string {
  let host = "";
  try { host = new URL(url).hostname; } catch { /* not a link */ }
  const is = (d: string) => host === d || host.endsWith("." + d);
  if (is("streeteasy.com")) return "StreetEasy";
  if (is("facebook.com") || is("fb.com") || is("fb.me")) return "Facebook";
  if (is("craigslist.org")) return "Craigslist";
  return host.replace(/^www\./, "") || "the site";
}

// ---------- dates ----------
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DATE = `(?:${MONTH}\\.?(?:\\s+(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?)?(?:,?\\s+(20\\d\\d))?|(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?)`;

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** The date in a DATE match. No year means the next time that date comes round; no day means the month's first or last day. */
function dateFrom(m: RegExpMatchArray, today: string, end: boolean): string | null {
  const [mon, day, year, nm, nd, ny] = m.slice(-6);
  const month = mon ? MONTHS.indexOf(mon.slice(0, 3).toLowerCase()) + 1 : Number(nm);
  if (month < 1 || month > 12) return null;
  const given = year ?? ny;
  const make = (y: number) => {
    const last = new Date(Date.UTC(y, month, 0)).getUTCDate();
    const d = day ?? nd ? Number(day ?? nd) : end ? last : 1;
    return d >= 1 && d <= last ? iso(y, month, d) : null;
  };
  if (given) return make(given.length === 2 ? 2000 + Number(given) : Number(given));
  const y = Number(today.slice(0, 4)), now = make(y);
  // "available December 1" read on December 25 means it's free now, not in eleven months
  const recent = new Date(Date.parse(today) - 45 * 864e5).toISOString().slice(0, 10);
  return now && now >= (end ? today : recent) ? now : make(y + 1);
}

function findDate(text: string, before: string, today: string, end: boolean) {
  const m = text.match(new RegExp(`(?:${before})[\\s:]*(?:on|is|the|from|in|as of|starting|until|through|thru)?\\s*(?:(?:end|beginning|start) of\\s+)?${DATE}`, "i"));
  return m ? dateFrom(m, today, end) : null;
}

// ---------- the post ----------
const NOT_RENT = /(deposit|security|fee|application|broker|utilities|electric|gas|wifi|internet|furniture|off|savings?|bonus|income|credit)/i;

function rentFrom(text: string): number | null {
  const found = [...text.matchAll(/\$\s?(\d{1,2},\d{3}|\d{3,5})(?:\.\d\d)?(k?)(?!\d)/gi)].map((m) => {
    const n = Number(m[1].replace(",", ""));
    // the few words round the amount, on its own line, say what it's for
    const before = text.slice(Math.max(0, m.index - 22), m.index).split(/[\n.;,]/).pop()!;
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 18).split(/[\n.;,]/)[0];
    const monthly = /^\s*(\/|per|a)?\s*(mo\b|month)/i.test(after) || /\brent\b/i.test(before);
    return { n, score: (monthly ? 2 : 0) - (NOT_RENT.test(before) || NOT_RENT.test(after) ? 3 : 0) };
  }).filter((x) => x.n >= 700 && x.n <= 20000 && x.score >= 0);
  if (found.length) return found.sort((a, b) => b.score - a.score)[0].n;
  const plain = text.match(/\brent(?:\s+is|:)?\s+(\d,\d{3}|\d{4})\b/i) ?? text.match(/\b(\d,\d{3}|\d{4})\s*(?:\/|per |a )\s*mo(?:nth)?\b/i);
  return plain ? Number(plain[1].replace(",", "")) : null;
}

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };
function bedsFrom(text: string): number | null {
  const m = text.match(/\b(\d|one|two|three|four)(?:\s*|-)(?:bed(?:room)?s?|bd(?:rm)?s?|brs?)(?![a-z])/i);
  if (m) return WORDS[m[1].toLowerCase()] ?? Number(m[1]);
  return /\bstudio\b/i.test(text) ? 0 : null;
}
function bathsFrom(text: string): number | null {
  const m = text.match(/(\d(?:\.5)?|\bone|\btwo)(?:\s*|-)(?:bath(?:room)?s?|ba)(?![a-z])/i);
  return m ? WORDS[m[1].toLowerCase()] ?? Number(m[1]) : null;
}

const STREET = "(?:street|str?|avenue|ave?|place|pl|road|rd|boulevard|blvd|parkway|pkwy|drive|dr|court|ct|terrace|ter|lane|ln)";
function addressFrom(text: string): { address: string | null; unit: string | null } {
  const m = text.match(new RegExp(`\\b(\\d{1,5}(?:-\\d{1,4})?[ \\t]+(?:[A-Z][A-Za-z.']*[ \\t]+|\\d{1,3}(?:st|nd|rd|th)[ \\t]+|(?:east|west|north|south)[ \\t]+){1,4}${STREET})\\b\\.?(?:[ \\t]*,?[ \\t]*(?:#|apt\\.?|apartment|unit)[ \\t]*#?([0-9]{1,3}[A-Za-z]{0,2}|[A-Za-z]\\d{0,2})\\b)?`,
    "i"));
  if (!m) return { address: null, unit: null };
  // the case-blind match can run on from "3 bedroom on Sterling Pl": an address has no such words in it
  if (/\b(bed(room)?s?|br|bath(room)?s?|month|min(ute)?s?|blocks?|from|on|to|at|the|away|walk|in|near|and)\b/i.test(m[1])) return { address: null, unit: null };
  return { address: m[1].replace(/\s+/g, " "), unit: m[2] ? "#" + m[2].toUpperCase() : null };
}

const has = (text: string, yes: RegExp, no?: RegExp) => yes.test(text) && !(no?.test(text));

/** Read a pasted post. `hoods` are the neighborhood names Stoop knows; `today` is YYYY-MM-DD. */
export function readPost(text: string, hoods: string[], today: string): ReadPost {
  const url = cleanUrl(text.match(/https?:\/\/[^\s<>"')]+/i)?.[0].replace(/[.,!]+$/, ""));
  const t = text.replace(/https?:\/\/\S+/gi, " ").replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, "-");
  const low = t.toLowerCase();

  // the longest name first, so "Prospect Lefferts Gardens" isn't read as a shorter one inside it
  const names = [...hoods].sort((a, b) => b.length - a.length);
  const nick: [RegExp, string][] = [[/\bbed[ -]?stuy\b/i, "Bedford-Stuyvesant"], [/\b(plg|prospect lefferts)\b/i, "Prospect Lefferts Gardens"]];
  const neighborhood = names.find((h) => low.includes(h.toLowerCase())) ?? nick.find(([re]) => re.test(t))?.[1] ?? null;

  const amenities: Record<string, boolean> = {};
  if (has(t, /(washer.{0,8}dryer|w\/d|laundry) (in|inside) (the )?(unit|apartment|apt)|in[ -]?unit (laundry|washer|w\/d)/i, /no in[ -]?unit/i)) amenities.laundry_in_unit = true;
  if (has(t, /laundry (room )?in (the )?(building|basement)|laundry room/i)) amenities.laundry_in_building = true;
  if (has(t, /dishwasher/i, /no dishwasher/i)) amenities.dishwasher = true;
  if (has(t, /balcony|terrace|private (roof|yard|patio|backyard|outdoor)|backyard/i, /shared (backyard|yard|roof)/i)) amenities.outdoor_space = true;
  if (has(t, /elevator/i, /no elevator/i)) amenities.elevator = true;
  if (/\b(no (pets|cats)|pets? (are )?not allowed)\b/i.test(t)) amenities.pets_allowed = false;
  else if (/\b(pets?|cats?)[ -](are )?(friendly|ok(ay)?|allowed|welcome)\b/i.test(t)) amenities.pets_allowed = true;
  // stored the way scraped listings store it, so the garden-level dealbreaker works; silence leaves it unknown
  if (/\b(garden[ -]level|garden (apartment|apt|floor|unit|duplex)|ground[ -]floor garden|basement (apartment|apt|unit)|(english|semi)[ -]?basement|below[ -]grade)\b/i.test(t)) amenities.not_garden_level = false;

  const sublet = /\bsub-?(let|lets|letting|lease|leasing|leaser)\b/i.test(t), assign = /\b(re)?assign(ment|ing|able)?\b/i.test(t);
  const over = /\b(take|taking|takes) ?over\b|\btakeover\b|\blease[ -]?break|\bbreak(ing)? (my|our|the) lease\b|\bre-?let\b/i.test(t);
  const lease_end = findDate(t, "(?:lease|sublet|sublease)[^.\\n]{0,30}?(?:ends?|ending|expires?|expiring|until|through|thru|goes to|runs to|is up)|lease end(?: date)?", today, true);
  const landlord: LandlordOk = /\b(landlord|management|mgmt|super)\b[^.\n]{0,30}\b(won't|will not|doesn't|does not|not|never|hasn't)\b/i.test(t) ? "unknown"
    : /\b(landlord|management|mgmt)\b[^.\n]{0,25}\b(approved|approves|agreed|agrees|ok|okay|on board|aware|allows|fine)\b/i.test(t) ? "says" : "unknown";

  return {
    url, price: rentFrom(t), beds: bedsFrom(t), baths: bathsFrom(t), ...addressFrom(t), neighborhood,
    available_date: findDate(t, "available|availability|move[ -]?in(?: date)?|starting|start date|beginning", today, false)
      ?? (/\b(available|move[ -]?in) (now|immediately|asap)\b/i.test(t) ? today : null),
    no_fee: /\bno[ -](broker'?s?[ -])?fee\b/i.test(t) ? true : null,
    amenities,
    takeover: sublet || assign || over || lease_end
      ? { kind: sublet === assign ? "unsure" : sublet ? "sublet" : "assignment", lease_end, landlord } : null,
  };
}

// ---------- scam signs ----------
export interface Comparable { price: number | null; beds: number | null; neighborhood: string | null; address: string | null; unit: string | null }

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const LOW = 0.7; // under 70% of the usual rent is a warning
const dollars = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const place = (c: { address: string | null; unit: string | null }) => `${c.address ?? ""} ${c.unit ?? ""}`.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Warning signs in a post, in plain words. Each says what was found, not that it's a scam; and an empty
 * list doesn't mean the post is real. `others` are the scraped listings, for what similar places rent for.
 */
export function warningSigns(text: string, l: Comparable, others: Comparable[]): string[] {
  const out: string[] = [], t = text.replace(/[\u2018\u2019]/g, "'");
  if (l.price != null && l.beds != null) {
    const same = others.filter((o) => o.price != null && o.beds === l.beds);
    const near = same.filter((o) => o.neighborhood != null && o.neighborhood === l.neighborhood);
    const pool = near.length >= 5 ? near : same.length >= 8 ? same : [];
    const usual = pool.length ? median(pool.map((o) => o.price!)) : 0;
    if (l.price < usual * LOW) out.push(`Rent is ${Math.round((1 - l.price / usual) * 100)}% below similar listings (${dollars(usual)})`);
  }
  const twin = l.address && l.unit ? others.find((o) => o.unit && place(o) === place(l)) : undefined;
  if (twin && twin.price !== l.price) out.push(`Same apartment is listed elsewhere at ${twin.price == null ? "another rent" : dollars(twin.price)}`);
  const pay = t.match(/\b(zelle|venmo|cash ?app|western union|moneygram|wire transfer|bitcoin|crypto(?:currency)?|gift cards?)\b/i);
  if (pay) out.push(`Mentions paying by ${/^(zelle|venmo|bitcoin|moneygram|western union)$/i.test(pay[1]) ? pay[1].replace(/\b[a-z]/g, (c) => c.toUpperCase()) : pay[1].toLowerCase()}`);
  if (/\b(deposit|payment|fee|money|first month)\b[^.\n]{0,40}\b(before (the |a |any )?(viewing|showing|tour|visit|seeing)|to (hold|reserve|secure) (it|the|your))\b/i.test(t)) out.push("Wants money before you see it");
  if (/\b(out of (the )?(country|state)|overseas|abroad|missionary|on a mission trip)\b/i.test(t)) out.push("Poster says they're away");
  if (/\b(sight unseen|(no|can't do|cannot do|unable to do) (in[- ]person )?(viewings?|showings?|tours?)|(can't|cannot|unable to|won't be able to) show|(mail|ship|send) (you )?the keys?|drive[- ]?by only)\b/i.test(t)) out.push("Won't show it in person");
  if (/\b(ssn|social security (number|#)|(photo|copy) of (your )?(id|passport|driver'?s? licen[sc]e))\b/i.test(t)) out.push("Asks for ID or your Social Security number up front");
  return out;
}
