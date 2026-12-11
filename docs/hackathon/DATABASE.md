# Database Design

PostgreSQL on Supabase. Everything is defined in [`supabase/schema.sql`](../../supabase/schema.sql), which can be re-run safely.

## ERD

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : "has"
  PROGRAMS   ||--o{ PROFILES : "student belongs to"
  AUTH_USERS ||--o{ EVENTS : "creates"
  EVENTS     ||--|| EVENT_SECRETS : "has QR secret"
  EVENTS     ||--o{ ATTENDANCE : "records"
  AUTH_USERS ||--o{ ATTENDANCE : "student checks in"
  PROGRAMS   }o--o{ EVENTS : "target_programs (array)"

  AUTH_USERS {
    uuid id PK
    text email
    text encrypted_password
  }
  PROFILES {
    uuid id PK, FK
    text email
    text full_name
    text role "student | teacher | admin"
    text approval_status "pending | approved | rejected"
    text student_number
    text section
    text program FK
    text major "BSED only"
  }
  PROGRAMS {
    text code PK "BSIT, BSHM, ..."
    text name
    boolean has_majors
  }
  EVENTS {
    uuid id PK
    text event_code UK
    text title
    timestamptz start_time
    timestamptz end_time
    text venue
    text description
    text status "open | closed"
    int grace_minutes
    text_array target_programs "empty = all"
    uuid created_by FK
  }
  EVENT_SECRETS {
    uuid event_id PK, FK
    text secret
  }
  ATTENDANCE {
    uuid id PK
    uuid student_id FK
    uuid event_id FK
    timestamptz scanned_at
    text status "present | late"
  }
```

## Tables

| Table | Purpose | Key rules |
|---|---|---|
| `auth.users` | Supabase login accounts (passwords hashed by Supabase) | — |
| `profiles` | One row per user: role, approval, program, student details | `role` check; `program` → `programs.code`; `major` only for BSED; created automatically at sign-up |
| `programs` | The 6 programs | Read-only for app users |
| `events` | School events | `status` open/closed; end after start; title 1–120 chars; `target_programs` must be real codes (empty = all) |
| `event_secrets` | One random secret per event for the rotating QR | **No app user can read it** |
| `attendance` | Check-ins | `unique (student_id, event_id)` = no duplicates; `status` present/late |

Relationships: deleting a user deletes their profile and attendance; deleting an event deletes its secret and attendance.

## Database functions (RPC)

| Function | Who may call | What it does |
|---|---|---|
| `record_attendance(code, token)` | Students | The **only** way to record attendance. Checks: signed in → student → valid & current token (else `expired`/`invalid_qr`) → open → started → not ended → program allowed (`not_eligible` / `profile_incomplete`) → insert (or `duplicate`) |
| `get_event_qr(code)` | Event's approved teacher, admins | Returns the current rotating token and when it expires |
| `rotate_event_secret(event_id)` | Event's teacher, admins | Replaces the secret ("Regenerate QR") |
| `get_event_stats(event_id)` | Event's teacher, admins | Expected / Present / Late / Absent |
| `get_admin_analytics()` | Admins | Totals, by-program rates, top events, trend |
| `is_admin()`, `is_staff()`, `my_role()` | (used by security rules) | Role checks; `is_staff` also requires an approved account |
| `qr_token(secret, window)` | Nobody directly | HMAC used inside the functions above |

## Triggers

| Trigger | When | Does |
|---|---|---|
| `handle_new_user` | New sign-up | Creates the profile; accepts only `student`/`teacher` (teacher = pending); validates program/major |
| `protect_profile_role` | Profile update | Only admins change role or approval; program/major can't be changed by the student once set; last admin can't be removed |
| `set_attendance_status` | New attendance row | Uses the server clock: `present`, or `late` after start + grace minutes |
| `create_event_secret` | New event | Creates its QR secret |
| `validate_event_targets` | Event insert/update | Removes duplicate programs, rejects unknown ones |

## RFID kiosk additions

Defined in [`supabase/gate/gate-schema.sql`](../../supabase/gate/gate-schema.sql) (run after `schema.sql`; `rollback.sql` undoes it).

| Change | Purpose | Key rules |
|---|---|---|
| `events.checkin_mode` | How students may check in | `qr`, `kiosk` or `both` (default); kiosk-only events refuse QR scans |
| `events.kiosk_on` | A teacher switched the kiosk on for this event | Several events can be on at once; the kiosk dashboard picks which one card taps count for |
| `attendance.method` | How the check-in happened | `qr` or `rfid` |
| `student_cards` | One ID card per student | Card id (`rfid_uid`) is unique; students see only their own, admins see all, teachers see none |
| `uniform_checks` | Uniform results | `compliant` or `noncompliant`; source `kiosk` or `teacher`; the latest row per student per event counts; no photos stored here |
| `gate_settings` | The single kiosk's settings | Exactly one row: the event picked on the kiosk dashboard and the card-enrollment window (30 s) |

| Function | Who may call | What it does |
|---|---|---|
| `gate_identify(uid)` | Kiosk only (service key) | Finds the student for a card, or completes a pending card registration |
| `record_gate_tap(uid, result, ...)` | Kiosk only (service key) | Records attendance as `rfid` and saves the uniform result; a repeat tap adds no second attendance row |
| `set_kiosk_event(event_id)` | Teacher of that event, admins | Switches the kiosk on for the event (other events stay on); it becomes the selected event if none is |
| `unset_kiosk_event(event_id)` | Teacher of that event, admins | Switches the kiosk off for the event; the selection moves to another kiosk-on event if there is one |
| `gate_select_event(event_id)` | Kiosk only (service key) | The dashboard dropdown: chooses which kiosk-on event card taps count for |
| `start_card_enrollment(student_id)`, `cancel_card_enrollment()`, `remove_card(student_id)` | Admins | Register, cancel or remove a student's card |
| `set_uniform_manual(event_id, student_id, result)` | Teacher of that event, admins | Marks uniform by hand |

`record_attendance`, `get_event_stats` and `get_admin_analytics` were extended: `record_attendance` can answer `kiosk_only`, and the stats include uniform numbers.
