# Event Flow (Event → Handler → Action → Result)

The app is event-driven: a user action, a timer, the camera, or a database change fires an event; a handler reacts; the action talks to Supabase; the screen shows the result.

| # | Event | Handler (file) | Action | Result |
|---|---|---|---|---|
| 1 | User presses **Sign In** | `handleLogin` (`app/login.tsx`) | Validate email/password → `signIn()` → Supabase Auth | Session saved in SecureStore → tabs open. On failure a plain message ("Wrong email or password.") |
| 2 | User presses **Sign Up** | `handleRegister` (`app/register.tsx`) | Check fields, program (+ BSED major) → `signUp()` with role/program as metadata → `handle_new_user` trigger | Student account ready; teacher account saved as **pending** |
| 3 | Admin taps **Approve teacher** | `handleSetApproval` (`app/(tabs)/admin.tsx`) | `setUserApproval()` → `protect_profile_role` trigger confirms caller is admin | Pending pill disappears; teacher gets the event form |
| 4 | Teacher presses **Save** on the event form | `handleSubmit` (`app/(tabs)/teacher.tsx`) | `createEvent()` → RLS checks approved staff → triggers create the QR secret and clean `target_programs` | Event card appears ("For: BSIT"); QR shown; other screens refresh via Realtime |
| 5 | **15-second QR timer** runs out | `useRotatingQR` timer (`lib/useRotatingQR.ts`) | `getEventQr()` → `get_event_qr()` computes a new HMAC token | New QR drawn; countdown resets to 15 s (also in fullscreen) |
| 6 | **Camera detects a QR code** | `handleBarcodeScanned` (`app/(tabs)/scan.tsx`) | `registerAttendance()` → `record_attendance()` runs all checks → inserts a row | Full-screen green "You're checked in!" (or amber "Checked in, but late") with the event name and time recorded; "Done, scan another" returns to the camera |
| 7 | **Expired / screenshot QR** is scanned | `handleBarcodeScanned` → `record_attendance()` | Token is not from the current/previous window but matches an older one | Amber "QR code expired — scan the live code on the teacher's screen"; nothing saved |
| 8 | **Duplicate attendance** detected | `record_attendance()` | Insert hits `unique (student_id, event_id)` | "Already checked in"; no second row |
| 9 | Student from the **wrong program** scans | `record_attendance()` eligibility check | Student's program not in `target_programs` | Red "Not for your program — This event is only for BSIT students." |
| 10 | **Database record inserted** (any scan) | Supabase Realtime → `useRealtimeRefresh` (`lib/realtime.ts`) | Screen's `load()` runs; live panel calls `get_event_stats()` + missing students | Teacher's Present +1 / Not yet −1 with no tap; admin Insights refresh |
| 11 | Teacher **closes the event** (status changes) | `handleToggleStatus` (`app/(tabs)/teacher.tsx`) | `setEventStatus('closed')` → Realtime | Badge shows Closed; later scans get "Event closed"; "Not yet" becomes **Absent** |
| 12 | Teacher taps **Regenerate QR** | `handleRegenerateQR` (`app/(tabs)/teacher.tsx`) | `rotate_event_secret()` replaces the secret; hook refetches | Every older code stops working immediately |
| 13 | Student with no program taps **Choose** on the banner | `startEditingDetails` → `handleSaveDetails` (`app/(tabs)/profile.tsx`) | `updateProfile()` with program; trigger locks it afterwards | Banner disappears; program shown read-only |
| 14 | Teacher opens **fullscreen QR** (projector mode) | `FullscreenQRModal` + `useLiveCounts` (`app/(tabs)/teacher.tsx`, `lib/liveCounts.ts`) | Subscribes to `attendance` changes, reads `get_event_stats()` and the last 3 check-ins | Big QR with countdown ring; Present / Late / Absent counts and a "Just checked in" feed ("Maria S.") update by themselves; closes only with ✕ |
| 15 | Admin opens **Insights** | `AnalyticsPanel` → `runSmartChecks` (`lib/smartChecks.ts`) | `get_admin_analytics()` then rules run on the phone | Smart checks card lists flags (low attendance, late-heavy, falling trend) or "No issues found" |
| 16 | User presses **Sign Out** | `handleSignOut` (`app/(tabs)/profile.tsx`) | `signOut()` clears the Supabase session and SecureStore | Back to the login screen |
| 17 | Teacher picks a **check-in method** on the event form | `handleSubmit` (`app/(tabs)/teacher.tsx`) | `createEvent()` / `updateEvent()` with `checkin_mode` (qr / kiosk / both) | Event card shows the method; a kiosk-only event answers QR scans with "Check in at the kiosk" |
| 18 | Teacher taps **Use kiosk** | `setKioskEvent` (`lib/events.ts`) | `set_kiosk_event()` stores the event in `gate_settings` | Button shows "Kiosk on"; the kiosk dashboard names the event |
| 19 | Admin taps **Register card** on a student | `startCardEnrollment` (`lib/cards.ts`, `app/(tabs)/admin.tsx`) | `start_card_enrollment()` opens a 30-second window; the next tap is saved by `gate_identify` | One long green blink on the reader; "Card registered" in the app |
| 20 | Student **taps an ID card** at the kiosk | ESP32 sketch → `/trigger` (`gate/backend/main.py`) | `gate_identify` → 10 webcam frames → YOLOv8 vote → `record_gate_tap` | Reader: 2 green chirps (in uniform) or 3 red buzzes (not in uniform); attendance recorded as `rfid`; Realtime updates the teacher's screen |
| 21 | Same card is tapped **again** | `record_gate_tap` | Attendance already exists, so only the newest uniform result is added | "Already checked in"; no second attendance row |
| 22 | Teacher taps **mark uniform** on a student | `setUniformManual` (`lib/attendance.ts`) | `set_uniform_manual()` saves a teacher result | Uniform pill changes to In uniform / Not in uniform |
