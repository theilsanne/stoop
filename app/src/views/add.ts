// The Add sheet: paste a post from Facebook, Craigslist or anywhere else, check what Stoop read out of
// it, and save it as a listing. Also edits one you added. What's typed lives in S.add, so closing the
// sheet by accident, or a refresh in the background, doesn't lose it.

import { PARENT_HOOD } from "../catalog.ts";
import { S, neighborhoods } from "../state.ts";
import { KIND_LABEL, LANDLORD_LABEL, cleanUrl, readPost, warningSigns, type LandlordOk, type TakeoverKind } from "../takeover.ts";
import type { FeedRow, NewListing } from "../types.ts";
import { esc } from "../util.ts";

/** The form as typed: everything is a string or a tick until it's saved. */
export interface AddFields {
  price: string; address: string; unit: string; neighborhood: string; beds: string; baths: string;
  available_date: string; fee: "" | "none" | "yes";
  kind: "lease" | TakeoverKind; lease_end: string; landlord: LandlordOk;
  amenities: Record<string, boolean>;
}
export interface AddState {
  step: "paste" | "check";
  text: string;
  url: string;
  fields: AddFields;
  /** the listing being edited, or null for a new one */
  id: string | null;
  saving: boolean;
  error: string | null;
}

const blank = (): AddFields => ({
  price: "", address: "", unit: "", neighborhood: "", beds: "", baths: "", available_date: "", fee: "",
  kind: "unsure", lease_end: "", landlord: "unknown", amenities: {},
});
export const emptyAdd = (text = "", url = ""): AddState =>
  ({ step: "paste", text, url, fields: blank(), id: null, saving: false, error: null });

const str = (n: number | null) => (n == null ? "" : String(n));
const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, by this phone's clock

/** Fill the form in from the pasted text. */
export function readIntoForm(a: AddState) {
  const p = readPost(a.text, [...new Set([...neighborhoods().keys(), ...Object.values(PARENT_HOOD)])], today());
  if (!a.url.trim() && p.url) a.url = p.url;
  a.fields = {
    price: str(p.price), address: p.address ?? "", unit: p.unit ?? "", neighborhood: p.neighborhood ?? "",
    beds: str(p.beds), baths: str(p.baths), available_date: p.available_date ?? "", fee: p.no_fee ? "none" : "",
    // nothing pasted, or only a link: most likely a takeover, so ask about the lease
    kind: p.takeover?.kind ?? (a.text.replace(/https?:\/\/\S+/g, "").trim() ? "lease" : "unsure"),
    lease_end: p.takeover?.lease_end ?? "", landlord: p.takeover?.landlord ?? "unknown", amenities: p.amenities,
  };
  a.step = "check";
  a.error = null;
}

/** The form, filled in from a listing you added before. */
export function editOf(row: FeedRow): AddState {
  return {
    step: "check", text: row.description ?? "", url: row.url, id: row.id, saving: false, error: null,
    fields: {
      price: str(row.price), address: row.address ?? "", unit: row.unit ?? "", neighborhood: row.neighborhood ?? "",
      beds: str(row.beds), baths: str(row.baths), available_date: row.available_date ?? "",
      fee: row.no_fee == null ? "" : row.no_fee ? "none" : "yes",
      kind: row.takeover?.kind ?? "lease", lease_end: row.takeover?.lease_end ?? "", landlord: row.takeover?.landlord ?? "unknown",
      amenities: { ...row.amenities },
    },
  };
}

const num = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) ? null : Number(s));

/** What to save, or what's missing (and which box to go to). */
export function toListing(a: AddState): { listing: NewListing } | { error: string; focus: string } {
  const f = a.fields, price = num(f.price), url = a.url.trim();
  if (price == null || price <= 0) return { error: "Add the monthly rent.", focus: "add-price" };
  if (!f.address.trim()) return { error: "Add the address. Cross streets are fine if that's all they gave.", focus: "add-address" };
  if (url && !cleanUrl(url)) return { error: "That link doesn't look right. It should start with https://", focus: "add-url" };
  return { listing: {
    url: cleanUrl(url) ?? "", text: a.text.trim(), price: Math.round(price), address: f.address.trim(), unit: f.unit.trim() || null,
    neighborhood: f.neighborhood || null, beds: num(f.beds), baths: num(f.baths), available_date: f.available_date || null,
    no_fee: f.fee === "" ? null : f.fee === "none", amenities: f.amenities,
    takeover: f.kind === "lease" ? null : { kind: f.kind, lease_end: f.lease_end || null, landlord: f.landlord },
  } };
}

/** Listings to compare rents with: the scraped ones, which are checked by StreetEasy. */
export const scraped = () => S.feed.filter((r) => r.source !== "manual");

/** The warning signs as a box, or a plain note when nothing stood out. */
export function signsBox(signs: string[], text: string) {
  if (!signs.length) return text.trim() ? '<p class="small">No warning signs in the post. That doesn\'t prove it\'s real.</p>' : "";
  return `<div class="health">${signs.map((s) => `<span class="hpill b">${esc(s)}</span>`).join("")}</div>`;
}
export const formSigns = (a: AddState) => signsBox(warningSigns(a.text, {
  price: num(a.fields.price), beds: num(a.fields.beds), neighborhood: a.fields.neighborhood || null, address: a.fields.address, unit: a.fields.unit,
}, scraped()), a.text);

const input = (id: string, label: string, value: string, attrs = "", wide = false) =>
  `<div class="fld${wide ? " wide" : ""}"><label for="add-${id}">${label}</label><input class="text" id="add-${id}" data-add="${id}" value="${esc(value)}" ${attrs}></div>`;
const select = (id: string, label: string, value: string, options: [string, string][], wide = false) =>
  `<div class="fld${wide ? " wide" : ""}"><label for="add-${id}">${label}</label><select class="sm" id="add-${id}" data-add="${id}">${options.map(([k, t]) =>
    `<option value="${esc(k)}" ${k === value ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`;

// what a tick means; an unticked one stays "unknown", so it's never counted against the listing
const TICKS: [string, string, boolean][] = [
  ["pets_allowed", "Pets allowed", true], ["laundry_in_unit", "In-unit laundry", true], ["laundry_in_building", "Laundry in building", true],
  ["dishwasher", "Dishwasher", true], ["outdoor_space", "Private outdoor space", true], ["elevator", "Elevator", true],
  ["not_garden_level", "Garden level", false],
];
export function toggleTick(a: AddState, key: string) {
  const on = TICKS.find(([k]) => k === key)?.[2] ?? true;
  if (a.fields.amenities[key] === on) delete a.fields.amenities[key]; else a.fields.amenities[key] = on;
}

function pasteStep(a: AddState) {
  return `<div class="box">
      <div class="fld wide"><label for="add-text">Paste the post</label>
        <textarea id="add-text" data-add="text" rows="9" placeholder="The whole description from Facebook, Craigslist or a message">${esc(a.text)}</textarea></div>
      ${input("url", "Link", a.url, 'inputmode="url" autocomplete="off" placeholder="https://"', true)}
      <div class="btnrow"><button class="btn primary" data-action="addread">Continue</button></div></div>`;
}

function checkStep(a: AddState) {
  const f = a.fields, hoods = [...new Set([...neighborhoods().keys(), ...Object.values(PARENT_HOOD), ...(f.neighborhood ? [f.neighborhood] : [])])].sort();
  const beds: [string, string][] = [["", "Not sure"], ["0", "Studio"], ["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"]];
  if (!beds.some(([k]) => k === f.beds)) beds.push([f.beds, f.beds]);
  return `<div class="box"><h3>Warning signs</h3><div id="add-signs">${formSigns(a)}</div></div>
    <div class="box"><div class="flds">
      ${input("price", "Rent per month", f.price, 'type="number" inputmode="numeric" min="1"')}
      ${input("available_date", "Available", f.available_date, 'type="date"')}
      ${input("address", "Address or cross streets", f.address, 'autocomplete="off"', true)}
      ${input("unit", "Apartment", f.unit, 'autocomplete="off"')}
      ${select("neighborhood", "Neighborhood", f.neighborhood, [["", "Not sure"], ...hoods.map((h): [string, string] => [h, h])])}
      ${select("beds", "Bedrooms", f.beds, beds)}
      ${input("baths", "Bathrooms", f.baths, 'type="number" inputmode="decimal" min="0" step="0.5"')}
      ${select("fee", "Broker fee", f.fee, [["", "Not sure"], ["none", "None"], ["yes", "Yes"]])}
    </div>
    <div class="hchips" role="group" aria-label="Features">${TICKS.map(([k, t, on]) =>
      `<button class="hchip" data-action="addtick" data-v="${k}" aria-pressed="${f.amenities[k] === on}">${t}</button>`).join("")}</div></div>
    <div class="box"><h3>Lease</h3><div class="flds">
      ${select("kind", "Type", f.kind, [["assignment", KIND_LABEL.assignment], ["sublet", KIND_LABEL.sublet], ["unsure", "Takeover, not sure which"], ["lease", "New lease"]], f.kind === "lease")}
      ${f.kind === "lease" ? "" : `${input("lease_end", "Lease ends", f.lease_end, 'type="date"')}
      ${select("landlord", "Landlord agreed", f.landlord, Object.entries(LANDLORD_LABEL), true)}`}
    </div></div>
    ${a.id ? `<div class="box">${input("url", "Link", a.url, 'inputmode="url" autocomplete="off" placeholder="https://"', true)}
      <div class="fld wide"><label for="add-text">The post</label><textarea id="add-text" data-add="text" rows="5">${esc(a.text)}</textarea></div></div>` : ""}
    ${a.error ? `<p class="err" role="alert">${esc(a.error)}</p>` : ""}
    <div class="btnrow"><button class="btn primary" data-action="addsave" ${a.saving ? "disabled" : ""}>${a.saving ? "Saving…" : "Save"}</button>
      ${a.id ? "" : `<button class="btn" data-action="addback" ${a.saving ? "disabled" : ""}>Back</button>`}</div>`;
}

export function renderAdd(a: AddState) {
  const title = a.id ? "Edit listing" : a.step === "paste" ? "Add a listing" : "Check the details";
  return `<div class="overlay" data-action="closesheet"><div class="sheet" role="dialog" aria-modal="true" aria-label="${title}">
    <div class="sheet-head">
      <div class="grabber" aria-hidden="true"><span></span></div>
      <div class="sheet-top"><h2>${title}</h2><button class="close" data-action="closesheet" id="close-sheet">Close</button></div>
    </div>
    ${a.step === "paste" ? pasteStep(a) : checkStep(a)}
  </div></div>`;
}
