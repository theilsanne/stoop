-- Merging a listing you added by hand into the scraped copy of the same flat, once a scrape finds it
-- (ingest calls this; the matching is in functions/_shared/dedupe.ts). Everything the two of you
-- attached to your copy moves across, then your copy is deleted:
--   ratings and notes: yours fill in wherever the scraped copy has none
--   stamps and write-in ticks: carried over (one already on the scraped copy is kept)
--   pipeline stage, tour time, notes: carried over unless the scraped copy is already further along
-- Commutes and building records aren't moved: the scraped copy gets its own.
-- Only the service role (ingest) may call it. Safe to run more than once.

create or replace function rentals.merge_listing(dupe uuid, keep uuid) returns void
language plpgsql security definer set search_path = rentals, public as $$
begin
  if dupe = keep then return; end if;
  if not exists (select 1 from rentals.listings where id = dupe and source = 'manual') then return; end if;

  insert into rentals.ratings (listing_id, user_id, verdict, note, updated_at)
    select keep, user_id, verdict, note, updated_at from rentals.ratings where listing_id = dupe
  on conflict (listing_id, user_id) do update set
    verdict = coalesce(rentals.ratings.verdict, excluded.verdict),
    note    = coalesce(rentals.ratings.note, excluded.note);

  insert into rentals.stamps (listing_id, user_id, stamped_at)
    select keep, user_id, stamped_at from rentals.stamps where listing_id = dupe
  on conflict do nothing;

  insert into rentals.tracking (listing_id, stage, tour_at, notes, updated_by, updated_at)
    select keep, stage, tour_at, notes, updated_by, updated_at from rentals.tracking where listing_id = dupe
  on conflict (listing_id) do update set
    stage   = case when rentals.tracking.stage = 'new' then excluded.stage else rentals.tracking.stage end,
    tour_at = coalesce(rentals.tracking.tour_at, excluded.tour_at),
    notes   = coalesce(rentals.tracking.notes, excluded.notes);

  insert into rentals.criterion_marks (criterion_id, listing_id, met, updated_at)
    select criterion_id, keep, met, updated_at from rentals.criterion_marks where listing_id = dupe
  on conflict do nothing;

  delete from rentals.listings where id = dupe and source = 'manual';
end $$;

revoke all on function rentals.merge_listing(uuid, uuid) from public, anon, authenticated;
grant execute on function rentals.merge_listing(uuid, uuid) to service_role;
