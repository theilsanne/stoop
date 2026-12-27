-- merge_listing, second version (the first is 20261226210000_merge_listing.sql):
--  * it also merges an older StreetEasy listing of the same flat into its relist, not only a listing
--    you added by hand (StreetEasy gives a relist a new listing number; ingest finds them with
--    functions/_shared/dedupe.ts planMerges)
--  * the copy kept takes the earliest "first seen" date of the two, so a flat you've known for weeks
--    isn't shown as New just because it was relisted or a scrape caught up with it
-- Everything else as before. Safe to run more than once.

create or replace function rentals.merge_listing(dupe uuid, keep uuid) returns void
language plpgsql security definer set search_path = rentals, public as $$
begin
  if dupe = keep then return; end if;
  if not exists (select 1 from rentals.listings where id = dupe)
     or not exists (select 1 from rentals.listings where id = keep) then return; end if;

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

  update rentals.listings k set first_seen_at = least(k.first_seen_at, d.first_seen_at)
    from rentals.listings d where k.id = keep and d.id = dupe;

  delete from rentals.listings where id = dupe;
end $$;

revoke all on function rentals.merge_listing(uuid, uuid) from public, anon, authenticated;
grant execute on function rentals.merge_listing(uuid, uuid) to service_role;
