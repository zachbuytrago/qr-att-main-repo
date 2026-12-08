-- ============================================================
-- ITEX TapIn — demo seed data (fake students + past events)
--
-- Run in the Supabase SQL editor AFTER supabase/schema.sql.
-- Safe to run again: it first removes the previous seed data.
-- Remove it all with supabase/seed/remove-demo-seed.sql.
--
-- Creates:
--   * 54 fake students (9 per program, BSED split across 3 majors)
--     emails: student1@seed.tapin.local ... student54@seed.tapin.local
--     They have NO password, so nobody can sign in as them.
--   * 1 "Seed Teacher" (no password) who owns the events, unless you set
--     v_owner_email below to a real teacher/admin account.
--   * 10 closed events over the last 6 weeks, with present/late/absent
--     attendance that differs by program and event (for analytics).
--
-- All fake data is marked: emails end in @seed.tapin.local and event
-- codes start with SEED-.
-- ============================================================
do $$
declare
  -- Optional: put your real teacher's email here so the past events show
  -- up in that teacher's History tab too. Leave null to use Seed Teacher.
  v_owner_email text := null;

  v_owner   uuid;
  v_first   text[] := array['Juan','Maria','Jose','Ana','Mark','Kristine','John Paul','Angelica',
                            'Carlo','Jasmine','Miguel','Patricia','Rafael','Bea','Joshua','Nicole',
                            'Christian','Camille','Paolo','Andrea','Kenneth','Sofia','Gabriel','Erika'];
  v_last    text[] := array['Santos','Reyes','Cruz','Bautista','Garcia','Mendoza','Torres','Flores',
                            'Villanueva','Ramos','Aquino','Castillo','Rivera','Navarro','Dela Cruz',
                            'Gonzales','Lopez','Tan','Fernandez','Sison','Alcantara','Pascual','Morales'];
  v_progs   text[] := array['BSIT','BSHM','BSEntrep','BPED','BEED','BSED'];
  v_majors  text[] := array['English','Mathematics','Science'];
begin
  -- ---------- 1. remove previous seed ----------------------
  delete from public.events where event_code like 'SEED-%';           -- cascades attendance
  delete from auth.users  where email like '%@seed.tapin.local';      -- cascades profiles

  perform setseed(0.42);  -- same "random" data every run

  -- ---------- 2. owner of the events -----------------------
  if v_owner_email is not null then
    select id into v_owner from public.profiles
     where lower(email) = lower(v_owner_email) and role in ('teacher', 'admin');
    if v_owner is null then
      raise exception 'No teacher/admin account with email %', v_owner_email;
    end if;
  else
    v_owner := '5eed0000-0000-4000-8000-000000000001';
    insert into auth.users (id, email, aud, role, raw_user_meta_data)
    values (v_owner, 'teacher@seed.tapin.local', 'authenticated', 'authenticated',
            '{"full_name":"Seed Teacher","role":"teacher"}');
    update public.profiles set approval_status = 'approved' where id = v_owner;
  end if;

  -- ---------- 3. 54 students (handle_new_user makes profiles) ----
  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  select
    ('5eed0000-0000-4000-8000-' || lpad(to_hex(100 + i), 12, '0'))::uuid,
    'student' || i || '@seed.tapin.local',
    'authenticated', 'authenticated',
    jsonb_build_object(
      'full_name', v_first[1 + (i * 7) % array_length(v_first, 1)] || ' '
                   || v_last[1 + (i * 11) % array_length(v_last, 1)],
      'role',      'student',
      'program',   v_progs[1 + (i - 1) % 6],
      'major',     case when v_progs[1 + (i - 1) % 6] = 'BSED'
                        then v_majors[1 + ((i - 1) / 6) % 3] end)
  from generate_series(1, 54) i;

  -- Student number + section (e.g. "BSIT 2-A").
  update public.profiles p
     set student_number = '2026-' || lpad((substr(p.email, 8, strpos(p.email, '@') - 8))::text, 5, '0'),
         section        = p.program || ' ' || (1 + floor(random() * 4))::int || '-'
                          || (array['A','B'])[1 + floor(random() * 2)::int]
   where p.email like 'student%@seed.tapin.local';

  -- ---------- 4. events (all in the past, closed) ----------
  -- rate = chance an eligible student attended
  create temp table _seed_events on commit drop as
  select * from (values
    ( 1, 'Foundation Day Mass',             'Chapel',            '{}'::text[],          41, 15, 0.92),
    ( 2, 'CCS IT Week Opening',             'AVR',               '{BSIT}'::text[],      37, 10, 0.88),
    ( 3, 'Culinary Showcase',               'HM Kitchen Lab',    '{BSHM}'::text[],      33, 15, 0.80),
    ( 4, 'Teaching Demo Seminar',           'Room 204',          '{BEED,BSED}'::text[], 29, 10, 0.74),
    ( 5, 'Intramurals Opening',             'Main Gymnasium',    '{}'::text[],          25, 20, 0.85),
    ( 6, 'Entrepreneurship Fair',           'Covered Court',     '{BSEntrep}'::text[],  21, 15, 0.70),
    ( 7, 'Sports Science Clinic',           'Main Gymnasium',    '{BPED}'::text[],      17, 10, 0.66),
    ( 8, 'Values Formation Seminar',        'AVR',               '{}'::text[],          12, 15, 0.61),
    ( 9, 'Hackathon Orientation',           'Computer Lab 1',    '{BSIT}'::text[],       7, 10, 0.95),
    (10, 'General Assembly',                'Main Gymnasium',    '{}'::text[],           3, 15, 0.77)
  ) v(n, title, venue, targets, days_ago, grace, rate);

  insert into public.events
    (event_code, title, venue, description, start_time, end_time, status,
     grace_minutes, target_programs, created_by)
  select
    'SEED-' || lpad(n::text, 2, '0'),
    title, venue, 'Demo event (seed data)',
    ((current_date - days_ago) + time '08:00') at time zone 'Asia/Manila',
    ((current_date - days_ago) + time '10:00') at time zone 'Asia/Manila',
    'closed', grace, targets, v_owner
  from _seed_events;

  -- ---------- 5. attendance --------------------------------
  -- Eligible students attend with the event's rate.
  insert into public.attendance (student_id, event_id)
  select p.id, e.id
  from public.events e
  join _seed_events s on e.event_code = 'SEED-' || lpad(s.n::text, 2, '0')
  join public.profiles p
    on p.email like 'student%@seed.tapin.local'
   and (cardinality(e.target_programs) = 0 or p.program = any (e.target_programs))
  where random() < s.rate;

  -- The insert trigger stamps every row with now(); backdate them to the
  -- event and decide present/late. Some programs are late more often.
  with x as (
    select a.id,
           e.start_time,
           e.grace_minutes,
           random() < case p.program
                        when 'BPED'     then 0.28
                        when 'BSHM'     then 0.22
                        when 'BSED'     then 0.18
                        when 'BSEntrep' then 0.15
                        when 'BSIT'     then 0.10
                        else 0.08 end as is_late,
           random() as r
    from public.attendance a
    join public.events   e on e.id = a.event_id and e.event_code like 'SEED-%'
    join public.profiles p on p.id = a.student_id
  )
  update public.attendance a
     set status     = case when x.is_late then 'late' else 'present' end,
         scanned_at = x.start_time + make_interval(mins =>
                        case when x.is_late
                             then x.grace_minutes + 1 + floor(x.r * 35)::int
                             else floor(x.r * (x.grace_minutes + 1))::int end)
    from x
   where a.id = x.id;

  raise notice 'Seed done: % students, % events, % attendance rows',
    (select count(*) from public.profiles where email like 'student%@seed.tapin.local'),
    (select count(*) from public.events where event_code like 'SEED-%'),
    (select count(*) from public.attendance a join public.events e on e.id = a.event_id
      where e.event_code like 'SEED-%');
end $$;

-- Quick look at the result (this is what the SQL editor shows):
select e.event_code, e.title,
       case when cardinality(e.target_programs) = 0 then 'All programs'
            else array_to_string(e.target_programs, ', ') end as for_programs,
       count(a.*) filter (where a.status = 'present') as present,
       count(a.*) filter (where a.status = 'late')    as late
from public.events e
left join public.attendance a on a.event_id = e.id
where e.event_code like 'SEED-%'
group by e.id
order by e.start_time;
