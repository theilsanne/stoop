import { icon } from "../icons.ts";
import { ratedIn, ratingRank } from "../stages.ts";
import { cardPhotos } from "./photos.ts";
import { cardStamp, waitingDot } from "./stamps.ts";
import {
  S, isNewSinceVisit, isYourTurn, placeName, myId, partnerId, partnerName, personScore, verdictOf, viewOf,
  type Filter, type Lens, type Sort, type View,
  relistOf, watchOf,
} from "../state.ts";
import type { FeedRow, PersonScore, Verdict } from "../types.ts";
import { ago, beds, esc, fmtDate, money } from "../util.ts";
import { renderMapShell } from "./map.ts";

const ICON = { yes: "thumbs-up", maybe: "question", no: "thumbs-down" } as const;
const LABEL = { yes: "Yes", maybe: "Maybe", no: "No" } as const;

/**
 * Your three rating buttons. With partner, the other person's rating rides on the button they chose as a
 * small badge in its colour with their initial (as on the map's pin card), so a Yes of theirs is visible
 * even when your own rating is No.
 */
export function verdictButtons(id: string, opts: { partner?: boolean } = {}) {
  const mine = verdictOf(id, myId());
  const theirs = opts.partner ? verdictOf(id, partnerId()) : null;
  const who = partnerName();
  return (["yes", "maybe", "no"] as Verdict[]).map((v) => {
    const badge = theirs === v
      ? `<span class="vbtn-them tip tip-slow ${v}" data-tip="${esc(who)}: ${verdictText(v)}" aria-hidden="true">${esc(who.slice(0, 1).toUpperCase())}</span>` : "";
    const label = `${LABEL[v]}${theirs === v ? ` (${who} said ${verdictText(v)})` : ""}`;
    return `<button class="vbtn" data-action="rate" data-id="${id}" data-v="${v}" aria-pressed="${mine === v}" aria-label="${esc(label)}" title="${esc(label)}">${icon(ICON[v], { fill: mine === v, size: 18 })}${badge}</button>`;
  }).join("");
}

export const verdictText = (v: Verdict | null) => (v ? v[0].toUpperCase() + v.slice(1) : "not rated");
const tier = (n: number) => (n >= 70 ? "hi" : n >= 50 ? "mid" : "");

/** The labels on a listing's photo. One badge style; data-tone only changes the color. */
function badges(row: FeedRow) {
  const b: string[] = [];
  if (row.status === "off_market") b.push(`<span class="badge" data-tone="bad" title="StreetEasy says it's rented or no longer available">Off market</span>`);
  if (row.takeover) b.push('<span class="badge">Takeover</span>');
  if (isNewSinceVisit(row)) b.push('<span class="badge" data-tone="accent">New</span>');
  // in a building you're watching
  const watch = watchOf(row.address);
  if (watch) b.push(`<span class="badge tip watched" data-tone="accent" tabindex="0" data-tip="You're watching ${esc(watch.label)}">${icon("eye", { fill: true, size: 12 })}Watched</span>`);

  // relisted in the last week (a new StreetEasy listing of a flat Stoop already had): worth a fresh look
  const relist = relistOf(row.id);
  if (relist) {
    const when = new Date(relist.relisted_at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const now = row.price ?? row.net_effective_rent;
    const rent = relist.from_price && now && relist.from_price !== now ? `&#10;Was ${money(relist.from_price)}, now ${money(now)}` : "";
    b.push(`<span class="badge tip" data-tone="accent" tabindex="0" data-tip="Relisted ${when}${rent}">Relisted</span>`);
  }
  if (row.no_fee) b.push('<span class="badge">No fee</span>');
  if (row.free_months) b.push(`<span class="badge">${row.free_months} mo free</span>`);
  const both = verdictOf(row.id, myId()) === "yes" && verdictOf(row.id, partnerId()) === "yes";
  // in Passing on your ratings alone: say so, and why it wouldn't otherwise be
  const lifted = ratedInOnly(row);
  const why = lifted ? ` tip" tabindex="0" data-tip="In Passing because of your ratings.&#10;It misses: ${esc(viewOf(row).failed.join(", ") || "a criterion")}` : "";
  if (both) b.push(`<span class="badge${why}" data-tone="good">Both yes</span>`);
  else if (lifted) b.push(`<span class="badge${why}" data-tone="good">Yes + Maybe</span>`);
  if ((row.hpd_class_c_open ?? 0) > 0 || (row.hpd_open_violations ?? 0) >= 10 || (row.complaints_311_12mo ?? 0) >= 25)
    b.push('<span class="badge" data-tone="bad" title="See Building on the listing">Building issues</span>');
  const me = personScore(row, "me"), them = personScore(row, "partner");
  if (S.lens === "both" && me?.passes && them?.passes && Math.abs(me.score - them.score) >= 20) b.push('<span class="badge" data-tone="warn">You disagree</span>');
  return b.join("");
}

// ---------- score explanation, shown when the score is tapped ----------
const markOf = (credit: number) => (credit >= 1 ? "✓" : credit > 0 ? "½" : "✗");

function personWhy(name: string, p: PersonScore | undefined) {
  if (!p) return `<div class="why-who"><b>${esc(name)}</b> <span class="small">not scored yet</span></div>`;
  const known = p.breakdown.filter((x) => x.known);
  const dbs = known.filter((x) => x.kind === "dealbreaker");
  const wants = known.filter((x) => x.kind === "want" && x.weight > 0);
  const met = wants.filter((x) => x.credit >= 1).length;
  const dbText = !dbs.length ? "no dealbreakers"
    : p.passes ? `passes all ${dbs.length} dealbreaker${dbs.length > 1 ? "s" : ""}`
    : `fails ${p.failed.map(esc).join(", ")}`;
  // wants, biggest weight first: what earned the score and what cost it
  const chips = wants.sort((a, b) => b.weight - a.weight).map((x) =>
    `<span class="wchip ${x.credit >= 1 ? "ok" : x.credit > 0 ? "part" : "no"}">${markOf(x.credit)} ${esc(x.label)}</span>`).join("");
  return `<div class="why-who"><b>${esc(name)} · ${p.passes ? p.score : "out"}</b>
      <span class="small">${dbText}${wants.length ? ` · ${met} of ${wants.length} wants` : ""}</span></div>
    ${chips ? `<div class="wchips">${chips}</div>` : ""}`;
}

function whyPanel(row: FeedRow) {
  const people = S.lens === "both"
    ? [["You", personScore(row, "me")], [partnerName(), personScore(row, "partner")]] as const
    : S.lens === "me" ? [["You", personScore(row, "me")]] as const : [[partnerName(), personScore(row, "partner")]] as const;
  return `<div class="why-panel">
    ${S.lens === "both" ? '<p class="small">The score is the average of your two scores. It only counts if the listing passes both of your dealbreakers.</p>' : ""}
    ${people.map(([n, p]) => personWhy(n, p)).join("")}
    <button class="linkish small" data-open="${row.id}">Full breakdown</button></div>`;
}

/** "34 min to Office · 41 min to Noah's studio" for places with a known time. */
export function commuteLine(row: FeedRow) {
  const parts = S.places.flatMap((p) => {
    const m = row.commutes?.[p.id];
    return m == null ? [] : [`<b>${m} min</b> to ${esc(placeName(p))}`];
  });
  return parts.length ? `<div class="comm">${parts.join(" · ")}</div>` : "";
}

export function parseSort(value: string): { sort: Sort; lens: Lens } {
  const [sort, lens] = value.split(":") as [Sort, Lens];
  return { sort, lens };
}

export function card(row: FeedRow, v: View) {
  const open = S.whyOpen.has(row.id);
  const fails = v.passes || !v.failed.length ? "" :
    `<div class="fails">${v.failed.map((f) => `<span class="chip ${v.near ? "near" : ""}">${v.near ? "Near miss: " : "✗ "}${esc(f)}</span>`).join("")}</div>`;
  return `<article class="card" data-open="${row.id}" data-stamp-id="${row.id}" tabindex="0" aria-label="${esc(row.address)}">
    <div class="ph">${cardPhotos(row.id, row.photos)}
      <div class="badges">${badges(row)}</div>
      ${v.scored ? `<button class="score ${tier(v.score)}" data-action="why" data-id="${row.id}" aria-expanded="${open}" aria-label="Score ${v.score}. Show why">${v.score}</button>` : ""}
      ${cardStamp(row.id)}
    </div>
    <div class="cb">
      <div class="rent"><b>${money(row.price ?? row.net_effective_rent)}</b>${
        row.net_effective_rent && row.price && row.net_effective_rent < row.price ? `<span>${money(row.net_effective_rent)} net effective</span>` : ""}</div>
      <div class="addr">${esc(row.address)}${row.unit ? ` <span class="unit">${esc(row.unit)}</span>` : ""}</div>
      <div class="hood">${esc(row.neighborhood)}</div>
      <div class="specs">${beds(row.beds)} · ${row.baths ?? "–"} ba${row.sqft ? ` · ${row.sqft} ft²` : ""} · Avail ${fmtDate(row.available_date)} · ${ago(row.listed_at ?? row.first_seen_at)}</div>
      ${commuteLine(row)}
      ${fails}
      ${v.scored ? `<button class="whybtn" data-action="why" data-id="${row.id}" aria-expanded="${open}">${open ? "Hide why" : `Why ${v.passes ? v.score : "it's out"}?`}</button>` : ""}
      ${open ? whyPanel(row) : ""}
      <div class="vote">${verdictButtons(row.id, { partner: true })}</div>
    </div></article>`;
}

// The "By rating" order is worked out once and then held, so a card you rate stays where it is
// instead of jumping away under your finger. It re-sorts when you change the sort, filter or tab,
// or when the feed itself changes (a refresh brings new listings).
let heldFor = "";
const held = new Map<string, number>();
const rank = (id: string): number => {
  let r = held.get(id);
  if (r == null) held.set(id, (r = ratingRank(verdictOf(id, myId()), verdictOf(id, partnerId()))));
  return r;
};

/** A copy of the rows in the order picked in the sort dropdown. */
export function sortRows<T extends { row: FeedRow; v: View }>(rows: T[]): T[] {
  const key = `${S.sort}|${S.lens}|${S.filter}|${S.tab}|${S.feed.length}|${S.feedView}`;
  if (key !== heldFor) { held.clear(); heldFor = key; }
  const by = {
    score: (a: T, b: T) => b.v.score - a.v.score,
    newest: (a: T, b: T) => Date.parse(b.row.first_seen_at) - Date.parse(a.row.first_seen_at),
    rent: (a: T, b: T) => (a.row.price ?? a.row.net_effective_rent ?? 1e9) - (b.row.price ?? b.row.net_effective_rent ?? 1e9),
    // Yes first, then Maybe, then not rated, then No; best score first within each
    rated: (a: T, b: T) => rank(a.row.id) - rank(b.row.id) || b.v.score - a.v.score,
  } as const;
  return rows.slice().sort(by[S.sort]);
}

/** Misses your criteria, but your ratings put it in Passing (stages.ts ratedIn). */
export const ratedInOnly = (row: FeedRow, v = viewOf(row)) =>
  !v.passes && ratedIn(verdictOf(row.id, myId()), verdictOf(row.id, partnerId()));

export function groups() {
  const all = S.feed.map((row) => ({ row, v: viewOf(row) }));
  const up = (x: { row: FeedRow; v: View }) => ratedInOnly(x.row, x.v);
  return {
    // passes your criteria, or your ratings lifted it in; a lifted one leaves Near misses / Filtered out
    passing: all.filter((x) => x.v.passes || up(x)),
    near: all.filter((x) => !x.v.passes && x.v.near && !up(x)),
    other: all.filter((x) => !x.v.passes && !x.v.near && !up(x)),
    // either of you stamped it; a stamp never changes which group a listing is in
    stamped: all.filter((x) => S.stamps.some((s) => s.listing_id === x.row.id)),
    // your partner has rated or stamped it and you haven't
    turn: all.filter((x) => isYourTurn(x.row)),
    // ones you liked that have been rented since: kept here so they don't just disappear
    gone: S.gone.map((row) => ({ row, v: viewOf(row) })),
  };
}

// In Your turn, a card you've just rated or stamped stays put until you leave the tab, so it doesn't
// vanish under your finger. The tab's count drops straight away.
const turnShown = new Set<string>();
/** Start Your turn afresh: called whenever you pick a tab. */
export const resetTurn = () => turnShown.clear();

/** The listings the current tab shows, in the list and on the map. */
export function inTab(g = groups()) {
  if (S.filter !== "turn") return g[S.filter];
  for (const x of g.turn) turnShown.add(x.row.id);
  return S.feed.filter((row) => turnShown.has(row.id)).map((row) => ({ row, v: viewOf(row) }));
}

/** Rating from a pin leaves the map as it is, so the Your turn count is updated on its own. */
export function refreshTurnCount() {
  const n = groups().turn.length;
  const tab = document.querySelector('.stage-tabs [data-v="turn"] .n'), option = document.querySelector('.stage-pick option[value="turn"]');
  if (tab) tab.textContent = String(n);
  if (option) option.textContent = `Your turn · ${n}`;
}

export function renderFeed() {
  const g = groups();
  const list = sortRows(inTab(g));

  const newCount = S.feed.filter(isNewSinceVisit).length;
  // flats relisted since your last visit (they keep their first-seen date, so they aren't "new")
  const relistedCount = S.relists.filter((x) => S.lastVisit > 0 && Date.parse(x.relisted_at) > S.lastVisit && S.feed.some((r) => r.id === x.listing_id)).length;
  // where the new ones went, for the tooltip on "N new since your last visit"
  const newWhere = ([["passing", "Passing"], ["near", "Near misses"], ["other", "Filtered out"]] as const)
    .map(([k, t]) => [t, g[k].filter((x) => isNewSinceVisit(x.row)).length] as const)
    .filter(([, n]) => n > 0).map(([t, n]) => `${t}: ${n}`)
    .concat(relistedCount ? [`Relisted: ${relistedCount}`] : [])
    .join("&#10;");
  const newSays = newCount ? `${newCount} new since your last visit` : `${relistedCount} relisted since your last visit`;
  const newSaysHtml = newCount ? `<b>${newCount}</b> new since your last visit` : `<b>${relistedCount}</b> relisted since your last visit`;
  const lastPull = S.feed.reduce((m, r) => (r.source !== "manual" && r.last_seen_at > m ? r.last_seen_at : m), "");
  // one dropdown for order and whose scores: "score:me" = sorted by score, scored for you only
  const sortOptions: [string, string][] = [
    ["score:both", "Best for both of us"], ["rated:both", "By rating: Yes first"], ["score:me", "Best for you"],
    ["score:partner", `Best for ${partnerName()}`], ["newest:both", "Newest"], ["rent:both", "Lowest rent"],
  ];
  const current = `${S.sort}:${S.lens}`;
  const empties: Record<Filter, string> = {
    passing: "Nothing passes every dealbreaker right now. Check Near misses, or loosen a dealbreaker in My criteria.",
    near: "No near misses. Give a number dealbreaker a near-miss margin to see listings that miss it by a little.",
    other: "Nothing is filtered out.",
    stamped: "Nothing stamped yet. Drag your stamp, bottom right, onto a listing you really like.",
    turn: `You're all caught up. Anything ${esc(partnerName())} rates or stamps shows up here until you've rated or stamped it too.`,
    gone: "None of the listings you stamped or said Yes to have gone off the market.",
  };

  if (!S.feed.length) {
    return `<div class="empty"><b>No listings yet.</b><br>Start your Apify task. When the run finishes, listings appear here.<br><br><button class="btn" data-action="add">Add one yourself</button></div>`;
  }

  const stages = ([["stamped", "Stamped"], ["turn", "Your turn"], ["passing", "Passing"], ["near", "Near misses"], ["other", "Filtered out"],
    ...(g.gone.length || S.filter === "gone" ? [["gone", "Off market"]] as const : [])] as const);
  // On a phone the tabs become a dropdown and the sort menu a round icon, so they share one line with List/Map.
  return `<div class="toolbar">
      <div class="seg stage-tabs" role="group" aria-label="Filter">${stages.map(([k, t]) =>
        `<button data-action="filter" data-v="${k}" aria-pressed="${S.filter === k}">${t}<span class="n">${g[k].length}</span>${k === "stamped" ? waitingDot() : ""}</button>`).join("")}</div>
      <span class="stage-pick"><select class="sm" data-change="filter" aria-label="Filter">${stages.map(([k, t]) =>
        `<option value="${k}" ${S.filter === k ? "selected" : ""}>${t} · ${g[k].length}</option>`).join("")}</select>${S.filter !== "stamped" ? waitingDot() : ""}</span>
      <div class="toolbar-r">
        <label class="sort-pick" title="${S.feedView === "map" ? "Show" : "Sort"}">${icon("arrows-down-up", { size: 18 })}<select class="sm" id="sort" data-change="sort" aria-label="${S.feedView === "map" ? "Show" : "Sort"}">${sortOptions.map(([k, t]) =>
          `<option value="${k}" ${current === k ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
        <div class="seg" role="group" aria-label="View">${(["list", "map"] as const).map((k) =>
          `<button data-action="feedview" data-v="${k}" aria-pressed="${S.feedView === k}">${k === "list" ? "List" : "Map"}</button>`).join("")}</div>
      </div>
    </div>
    ${S.feedView === "map" ? renderMapShell() : `<p class="summary"><b>${S.feed.length}</b> listings${newCount || relistedCount ? ` · <span class="tip tip-text" tabindex="0" data-tip="${newWhere}" aria-label="${newSays}. ${newWhere.replaceAll("&#10;", ", ")}">${newSaysHtml}</span>` : ""}${lastPull ? ` · last pulled ${ago(lastPull)}` : ""}</p>
    ${list.length ? `<div class="grid">${list.slice(0, S.shown).map((x) => card(x.row, x.v)).join("")}</div>
      ${list.length > S.shown ? `<div class="more"><button class="btn" data-action="more">Show ${Math.min(40, list.length - S.shown)} more of ${list.length - S.shown}</button></div>` : ""}`
      : `<div class="empty">${empties[S.filter]}</div>`}`}`;
}
