-- Buildings you're watching. When a pull finds a new listing at one, you both get an alert,
-- whether or not it passes your criteria (functions/_shared/push.ts sendAlerts).
-- building_key is the tidied street address without a unit, from functions/_shared/watch.ts
-- buildingKey ("566 Sterling Place #3B" is "566 sterling pl"). Shared by the two of you.
-- Safe to run more than once.

create table if not exists rentals.watched_buildings (
  id            uuid primary key default gen_random_uuid(),
  building_key  text not null unique,
  label         text not null,
  added_by      uuid references auth.users on delete set null default auth.uid(),
  created_at    timestamptz not null default now()
);
alter table rentals.watched_buildings enable row level security;
grant select, insert, update, delete on rentals.watched_buildings to authenticated;
grant all on rentals.watched_buildings to service_role;
drop policy if exists household_all on rentals.watched_buildings;
create policy household_all on rentals.watched_buildings for all to authenticated using (true) with check (true);
