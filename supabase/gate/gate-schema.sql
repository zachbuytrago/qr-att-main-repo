-- ============================================================
-- ITEX TapIn: RFID kiosk + uniform compliance (Phase G1)
--
-- Run in the Supabase SQL editor AFTER supabase/schema.sql.
-- Safe to re-run. Only ADDS things; existing app behaviour is unchanged
-- (old events become check-in mode "both", old attendance becomes "qr").
-- Undo everything with supabase/gate/rollback.sql.
--
-- What it adds
--   * student_cards              student's ID card UID (UPPERCASE hex, e.g. F907039E)
--   * events.checkin_mode        'qr' | 'kiosk' | 'both' (default 'both')
--   * attendance.method          'qr' | 'rfid'
--   * uniform_checks             one row per uniform result (kiosk camera or teacher)
--   * gate_settings              the kiosk event + pending card registration
--   * functions for the app      set_kiosk_event, start_card_enrollment,
--                                cancel_card_enrollment, remove_card,
--                                set_uniform_manual
--   * functions for the kiosk    gate_identify, record_gate_tap
--                                (service role only: the laptop's secret key)
--   * record_attendance          new answer 'kiosk_only'
--   * get_event_stats / get_admin_analytics   uniform numbers
-- ============================================================

-- ------------------------------------------------------------
-- 1. COLUMNS
-- ------------------------------------------------------------
alter table public.events     add column if not exists checkin_mode text not null default 'both';
-- Teachers switch the kiosk on per event (several events can be on at once).
-- The kiosk dashboard picks which ONE of them card taps count for (gate_settings.kiosk_event_id).
alter table public.events     add column if not exists kiosk_on boolean not null default false;
alter table public.attendance add column if not exists method text not null default 'qr';

alter table public.events drop constraint if exists events_checkin_mode_check;
alter table public.events add constraint events_checkin_mode_check
  check (checkin_mode in ('qr', 'kiosk', 'both'));

alter table public.attendance drop constraint if exists attendance_method_check;
alter table public.attendance add constraint attendance_method_check
  check (method in ('qr', 'rfid'));

-- ------------------------------------------------------------
-- 2. TABLES
-- ------------------------------------------------------------
-- One ID card per student. Kept out of profiles on purpose: a card UID is
-- what a cloned card copies, so only admins (and the student, for their
-- own card) can read it. Teachers never see UIDs.
create table if not exists public.student_cards (
  student_id uuid primary key references auth.users (id) on delete cascade,
  rfid_uid   text not null unique,
  linked_by  uuid references auth.users (id) on delete set null,
  linked_at  timestamptz not null default now(),
  constraint student_cards_uid_check check (rfid_uid ~ '^[0-9A-F]{8,20}$')
);

-- One row per uniform result. A student can be checked more than once
-- (re-tap after changing shirt, or a teacher correction); the LATEST row
-- per student per event is the one that counts.
-- event_id is null when the tap matched no event (no kiosk event, not
-- eligible, or two events at once): the result is still kept.
create table if not exists public.uniform_checks (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references auth.users (id) on delete cascade,
  event_id    uuid references public.events (id) on delete cascade,
  result      text not null,
  source      text not null default 'kiosk',
  confidence  real,
  seconds     real,
  snapshot    text,            -- file name on the kiosk laptop only; photos never leave it
  marked_by   uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default clock_timestamp(),   -- distinct even within one transaction
  constraint uniform_checks_result_check     check (result in ('compliant', 'noncompliant')),
  constraint uniform_checks_source_check     check (source in ('kiosk', 'teacher')),
  constraint uniform_checks_confidence_check check (confidence is null or confidence between 0 and 1)
);
create index if not exists uniform_checks_event_idx   on public.uniform_checks (event_id, student_id, created_at desc);
create index if not exists uniform_checks_student_idx on public.uniform_checks (student_id, created_at desc);
alter table public.uniform_checks alter column created_at set default clock_timestamp();

-- Exactly one row (id = true): the single kiosk's settings.
create table if not exists public.gate_settings (
  id                  boolean primary key default true,
  kiosk_event_id      uuid references public.events (id) on delete set null,
  kiosk_set_by        uuid references auth.users (id) on delete set null,
  enroll_student_id   uuid references auth.users (id) on delete set null,
  enroll_expires_at   timestamptz,
  enroll_requested_by uuid references auth.users (id) on delete set null,
  updated_at          timestamptz not null default now(),
  constraint gate_settings_single_row check (id)
);
insert into public.gate_settings (id) values (true) on conflict (id) do nothing;

-- Event that was the single kiosk event before multi-event support counts as "kiosk on".
update public.events set kiosk_on = true
 where id = (select kiosk_event_id from public.gate_settings where id) and not kiosk_on;

alter table public.student_cards  enable row level security;
alter table public.uniform_checks enable row level security;
alter table public.gate_settings  enable row level security;

-- ------------------------------------------------------------
-- 3. ROW LEVEL SECURITY
-- No insert/update policies: rows are written only by the functions below.
-- ------------------------------------------------------------
drop policy if exists "Students can view their own card" on public.student_cards;
create policy "Students can view their own card"
  on public.student_cards for select
  using (auth.uid() = student_id);

drop policy if exists "Admins can view all cards" on public.student_cards;
create policy "Admins can view all cards"
  on public.student_cards for select
  using (public.is_admin());

drop policy if exists "Students can view their own uniform checks" on public.uniform_checks;
create policy "Students can view their own uniform checks"
  on public.uniform_checks for select
  using (auth.uid() = student_id);

drop policy if exists "Teachers can view uniform checks for their events" on public.uniform_checks;
create policy "Teachers can view uniform checks for their events"
  on public.uniform_checks for select
  using (
    exists (select 1 from public.events e
            where e.id = uniform_checks.event_id and e.created_by = auth.uid())
  );

drop policy if exists "Admins can view all uniform checks" on public.uniform_checks;
create policy "Admins can view all uniform checks"
  on public.uniform_checks for select
  using (public.is_admin());

drop policy if exists "Admins can delete uniform checks" on public.uniform_checks;
create policy "Admins can delete uniform checks"
  on public.uniform_checks for delete
  using (public.is_admin());

drop policy if exists "Staff can view gate settings" on public.gate_settings;
create policy "Staff can view gate settings"
  on public.gate_settings for select
  using (public.is_staff());

-- ------------------------------------------------------------
-- 4. HELPERS
-- ------------------------------------------------------------
-- "F9 07 03 9e" / "f9:07:03:9e" -> 'F907039E'
create or replace function public.normalize_rfid(p_uid text)
returns text
language sql immutable
as $$
  select nullif(upper(regexp_replace(coalesce(p_uid, ''), '[^0-9A-Fa-f]', '', 'g')), '');
$$;

-- Open, started and not ended (same rules record_attendance uses).
create or replace function public.event_is_ongoing(p_event public.events)
returns boolean
language sql stable
as $$
  select p_event.status = 'open'
     and (p_event.start_time is null or p_event.start_time <= now())
     and (p_event.end_time   is null or now() <= p_event.end_time);
$$;

-- Which event does a card tap by this student count for?
--   1. the kiosk event, if it is ongoing, accepts the kiosk and the student is eligible
--   2. otherwise the ONE ongoing kiosk-enabled event the student is eligible for
-- Returns the event id (or null) and a reason when null:
--   'no_event' | 'not_eligible' | 'ambiguous'
create or replace function public.gate_resolve_event(p_student_id uuid,
                                                     out event_id uuid, out reason text)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_program    text;
  v_kiosk      uuid;
  v_kiosk_live boolean := false;
  v_ids        uuid[];
begin
  select program into v_program from public.profiles where id = p_student_id;
  select kiosk_event_id into v_kiosk from public.gate_settings where id;

  select coalesce(array_agg(e.id), '{}') into v_ids
  from public.events e
  where public.event_is_ongoing(e)
    and e.checkin_mode in ('kiosk', 'both')
    and (cardinality(e.target_programs) = 0
         or (v_program is not null and v_program = any (e.target_programs)));

  if v_kiosk is not null then
    if v_kiosk = any (v_ids) then
      event_id := v_kiosk;
      return;
    end if;
    select public.event_is_ongoing(e) and e.checkin_mode in ('kiosk', 'both')
      into v_kiosk_live from public.events e where e.id = v_kiosk;
  end if;

  if cardinality(v_ids) = 1 then
    event_id := v_ids[1];
  elsif cardinality(v_ids) > 1 then
    reason := 'ambiguous';
  elsif coalesce(v_kiosk_live, false) then
    reason := 'not_eligible';
  else
    reason := 'no_event';
  end if;
end;
$$;

-- ------------------------------------------------------------
-- 5. FUNCTIONS FOR THE APP (signed-in teachers / admins)
-- ------------------------------------------------------------

-- Switch the kiosk ON for an event (several events can be on at the same time).
-- Owner teacher or admin. If no event is selected on the kiosk dashboard yet (or the
-- selected one has ended), this event becomes the selected one; otherwise the choice
-- made on the dashboard is kept. Pass null to clear the dashboard selection.
create or replace function public.set_kiosk_event(p_event_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_sel      public.events%rowtype;
  v_event    public.events%rowtype;
  v_selected boolean := false;
begin
  if not public.is_staff() then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Teachers and admins only.');
  end if;

  if p_event_id is null then
    update public.gate_settings
       set kiosk_event_id = null, kiosk_set_by = auth.uid(), updated_at = now()
     where id;
    return jsonb_build_object('ok', true, 'code', 'cleared', 'message', 'No event is selected on the kiosk now.');
  end if;

  select * into v_event from public.events where id = p_event_id;
  if v_event.id is null
     or not ((v_event.created_by = auth.uid() and public.is_staff()) or public.is_admin()) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'You cannot change this event.');
  end if;
  if v_event.checkin_mode = 'qr' then
    return jsonb_build_object('ok', false, 'code', 'qr_only', 'title', v_event.title,
                              'message', 'This event is QR only. Set its check-in mode to Kiosk or Both first.');
  end if;
  if v_event.status <> 'open' or (v_event.end_time is not null and now() > v_event.end_time) then
    return jsonb_build_object('ok', false, 'code', 'ended', 'title', v_event.title,
                              'message', 'This event is closed or has ended.');
  end if;

  update public.events set kiosk_on = true where id = v_event.id;

  select e.* into v_sel from public.events e
   where e.id = (select kiosk_event_id from public.gate_settings where id);
  if v_sel.id is null
     or not (v_sel.kiosk_on and v_sel.status = 'open' and public.event_is_ongoing(v_sel)) then
    update public.gate_settings
       set kiosk_event_id = v_event.id, kiosk_set_by = auth.uid(), updated_at = now()
     where id;
    v_selected := true;
  elsif v_sel.id = v_event.id then
    v_selected := true;
  end if;

  return jsonb_build_object('ok', true, 'code', 'ok', 'event_id', v_event.id, 'title', v_event.title,
                            'selected', v_selected,
                            'message', case when v_selected
                                 then 'Card taps at the kiosk now count for "' || v_event.title || '".'
                                 else '"' || v_event.title || '" is on. Pick it on the kiosk screen to count card taps for it.' end);
end;
$$;

-- Switch the kiosk OFF for an event. Owner teacher or admin. If it was the selected
-- event, the selection moves to another ongoing kiosk-on event (or is cleared).
create or replace function public.unset_kiosk_event(p_event_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_event public.events%rowtype;
  v_next  uuid;
begin
  if not public.is_staff() then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Teachers and admins only.');
  end if;

  select * into v_event from public.events where id = p_event_id;
  if v_event.id is null
     or not ((v_event.created_by = auth.uid() and public.is_staff()) or public.is_admin()) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'You cannot change this event.');
  end if;

  update public.events set kiosk_on = false where id = v_event.id;

  if (select kiosk_event_id from public.gate_settings where id) = v_event.id then
    select e.id into v_next
      from public.events e
     where e.kiosk_on and e.id <> v_event.id and e.checkin_mode <> 'qr'
       and e.status = 'open' and public.event_is_ongoing(e)
     order by e.start_time desc nulls last
     limit 1;
    update public.gate_settings
       set kiosk_event_id = v_next, kiosk_set_by = auth.uid(), updated_at = now()
     where id;
  end if;

  return jsonb_build_object('ok', true, 'code', 'off', 'event_id', v_event.id, 'title', v_event.title,
                            'message', 'The kiosk is off for "' || v_event.title || '".');
end;
$$;

-- Kiosk dashboard dropdown: choose which kiosk-on event card taps count for
-- (service role only; the kiosk laptop calls it). Pass null to clear.
create or replace function public.gate_select_event(p_event_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_event public.events%rowtype;
begin
  if p_event_id is null then
    update public.gate_settings set kiosk_event_id = null, updated_at = now() where id;
    return jsonb_build_object('ok', true, 'code', 'cleared');
  end if;

  select * into v_event from public.events where id = p_event_id;
  if v_event.id is null or not v_event.kiosk_on or v_event.checkin_mode = 'qr'
     or v_event.status <> 'open' or not public.event_is_ongoing(v_event) then
    return jsonb_build_object('ok', false, 'code', 'not_available',
                              'message', 'That event does not have the kiosk on right now.');
  end if;

  update public.gate_settings set kiosk_event_id = v_event.id, updated_at = now() where id;
  return jsonb_build_object('ok', true, 'code', 'ok', 'event_id', v_event.id, 'title', v_event.title);
end;
$$;

-- Admin: "Register card" for a student. The next unknown card tapped at the
-- kiosk within 30 seconds is linked to that student (replacing an old card).
create or replace function public.start_card_enrollment(p_student_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_name    text;
  v_expires timestamptz := now() + interval '30 seconds';
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Admins only.');
  end if;
  select coalesce(full_name, email) into v_name
    from public.profiles where id = p_student_id and role = 'student';
  if v_name is null then
    return jsonb_build_object('ok', false, 'code', 'not_student', 'message', 'Only students can have a kiosk card.');
  end if;

  update public.gate_settings
     set enroll_student_id = p_student_id, enroll_expires_at = v_expires,
         enroll_requested_by = auth.uid(), updated_at = now()
   where id;
  return jsonb_build_object('ok', true, 'code', 'waiting', 'expires_at', v_expires,
                            'message', 'Tap ' || v_name || '''s card on the kiosk reader now.');
end;
$$;

create or replace function public.cancel_card_enrollment()
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Admins only.');
  end if;
  update public.gate_settings
     set enroll_student_id = null, enroll_expires_at = null,
         enroll_requested_by = null, updated_at = now()
   where id;
  return jsonb_build_object('ok', true, 'code', 'cancelled');
end;
$$;

create or replace function public.remove_card(p_student_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Admins only.');
  end if;
  delete from public.student_cards where student_id = p_student_id;
  return jsonb_build_object('ok', true, 'code', 'removed');
end;
$$;

-- Teacher marks uniform by hand for a student who checked in (e.g. by QR).
create or replace function public.set_uniform_manual(p_event_id uuid, p_student_id uuid, p_result text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (
    select 1 from public.events e
    where e.id = p_event_id
      and ((e.created_by = auth.uid() and public.is_staff()) or public.is_admin())
  ) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'You cannot change this event.');
  end if;
  if p_result is null or p_result not in ('compliant', 'noncompliant') then
    return jsonb_build_object('ok', false, 'code', 'invalid_result', 'message', 'Choose compliant or non-compliant.');
  end if;
  if not exists (select 1 from public.attendance
                 where event_id = p_event_id and student_id = p_student_id) then
    return jsonb_build_object('ok', false, 'code', 'not_attended',
                              'message', 'This student has not checked in to this event.');
  end if;

  insert into public.uniform_checks (student_id, event_id, result, source, marked_by)
  values (p_student_id, p_event_id, p_result, 'teacher', auth.uid());
  return jsonb_build_object('ok', true, 'code', 'ok', 'result', p_result);
end;
$$;

-- ------------------------------------------------------------
-- 6. FUNCTIONS FOR THE KIOSK (service role only)
-- The kiosk laptop calls these with the project's SECRET key, which lives
-- only in gate/.env on that laptop. No app user can call them.
-- ------------------------------------------------------------

-- Step 1 of a tap, BEFORE the camera check:
--   'student'          known card: who it is and which event the tap would count for
--   'card_registered'  unknown card + an admin is registering a card: linked now
--   'card_in_use'      registration pending, but this card belongs to someone else
--   'unregistered'     unknown card, nothing pending
--   'not_student'      card belongs to a teacher/admin account
--   'invalid_uid'      not a card UID
create or replace function public.gate_identify(p_uid text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid    text := public.normalize_rfid(p_uid);
  v_set    public.gate_settings%rowtype;
  v_owner  uuid;
  v_p      public.profiles%rowtype;
  v_event  uuid;
  v_reason text;
  v_title  text;
begin
  if v_uid is null or v_uid !~ '^[0-9A-F]{8,20}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_uid');
  end if;

  select * into v_set from public.gate_settings where id for update;
  select student_id into v_owner from public.student_cards where rfid_uid = v_uid;

  -- Card registration in progress?
  if v_set.enroll_student_id is not null and v_set.enroll_expires_at > now() then
    if v_owner is not null and v_owner <> v_set.enroll_student_id then
      select * into v_p from public.profiles where id = v_owner;
      return jsonb_build_object('ok', false, 'code', 'card_in_use', 'uid', v_uid,
                                'student_id', v_p.id, 'name', coalesce(v_p.full_name, v_p.email));
    end if;

    insert into public.student_cards (student_id, rfid_uid, linked_by)
    values (v_set.enroll_student_id, v_uid, v_set.enroll_requested_by)
    on conflict (student_id) do update
      set rfid_uid = excluded.rfid_uid, linked_by = excluded.linked_by, linked_at = now();

    update public.gate_settings
       set enroll_student_id = null, enroll_expires_at = null,
           enroll_requested_by = null, updated_at = now()
     where id;

    select * into v_p from public.profiles where id = v_set.enroll_student_id;
    return jsonb_build_object('ok', true, 'code', 'card_registered', 'uid', v_uid,
                              'student_id', v_p.id, 'name', coalesce(v_p.full_name, v_p.email));
  end if;

  if v_owner is null then
    return jsonb_build_object('ok', false, 'code', 'unregistered', 'uid', v_uid);
  end if;

  select * into v_p from public.profiles where id = v_owner;
  if v_p.role is distinct from 'student' then
    return jsonb_build_object('ok', false, 'code', 'not_student',
                              'name', coalesce(v_p.full_name, v_p.email));
  end if;

  select r.event_id, r.reason into v_event, v_reason from public.gate_resolve_event(v_p.id) r;
  select title into v_title from public.events where id = v_event;

  return jsonb_build_object(
    'ok', true, 'code', 'student',
    'student_id', v_p.id, 'name', coalesce(v_p.full_name, v_p.email), 'program', v_p.program,
    'event_id', v_event, 'event_title', v_title, 'event_reason', v_reason);
end;
$$;

-- Step 2 of a tap, AFTER the camera check. Records attendance (if the tap
-- matches an event) and the uniform result. 'retry' records attendance but
-- no uniform row (the student taps again).
--   attendance: 'present' | 'late' | 'already' | 'none'
--   reason (when 'none'): 'no_event' | 'not_eligible' | 'ambiguous'
create or replace function public.record_gate_tap(p_uid text, p_result text,
                                                  p_confidence real default null,
                                                  p_seconds real default null,
                                                  p_snapshot text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid    text := public.normalize_rfid(p_uid);
  v_p      public.profiles%rowtype;
  v_event  uuid;
  v_reason text;
  v_title  text;
  v_status text;
begin
  if p_result is null or p_result not in ('compliant', 'noncompliant', 'retry') then
    return jsonb_build_object('ok', false, 'code', 'invalid_result');
  end if;

  select p.* into v_p
    from public.student_cards c join public.profiles p on p.id = c.student_id
   where c.rfid_uid = v_uid;
  if v_p.id is null then
    return jsonb_build_object('ok', false, 'code', 'unregistered', 'uid', v_uid);
  end if;
  if v_p.role is distinct from 'student' then
    return jsonb_build_object('ok', false, 'code', 'not_student');
  end if;

  select r.event_id, r.reason into v_event, v_reason from public.gate_resolve_event(v_p.id) r;

  if v_event is not null then
    select title into v_title from public.events where id = v_event;
    begin
      insert into public.attendance (student_id, event_id, method)
      values (v_p.id, v_event, 'rfid')
      returning status into v_status;
    exception when unique_violation then
      v_status := 'already';
    end;
  else
    v_status := 'none';
  end if;

  if p_result <> 'retry' then
    insert into public.uniform_checks (student_id, event_id, result, source,
                                       confidence, seconds, snapshot)
    values (v_p.id, v_event, p_result, 'kiosk',
            least(greatest(p_confidence, 0), 1), p_seconds, left(p_snapshot, 200));
  end if;

  return jsonb_build_object(
    'ok', true, 'code', 'recorded',
    'student_id', v_p.id, 'name', coalesce(v_p.full_name, v_p.email), 'program', v_p.program,
    'event_id', v_event, 'event_title', v_title, 'reason', v_reason,
    'attendance', v_status, 'uniform', p_result);
end;
$$;

-- ------------------------------------------------------------
-- 7. UPDATED EXISTING FUNCTIONS (same as schema.sql plus the gate parts)
--    record_attendance: new 'kiosk_only' answer, returns checkin_mode
--    get_event_stats:   via_card, checkin_mode, uniform counts
--    get_admin_analytics: uniform_checked / uniform_compliant
-- ------------------------------------------------------------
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

  -- Kiosk-only events: attendance is taken by tapping the ID card at the kiosk.
  if v_event.checkin_mode = 'kiosk' then
    return jsonb_build_object('ok', false, 'code', 'kiosk_only',
                              'message', 'This event uses the kiosk. Tap your ID card at the kiosk to check in.',
                              'title', v_event.title);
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
    'checkin_mode', v_event.checkin_mode,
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
  v_card     integer;
  v_ok_uni   integer;
  v_bad_uni  integer;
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
         count(*) filter (where status = 'late'),
         count(*) filter (where method = 'rfid')
    into v_present, v_late, v_card
    from public.attendance where event_id = v_event.id;

  -- Uniform: latest check per attendee (kiosk or teacher). Attendees with
  -- no check are "not checked" (never counted as non-compliant).
  with latest as (
    select distinct on (u.student_id) u.result
    from public.uniform_checks u
    join public.attendance a on a.event_id = u.event_id and a.student_id = u.student_id
    where u.event_id = v_event.id
    order by u.student_id, u.created_at desc
  )
  select count(*) filter (where result = 'compliant'),
         count(*) filter (where result = 'noncompliant')
    into v_ok_uni, v_bad_uni
    from latest;

  return jsonb_build_object(
    'ok', true,
    'expected', v_expected,
    'present',  v_present,
    'late',     v_late,
    'absent',   v_absent,
    'via_card', v_card,
    'checkin_mode', v_event.checkin_mode,
    'uniform', jsonb_build_object(
      'compliant',    v_ok_uni,
      'noncompliant', v_bad_uni,
      'not_checked',  v_present + v_late - v_ok_uni - v_bad_uni)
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
  uni as (   -- latest uniform check per (event, student), started events only
    select distinct on (u.event_id, u.student_id) u.event_id, u.student_id, u.result, st.program
    from public.uniform_checks u
    join ev on ev.id = u.event_id
    left join st on st.id = u.student_id
    order by u.event_id, u.student_id, u.created_at desc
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
           (select count(*) from att  where att.program = pr.code and att.status = 'late') as late,
           (select count(*) from uni  where uni.program = pr.code)                      as uniform_checked,
           (select count(*) from uni  where uni.program = pr.code and uni.result = 'compliant') as uniform_compliant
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
        'late',     coalesce(sum(late), 0),
        'uniform_checked',   (select count(*) from uni),
        'uniform_compliant', (select count(*) from uni where result = 'compliant'))
      from per_event),
    'by_program', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'program', program, 'expected', expected,
               'attended', attended, 'late', late,
               'uniform_checked', uniform_checked,
               'uniform_compliant', uniform_compliant) order by program), '[]'::jsonb)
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

-- ------------------------------------------------------------
-- 8. PERMISSIONS
-- ------------------------------------------------------------
-- Table access for the app's signed-in role. Newer Supabase projects do not
-- grant new tables automatically, so it is explicit here. Row Level
-- Security (section 3) still decides which rows each user can see.
-- Writes happen only through the functions below, so no insert/update.
grant select         on public.student_cards  to authenticated;
grant select, delete on public.uniform_checks to authenticated;
grant select         on public.gate_settings  to authenticated;
grant all on public.student_cards, public.uniform_checks, public.gate_settings to service_role;

revoke all on function public.set_kiosk_event(uuid)                 from public, anon;
revoke all on function public.unset_kiosk_event(uuid)               from public, anon;
revoke all on function public.start_card_enrollment(uuid)           from public, anon;
revoke all on function public.cancel_card_enrollment()              from public, anon;
revoke all on function public.remove_card(uuid)                     from public, anon;
revoke all on function public.set_uniform_manual(uuid, uuid, text)  from public, anon;
grant execute on function public.set_kiosk_event(uuid)                to authenticated;
grant execute on function public.unset_kiosk_event(uuid)              to authenticated;
grant execute on function public.start_card_enrollment(uuid)          to authenticated;
grant execute on function public.cancel_card_enrollment()             to authenticated;
grant execute on function public.remove_card(uuid)                    to authenticated;
grant execute on function public.set_uniform_manual(uuid, uuid, text) to authenticated;

-- Kiosk-only functions: nobody but the service role (kiosk laptop).
revoke all on function public.gate_identify(text)                           from public, anon, authenticated;
revoke all on function public.record_gate_tap(text, text, real, real, text) from public, anon, authenticated;
revoke all on function public.gate_resolve_event(uuid)                      from public, anon, authenticated;
revoke all on function public.gate_select_event(uuid)                       from public, anon, authenticated;
grant execute on function public.gate_identify(text)                           to service_role;
grant execute on function public.record_gate_tap(text, text, real, real, text) to service_role;
grant execute on function public.gate_resolve_event(uuid)                      to service_role;
grant execute on function public.gate_select_event(uuid)                       to service_role;

-- ------------------------------------------------------------
-- 9. REALTIME (the app updates live when the kiosk records something)
-- ------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['uniform_checks', 'gate_settings', 'student_cards'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ============================================================
-- END OF GATE SCHEMA
-- ============================================================
