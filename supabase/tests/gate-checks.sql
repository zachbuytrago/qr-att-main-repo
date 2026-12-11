-- ============================================================
-- ITEX TapIn: RFID kiosk + uniform database checks
--
-- Run in the Supabase SQL editor AFTER supabase/schema.sql and
-- supabase/gate/gate-schema.sql. Same style as hackathon-v2-checks.sql:
-- it creates test users/events, runs every check as the right kind of
-- user (student, teacher, admin, kiosk), then raises an error on purpose.
-- The error message is the report, and the error rolls everything back.
--
--   Expected last line:  RESULT: n/n checks passed
-- ============================================================
begin;

create temp table _t (n serial, name text, pass boolean, detail text) on commit drop;
grant insert, select on _t to authenticated, service_role;
grant usage on sequence _t_n_seq to authenticated, service_role;

-- ---------- fixtures (run as postgres) ----------------------
-- AD = admin, T = teacher, T2 = second teacher
-- S1, S3, S5 = BSIT, S2 = BSHM, S4 = BEED
insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000c0', 'gate-ad@test.local', 'authenticated', 'authenticated', '{"full_name":"Ada Admin","role":"teacher"}'),
  ('00000000-0000-4000-8000-0000000000c1', 'gate-t@test.local',  'authenticated', 'authenticated', '{"full_name":"Tess Teacher","role":"teacher"}'),
  ('00000000-0000-4000-8000-0000000000c2', 'gate-t2@test.local', 'authenticated', 'authenticated', '{"full_name":"Theo Teacher","role":"teacher"}'),
  ('00000000-0000-4000-8000-0000000000d1', 'gate-s1@test.local', 'authenticated', 'authenticated', '{"full_name":"Maria Santos","role":"student","program":"BSIT"}'),
  ('00000000-0000-4000-8000-0000000000d2', 'gate-s2@test.local', 'authenticated', 'authenticated', '{"full_name":"Juan Cruz","role":"student","program":"BSHM"}'),
  ('00000000-0000-4000-8000-0000000000d3', 'gate-s3@test.local', 'authenticated', 'authenticated', '{"full_name":"Ana Reyes","role":"student","program":"BSIT"}'),
  ('00000000-0000-4000-8000-0000000000d4', 'gate-s4@test.local', 'authenticated', 'authenticated', '{"full_name":"Bea Lopez","role":"student","program":"BEED"}'),
  ('00000000-0000-4000-8000-0000000000d5', 'gate-s5@test.local', 'authenticated', 'authenticated', '{"full_name":"Carlo Tan","role":"student","program":"BSIT"}');

update public.profiles set role = 'admin', approval_status = 'approved'
 where id = '00000000-0000-4000-8000-0000000000c0';
update public.profiles set approval_status = 'approved'
 where id in ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2');

-- The kiosk starts empty for the test (the real setting is restored by the rollback).
update public.gate_settings set kiosk_event_id = null, enroll_student_id = null, enroll_expires_at = null;

-- A real database can hold live events, registered cards and uniform results that would change
-- what these checks see (for example a card with the same UID, or an event running right now).
-- Hide them for the duration of this script. Everything is rolled back at the end.
update public.events set status = 'closed' where event_code not like 'GATE-E%';
delete from public.student_cards;
delete from public.uniform_checks;

insert into public.events (event_code, title, start_time, end_time, status, grace_minutes,
                           created_by, target_programs, checkin_mode) values
  ('GATE-E1', 'BSIT Assembly (both)',  now() - interval '1 minute', now() + interval '1 hour', 'open', 15,
   '00000000-0000-4000-8000-0000000000c1', '{BSIT}', 'both'),
  ('GATE-E2', 'IT Seminar (kiosk)',    now() - interval '1 minute', now() + interval '1 hour', 'open', 15,
   '00000000-0000-4000-8000-0000000000c2', '{BSIT}', 'kiosk'),
  ('GATE-E3', 'Quiz Bee (QR only)',    now() - interval '1 minute', now() + interval '1 hour', 'open', 15,
   '00000000-0000-4000-8000-0000000000c1', '{}',     'qr'),
  ('GATE-E4', 'HM Lab (both, late)',   now() - interval '1 hour',   now() + interval '1 hour', 'open', 5,
   '00000000-0000-4000-8000-0000000000c1', '{BSHM}', 'both');

create temp table _ev on commit drop as
select event_code, id from public.events where event_code like 'GATE-E%';
create temp table _tok on commit drop as
select e.event_code, public.qr_token(s.secret, public.qr_window()) as cur
from public.event_secrets s join public.events e on e.id = s.event_id
where e.event_code like 'GATE-E%';
grant select on _ev, _tok to authenticated, service_role;

insert into _t (name, pass, detail)
select 'setup: old events default to check-in mode both', checkin_mode = 'both', checkin_mode
from (select checkin_mode from public.events where event_code = 'GATE-E1') x;

-- ---------- admin: card registration -----------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c0","role":"authenticated"}', true);

insert into _t (name, pass, detail)
select 'admin: cannot register a card for a teacher', r->>'code' = 'not_student', r::text
from (select public.start_card_enrollment('00000000-0000-4000-8000-0000000000c1') r) x;

insert into _t (name, pass, detail)
select 'admin: start card registration for S1', r->>'code' = 'waiting', r::text
from (select public.start_card_enrollment('00000000-0000-4000-8000-0000000000d1') r) x;

-- ---------- kiosk (service role) ----------------------------
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

insert into _t (name, pass, detail)
select 'kiosk: tap during registration links the card (UID normalised)',
       r->>'code' = 'card_registered' and r->>'uid' = 'F907039E'
       and r->>'student_id' = '00000000-0000-4000-8000-0000000000d1', r::text
from (select public.gate_identify('f9 07 03 9e') r) x;

insert into _t (name, pass, detail)
select 'kiosk: registered card is recognised', r->>'code' = 'student' and r->>'name' = 'Maria Santos', r::text
from (select public.gate_identify('F907039E') r) x;

insert into _t (name, pass, detail)
select 'kiosk: no kiosk event + two matching events -> ambiguous',
       r->>'event_id' is null and r->>'event_reason' = 'ambiguous', r::text
from (select public.gate_identify('F907039E') r) x;

insert into _t (name, pass, detail)
select 'kiosk: unknown card -> unregistered', r->>'code' = 'unregistered', r::text
from (select public.gate_identify('11223344') r) x;

insert into _t (name, pass, detail)
select 'kiosk: garbage UID -> invalid_uid', r->>'code' = 'invalid_uid', r::text
from (select public.gate_identify('hello') r) x;

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c0","role":"authenticated"}', true);
select public.start_card_enrollment('00000000-0000-4000-8000-0000000000d2');

reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

insert into _t (name, pass, detail)
select 'kiosk: registering with a card someone already has -> card_in_use', r->>'code' = 'card_in_use', r::text
from (select public.gate_identify('F907039E') r) x;

insert into _t (name, pass, detail)
select 'kiosk: new card links to S2', r->>'code' = 'card_registered', r::text
from (select public.gate_identify('A1B2C3D4') r) x;

-- S3 and S4 get cards; S5's registration expires.
reset role;
update public.gate_settings set enroll_student_id = '00000000-0000-4000-8000-0000000000d3',
       enroll_expires_at = now() + interval '30 seconds';
select public.gate_identify('C3C3C3C3');
update public.gate_settings set enroll_student_id = '00000000-0000-4000-8000-0000000000d4',
       enroll_expires_at = now() + interval '30 seconds';
select public.gate_identify('D4D4D4D4');
update public.gate_settings set enroll_student_id = '00000000-0000-4000-8000-0000000000d5',
       enroll_expires_at = now() - interval '1 second';

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into _t (name, pass, detail)
select 'kiosk: expired registration does not link a card', r->>'code' = 'unregistered', r::text
from (select public.gate_identify('E5E5E5E5') r) x;

-- ---------- teacher T: kiosk event ---------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);

insert into _t (name, pass, detail)
select 'teacher: QR-only event cannot be the kiosk event', r->>'code' = 'qr_only', r::text
from (select public.set_kiosk_event((select id from _ev where event_code = 'GATE-E3')) r) x;

insert into _t (name, pass, detail)
select 'teacher: cannot set another teacher''s event', r->>'code' = 'forbidden', r::text
from (select public.set_kiosk_event((select id from _ev where event_code = 'GATE-E2')) r) x;

insert into _t (name, pass, detail)
select 'teacher: sets own event as kiosk event', r->>'code' = 'ok', r::text
from (select public.set_kiosk_event((select id from _ev where event_code = 'GATE-E1')) r) x;

insert into _t (name, pass, detail)
select 'teacher: can see gate settings', count(*) = 1, count(*)::text
from public.gate_settings;

insert into _t (name, pass, detail)
select 'teacher: cannot start card registration', r->>'code' = 'forbidden', r::text
from (select public.start_card_enrollment('00000000-0000-4000-8000-0000000000d5') r) x;

insert into _t (name, pass, detail)
select 'teacher: cannot see card UIDs', count(*) = 0, count(*)::text
from public.student_cards;

-- ---------- teacher T2 ---------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c2","role":"authenticated"}', true);
insert into _t (name, pass, detail)
select 'teacher: a second teacher can switch the kiosk on for their own event too',
       r->>'code' = 'ok' and (r->>'selected')::boolean = false, r::text
from (select public.set_kiosk_event((select id from _ev where event_code = 'GATE-E2')) r) x;

-- ---------- student S3: QR check-in first --------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000d3","role":"authenticated"}', true);
insert into _t (name, pass, detail)
select 'scan: QR on a "both" event -> ok (tells the app it is "both")',
       r->>'code' = 'ok' and r->>'checkin_mode' = 'both', r::text
from (select public.record_attendance('GATE-E1', (select cur from _tok where event_code = 'GATE-E1')) r) x;

-- ---------- student S1: security -----------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000d1","role":"authenticated"}', true);

insert into _t (name, pass, detail)
select 'scan: QR on a kiosk-only event -> kiosk_only', r->>'code' = 'kiosk_only', r::text
from (select public.record_attendance('GATE-E2', (select cur from _tok where event_code = 'GATE-E2')) r) x;

insert into _t (name, pass, detail)
select 'security: student cannot read gate settings', count(*) = 0, count(*)::text
from public.gate_settings;

insert into _t (name, pass, detail)
select 'security: student cannot set the kiosk event', r->>'code' = 'forbidden', r::text
from (select public.set_kiosk_event(null) r) x;

do $$
begin
  insert into public.student_cards (student_id, rfid_uid)
  values (auth.uid(), 'ABCDEF12');
  insert into _t (name, pass, detail) values ('security: student cannot add a card', false, 'insert succeeded');
exception when others then
  insert into _t (name, pass, detail) values ('security: student cannot add a card', true, sqlerrm);
end $$;

do $$
begin
  insert into public.uniform_checks (student_id, result) values (auth.uid(), 'compliant');
  insert into _t (name, pass, detail) values ('security: student cannot write uniform results', false, 'insert succeeded');
exception when others then
  insert into _t (name, pass, detail) values ('security: student cannot write uniform results', true, sqlerrm);
end $$;

do $$
begin
  perform public.record_gate_tap('F907039E', 'compliant');
  insert into _t (name, pass, detail) values ('security: app user cannot call kiosk functions', false, 'call succeeded');
exception when others then
  insert into _t (name, pass, detail) values ('security: app user cannot call kiosk functions', true, sqlerrm);
end $$;

do $$
begin
  perform public.gate_identify('F907039E');
  insert into _t (name, pass, detail) values ('security: app user cannot identify cards', false, 'call succeeded');
exception when others then
  insert into _t (name, pass, detail) values ('security: app user cannot identify cards', true, sqlerrm);
end $$;

-- ---------- kiosk taps ---------------------------------------
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

insert into _t (name, pass, detail)
select 'tap: compliant -> present for the kiosk event',
       r->>'attendance' = 'present' and r->>'event_title' = 'BSIT Assembly (both)' and r->>'uniform' = 'compliant',
       r::text
from (select public.record_gate_tap('F907039E', 'compliant', 0.91, 1.4, '20261210_080000_COMPLIANT.jpg') r) x;

insert into _t (name, pass, detail)
select 'tap: attendance is tagged rfid', method = 'rfid', method
from public.attendance
where student_id = '00000000-0000-4000-8000-0000000000d1'
  and event_id = (select id from _ev where event_code = 'GATE-E1');

insert into _t (name, pass, detail)
select 'tap: second tap -> already, uniform still saved',
       r->>'attendance' = 'already' and r->>'uniform' = 'noncompliant', r::text
from (select public.record_gate_tap('F907039E', 'noncompliant', 0.8, 1.2, null) r) x;

insert into _t (name, pass, detail)
select 'tap: retry saves no uniform row',
       r->>'uniform' = 'retry'
       and (select count(*) from public.uniform_checks
             where student_id = '00000000-0000-4000-8000-0000000000d1') = 2,
       r::text
from (select public.record_gate_tap('F907039E', 'retry') r) x;

insert into _t (name, pass, detail)
select 'tap: after a QR check-in -> already, uniform added to that event',
       r->>'attendance' = 'already' and r->>'event_title' = 'BSIT Assembly (both)', r::text
from (select public.record_gate_tap('C3C3C3C3', 'compliant', 0.88, 1.1, null) r) x;

insert into _t (name, pass, detail)
select 'tap: not eligible for the kiosk event -> no attendance',
       r->>'attendance' = 'none' and r->>'reason' = 'not_eligible', r::text
from (select public.record_gate_tap('D4D4D4D4', 'compliant', 0.9, 1.0, null) r) x;

insert into _t (name, pass, detail)
select 'tap: ...but the uniform result is kept (no event)', count(*) = 1, count(*)::text
from public.uniform_checks
where student_id = '00000000-0000-4000-8000-0000000000d4' and event_id is null;

insert into _t (name, pass, detail)
select 'tap: falls back to the one event for the student''s program (late)',
       r->>'attendance' = 'late' and r->>'event_title' = 'HM Lab (both, late)', r::text
from (select public.record_gate_tap('A1B2C3D4', 'noncompliant', 0.77, 1.3, null) r) x;

insert into _t (name, pass, detail)
select 'tap: unknown card -> unregistered', r->>'code' = 'unregistered', r::text
from (select public.record_gate_tap('99999999', 'compliant') r) x;

insert into _t (name, pass, detail)
select 'tap: bad result value -> invalid_result', r->>'code' = 'invalid_result', r::text
from (select public.record_gate_tap('F907039E', 'maybe') r) x;

-- ---------- teacher T: manual mark, stats, visibility ---------
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);

insert into _t (name, pass, detail)
select 'teacher: manual uniform mark for an attendee', r->>'code' = 'ok', r::text
from (select public.set_uniform_manual((select id from _ev where event_code = 'GATE-E1'),
                                       '00000000-0000-4000-8000-0000000000d3', 'noncompliant') r) x;

insert into _t (name, pass, detail)
select 'teacher: manual mark needs a check-in first', r->>'code' = 'not_attended', r::text
from (select public.set_uniform_manual((select id from _ev where event_code = 'GATE-E1'),
                                       '00000000-0000-4000-8000-0000000000d5', 'compliant') r) x;

insert into _t (name, pass, detail)
select 'teacher: stats count uniform from the latest check',
       (r->>'ok')::boolean
       and (r->>'via_card')::int = 1
       and (r->'uniform'->>'compliant')::int = 0
       and (r->'uniform'->>'noncompliant')::int = 2
       and (r->'uniform'->>'not_checked')::int = 0,
       r::text
from (select public.get_event_stats((select id from _ev where event_code = 'GATE-E1')) r) x;

insert into _t (name, pass, detail)
select 'teacher: sees uniform results for own events only (not the no-event one)', count(*) = 5, count(*)::text
from public.uniform_checks;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c2","role":"authenticated"}', true);
insert into _t (name, pass, detail)
select 'teacher: cannot mark uniform on another teacher''s event', r->>'code' = 'forbidden', r::text
from (select public.set_uniform_manual((select id from _ev where event_code = 'GATE-E1'),
                                       '00000000-0000-4000-8000-0000000000d1', 'compliant') r) x;

-- ---------- student S1: own data only ------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000d1","role":"authenticated"}', true);
insert into _t (name, pass, detail)
select 'student: sees own card and own uniform results only',
       (select count(*) from public.student_cards) = 1
       and (select count(*) from public.uniform_checks) = 2,
       (select count(*) from public.student_cards)::text || ' cards / '
       || (select count(*) from public.uniform_checks)::text || ' checks';

-- ---------- admin --------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c0","role":"authenticated"}', true);

insert into _t (name, pass, detail)
select 'admin: analytics include uniform numbers',
       (r->>'ok')::boolean and (r->'totals'->>'uniform_checked')::int >= 3
       and r->'by_program'->0 ? 'uniform_compliant',
       r->'totals'::text
from (select public.get_admin_analytics() r) x;

insert into _t (name, pass, detail)
select 'admin: can switch the kiosk on for any event', r->>'code' = 'ok', r::text
from (select public.set_kiosk_event((select id from _ev where event_code = 'GATE-E2')) r) x;

insert into _t (name, pass, detail)
select 'admin: can switch the kiosk off for an event', r->>'code' = 'off', r::text
from (select public.unset_kiosk_event((select id from _ev where event_code = 'GATE-E2')) r) x;

insert into _t (name, pass, detail)
select 'admin: ...the other event stays on and stays selected',
       (select kiosk_on from public.events where event_code = 'GATE-E1')
       and not (select kiosk_on from public.events where event_code = 'GATE-E2')
       and (select kiosk_event_id from public.gate_settings where id) = (select id from _ev where event_code = 'GATE-E1'),
       'E1 on and selected, E2 off';

insert into _t (name, pass, detail)
select 'admin: switching off the selected event works', r->>'code' = 'off', r::text
from (select public.unset_kiosk_event((select id from _ev where event_code = 'GATE-E1')) r) x;

insert into _t (name, pass, detail)
select 'admin: ...the selection is cleared when no other event is on',
       (select kiosk_event_id from public.gate_settings where id) is null, 'selection cleared';

insert into _t (name, pass, detail)
select 'admin: remove a card', r->>'code' = 'removed', r::text
from (select public.remove_card('00000000-0000-4000-8000-0000000000d1') r) x;

select public.set_kiosk_event(null);

reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

insert into _t (name, pass, detail)
select 'tap: removed card -> unregistered', r->>'code' = 'unregistered', r::text
from (select public.record_gate_tap('F907039E', 'compliant') r) x;

insert into _t (name, pass, detail)
select 'tap: no kiosk event and no event for the program -> no_event',
       r->>'attendance' = 'none' and r->>'reason' = 'no_event', r::text
from (select public.record_gate_tap('D4D4D4D4', 'compliant') r) x;

-- ---------- kiosk dashboard dropdown (service role) ---------
-- GATE-E1 and GATE-E2 were switched off above; switch both on again as the kiosk's owners would.
reset role;
update public.events set kiosk_on = true where event_code in ('GATE-E1', 'GATE-E2');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

insert into _t (name, pass, detail)
select 'dropdown: picks a kiosk-on event', r->>'code' = 'ok', r::text
from (select public.gate_select_event((select id from _ev where event_code = 'GATE-E1')) r) x;

insert into _t (name, pass, detail)
select 'dropdown: ...and the kiosk now points at it',
       (select kiosk_event_id from public.gate_settings where id) = (select id from _ev where event_code = 'GATE-E1'),
       'selected E1';

insert into _t (name, pass, detail)
select 'dropdown: can switch to the other kiosk-on event', r->>'code' = 'ok', r::text
from (select public.gate_select_event((select id from _ev where event_code = 'GATE-E2')) r) x;

insert into _t (name, pass, detail)
select 'dropdown: ...and the kiosk now points at that one',
       (select kiosk_event_id from public.gate_settings where id) = (select id from _ev where event_code = 'GATE-E2'),
       'selected E2';

insert into _t (name, pass, detail)
select 'dropdown: a tap counts for the event picked on the dashboard',
       r->>'attendance' = 'present' and r->>'event_title' = 'IT Seminar (kiosk)', r::text
from (select public.record_gate_tap('C3C3C3C3', 'compliant', 0.9, 1.0, null) r) x;

insert into _t (name, pass, detail)
select 'dropdown: a QR-only event cannot be picked', r->>'code' = 'not_available', r::text
from (select public.gate_select_event((select id from _ev where event_code = 'GATE-E3')) r) x;

insert into _t (name, pass, detail)
select 'dropdown: an event with the kiosk off cannot be picked', r->>'code' = 'not_available', r::text
from (select public.gate_select_event((select id from _ev where event_code = 'GATE-E4')) r) x;

-- ---------- report (rolls everything back) ------------------
reset role;
do $$
declare
  v_report text;
  v_pass   int;
  v_total  int;
begin
  select string_agg(case when pass then 'PASS  ' else 'FAIL  ' end || name
                    || case when pass then '' else '   -> ' || coalesce(detail, '') end,
                    E'\n' order by n),
         count(*) filter (where pass), count(*)
    into v_report, v_pass, v_total
    from _t;
  raise exception E'\n%\n\nRESULT: %/% checks passed (this error is expected; it rolls the test data back)',
    v_report, v_pass, v_total;
end $$;
