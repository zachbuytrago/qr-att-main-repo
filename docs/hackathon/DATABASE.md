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
