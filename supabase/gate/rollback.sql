-- ============================================================
-- ITEX TapIn: UNDO the RFID kiosk + uniform changes
--
-- Run in the Supabase SQL editor to remove everything that
-- supabase/gate/gate-schema.sql added. Afterwards the database is back to
-- plain supabase/schema.sql.
--
-- WARNING: this deletes all card links, uniform results, the kiosk
-- settings, each event's check-in mode and the QR/card tag on attendance.
-- Attendance rows themselves are kept.
-- ============================================================
begin;

-- 1. Put back the original versions of the three updated functions
--    (copied from supabase/schema.sql).
create or replace function public.record_attendance(p_event_code text, p_token text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_event   public.events%rowtype;
  v_secret  text;
  v_status  text;
  v_program text;
  v_win     bigint := public.qr_window();
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized',
                              'message', 'Please sign in again.');
  end if;

  if public.my_role() is distinct from 'student' then
    return jsonb_build_object('ok', false, 'code', 'forbidden',
                              'message', 'Only students can record attendance.');
  end if;

  select * into v_event from public.events where event_code = p_event_code;
  if v_event.id is not null then
    select secret into v_secret from public.event_secrets where event_id = v_event.id;
  end if;

  if v_secret is null or p_token is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_qr',
                              'message', 'Invalid QR code.');
  end if;

  -- Rotating token check: current or previous 15-second window.
  if p_token not in (public.qr_token(v_secret, v_win),
                     public.qr_token(v_secret, v_win - 1)) then
    -- A real code for this event, just too old (screenshot, shared photo,
    -- or an old static QR from before rotating QR existed).
    if p_token = v_secret or exists (
      select 1 from generate_series(v_win - 40, v_win - 2) w
      where public.qr_token(v_secret, w) = p_token
    ) then
      return jsonb_build_object('ok', false, 'code', 'expired',
                                'message', 'This QR code has expired. Scan the code on the teacher''s screen again.',
                                'title', v_event.title);
    end if;
    return jsonb_build_object('ok', false, 'code', 'invalid_qr',
                              'message', 'Invalid QR code.');
  end if;

  if v_event.status <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'closed',
                              'message', 'This event is closed.', 'title', v_event.title);
  end if;
  if v_event.start_time is not null and now() < v_event.start_time then
    return jsonb_build_object('ok', false, 'code', 'not_started',
                              'message', 'Event has not started yet.', 'title', v_event.title);
  end if;
  if v_event.end_time is not null and now() > v_event.end_time then
    return jsonb_build_object('ok', false, 'code', 'ended',
                              'message', 'Event has already ended.', 'title', v_event.title);
  end if;

  -- Course eligibility (only when the event targets specific programs).
  if cardinality(v_event.target_programs) > 0 then
    select program into v_program from public.profiles where id = v_uid;
    if v_program is null then
      return jsonb_build_object('ok', false, 'code', 'profile_incomplete',
                                'message', 'Add your program in your profile first.',
                                'title', v_event.title);
    end if;
    if not (v_program = any (v_event.target_programs)) then
      return jsonb_build_object('ok', false, 'code', 'not_eligible',
                                'message', 'This event is only for '
                                           || array_to_string(v_event.target_programs, ', ')
                                           || ' students.',
                                'title', v_event.title);
    end if;
  end if;

  begin
    insert into public.attendance (student_id, event_id)
    values (v_uid, v_event.id)
    returning status into v_status;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'duplicate',
                              'message', 'Already registered for this event.',
                              'title', v_event.title);
  end;

  return jsonb_build_object(
    'ok', true, 'code', 'ok', 'title', v_event.title, 'status', v_status,
    'message', case when v_status = 'late'
                    then 'Attendance recorded, but you were marked LATE.'
                    else 'Attendance recorded!' end
  );
end;
$$;

create or replace function public.get_event_stats(p_event_id uuid)
returns jsonb
language plpgsql security definer set search_path = public stable
as $$
declare
  v_event    public.events%rowtype;
  v_expected integer;
  v_present  integer;
  v_late     integer;
  v_absent   integer;
begin
  select * into v_event from public.events where id = p_event_id;

  if v_event.id is null
     or not ((v_event.created_by = auth.uid() and public.is_staff()) or public.is_admin()) then
    return jsonb_build_object('ok', false, 'code', 'forbidden',
                              'message', 'You cannot view this event.');
  end if;

  with expected as (
    select p.id from public.profiles p
    where p.role = 'student'
      and (cardinality(v_event.target_programs) = 0
           or p.program = any (v_event.target_programs))
  )
  select
    (select count(*) from expected),
    (select count(*) from expected e
       where not exists (select 1 from public.attendance a
                         where a.event_id = v_event.id and a.student_id = e.id))
  into v_expected, v_absent;

  select count(*) filter (where status = 'present'),
         count(*) filter (where status = 'late')
    into v_present, v_late
    from public.attendance where event_id = v_event.id;

  return jsonb_build_object(
    'ok', true,
    'expected', v_expected,
    'present',  v_present,
    'late',     v_late,
    'absent',   v_absent
  );
end;
$$;

create or replace function public.get_admin_analytics()
returns jsonb
language plpgsql security definer set search_path = public stable
as $$
declare
  v_result jsonb;
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Admins only.');
  end if;

  with ev as (
    select e.id, e.title, e.event_code, e.start_time, e.target_programs
    from public.events e
    where e.start_time is not null and e.start_time <= now()
  ),
  st as (
    select id, program from public.profiles where role = 'student'
  ),
  elig as (   -- every (event, student) pair that was expected to attend
    select ev.id as event_id, st.id as student_id, st.program
    from ev
    join st on cardinality(ev.target_programs) = 0 or st.program = any (ev.target_programs)
  ),
  att as (
    select a.event_id, a.student_id, a.status, st.program
    from public.attendance a
    join ev on ev.id = a.event_id
    left join st on st.id = a.student_id
  ),
  per_event as (
    select ev.id, ev.title, ev.event_code, ev.start_time,
           (select count(*) from elig where elig.event_id = ev.id)                        as expected,
           (select count(*) from att  where att.event_id = ev.id)                         as attended,
           (select count(*) from att  where att.event_id = ev.id and att.status = 'late')  as late
    from ev
  ),
  per_program as (
    select pr.code as program,
           (select count(*) from elig where elig.program = pr.code)                     as expected,
           (select count(*) from att  where att.program = pr.code)                      as attended,
           (select count(*) from att  where att.program = pr.code and att.status = 'late') as late
    from public.programs pr
  )
  select jsonb_build_object(
    'ok', true,
    'totals', (
      select jsonb_build_object(
        'students', (select count(*) from st),
        'events',   count(*),
        'expected', coalesce(sum(expected), 0),
        'attended', coalesce(sum(attended), 0),
        'late',     coalesce(sum(late), 0))
      from per_event),
    'by_program', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'program', program, 'expected', expected,
               'attended', attended, 'late', late) order by program), '[]'::jsonb)
      from per_program),
    'top_events', (
      select coalesce(jsonb_agg(t order by rn), '[]'::jsonb)
      from (
        select row_number() over (order by attended::numeric / expected desc, attended desc) as rn,
               jsonb_build_object('title', title, 'code', event_code, 'start_time', start_time,
                                  'expected', expected, 'attended', attended, 'late', late) as t
        from per_event where expected > 0
        order by rn limit 5
      ) x),
    'trend', (
      select coalesce(jsonb_agg(t order by start_time), '[]'::jsonb)
      from (
        select start_time,
               jsonb_build_object('title', title, 'code', event_code, 'start_time', start_time,
                                  'expected', expected, 'attended', attended, 'late', late) as t
        from per_event
        order by start_time desc limit 8
      ) x)
  ) into v_result;

  return v_result;
end;
$$;

-- 2. Remove the gate functions.
drop function if exists public.record_gate_tap(text, text, real, real, text);
drop function if exists public.gate_identify(text);
drop function if exists public.set_uniform_manual(uuid, uuid, text);
drop function if exists public.remove_card(uuid);
drop function if exists public.cancel_card_enrollment();
drop function if exists public.start_card_enrollment(uuid);
drop function if exists public.gate_select_event(uuid);
drop function if exists public.unset_kiosk_event(uuid);
drop function if exists public.set_kiosk_event(uuid);
drop function if exists public.gate_resolve_event(uuid);
drop function if exists public.event_is_ongoing(public.events);
drop function if exists public.normalize_rfid(text);

-- 3. Remove the gate tables (also removes them from Realtime).
drop table if exists public.gate_settings;
drop table if exists public.uniform_checks;
drop table if exists public.student_cards;

-- 4. Remove the added columns.
alter table public.attendance drop constraint if exists attendance_method_check;
alter table public.attendance drop column if exists method;
alter table public.events drop constraint if exists events_checkin_mode_check;
alter table public.events drop column if exists kiosk_on;
alter table public.events drop column if exists checkin_mode;

commit;

select 'Gate changes removed' as result,
       (select count(*) from information_schema.tables
         where table_schema = 'public'
           and table_name in ('student_cards', 'uniform_checks', 'gate_settings')) as gate_tables_left;
