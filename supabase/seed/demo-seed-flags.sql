-- ============================================================
-- ITEX TapIn — extra demo seed: gives the Smart checks card something to flag
--
-- Run AFTER supabase/seed/demo-seed.sql (it needs those students).
-- Adds 2 recent closed events with weak turnout:
--   SEED-11  Midterm Review Session   (BSHM, 2 days ago, ~40% attend)
--   SEED-12  Sports Fest Prelims      (all programs, yesterday, ~35% attend)
-- Together with SEED-10 this makes the last three events fall in a row,
-- so Smart checks shows "trending down" and "recent events under 60%".
-- Safe to re-run. remove-demo-seed.sql removes these too (codes start SEED-).
-- ============================================================
do $$
declare
  v_owner uuid;
begin
  delete from public.events where event_code in ('SEED-11', 'SEED-12');

  select created_by into v_owner from public.events where event_code = 'SEED-01';
  if v_owner is null then
    raise exception 'Run supabase/seed/demo-seed.sql first.';
  end if;

  perform setseed(0.42);

  create temp table _flag_events on commit drop as
  select * from (values
    (11, 'Midterm Review Session', 'HM Kitchen Lab',  '{BSHM}'::text[], 2, 15, 0.40),
    (12, 'Sports Fest Prelims',    'Main Gymnasium',  '{}'::text[],     1, 15, 0.35)
  ) v(n, title, venue, targets, days_ago, grace, rate);

  insert into public.events
    (event_code, title, venue, description, start_time, end_time, status,
     grace_minutes, target_programs, created_by)
  select
    'SEED-' || lpad(n::text, 2, '0'), title, venue, 'Demo event (seed data)',
    ((current_date - days_ago) + time '08:00') at time zone 'Asia/Manila',
    ((current_date - days_ago) + time '10:00') at time zone 'Asia/Manila',
    'closed', grace, targets, v_owner
  from _flag_events;

  insert into public.attendance (student_id, event_id)
  select p.id, e.id
  from public.events e
  join _flag_events s on e.event_code = 'SEED-' || lpad(s.n::text, 2, '0')
  join public.profiles p
    on p.email like 'student%@seed.tapin.local'
   and (cardinality(e.target_programs) = 0 or p.program = any (e.target_programs))
  where random() < s.rate;

  with x as (
    select a.id, e.start_time, e.grace_minutes,
           random() < 0.35 as is_late, random() as r
    from public.attendance a
    join public.events e on e.id = a.event_id and e.event_code in ('SEED-11', 'SEED-12')
  )
  update public.attendance a
     set status     = case when x.is_late then 'late' else 'present' end,
         scanned_at = x.start_time + make_interval(mins =>
                        case when x.is_late
                             then x.grace_minutes + 1 + floor(x.r * 35)::int
                             else floor(x.r * (x.grace_minutes + 1))::int end)
    from x
   where a.id = x.id;

  raise notice 'Added SEED-11 and SEED-12.';
end $$;

select e.event_code, e.title,
       count(a.*) filter (where a.status = 'present') as present,
       count(a.*) filter (where a.status = 'late')    as late
from public.events e
left join public.attendance a on a.event_id = e.id
where e.event_code in ('SEED-10', 'SEED-11', 'SEED-12')
group by e.id order by e.start_time;
