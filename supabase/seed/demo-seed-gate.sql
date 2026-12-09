-- ============================================================
-- ITEX TapIn — demo seed for the RFID kiosk (fake taps + uniform results)
--
-- Run AFTER supabase/schema.sql, supabase/gate/gate-schema.sql and
-- supabase/seed/demo-seed.sql. Safe to run again.
--
-- What it does to the SEED- events and the fake students only:
--   * sets each event's check-in method (QR only / QR + Kiosk / Kiosk only)
--   * marks some attendance as "card" check-ins
--   * adds uniform results for card check-ins (varies by program, so the
--     Insights chart and Smart checks have something to show), plus a few
--     teacher-marked results on QR check-ins; the rest stay "Not checked"
--   * gives about half of the fake students a fake card id (DEAD....)
-- Fake rows are marked: card ids start with DEAD, uniform rows have no snapshot.
-- Undo: re-run supabase/seed/remove-demo-seed.sql (the cascade removes them).
-- ============================================================
do $$
begin
  -- clean any previous run
  delete from public.uniform_checks u
   using public.profiles p
   where p.id = u.student_id and p.email like 'student%@seed.tapin.local';
  delete from public.student_cards c
   using public.profiles p
   where p.id = c.student_id and p.email like 'student%@seed.tapin.local';
  update public.attendance a set method = 'qr'
   from public.events e
   where e.id = a.event_id and e.event_code like 'SEED-%';

  -- 1. Check-in method per event: 1,4,7,10 = both, 2,5,8 = qr, 3,6,9 = kiosk
  update public.events
     set checkin_mode = case (substr(event_code, 6)::int % 3)
                          when 0 then 'kiosk'
                          when 1 then 'both'
                          else 'qr' end
   where event_code like 'SEED-%';

  -- 2. Card check-ins: all of a kiosk-only event, about 55% of a "both" event (picked per student, so it is a mix)
  update public.attendance a
     set method = 'rfid'
    from public.events e
   where e.id = a.event_id
     and e.event_code like 'SEED-%'
     and (e.checkin_mode = 'kiosk' or (e.checkin_mode = 'both' and abs(hashtext(a.id::text)) % 100 < 55));

  -- 3. Uniform results for card check-ins. Compliance differs by program.
  insert into public.uniform_checks (student_id, event_id, result, source, confidence, seconds, created_at)
  select a.student_id, a.event_id,
         case when random() < case p.program
                                when 'BSIT'     then 0.93
                                when 'BSEntrep' then 0.88
                                when 'BEED'     then 0.84
                                when 'BSED'     then 0.80
                                when 'BSHM'     then 0.72
                                else 0.62 end   -- BPED
              then 'compliant' else 'noncompliant' end,
         'kiosk',
         round((0.62 + random() * 0.33)::numeric, 3),
         round((0.3 + random() * 0.6)::numeric, 2),
         a.scanned_at + interval '2 seconds'
    from public.attendance a
    join public.events   e on e.id = a.event_id and e.event_code like 'SEED-%'
    join public.profiles p on p.id = a.student_id
   where a.method = 'rfid';

  -- A few QR check-ins the teacher marked by hand (about 15% of QR + Kiosk events)
  insert into public.uniform_checks (student_id, event_id, result, source, created_at)
  select a.student_id, a.event_id,
         case when random() < 0.85 then 'compliant' else 'noncompliant' end,
         'teacher', a.scanned_at + interval '5 minutes'
    from public.attendance a
    join public.events e on e.id = a.event_id and e.event_code like 'SEED-%'
   where e.checkin_mode = 'both' and a.method = 'qr' and abs(hashtext(a.id::text || 't')) % 100 < 15;

  -- 4. Fake cards for about half of the fake students
  insert into public.student_cards (student_id, rfid_uid)
  select p.id, 'DEAD' || lpad(upper(to_hex(substr(p.email, 8, strpos(p.email, '@') - 8)::int)), 4, '0')
    from public.profiles p
   where p.email like 'student%@seed.tapin.local'
     and substr(p.email, 8, strpos(p.email, '@') - 8)::int % 2 = 0;

  raise notice 'Gate seed done: % card check-ins, % uniform results, % fake cards',
    (select count(*) from public.attendance a join public.events e on e.id = a.event_id
      where e.event_code like 'SEED-%' and a.method = 'rfid'),
    (select count(*) from public.uniform_checks u join public.profiles p on p.id = u.student_id
      where p.email like 'student%@seed.tapin.local'),
    (select count(*) from public.student_cards where rfid_uid like 'DEAD%');
end $$;

-- Quick look: per event, how people checked in and their uniform result
select e.event_code, e.checkin_mode,
       count(*) filter (where a.method = 'qr')   as by_qr,
       count(*) filter (where a.method = 'rfid') as by_card,
       count(*) filter (where u.result = 'compliant')    as in_uniform,
       count(*) filter (where u.result = 'noncompliant') as not_in_uniform
from public.events e
join public.attendance a on a.event_id = e.id
left join lateral (
  select result from public.uniform_checks x
   where x.event_id = a.event_id and x.student_id = a.student_id
   order by x.created_at desc limit 1) u on true
where e.event_code like 'SEED-%'
group by e.id
order by e.event_code;
