// ingest: Apify calls this when a scraper run succeeds.
//
// 1. Check the shared secret header (Apify can't send a Supabase login).
// 2. Download the run's dataset from Apify.
// 3. Normalize each item and upsert it into rentals.listings.
// 4. Mark listings not seen for OFF_MARKET_DAYS (default 30) as off-market.
// 5. Look up building records (HPD, 311) for them, then score and save.
// 6. Work out which ones deserve an alert (sending comes with web push).
// 7. Once a week, start the re-check of stamped and Yes listings (_shared/recheck.ts).
//    A listing StreetEasy says is rented or gone is saved as off-market in step 3.
//
// Deploy with:  supabase functions deploy ingest --no-verify-jwt
// Secrets:      APIFY_TOKEN, WEBHOOK_SECRET, optional RECHECK_TASK

import { sendAlerts } from "../_shared/push.ts";
import { chunk, computeCommutes, enrichBuildings, scoreAndStore, serviceClient } from "../_shared/pipeline.ts";
import { marketStatus, normalize, type ListingRow } from "../_shared/normalize.ts";
import { maybeRecheck } from "../_shared/recheck.ts";
import { findDupes } from "../_shared/dedupe.ts";

// Capped runs (Apify's free plan returns 50 per run) only fetch the newest listings,
// so not appearing in one doesn't mean a listing is gone. Default to a long window;
// once full pulls run weekly, set the OFF_MARKET_DAYS secret to 8.
const OFF_MARKET_DAYS = Number(Deno.env.get("OFF_MARKET_DAYS")) || 30;
const OFF_MARKET_AFTER_HOURS = OFF_MARKET_DAYS * 24;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function fetchDataset(datasetId: string, token: string) {
  const items: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += 1000) {
    const url = `https://api.apify.com/v2/datasets/${encodeURIComponent(datasetId)}/items` +
      `?clean=true&format=json&limit=1000&offset=${offset}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Apify dataset ${datasetId}: HTTP ${res.status}`);
    const page = await res.json();
    items.push(...page);
    if (page.length < 1000) break;
  }
  return items;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const secret = Deno.env.get("WEBHOOK_SECRET") ?? "";
  if (!secret || !safeEqual(req.headers.get("x-webhook-secret") ?? "", secret)) {
    return json({ error: "Wrong or missing x-webhook-secret header" }, 401);
  }

  // Apify's default webhook payload carries the run as `resource`.
  // For manual testing you can also POST {"datasetId": "..."} or {"items": [...]}.
  const body = await req.json().catch(() => ({}));
  const datasetId = body?.resource?.defaultDatasetId ?? body?.datasetId ?? null;
  let items: Record<string, unknown>[] = Array.isArray(body?.items) ? body.items : [];
  if (!items.length) {
    if (!datasetId) return json({ error: "No resource.defaultDatasetId, datasetId or items in the body" }, 400);
    const token = Deno.env.get("APIFY_TOKEN");
    if (!token) return json({ error: "APIFY_TOKEN secret is not set" }, 500);
    items = await fetchDataset(datasetId, token);
  }

  const db = serviceClient();

  // normalize, and keep one row per listing (the same listing can show up in two searches)
  const byKey = new Map<string, ListingRow & { status: "active" | "off_market" }>();
  let skipped = 0;
  for (const item of items) {
    const row = normalize(item);
    if (!row) { skipped++; continue; }
    byKey.set(`${row.source}|${row.source_id}`, { ...row, status: marketStatus(item) });
  }
  const rows = [...byKey.values()];

  // what we already had, to spot new listings and price drops
  const before = new Map<string, { id: string; price: number | null }>();
  for (const part of chunk(rows.map((r) => r.source_id))) {
    const { data, error } = await db.from("listings")
      .select("id, source_id, price").eq("source", "streeteasy").in("source_id", part);
    if (error) return json({ error: `load existing: ${error.message}` }, 500);
    for (const l of data) before.set(l.source_id, { id: l.id, price: l.price });
  }

  // upsert; first_seen_at is left out so it keeps its original value
  const now = new Date().toISOString();
  const touched: { id: string; source_id: string; price: number; status: string }[] = [];
  // a batch is saved in one go; if one listing in it is refused, save that batch one by one so the
  // rest still get in, and report the ones that didn't (instead of failing, which Apify retries forever)
  const save = (part: typeof rows) => db.from("listings")
    .upsert(part.map((r) => ({ ...r, last_seen_at: now })), { onConflict: "source,source_id" })
    .select("id, source_id, price, status");
  const refused: { source_id: string; error: string }[] = [];
  for (const part of chunk(rows, 200)) {
    const { data, error } = await save(part);
    if (!error) { touched.push(...data); continue; }
    for (const one of part) {
      const res = await save([one]);
      if (res.error) refused.push({ source_id: one.source_id, error: res.error.message });
      else touched.push(...res.data);
    }
  }
  if (refused.length && !touched.length) return json({ error: `save listings: ${refused[0].error}`, refused }, 500);

  // a listing you added by hand that a scrape has now found: what you attached moves onto the scraped
  // copy and yours goes (fails soft: worst case the two sit side by side until the next run)
  const merged = await mergeAddedDupes(db).catch((e) => ({ merged: 0, keep: [] as string[], error: String(e) }));
  const alreadyKnown = new Set(merged.keep);

  // anything not seen recently has probably been rented
  const cutoff = new Date(Date.now() - OFF_MARKET_AFTER_HOURS * 3600e3).toISOString();
  const { count: wentOff, error: sweepErr } = await db.from("listings")
    .update({ status: "off_market" }, { count: "exact" })
    .eq("status", "active").lt("last_seen_at", cutoff);
  if (sweepErr) return json({ error: `off-market sweep: ${sweepErr.message}` }, 500);

  // building records for this run's listings (fails soft: scoring just skips what's missing)
  const buildings = await enrichBuildings(db, touched.map((t) => t.id)).catch((e) => ({ error: String(e) }));
  // commute times for new listings only (existing ones already have them)
  const newIdsForCommute = touched.filter((t) => !before.has(t.source_id)).map((t) => t.id);
  const commutes = newIdsForCommute.length
    ? await computeCommutes(db, newIdsForCommute).catch((e) => ({ error: String(e) }))
    : null;

  // score this run's listings
  const scores = await scoreAndStore(db, touched.map((t) => t.id));

  // alerts to your phones (fails soft: listings are saved either way). Only for listings still for rent.
  const live = touched.filter((t) => t.status === "active" && !alreadyKnown.has(t.id)); // no "new" alert for one you added yourselves
  const newIds = live.filter((t) => !before.has(t.source_id)).map((t) => t.id);
  const drops = live.flatMap((t) => {
    const old = before.get(t.source_id)?.price;
    return old != null && t.price < old ? [{ id: t.id, from: old, to: t.price }] : [];
  });
  const alerts = await sendAlerts(db, newIds, drops, scores).catch((e) => ({ error: String(e) }));

  // the weekly re-check of the listings you care about (fails soft)
  const recheckTask = Deno.env.get("RECHECK_TASK");
  const recheck = recheckTask
    ? await maybeRecheck(db, {
      token: Deno.env.get("APIFY_TOKEN") ?? "", secret, task: recheckTask,
      ingestUrl: `${Deno.env.get("SUPABASE_URL")}/functions/v1/ingest`,
    }).catch((e) => ({ error: String(e) }))
    : null;

  const summary = {
    items: items.length, skipped_unusable: skipped, saved: touched.length,
    ...(refused.length ? { refused } : {}),
    gone: touched.length - live.length,
    new: newIds.length, price_drops: drops.length, went_off_market: wentOff ?? 0,
    alerts,
    buildings,
    commutes,
    recheck,
    ...(merged.merged || "error" in merged ? { merged_added: merged } : {}),
  };
  console.log("ingest", JSON.stringify(summary));
  return json(summary);
});

/**
 * Hand-added listings (source "manual") that match a scraped one (_shared/dedupe.ts) are merged into
 * it by rentals.merge_listing. A takeover you added is left alone: it's a different deal from the
 * landlord's own listing of the same flat.
 */
async function mergeAddedDupes(db: ReturnType<typeof serviceClient>) {
  const { data: added, error } = await db.from("listings")
    .select("id, source_id, url, address, unit, takeover:raw->takeover").eq("source", "manual");
  if (error) throw new Error(`hand-added listings: ${error.message}`);
  const candidates = (added ?? []).filter((a) => a.takeover !== true);
  if (!candidates.length) return { merged: 0, keep: [] as string[] };
  const scraped: { id: string; source_id: string; url: string | null; address: string | null; unit: string | null }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error: e } = await db.from("listings").select("id, source_id, url, address, unit")
      .neq("source", "manual").eq("status", "active").range(from, from + 999);
    if (e) throw new Error(`scraped listings: ${e.message}`);
    scraped.push(...data);
    if (data.length < 1000) break;
  }
  const pairs = findDupes(candidates, scraped);
  for (const [dupe, keep] of pairs) {
    const { error: e } = await db.rpc("merge_listing", { dupe, keep });
    if (e) throw new Error(`merge ${dupe}: ${e.message}`);
  }
  return { merged: pairs.length, keep: pairs.map(([, keep]) => keep) };
}
