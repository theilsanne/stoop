// Demo mode: the whole app on built-in sample listings, no Supabase.
// Turned on with VITE_DEMO=1 (local testing) or ?demo in the URL.
// Scores are computed with the same scoring.ts the server uses.

import { buildingKey, buildingLabel } from "../../supabase/functions/_shared/watch.ts";
import { matches, searchable, type SearchKey } from "./search.ts";
import { groupByOwner, scoreListing } from "../../supabase/functions/_shared/scoring.ts";
import type { Api } from "./api.ts";
import { isNewId } from "./api.ts";
import type {
  CriteriaChange, Criterion, FeedRow, Listing, Me, NewListing, Place, PricePoint, Profile, Rating, Stage, Relist, Stamp, Verdict, Watch,
} from "./types.ts";

const YOU = "demo-you", PARTNER = "demo-partner";
const HOUR = 3600e3;

type Am = [boolean, boolean, boolean, boolean, boolean]; // in-unit laundry, building laundry, dishwasher, outdoor, elevator
function L(
  id: string, address: string, hood: string, price: number, free: number, lease: number, beds: number,
  baths: number, avail: string, am: Am, hoursAgo: number, history?: number[],
): Listing & { history: number[] } {
  const net = free ? Math.round((price * (lease - free)) / lease) : price;
  const seen = new Date(Date.now() - hoursAgo * HOUR).toISOString();
  return {
    id, source: "streeteasy", source_id: id, url: "https://streeteasy.com/", address, unit: null, neighborhood: hood,
    lat: null, lng: null, price, net_effective_rent: net, free_months: free || null,
    lease_term_months: free ? lease : null, no_fee: true, beds, baths, sqft: null, available_date: avail,
    amenities: {
      laundry_in_unit: am[0], laundry_in_building: am[1], dishwasher: am[2], outdoor_space: am[3],
      elevator: am[4], pets_allowed: true,
    },
    photos: demoPhotos(id), listed_at: seen, first_seen_at: seen, last_seen_at: new Date().toISOString(),
    history: history ?? [price],
  };
}

// Sample "photos": drawn in place (no network), a few rooms per listing in its own colors.
const ROOMS = ["Living room", "Kitchen", "Bedroom", "Bathroom", "Second bedroom", "Building"];
function demoPhotos(id: string): string[] {
  const n = Number(id.replace(/\D/g, "")) || 1;
  const hue = (n * 47) % 360;
  return ROOMS.slice(0, 3 + (n % 4)).map((room, i) => {
    const h = (hue + i * 18) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 533"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">`
      + `<stop offset="0" stop-color="hsl(${h},38%,72%)"/><stop offset="1" stop-color="hsl(${(h + 40) % 360},32%,46%)"/></linearGradient></defs>`
      + `<rect width="800" height="533" fill="url(#g)"/><rect x="${120 + i * 40}" y="120" width="220" height="260" rx="6" fill="hsla(${h},60%,96%,.55)"/>`
      + `<rect x="0" y="400" width="800" height="133" fill="hsla(${h},30%,22%,.35)"/>`
      + `<text x="40" y="490" font-family="sans-serif" font-size="34" font-weight="600" fill="#fff">${room}</text></svg>`;
    return "data:image/svg+xml," + encodeURIComponent(svg);
  });
}

// A sample profile photo: a head and shoulders on a colored ground, drawn in place.
function samplePortrait(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#e9b872"/>`
    + `<circle cx="60" cy="50" r="22" fill="#7a4a2b"/><path d="M14 120c4-26 22-40 46-40s42 14 46 40z" fill="#2f5d7c"/></svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

// Sample listing descriptions, for write-in criteria to look in.
const DESC: Record<string, string> = {
  d1: "Sunny two-bedroom on a quiet, tree-lined block. Exposed brick, original moldings and a renovated kitchen.",
  d2: "Floor-through with a private backyard, dishwasher and in-unit washer/dryer. Steps to the park.",
  d3: "Top-floor one-bedroom with skylights and great light. Elevator building, laundry in the basement.",
  d4: "Duplex with a roof deck, exposed brick and two full baths.",
  d8: "Big eat-in kitchen, home office nook, bike storage.",
};

/** Lease takeovers, by listing: the sample one, and any you add in the demo. */
const TAKEOVERS: Record<string, FeedRow["takeover"]> = { d13: { kind: "assignment", lease_end: "2027-09-30", landlord: "says" } };
DESC.d13 = "Lease takeover! Sunny 2 bed in Crown Heights, cats ok, dishwasher. Lease ends September 30, 2027 with option to renew. Landlord is aware. Deposit by Zelle.";

const T = true, F = false;
/** The sample listing that has gone off the market. */
const GONE = "d4";

const LISTINGS = [
  L("d1", "812 Sterling Pl #3R", "Crown Heights", 3450, 1, 12, 2, 1, "2026-12-01", [F, T, T, F, F], 3, [3550, 3450]),
  L("d2", "1047 Bergen St #2", "Crown Heights", 3895, 0, 12, 2, 1, "2027-01-01", [T, F, T, T, F], 20),
  L("d3", "205 Park Pl #4F", "Prospect Heights", 3300, 0, 12, 1, 1, "2026-11-15", [F, T, T, F, T], 50),
  L("d4", "573 Prospect Pl #1", "Prospect Heights", 4250, 1.5, 12, 2, 2, "2027-02-01", [T, F, T, T, T], 6),
  L("d5", "89 Hancock St #3", "Stuyvesant Heights", 3400, 0, 12, 2, 1, "2027-03-01", [T, F, T, F, F], 5),
  L("d6", "420 Lafayette Av #5B", "Clinton Hill", 3600, 0, 12, 1, 1, "2026-11-01", [T, F, T, T, T], 0.5),
  L("d7", "18 S Elliott Pl #4", "Fort Greene", 3700, 1, 12, 1, 1, "2027-02-15", [T, F, T, F, T], 8),
  L("d8", "1180 St Johns Pl #2", "Crown Heights", 3550, 0, 12, 2, 1, "2027-03-15", [T, F, T, T, F], 216, [3795, 3650, 3550]),
  L("d9", "760 Classon Av #5A", "Crown Heights", 4100, 2, 14, 2, 2, "2027-01-01", [T, F, T, T, T], 1),
  L("d10", "246 Halsey St #1", "Bedford-Stuyvesant", 2800, 0, 12, 1, 1, "2026-11-15", [F, F, F, T, F], 72),
  L("d11", "177 Rochester Av #4A", "Weeksville", 3500, 0, 12, 2, 1, "2026-12-01", [T, T, T, T, F], 30),
  L("d12", "302 Midwood St #1R", "Prospect Lefferts Gardens", 3250, 1, 12, 2, 1, "2027-04-15", [T, F, T, T, F], 10),
  { ...L("d13", "655 Park Pl #2L", "Crown Heights", 3150, 0, 12, 2, 1, "2027-02-01", [F, F, T, F, F], 4),
    source: "manual", url: "https://newyork.craigslist.org/", photos: [] },
];

// approximate locations of the sample addresses
const COORDS: Record<string, [number, number]> = {
  d1: [40.6722, -73.9505], d2: [40.6758, -73.9525], d3: [40.6775, -73.9705], d4: [40.6748, -73.9575],
  d5: [40.6825, -73.9475], d6: [40.6890, -73.9620], d7: [40.6875, -73.9745], d8: [40.6705, -73.9415],
  d13: [40.6737, -73.9560], d9: [40.6755, -73.9605], d10: [40.6835, -73.9410], d11: [40.6745, -73.9285], d12: [40.6600, -73.9500],
};
for (const l of LISTINGS) [l.lat, l.lng] = COORDS[l.id] ?? [null, null];
// sample building records: [open HPD violations, of which class C, 311 complaints in 12 months]
const BLDG: Record<string, [number, number, number]> = {
  d1: [3, 0, 4], d2: [1, 0, 2], d3: [0, 0, 1], d4: [0, 0, 0], d5: [2, 0, 3], d6: [0, 0, 2], d7: [0, 0, 0],
  d8: [1, 0, 1], d9: [0, 0, 0], d10: [14, 3, 26], d11: [4, 1, 9], d12: [1, 0, 2],
};

// sample transit minutes to the sample office
const MINUTES: Record<string, number> = { d1: 38, d2: 34, d3: 27, d4: 31, d5: 41, d6: 33, d7: 26, d8: 44, d9: 35, d10: 43, d11: 47, d12: 46 };

let seq = 0;
const C = (owner: string, label: string, kind: Criterion["kind"], field: string, operator: Criterion["operator"],
  value: unknown, weight = 5, margin: number | null = null): Criterion =>
  ({ id: `c${++seq}`, owner_id: owner, label, kind, field, operator, value, weight, near_miss_margin: margin, active: true });

export class DemoApi implements Api {
  readonly demo = true;
  private criteriaRows: Criterion[] = [
    C(YOU, "Availability", "dealbreaker", "available_date", "before", "2027-04-01"),
    C(YOU, "Net effective rent", "dealbreaker", "net_effective_rent", "lte", 3600, 5, 0.05),
    C(YOU, "Neighborhoods", "dealbreaker", "neighborhood", "in",
      ["Crown Heights", "Prospect Heights", "Bedford-Stuyvesant", "Stuyvesant Heights", "Clinton Hill", "Weeksville"]),
    C(YOU, "In-unit laundry", "want", "amenities.laundry_in_unit", "is_true", null, 8),
    C(YOU, "Dishwasher", "want", "amenities.dishwasher", "is_true", null, 5),
    C(YOU, "Outdoor space", "want", "amenities.outdoor_space", "is_true", null, 5),
    C(YOU, "Second bedroom", "want", "beds", "gte", 2, 4),
    C(PARTNER, "Availability", "dealbreaker", "available_date", "before", "2027-04-01"),
    C(PARTNER, "Net effective rent", "dealbreaker", "net_effective_rent", "lte", 3800, 5, 0.05),
    C(PARTNER, "Neighborhoods", "dealbreaker", "neighborhood", "in",
      ["Crown Heights", "Prospect Heights", "Clinton Hill", "Fort Greene"]),
    C(PARTNER, "In-unit laundry", "want", "amenities.laundry_in_unit", "is_true", null, 4),
    C(PARTNER, "Dishwasher", "want", "amenities.dishwasher", "is_true", null, 7),
    C(PARTNER, "Outdoor space", "want", "amenities.outdoor_space", "is_true", null, 9),
    C(PARTNER, "Elevator", "want", "amenities.elevator", "is_true", null, 3),
    C(PARTNER, "Exposed brick", "want", "write_in:exposed-brick", "mentions", ["exposed brick"], 6),
  ];
  private markRows = new Map<string, boolean>(); // "criterion|listing" -> met
  private ratingRows: Rating[] = [
    { listing_id: "d4", user_id: YOU, verdict: "yes", note: null },
    { listing_id: "d4", user_id: PARTNER, verdict: "yes", note: "Great light. Ask about the second bathroom." },
    { listing_id: "d8", user_id: YOU, verdict: "yes", note: "Big kitchen. Bedroom 2 is small but fine for an office." },
    { listing_id: "d8", user_id: PARTNER, verdict: "maybe", note: null },
    { listing_id: "d2", user_id: PARTNER, verdict: "yes", note: null },
    { listing_id: "d9", user_id: PARTNER, verdict: "yes", note: null },   // d9, d7 and the stamp on d6: Your turn
    { listing_id: "d7", user_id: PARTNER, verdict: "no", note: null },
  ];
  private stages = new Map<string, Stage>([["d2", "shortlisted"], ["d3", "tour_requested"], ["d8", "toured"]]);
  private log: CriteriaChange[] = [];
  private names: Record<string, string> = { [YOU]: "You", [PARTNER]: "Partner" };
  private signedIn = true;
  private thresholds: Record<string, number> = {};
  // profile photos: your own is whatever you pick here; the partner's is a sample drawing
  private photos: Record<string, string> = { [PARTNER]: samplePortrait() };
  private stampRows: Stamp[] = [
    { listing_id: "d8", user_id: YOU, stamped_at: new Date(Date.now() - 2 * 864e5).toISOString() },
    { listing_id: "d4", user_id: PARTNER, stamped_at: new Date(Date.now() - 5 * 864e5).toISOString() },
    { listing_id: "d2", user_id: PARTNER, stamped_at: new Date(Date.now() - 864e5).toISOString() },
    { listing_id: "d2", user_id: YOU, stamped_at: new Date(Date.now() - 6 * 36e5).toISOString() },  // both stamped: shortlisted
    { listing_id: "d1", user_id: YOU, stamped_at: new Date(Date.now() - 3 * 36e5).toISOString() },  // waiting for the partner
    { listing_id: "d6", user_id: PARTNER, stamped_at: new Date(Date.now() - 4 * 36e5).toISOString() }, // waiting for you
  ];

  async me(): Promise<Me | null> { return this.signedIn ? { id: YOU, email: "you@example.com" } : null; }
  onAuthChange() {}
  async sendMagicLink() { this.signedIn = true; }
  async signOut() { this.signedIn = false; }

  async profiles(): Promise<Profile[]> {
    return [YOU, PARTNER].map((id) => ({
      id, display_name: this.names[id], notify_threshold: this.thresholds[id] ?? 70, avatar_url: this.photos[id] ?? null,
    }));
  }
  async updateMyName(name: string) { this.names[YOU] = name; }
  async setAvatar(image: Blob) { this.photos[YOU] = URL.createObjectURL(image); }
  async removeAvatar() { delete this.photos[YOU]; }

  async feed(part?: "first" | "rest"): Promise<FeedRow[]> {
    const first = (r: FeedRow) => !!r.passes || !!r.near_miss || r.stage !== "new";
    // a moment's wait, so the loader is seen doing its job in ?demo
    await new Promise((ok) => setTimeout(ok, part === "first" ? 600 : part === "rest" ? 1600 : 0));
    return (await this.everything()).filter((r) => r.status === "active" && (!part || (part === "first") === first(r)));
  }
  async findListings(k: SearchKey) {
    return searchable(k) ? (await this.everything()).filter((r) => r.status === "off_market" && matches(r, k)) : [];
  }
  async offMarket(ids: string[]) { return (await this.everything()).filter((r) => r.status === "off_market" && ids.includes(r.id)); }

  /** Every listing, still for rent or not. One sample listing you both liked has been rented. */
  private async everything(): Promise<FeedRow[]> {
    const byOwner = groupByOwner(this.criteriaRows.filter((c) => c.active));
    return LISTINGS.map((l) => {
      const [v, c, n] = BLDG[l.id] ?? [null, null, null];
      const building = v == null ? null : { hpd_open_violations: v, hpd_class_c_open: c, complaints_311_12mo: n, rent_stabilized: null };
      const commutes = this.placeRows.length && MINUTES[l.id] ? { [this.placeRows[0].id]: MINUTES[l.id] } : {};
      const marks: Record<string, boolean> = {};
      for (const [k, met] of this.markRows) { const [cid, lid] = k.split("|"); if (lid === l.id) marks[cid] = met; }
      const description = DESC[l.id] ?? null;
      const s = scoreListing(byOwner, { ...l, building, commutes, description, marks });
      const verdicts: Record<string, Verdict | null> = {};
      for (const r of this.ratingRows.filter((r) => r.listing_id === l.id)) verdicts[r.user_id] = r.verdict;
      return { ...l, score: s.score, passes: s.passes, near_miss: s.near_miss, failed: s.failed,
        per_person: s.per_person, stage: this.stages.get(l.id) ?? "new", verdicts,
        bbl: v == null ? null : "30000000" + l.id.slice(1).padStart(2, "0"),
        hpd_open_violations: v ?? null, hpd_class_c_open: c ?? null, complaints_311_12mo: n ?? null,
        building_checked_at: v == null ? null : new Date().toISOString(),
        commutes: Object.keys(commutes).length ? commutes : null,
        takeover: TAKEOVERS[l.id] ?? null, description, marks: Object.keys(marks).length ? marks : null,
        status: l.id === GONE ? "off_market" as const : "active" as const };
    });
  }

  async saveListing(l: NewListing, id: string | null) {
    const { text, takeover, ...cols } = l;
    if (!id && l.url && LISTINGS.some((x) => x.source_id === l.url)) throw new Error("That link is already in Stoop.");
    const key = id ?? `add${++seq}`, old = LISTINGS.findIndex((x) => x.id === key), now = new Date().toISOString();
    const row = {
      id: key, source: "manual", source_id: l.url || key, lat: null, lng: null, free_months: null, lease_term_months: null, sqft: null, photos: [],
      listed_at: null, first_seen_at: now, last_seen_at: now, history: [l.price], ...(old >= 0 ? LISTINGS[old] : {}), ...cols, net_effective_rent: l.price,
    };
    if (old >= 0) LISTINGS[old] = row; else LISTINGS.push(row);
    DESC[key] = text; TAKEOVERS[key] = takeover;
    return key;
  }
  async removeListing(id: string) { const i = LISTINGS.findIndex((x) => x.id === id && x.source === "manual"); if (i >= 0) LISTINGS.splice(i, 1); }
  async ratings() { return this.ratingRows.map((r) => ({ ...r })); }
  async setRating(listingId: string, verdict: Verdict | null, note: string | null) {
    const r = this.ratingRows.find((r) => r.listing_id === listingId && r.user_id === YOU);
    if (r) { r.verdict = verdict; r.note = note; }
    else this.ratingRows.push({ listing_id: listingId, user_id: YOU, verdict, note });
  }
  async stamps() { return this.stampRows.map((s) => ({ ...s })); }
  /** Watched buildings: the first sample listing's building, to start with. */
  private watchList: Watch[] | null = null;
  async watches(): Promise<Watch[]> {
    if (!this.watchList) {
      const row = (await this.everything()).find((r) => r.id === "d1");
      const key = row && buildingKey(row.address);
      this.watchList = row && key ? [{ id: "w1", building_key: key, label: buildingLabel(row.address!) }] : [];
    }
    return this.watchList.slice();
  }
  async watchBuilding(address: string): Promise<Watch> {
    const key = buildingKey(address);
    if (!key) throw new Error("Watching a building: that needs a street number, like 566 Sterling Place");
    const list = await this.watches();
    const had = list.find((w) => w.building_key === key);
    if (had) return had;
    const w = { id: `w${Date.now()}`, building_key: key, label: buildingLabel(address) };
    this.watchList = [...list, w];
    return w;
  }
  async unwatchBuilding(id: string) { this.watchList = (await this.watches()).filter((w) => w.id !== id); }

  /** One sample relist, two days ago, a little cheaper than before. */
  async relists(): Promise<Relist[]> {
    const row = (await this.everything()).find((r) => r.id === "d3");
    return row ? [{ listing_id: "d3", relisted_at: new Date(Date.now() - 2 * 864e5).toISOString(), from_price: (row.price ?? 0) + 150 }] : [];
  }
  async setStamp(listingId: string, stamped: boolean) {
    this.stampRows = this.stampRows.filter((s) => !(s.listing_id === listingId && s.user_id === YOU));
    if (stamped) this.stampRows.push({ listing_id: listingId, user_id: YOU, stamped_at: new Date().toISOString() });
  }
  async setStage(listingId: string, stage: Stage) { this.stages.set(listingId, stage); }
  async priceHistory(listingId: string): Promise<PricePoint[]> {
    const l = LISTINGS.find((x) => x.id === listingId);
    return (l?.history ?? []).map((price, i, all) =>
      ({ price, seen_at: new Date(Date.now() - (all.length - i) * 5 * 24 * HOUR).toISOString() }));
  }

  async criteria() { return this.criteriaRows.map((c) => structuredClone(c)); }
  async saveMyCriteria(draft: Criterion[], saved: Criterion[]) {
    const now = new Date().toISOString();
    for (const c of draft) {
      const before = saved.find((s) => s.id === c.id) ?? null;
      if (JSON.stringify(before) !== JSON.stringify(c)) this.log.unshift({ changed_by: YOU, changed_at: now, before, after: c });
    }
    for (const s of saved) if (!draft.some((c) => c.id === s.id)) this.log.unshift({ changed_by: YOU, changed_at: now, before: s, after: null });
    const mine = draft.map((c) => (isNewId(c.id) ? { ...c, id: `c${++seq}` } : c));
    this.criteriaRows = [...this.criteriaRows.filter((c) => c.owner_id !== YOU), ...mine];
  }
  async criteriaLog() { return this.log.slice(0, 40); }
  private placeRows: Place[] = [{ id: "place-office", user_id: YOU, label: "Office", address: "111 8 Avenue, Manhattan, NY, USA", lat: 40.7411, lng: -74.0034 }];
  async places() { return this.placeRows.map((p) => ({ ...p })); }
  async addPlace(label: string, address: string) {
    const p: Place = { id: "place-" + Date.now(), user_id: YOU, label, address, lat: 40.7, lng: -73.99 };
    this.placeRows.push(p);
    return p;
  }
  async removePlace(id: string) { this.placeRows = this.placeRows.filter((p) => p.id !== id); }
  async commute(_redo?: boolean) { return { computed: 0, failed: 0, remaining: 0, errors: [] }; }
  async commuteRoutes(id: string): Promise<Record<string, string>> {
    if (!MINUTES[id]) return {};
    const lines = [["A", "C"], ["2", "3"], ["G", "L"], ["Q"], ["B44", "L"]][Number(id.replace(/\D/g, "")) % 5];
    return Object.fromEntries((await this.places()).map((p) => [p.id, ["Walk 5", ...lines, "Walk 6"].join(" → ")]));
  }
  async enrich(_retry?: boolean) { return { geocoded: 0, unmatched: 0, buildings_checked: 0, remaining: 0, errors: [] }; }
  async rescore() {
    const f = await this.feed();
    return { rescored: f.length, passing: f.filter((r) => r.passes).length };
  }

  async alertsKey(): Promise<string> { throw new Error("Alerts don't work in the demo"); }
  async savePushSubscription() {}
  async removePushSubscription() {}
  async testAlert() { return { phones: 0, sent: 0, failed: 0, removed: 0, errors: [] }; }
  async setMark(criterionId: string, listingId: string, met: boolean | null) {
    const k = `${criterionId}|${listingId}`;
    if (met == null) this.markRows.delete(k); else this.markRows.set(k, met);
  }
  async setAlertThreshold(n: number) {
    this.thresholds[YOU] = n;
  }
}
