// The search sheet: is a listing you found somewhere already in Stoop? Type part of an address or
// paste a StreetEasy link; every listing still for rent is checked on the phone, and off-market ones
// in the database (S.search.found). Tapping a result opens it. Nothing found: offer to add it.

import { matches, searchKey, searchable } from "../search.ts";
import { S, viewOf, verdictOf, myId, partnerId, partnerName } from "../state.ts";
import type { FeedRow } from "../types.ts";
import { esc, money } from "../util.ts";
import { ratedInOnly } from "./feed.ts";

/** What it is in Stoop: where you'd find it. */
function whereItIs(row: FeedRow) {
  if (row.status === "off_market") return `<span class="badge" data-tone="bad">Off market</span>`;
  const v = viewOf(row);
  return v.passes || ratedInOnly(row, v) ? `<span class="badge" data-tone="good">Passing</span>`
    : v.near ? `<span class="badge" data-tone="warn">Near miss</span>`
    : `<span class="badge">Filtered out</span>`;
}

const said = (row: FeedRow) => {
  const mine = verdictOf(row.id, myId()), theirs = verdictOf(row.id, partnerId());
  const word = (v: string | null) => (v === "yes" ? "Yes" : v === "maybe" ? "Maybe" : v === "no" ? "No" : null);
  return [word(mine) && `You: ${word(mine)}`, word(theirs) && `${esc(partnerName())}: ${word(theirs)}`].filter(Boolean).join(" · ");
};

function result(row: FeedRow) {
  const photo = row.photos?.[0];
  return `<li><button class="hit" data-action="searchopen" data-id="${row.id}">
    <span class="hit-ph">${photo ? `<img src="${esc(photo)}" alt="" loading="lazy">` : ""}</span>
    <span class="hit-txt">
      <b>${esc(row.address ?? "No address")}${row.unit ? ` <span class="unit">${esc(row.unit)}</span>` : ""}</b>
      <span class="small">${money(row.price ?? row.net_effective_rent)} · ${esc(row.neighborhood ?? "")}</span>
      <span class="hit-tags">${whereItIs(row)}${said(row) ? `<span class="small">${said(row)}</span>` : ""}</span>
    </span></button></li>`;
}

/** The matches: listings for rent (on the phone) first, then off-market ones from the database. */
export function searchHits() {
  const q = S.search?.q ?? "";
  const k = searchKey(q);
  if (!searchable(k)) return { k, hits: [] as FeedRow[], asking: false };
  const seen = new Set<string>();
  const hits = [...S.feed, ...S.gone, ...(S.search?.found ?? [])]
    .filter((r) => matches(r, k) && !seen.has(r.id) && !!seen.add(r.id));
  return { k, hits, asking: S.search?.found == null };
}

export function searchResults() {
  const q = S.search?.q ?? "";
  const { k, hits, asking } = searchHits();
  if (!searchable(k)) {
    return `<p class="small hint">Type part of an address (<i>1060 pacific 305</i>) or paste a StreetEasy link.</p>`;
  }
  const list = hits.length ? `<ul class="hits">${hits.slice(0, 30).map(result).join("")}</ul>` : "";
  const more = hits.length > 30 ? `<p class="small hint">${hits.length - 30} more. Add a unit or street number to narrow it down.</p>` : "";
  const status = asking ? `<p class="small hint">Checking off-market listings too…</p>`
    : hits.length ? "" : `<div class="none"><p><b>Not in Stoop.</b> ${k.path ? "No listing with that link." : `Nothing matches “${esc(q)}”.`}</p>
        <button class="btn primary" data-action="searchadd">Add it</button></div>`;
  return `${list}${more}${status}`;
}

export function renderSearch() {
  return `<div class="overlay" data-action="closesheet"><div class="sheet search-sheet" role="dialog" aria-modal="true" aria-label="Search listings">
    <div class="sheet-head">
      <div class="grabber" aria-hidden="true"><span></span></div>
      <div class="sheet-top"><h2>Is it in Stoop?</h2><button class="close" data-action="closesheet" id="close-sheet">Close</button></div>
      <input id="search-q" class="search-q" data-search type="search" inputmode="search" autocomplete="off" enterkeyhint="search"
        placeholder="Address or StreetEasy link" aria-label="Address or StreetEasy link" value="${esc(S.search?.q ?? "")}">
    </div>
    <div id="search-results" aria-live="polite">${searchResults()}</div>
  </div></div>`;
}
