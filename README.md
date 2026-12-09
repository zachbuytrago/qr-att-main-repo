# ITEX TapIn: Smart QR Campus Attendance System

A mobile app that records school-event attendance with **rotating QR codes**.
Teachers create events for chosen programs and show a QR that changes every
15 seconds; students scan it with the camera; everyone sees live results.
Built by team **ITEX** (CCS, Consolatrix College of Toledo City) for SmartScan
Hackathon 2026, as an upgrade of our Part 1 QR attendance project.

**Stack:** Expo (React Native, expo-router, TypeScript) · Supabase (Auth,
PostgreSQL, Row Level Security, Realtime, database functions) · expo-camera

More detail for the judges lives in [`docs/hackathon/`](docs/hackathon/README.md)
(architecture, database, event flow, security, testing).

---

## Features

| Role | What they can do |
|---|---|
| **Student** | Sign up with program (BSIT, BSHM, BSEntrep, BPED, BEED, BSED + major), see events for their program, scan the live QR, get a full-screen result (present / late / error), view history, rate and missed events |
| **Teacher** (after admin approval) | Create, edit, close and reopen events for chosen programs, show the rotating QR, open **projector mode** with live Present / Late / Absent counts, see who is still missing |
| **Admin** | Approve teachers, manage users, events and attendance records, see campus-wide analytics and **smart checks** |

Highlights:

- **Rotating QR.** The code is an HMAC token computed by the database for the
  current 15-second window; a screenshot stops working within about 30 seconds.
  The secret never reaches any phone.
- **Course-based events.** `target_programs` limits an event to some programs;
  the database rejects students from other programs.
- **Live counts and absent tracking.** Expected / Present / Late / Absent update
  through Supabase Realtime. Students who never scan are counted absent after
  the event.
- **Projector mode.** Fullscreen QR with a countdown ring, giant live counts and
  a "just checked in" feed that shows only first name and last initial.
- **Smart checks.** Rule-based flags on the admin analytics (low attendance,
  late-heavy programs, falling trend). Plain rules on the phone, not an AI model.
- **Role-based Home**, grouped and searchable long lists (events, history,
  users), full-screen color-coded scan results, and a shared design system.
- **Late detection** with a per-event grace period, set by the server clock.
- **Password reset** with an emailed code, and email confirmation on sign-up.

---

## How attendance works

1. A teacher creates an event. The database creates a random secret for it,
   stored in a table no app user can read.
2. The teacher's phone asks `get_event_qr(event_code)` every 15 seconds and
   shows the QR (`{event, token}`) with a countdown.
3. A student scans it. The app calls one function,
   `record_attendance(event_code, token)`.
4. The function checks, in order: signed in → student → event exists → token is
   from the current or previous window → event open → inside its time window →
   student's program allowed → not a duplicate. It inserts the row; a trigger
   stamps the time and sets `present` / `late`.
5. The student sees a full-screen green, amber or red result.

Students have **no direct INSERT permission** on `attendance`, so these checks
cannot be skipped by calling the API directly.

---

## Project structure

```
app/
  _layout.tsx            Root layout; routes guarded by login state
  login.tsx  register.tsx  forgot-password.tsx
  (tabs)/
    index.tsx            Role-based Home
    events.tsx           Student: events (Now / Coming up / Past)
    scan.tsx             Student: camera scanner (camera only)
    history.tsx          Student history / teacher live attendance
    teacher.tsx          Teacher & admin: events, rotating QR, projector mode
    admin.tsx            Admin: users, events, records, Insights
    profile.tsx          Profile, sign out
components/              FullscreenQRModal, CountdownRing, LiveCounts, ScanResultCard,
                         SmartChecks, AnalyticsPanel, TextField, Header, ...
  ui/  home/             Card, Badge, StatCard, Skeleton, ... and the three Home screens
constants/               colors.ts, theme.ts (design tokens)
lib/
  supabase.ts  auth.ts  role.ts  profiles.ts  programs.ts
  events.ts  attendance.ts  admin.ts  analytics.ts   Data access
  useRotatingQR.ts  qr.ts  liveCounts.ts  smartChecks.ts  home.ts
  realtime.ts  useLoad.ts  validation.ts  format.ts
supabase/
  schema.sql             Tables, constraints, triggers, RLS, functions (safe to re-run)
  seed/                  Demo data and a script to remove it
  tests/                 24 automated database checks
docs/hackathon/          Architecture, database, event flow, security, testing
```

---

## Database

Defined in [`supabase/schema.sql`](supabase/schema.sql), which is safe to re-run.

| Table | Purpose |
|---|---|
| `profiles` | One row per user: name, email, role, approval status, student number, section, program, major |
| `programs` | The allowed program codes |
| `events` | Title, code, venue, times, status, grace minutes, `target_programs` |
| `attendance` | One scan: student, event, time, status; **unique (student_id, event_id)** |
| `event_secrets` | The QR secret per event (not readable by app users) |

Key functions and triggers: `handle_new_user` (sign-up creates a student or a
pending teacher, never an admin), `protect_profile_role` (only admins change
role/approval; program is locked once set), `get_event_qr`, `record_attendance`,
`rotate_event_secret`, `get_event_stats`, `get_admin_analytics`,
`set_attendance_status`, and the `is_admin` / `is_staff` helpers used by the
policies. See [`docs/hackathon/DATABASE.md`](docs/hackathon/DATABASE.md).

---

## Security

- **Authentication:** Supabase Auth; the session lives in SecureStore; sign-out clears it.
- **Authorization:** Row Level Security on every table. Hiding a tab is only a convenience.
- **No self-promotion:** sign-up accepts only student or teacher; teachers start
  pending; only admins change roles.
- **Attendance integrity:** server-side function, unique constraint, server-set time and status.
- **Anti-screenshot:** rotating HMAC token, camera-only scanning.
- **Credentials:** only the public anon key is in the app (`.env`, not committed).
  Never put the service-role key in this project.

Full list: [`docs/hackathon/SECURITY.md`](docs/hackathon/SECURITY.md).

---

## Setup

**Requirements:** Node.js LTS, a Supabase project, and an Android device with a
development build or the installed preview build.

1. **Install**
   ```bash
   npm install
   ```
2. **Environment**: copy `.env.example` to `.env` and fill in your project's
   values (Supabase → Project Settings → API):
   ```
   EXPO_PUBLIC_SUPABASE_URL=...
   EXPO_PUBLIC_SUPABASE_ANON_KEY=...
   ```
3. **Database**: Supabase → SQL Editor, paste all of `supabase/schema.sql`, run it.
4. **Auth settings** (Supabase → Authentication):
   - URL Configuration → **Site URL:** `qr-attendance://login`
   - URL Configuration → **Redirect URLs:** add `qr-attendance://**`
   - Email Templates → **Reset Password** must include `{{ .Token }}` so the emailed code works.
5. **First admin**: register in the app, then in the SQL Editor:
   ```sql
   update public.profiles set role = 'admin' where email = 'you@example.com';
   ```
   Teachers register themselves and wait for an admin to approve them in the Admin tab.
6. **Demo data (optional)**: run `supabase/seed/demo-seed.sql`, then
   `supabase/seed/demo-seed-flags.sql`. Remove it all with `supabase/seed/remove-demo-seed.sql`.
7. **Run**
   ```bash
   npx expo start -c
   ```

**Installable Android build:** `.env` is git-ignored, so EAS cannot see it.
Add the two variables to EAS first, then build:
```bash
eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_URL --value <url> --visibility plaintext
eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <anon key> --visibility plaintext
eas build --platform android --profile preview
```

---

## Known limitations

- A rotating QR stops remote sharing, but a friend scanning for someone in the
  same room on that person's logged-in phone is still possible.
- "Expected" uses each student's current program.
- No offline mode: short-lived tokens must be checked against the server clock.
- Smart checks are fixed rules, not machine learning.
- RFID tap-in and uniform checking are planned for a later phase and are not
  part of this build.
