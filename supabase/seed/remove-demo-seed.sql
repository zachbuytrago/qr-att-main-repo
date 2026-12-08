-- ============================================================
-- ITEX TapIn — remove the demo seed data
-- Deletes only fake data: events with codes SEED-* and accounts with
-- emails ending in @seed.tapin.local (their profiles and attendance go
-- with them). Real accounts and events are not touched.
-- ============================================================
delete from public.events where event_code like 'SEED-%';
delete from auth.users  where email like '%@seed.tapin.local';

select
  (select count(*) from public.events   where event_code like 'SEED-%')          as seed_events_left,
  (select count(*) from public.profiles where email like '%@seed.tapin.local')   as seed_profiles_left;
