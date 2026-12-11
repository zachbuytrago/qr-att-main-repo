# Security Implementation

| Requirement | How it is done | Where |
|---|---|---|
| **Authentication** | Supabase Auth (email + password, passwords hashed by Supabase); strong-password rules at sign-up | `lib/auth.ts`, `lib/validation.ts` |
| **Secure session handling** | Session tokens stored in the phone's encrypted SecureStore; auto-refresh only while the app is open | `lib/supabase.ts` |
| **Proper logout** | `signOut()` ends the server session and clears local storage | `lib/auth.ts` |
| **Role-based authorization** | Roles checked by the database (`is_admin()`, `is_staff()`); the app only hides screens for convenience | `supabase/schema.sql` §4, §6 |
| **No self-promotion** | Sign-up accepts only `student` or `teacher`; teachers start **pending**; only admins change role/approval; last admin can't be removed | `handle_new_user`, `protect_profile_role` |
| **Database access protection** | Row Level Security on every table. Students see only their own attendance; teachers see only their own events' attendance and targeted students; admins see all | `supabase/schema.sql` §6 |
| **Protected database operations** | Attendance can't be inserted directly — only through `record_attendance()`; functions check the caller first; `anon` can't call them | §7 |
| **Anti-screenshot QR** | Token = HMAC-SHA256(secret, 15-s window); valid ~15–30 s; secret stored in a table nobody can read | `get_event_qr`, `record_attendance`, `event_secrets` |
| **Course eligibility** | Program checked inside `record_attendance()`; students can't change their program once set | `record_attendance`, `protect_profile_role` |
| **Duplicate prevention** | `unique (student_id, event_id)` constraint | `attendance` table |
| **Closed / not started / ended events** | Checked in `record_attendance()` using the server clock | §7 |
| **Late detection can't be faked** | Time and status set by a trigger from the server clock, not the phone | `set_attendance_status` |
| **Input validation** | App: email, password, student number, section length, required program/major. Database: check constraints (role, status, title length, time order, program foreign key, major rule, target programs) | `app/*`, §3 |
| **Credentials** | Only the public anon key (in `.env`, git-ignored). No service-role key anywhere in the app or repo. Git history checked: no real keys were ever committed | `.gitignore`, `.env.example` |
| **Screenshot import blocked** | The scanner reads only the live camera; the gallery import was removed (the rotating QR is still the real defence) | `app/(tabs)/scan.tsx` |
| **Privacy on the projector** | The live feed shows first name and last initial only; counts are aggregates | `lib/liveCounts.ts` |
| **Smart checks stay on the phone** | Rule-based flags are computed from analytics the admin already loads; nothing is sent to an AI service | `lib/smartChecks.ts` |
| **Demo data isolation** | Seed accounts have no password (can't sign in) and are clearly marked; one script removes them | `supabase/seed/` (`demo-seed.sql`, `demo-seed-flags.sql`, `remove-demo-seed.sql`) |
| **Kiosk (RFID + uniform camera)** | Taps need a shared `X-Gate-Key`; dashboard and video are local to the kiosk laptop; the Supabase secret key lives only in `gate/.env`; snapshots stay on the laptop and are deleted after 7 days; card ids sit in a table teachers cannot read; the dashboard (full names) is reachable only from the kiosk laptop; a 3-second countdown after each tap (`TAP_DELAY_S`) makes it harder to hold up a photo of a uniform | `gate/backend/main.py`, `supabase/gate/gate-schema.sql`, `docs/hackathon/RFID_KIOSK.md` |

## What we tested
See [TESTING.md](TESTING.md): 24 automated database checks cover the QR and account rules (wrong role, old tokens, reading secrets, changing your own program/role/approval), and 58 more cover the kiosk rules (cards, kiosk event, uniform results, who can read card ids).

## Known limits (said openly in the pitch)
- A rotating QR blocks *remote* proxy attendance, but not a friend scanning on someone else's logged-in phone in the room.
- Teachers of an "All programs" event can see the list of all students (needed for the Absent list).
