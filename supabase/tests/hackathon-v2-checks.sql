-- ============================================================
-- ITEX TapIn — hackathon-v2 database checks
--
-- Run in the Supabase SQL editor AFTER running supabase/schema.sql.
-- It creates test users/events, runs the checks, then raises an error
-- on purpose at the end. The error message is the report, and the error
-- rolls back everything, so nothing is left in your database.
--
--   Expected last line:  RESULT: n/n checks passed
-- ============================================================
begin;

create temp table _t (n serial, name text, pass boolean, detail text) on commit drop;
grant insert, select on _t to authenticated;
grant usage on sequence _t_n_seq to authenticated;

-- ---------- fixtures (run as postgres) ----------------------
-- T = approved teacher, P = pending teacher, A = tried to sign up as admin
-- S1 = BSIT student, S2 = BSHM student, S3 = student without program
insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1', 'tapin-t@test.local',  'authenticated', 'authenticated', '{"full_name":"T Teacher","role":"teacher"}'),
  ('00000000-0000-4000-8000-0000000000a2', 'tapin-p@test.local',  'authenticated', 'authenticated', '{"full_name":"P Pending","role":"teacher"}'),
  ('00000000-0000-4000-8000-0000000000a3', 'tapin-a@test.local',  'authenticated', 'authenticated', '{"full_name":"A Sneaky","role":"admin","program":"BSIT"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'tapin-s1@test.local', 'authenticated', 'authenticated', '{"full_name":"S1","role":"student","program":"bsit"}'),
  ('00000000-0000-4000-8000-0000000000b2', 'tapin-s2@test.local', 'authenticated', 'authenticated', '{"full_name":"S2","role":"student","program":"BSHM"}'),
  ('00000000-0000-4000-8000-0000000000b3', 'tapin-s3@test.local', 'authenticated', 'authenticated', '{"full_name":"S3","role":"student"}');

-- Admin approves T (done as postgres here).
update public.profiles set approval_status = 'approved'
 where id = '00000000-0000-4000-8000-0000000000a1';

insert into public.events (event_code, title, start_time, end_time, status, created_by, target_programs) values
  ('TAPIN-E1', 'BSIT Assembly', now() - interval '1 minute', now() + interval '1 hour', 'open',
   '00000000-0000-4000-8000-0000000000a1', '{BSIT,BSIT}'),
  ('TAPIN-E2', 'Closed Event',  now() - interval '1 minute', now() + interval '1 hour', 'closed',
   '00000000-0000-4000-8000-0000000000a1', '{BSIT}');

-- Tokens, computed as postgres and kept for the student steps.
create temp table _tok on commit drop as
select
  public.qr_token(s.secret, public.qr_window())     as cur,
  public.qr_token(s.secret, public.qr_window() + 1) as next,
  public.qr_token(s.secret, public.qr_window() - 3) as old,
  s.secret                                          as static_secret
from public.event_secrets s join public.events e on e.id = s.event_id
where e.event_code = 'TAPIN-E1';
create temp table _tok2 on commit drop as
select public.qr_token(s.secret, public.qr_window()) as cur
from public.event_secrets s join public.events e on e.id = s.event_id
where e.event_code = 'TAPIN-E2';
grant select on _tok, _tok2 to authenticated;

-- ---------- sign-up rules ----------------------------------
insert into _t (name, pass, detail)
select 'sign-up: role=admin becomes student', role = 'student', role
from public.profiles where id = '00000000-0000-4000-8000-0000000000a3';

insert into _t (name, pass, detail)
select 'sign-up: teacher starts pending', role = 'teacher' and approval_status = 'pending',
       role || '/' || approval_status
from public.profiles where id = '00000000-0000-4000-8000-0000000000a2';

insert into _t (name, pass, detail)
select 'sign-up: program "bsit" saved as BSIT', program = 'BSIT', coalesce(program, 'null')
from public.profiles where id = '00000000-0000-4000-8000-0000000000b1';

insert into _t (name, pass, detail)
select 'events: duplicate target programs removed', target_programs = '{BSIT}', target_programs::text
from public.events where event_code = 'TAPIN-E1';

do $$
begin
  insert into public.events (event_code, title, target_programs)
  values ('TAPIN-BAD', 'Bad', '{XYZ}');
  insert into _t (name, pass, detail) values ('events: unknown program rejected', false, 'insert succeeded');
exception when others then
  insert into _t (name, pass, detail) values ('events: unknown program rejected', true, sqlerrm);
end $$;

-- ---------- student S1 (BSIT) -------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);

insert into _t (name, pass, detail)
select 'scan: current token -> ok', r->>'code' = 'ok', r::text
from (select public.record_attendance('TAPIN-E1', (select cur from _tok)) r) x;

insert into _t (name, pass, detail)
select 'scan: same student again -> duplicate', r->>'code' = 'duplicate', r::text
from (select public.record_attendance('TAPIN-E1', (select cur from _tok)) r) x;

insert into _t (name, pass, detail)
select 'scan: 45 s old token -> expired', r->>'code' = 'expired', r::text
from (select public.record_attendance('TAPIN-E1', (select old from _tok)) r) x;

insert into _t (name, pass, detail)
select 'scan: old static QR -> expired', r->>'code' = 'expired', r::text
from (select public.record_attendance('TAPIN-E1', (select static_secret from _tok)) r) x;

insert into _t (name, pass, detail)
select 'scan: random token -> invalid_qr', r->>'code' = 'invalid_qr', r::text
from (select public.record_attendance('TAPIN-E1', 'not-a-real-token') r) x;

insert into _t (name, pass, detail)
select 'scan: closed event -> closed', r->>'code' = 'closed', r::text
from (select public.record_attendance('TAPIN-E2', (select cur from _tok2)) r) x;

insert into _t (name, pass, detail)
select 'security: student cannot read event_secrets', count(*) = 0, count(*)::text
from public.event_secrets;

do $$
begin
  update public.profiles set program = 'BSHM' where id = auth.uid();
  insert into _t (name, pass, detail) values ('security: student cannot switch program', false, 'update succeeded');
exception when others then
  insert into _t (name, pass, detail) values ('security: student cannot switch program', true, sqlerrm);
end $$;

do $$
begin
  update public.profiles set approval_status = 'pending' where id = auth.uid();
  insert into _t (name, pass, detail) values ('security: student cannot change approval', false, 'update succeeded');
exception when others then
  insert into _t (name, pass, detail) values ('security: student cannot change approval', true, sqlerrm);
end $$;

do $$
begin
  update public.profiles set role = 'teacher' where id = auth.uid();
  insert into _t (name, pass, detail) values ('security: student cannot change role', false, 'update succeeded');
exception when others then
  insert into _t (name, pass, detail) values ('security: student cannot change role', true, sqlerrm);
end $$;

insert into _t (name, pass, detail)
select 'security: student cannot call get_event_qr', r->>'ok' = 'false', r::text
from (select public.get_event_qr('TAPIN-E1') r) x;

-- ---------- student S2 (BSHM) and S3 (no program) ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}', true);
insert into _t (name, pass, detail)
select 'scan: wrong program -> not_eligible', r->>'code' = 'not_eligible', r::text
from (select public.record_attendance('TAPIN-E1', (select cur from _tok)) r) x;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b3","role":"authenticated"}', true);
insert into _t (name, pass, detail)
select 'scan: no program -> profile_incomplete', r->>'code' = 'profile_incomplete', r::text
from (select public.record_attendance('TAPIN-E1', (select cur from _tok)) r) x;

-- ---------- pending teacher P --------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
do $$
begin
  insert into public.events (event_code, title, created_by)
  values ('TAPIN-P', 'Pending teacher event', auth.uid());
  insert into _t (name, pass, detail) values ('security: pending teacher cannot create events', false, 'insert succeeded');
exception when others then
  insert into _t (name, pass, detail) values ('security: pending teacher cannot create events', true, sqlerrm);
end $$;

insert into _t (name, pass, detail)
select 'security: pending teacher cannot scan', r->>'code' = 'forbidden', r::text
from (select public.record_attendance('TAPIN-E1', (select cur from _tok)) r) x;

-- ---------- approved teacher T -------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);

insert into _t (name, pass, detail)
select 'teacher: get_event_qr returns the current token',
       r->>'ok' = 'true' and r->>'token' in (select cur from _tok union all select next from _tok),
       r::text
from (select public.get_event_qr('TAPIN-E1') r) x;

insert into _t (name, pass, detail)
select 'teacher: stats add up (expected = present + late + absent)',
       (r->>'ok')::boolean
       and (r->>'present')::int + (r->>'late')::int = 1
       and (r->>'expected')::int - (r->>'absent')::int = 1,
       r::text
from (select public.get_event_stats((select id from public.events where event_code = 'TAPIN-E1')) r) x;

insert into _t (name, pass, detail)
select 'teacher: can see targeted BSIT student', count(*) = 1, count(*)::text
from public.profiles where id = '00000000-0000-4000-8000-0000000000b1';

insert into _t (name, pass, detail)
select 'teacher: cannot see untargeted BSHM student', count(*) = 0, count(*)::text
from public.profiles where id = '00000000-0000-4000-8000-0000000000b2';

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
