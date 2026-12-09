-- ============================================================
-- QR-ATT — CONSOLIDATED SCHEMA (final state, includes hardening)
-- Sections
--   1. Tables
--   2. Columns added over time (no-op on a fresh install)
--   3. Constraints
--   4. Helper functions
--   5. Triggers
--   6. Row Level Security policies
--   7. QR secret + record_attendance() RPC
--   8. Realtime
-- ============================================================

-- ------------------------------------------------------------
-- 1. TABLES
-- ------------------------------------------------------------

-- Academic programs (lookup). Referenced by profiles.program and
-- events.target_programs.
create table if not exists public.programs (
  code text primary key,
  name text not null,
  has_majors boolean not null default false
);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'student',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  event_code text not null unique,
  title text not null,
  start_time timestamptz,
  end_time timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  scanned_at timestamptz not null default now(),
  unique (student_id, event_id)
);

create table if not exists public.event_secrets (
  event_id uuid primary key references public.events (id) on delete cascade,
  secret text not null
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);

alter table public.programs       enable row level security;
alter table public.profiles       enable row level security;
alter table public.events         enable row level security;
alter table public.attendance     enable row level security;
alter table public.event_secrets  enable row level security;

-- ------------------------------------------------------------
-- 2. COLUMNS ADDED OVER TIME (no-op if they already exist)
-- ------------------------------------------------------------
alter table public.events
  add column if not exists venue text,
  add column if not exists description text,
  add column if not exists status text not null default 'open',
  add column if not exists grace_minutes integer not null default 15;

alter table public.attendance
  add column if not exists status text not null default 'present';

alter table public.profiles
  add column if not exists student_number text,
  add column if not exists section text,
  add column if not exists program text;

-- hackathon-v2: majors (BSED), teacher approval, event targeting
alter table public.profiles
  add column if not exists major text,
  add column if not exists approval_status text not null default 'approved';

alter table public.events
  add column if not exists target_programs text[] not null default '{}';

insert into public.programs (code, name, has_majors) values
  ('BSIT',     'BS Information Technology',          false),
  ('BSHM',     'BS Hospitality Management',          false),
  ('BSEntrep', 'BS Entrepreneurship',                false),
  ('BPED',     'Bachelor of Physical Education',     false),
  ('BEED',     'Bachelor of Elementary Education',   false),
  ('BSED',     'Bachelor of Secondary Education',    true)
on conflict (code) do update
  set name = excluded.name, has_majors = excluded.has_majors;

-- Clean old free-text program values so the foreign key can be added:
-- match codes ignoring case/spaces, clear anything else (those users get
-- the "complete your profile" step in the app).
update public.profiles p
   set program = pr.code
  from public.programs pr
 where p.program is not null
   and p.program <> pr.code
   and lower(btrim(p.program)) = lower(pr.code);

update public.profiles
   set program = null
 where program is not null
   and program not in (select code from public.programs);

update public.profiles
   set major = null
 where major is not null
   and (program is distinct from 'BSED'
        or major not in ('English', 'Mathematics', 'Science'));

-- ------------------------------------------------------------
-- 3. CONSTRAINTS
-- ------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('student', 'teacher', 'admin'));

alter table public.events drop constraint if exists events_status_check;
alter table public.events add constraint events_status_check
  check (status in ('open', 'closed'));

alter table public.events drop constraint if exists events_grace_minutes_check;
alter table public.events add constraint events_grace_minutes_check
  check (grace_minutes >= 0);

alter table public.events drop constraint if exists events_time_order_check;
alter table public.events add constraint events_time_order_check
  check (start_time is null or end_time is null or end_time > start_time) not valid;

alter table public.events drop constraint if exists events_title_check;
alter table public.events add constraint events_title_check
  check (char_length(btrim(title)) between 1 and 120) not valid;

alter table public.attendance drop constraint if exists attendance_status_check;
alter table public.attendance add constraint attendance_status_check
  check (status in ('present', 'late'));

alter table public.profiles drop constraint if exists profiles_program_fkey;
alter table public.profiles add constraint profiles_program_fkey
  foreign key (program) references public.programs (code) on update cascade;

-- Major only for BSED, and only one of the three BSED majors.
-- (BSED students must pick one: enforced at sign-up and in the app.)
alter table public.profiles drop constraint if exists profiles_major_check;
alter table public.profiles add constraint profiles_major_check
  check (major is null
         or (program = 'BSED' and major in ('English', 'Mathematics', 'Science')));

alter table public.profiles drop constraint if exists profiles_approval_status_check;
alter table public.profiles add constraint profiles_approval_status_check
  check (approval_status in ('pending', 'approved', 'rejected'));

create index if not exists profiles_program_idx on public.profiles (program);
create index if not exists attendance_event_id_idx on public.attendance (event_id);
create index if not exists events_created_by_idx   on public.events (created_by);

-- ------------------------------------------------------------
-- 4. HELPER FUNCTIONS (SECURITY DEFINER avoids RLS recursion)
-- ------------------------------------------------------------
create or replace function public.my_role()
returns text
language sql security definer set search_path = public stable
as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_admin()
returns boolean
language sql security definer set search_path = public stable
as $$
  select coalesce(public.my_role() = 'admin', false);
$$;

-- Staff = teacher or admin whose account is approved.
-- A newly registered teacher stays 'pending' (no staff powers) until an
-- admin approves them.
create or replace function public.is_staff()
returns boolean
language sql security definer set search_path = public stable
as $$
  select coalesce(
    (select role in ('teacher', 'admin') and approval_status = 'approved'
       from public.profiles where id = auth.uid()),
    false);
$$;

-- ------------------------------------------------------------
-- 5. TRIGGERS
-- ------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_meta    jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  -- Only 'student' or 'teacher' can come from sign-up. 'admin' (or anything
  -- else) is ignored: admins are set by hand in Supabase.
  v_role    text  := case when v_meta->>'role' = 'teacher' then 'teacher' else 'student' end;
  v_program text;
  v_major   text;
begin
  if v_role = 'student' then
    select code into v_program
      from public.programs
     where lower(code) = lower(btrim(v_meta->>'program'));

    if v_program = 'BSED' and v_meta->>'major' in ('English', 'Mathematics', 'Science') then
      v_major := v_meta->>'major';
    end if;
  end if;

  insert into public.profiles (id, email, full_name, role, program, major, approval_status)
  values (
    new.id,
    new.email,
    left(btrim(v_meta->>'full_name'), 100),
    v_role,
    v_program,
    v_major,
    case when v_role = 'teacher' then 'pending' else 'approved' end
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.protect_profile_role()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    if new.role is distinct from old.role then
      if not public.is_admin() then
        raise exception 'Only administrators can change roles.' using errcode = '42501';
      end if;
      if old.role = 'admin' and new.role <> 'admin'
         and (select count(*) from public.profiles where role = 'admin') <= 1 then
        raise exception 'You cannot remove the last administrator.' using errcode = '42501';
      end if;
    end if;

    if not public.is_admin() then
      if new.approval_status is distinct from old.approval_status then
        raise exception 'Only administrators can approve accounts.' using errcode = '42501';
      end if;
      -- Program/major can be filled in once (complete profile), but not
      -- switched later, so a student cannot change program to get into an event.
      if old.program is not null and new.program is distinct from old.program then
        raise exception 'Your program can only be changed by an administrator.' using errcode = '42501';
      end if;
      if old.major is not null and new.major is distinct from old.major then
        raise exception 'Your major can only be changed by an administrator.' using errcode = '42501';
      end if;
    end if;

    new.id := old.id;
    new.email := old.email;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists protect_profile_role on public.profiles;
create trigger protect_profile_role
  before update on public.profiles
  for each row execute procedure public.protect_profile_role();

create or replace function public.set_attendance_status()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_start timestamptz;
  v_grace integer;
begin
  select start_time, grace_minutes into v_start, v_grace
  from public.events where id = new.event_id;

  new.scanned_at := now();

  if v_start is not null and now() > v_start + make_interval(mins => v_grace) then
    new.status := 'late';
  else
    new.status := 'present';
  end if;
  return new;
end;
$$;

drop trigger if exists set_attendance_status on public.attendance;
create trigger set_attendance_status
  before insert on public.attendance
  for each row execute procedure public.set_attendance_status();

create or replace function public.create_event_secret()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.event_secrets (event_id) values (new.id)
  on conflict (event_id) do nothing;
  return new;
end;
$$;

drop trigger if exists create_event_secret on public.events;
create trigger create_event_secret
  after insert on public.events
  for each row execute procedure public.create_event_secret();

insert into public.event_secrets (event_id)
select id from public.events
on conflict (event_id) do nothing;

-- events.target_programs: drop duplicates, reject unknown program codes.
-- An empty array means "All programs".
create or replace function public.validate_event_targets()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.target_programs := array(
    select distinct t from unnest(coalesce(new.target_programs, '{}')) t order by t
  );
  if exists (
    select 1 from unnest(new.target_programs) t
    where t not in (select code from public.programs)
  ) then
    raise exception 'Unknown program in target programs.' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists validate_event_targets on public.events;
create trigger validate_event_targets
  before insert or update of target_programs on public.events
  for each row execute procedure public.validate_event_targets();

-- ------------------------------------------------------------
-- 6. ROW LEVEL SECURITY POLICIES
-- ------------------------------------------------------------

-- ---- programs ------------------------------------------------
-- Read-only lookup list. Anyone may read it (the sign-up screen needs it
-- before the user has an account). No insert/update/delete policies:
-- only the SQL editor (service role) changes programs.
drop policy if exists "Programs are readable by everyone" on public.programs;
create policy "Programs are readable by everyone"
  on public.programs for select
  using (true);

-- ---- profiles ------------------------------------------------
drop policy if exists "Profiles are viewable by owner" on public.profiles;
create policy "Profiles are viewable by owner"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Admins can view all profiles" on public.profiles;
create policy "Admins can view all profiles"
  on public.profiles for select
  using (public.is_admin());

drop policy if exists "Teachers can view profiles of their attendees" on public.profiles;
create policy "Teachers can view profiles of their attendees"
  on public.profiles for select
  using (
    exists (
      select 1
      from public.attendance a
      join public.events e on e.id = a.event_id
      where a.student_id = profiles.id
        and e.created_by = auth.uid()
    )
  );

-- Lets the live panel list who is still missing: an approved teacher can
-- read the students their own events are meant for.
drop policy if exists "Staff can view students targeted by their events" on public.profiles;
create policy "Staff can view students targeted by their events"
  on public.profiles for select
  using (
    profiles.role = 'student'
    and public.is_staff()
    and exists (
      select 1 from public.events e
      where e.created_by = auth.uid()
        and (cardinality(e.target_programs) = 0
             or profiles.program = any (e.target_programs))
    )
  );

drop policy if exists "Users can insert their own profile" on public.profiles;

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "Admins can update all profiles" on public.profiles;
create policy "Admins can update all profiles"
  on public.profiles for update
  using (public.is_admin())
  with check (public.is_admin());

-- ---- events --------------------------------------------------
drop policy if exists "Events are readable by any authenticated user" on public.events;
create policy "Events are readable by any authenticated user"
  on public.events for select
  using (auth.uid() is not null);

drop policy if exists "Admins can view all events" on public.events;

drop policy if exists "Users can insert events" on public.events;
drop policy if exists "Teachers and admins can insert events" on public.events;
create policy "Teachers and admins can insert events"
  on public.events for insert
  with check (auth.uid() = created_by and public.is_staff());

drop policy if exists "Users can update their own events" on public.events;
create policy "Users can update their own events"
  on public.events for update
  using (auth.uid() = created_by and public.is_staff())
  with check (auth.uid() = created_by and public.is_staff());

drop policy if exists "Admins can update all events" on public.events;
create policy "Admins can update all events"
  on public.events for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete events" on public.events;
create policy "Admins can delete events"
  on public.events for delete
  using (public.is_admin());

-- ---- attendance ----------------------------------------------
drop policy if exists "Students can view their own attendance" on public.attendance;
create policy "Students can view their own attendance"
  on public.attendance for select
  using (auth.uid() = student_id);

drop policy if exists "Teachers can view attendance for their events" on public.attendance;
create policy "Teachers can view attendance for their events"
  on public.attendance for select
  using (
    exists (
      select 1 from public.events e
      where e.id = attendance.event_id and e.created_by = auth.uid()
    )
  );

drop policy if exists "Admins can view all attendance" on public.attendance;
create policy "Admins can view all attendance"
  on public.attendance for select
  using (public.is_admin());

drop policy if exists "Students can insert their own attendance" on public.attendance;

drop policy if exists "Admins can update all attendance" on public.attendance;
create policy "Admins can update all attendance"
  on public.attendance for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete attendance" on public.attendance;
create policy "Admins can delete attendance"
  on public.attendance for delete
  using (public.is_admin());

-- ---- event_secrets -------------------------------------------
-- No policies at all: with RLS on, no app user can read a secret.
-- Only the SECURITY DEFINER functions below (get_event_qr,
-- record_attendance) use it, and only rotating tokens leave the database.
drop policy if exists "Creators and admins can read event secrets" on public.event_secrets;

-- ------------------------------------------------------------
-- 7. ROTATING QR + record_attendance(): the ONLY way to record attendance
--
-- The QR shown by the teacher holds a token, not the event secret:
--   token = HMAC-SHA256(secret, window)   window = 15-second time slot
-- A token is accepted for the current and the previous window (about
-- 15-30 seconds), so a screenshot sent to a friend stops working quickly.
-- ------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;

create or replace function public.qr_period()
returns integer
language sql immutable
as $$ select 15 $$;

create or replace function public.qr_window(p_at timestamptz default now())
returns bigint
language sql stable
as $$ select floor(extract(epoch from p_at) / public.qr_period())::bigint $$;

create or replace function public.qr_token(p_secret text, p_window bigint)
returns text
language sql immutable set search_path = public, extensions
as $$
  select left(encode(extensions.hmac(p_window::text, p_secret, 'sha256'), 'hex'), 32);
$$;

-- Teacher/admin: get the token to show right now.
create or replace function public.get_event_qr(p_event_code text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_event  public.events%rowtype;
  v_secret text;
  v_win    bigint := public.qr_window();
begin
  select * into v_event from public.events where event_code = p_event_code;

  if v_event.id is null
     or not ((v_event.created_by = auth.uid() and public.is_staff()) or public.is_admin()) then
    return jsonb_build_object('ok', false, 'code', 'forbidden',
                              'message', 'You cannot show the QR code for this event.');
  end if;

  insert into public.event_secrets (event_id) values (v_event.id)
  on conflict (event_id) do nothing;
  select secret into v_secret from public.event_secrets where event_id = v_event.id;

  return jsonb_build_object(
    'ok',         true,
    'event_code', v_event.event_code,
    'token',      public.qr_token(v_secret, v_win),
    'period',     public.qr_period(),
    'expires_at', to_timestamp((v_win + 1) * public.qr_period())
  );
end;
$$;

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

create or replace function public.rotate_event_secret(p_event_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (
    select 1 from public.events e
    where e.id = p_event_id
      and ((e.created_by = auth.uid() and public.is_staff()) or public.is_admin())
  ) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;

  update public.event_secrets
     set secret = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
   where event_id = p_event_id;
end;
$$;

-- Live counts for one event: Expected / Present / Late / Absent.
-- Expected = students whose program is targeted (all students if the
-- event is for all programs). Absent = expected students with no scan.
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

-- Admin analytics (campus-wide). Only events that have already started
-- count. "Expected" = students whose program the event targeted (all
-- students for an all-programs event), based on current student programs.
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

revoke all on function public.get_admin_analytics() from public, anon;
grant execute on function public.get_admin_analytics() to authenticated;

revoke all on function public.qr_token(text, bigint) from public, anon, authenticated;

revoke all on function public.record_attendance(text, text) from public, anon;
grant execute on function public.record_attendance(text, text) to authenticated;
revoke all on function public.rotate_event_secret(uuid) from public, anon;
grant execute on function public.rotate_event_secret(uuid) to authenticated;
revoke all on function public.get_event_qr(text) from public, anon;
grant execute on function public.get_event_qr(text) to authenticated;
revoke all on function public.get_event_stats(uuid) from public, anon;
grant execute on function public.get_event_stats(uuid) to authenticated;

-- ------------------------------------------------------------
-- 8. REALTIME (RLS still applies to what each user receives)
-- ------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['attendance', 'events', 'profiles'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------
-- 9. TABLE ACCESS (Data API grants)
-- Newer Supabase projects do not give new tables to the app roles
-- automatically, so the app got "permission denied". Every table has Row
-- Level Security on and the policies in section 6 decide which rows a user
-- can see or change; these grants only let the request reach those policies.
-- event_secrets has no policy, so signed-in users still read zero rows.
-- ------------------------------------------------------------
grant select on public.programs to anon;   -- sign-up screen lists programs before login
grant select, insert, update, delete
  on public.programs, public.profiles, public.events,
     public.attendance, public.event_secrets
  to authenticated;
grant all
  on public.programs, public.profiles, public.events,
     public.attendance, public.event_secrets
  to service_role;

-- ============================================================
-- END OF SCHEMA
-- ============================================================
