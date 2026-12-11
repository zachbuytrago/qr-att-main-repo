# Testing Results

## 1. Automated database checks

Script: [`supabase/tests/hackathon-v2-checks.sql`](../../supabase/tests/hackathon-v2-checks.sql). It creates test users and events, runs every check as the right kind of user, prints a report, then rolls everything back (nothing is left in the database).

**Result (Dec 8, 2026): 24 / 24 passed.**

| # | Check | Expected | Result |
|---|---|---|---|
| 1 | Sign-up with role = admin | Becomes student | ✅ Pass |
| 2 | Sign-up as teacher | Role teacher, status pending | ✅ Pass |
| 3 | Sign-up with program "bsit" | Saved as BSIT | ✅ Pass |
| 4 | Event with duplicate target programs | Duplicates removed | ✅ Pass |
| 5 | Event with unknown program | Rejected | ✅ Pass |
| 6 | Scan with current token | `ok` | ✅ Pass |
| 7 | Same student scans again | `duplicate` | ✅ Pass |
| 8 | Token ~45 s old | `expired` | ✅ Pass |
| 9 | Old static QR (secret itself) | `expired` | ✅ Pass |
| 10 | Random token | `invalid_qr` | ✅ Pass |
| 11 | Scan a closed event | `closed` | ✅ Pass |
| 12 | Student reads `event_secrets` | 0 rows | ✅ Pass |
| 13 | Student changes own program | Blocked | ✅ Pass |
| 14 | Student changes own approval status | Blocked | ✅ Pass |
| 15 | Student changes own role | Blocked | ✅ Pass |
| 16 | Student calls `get_event_qr` | Refused | ✅ Pass |
| 17 | BSHM student scans BSIT-only event | `not_eligible` | ✅ Pass |
| 18 | Student with no program scans targeted event | `profile_incomplete` | ✅ Pass |
| 19 | Pending teacher creates an event | Blocked | ✅ Pass |
| 20 | Pending teacher scans | `forbidden` | ✅ Pass |
| 21 | Approved teacher gets QR token | Matches current window | ✅ Pass |
| 22 | Live stats | expected = present + late + absent | ✅ Pass |
| 23 | Teacher sees targeted BSIT student | Visible | ✅ Pass |
| 24 | Teacher sees untargeted BSHM student | Hidden | ✅ Pass |

## 2. Phone tests (installed app or dev build, two phones)

Fill in during testing: ✅ pass · ❌ fail (+ note).

| # | Scenario | Steps | Expected | Result | Tester |
|---|---|---|---|---|---|
| P1 | Rotating QR | Teacher opens Show QR | Code changes every 15 s with countdown | | |
| P2 | Live scan | Student scans the live QR | "You're checked in!" | | |
| P3 | Screenshot | Photograph or screenshot the QR, wait ~40 s, scan the old image with the camera from a second screen | "QR code expired" | | |
| P4 | Late | Scan after start + grace minutes | "Checked in, but late" | | |
| P5 | Duplicate | Scan the same event again | "Already checked in" | | |
| P6 | Wrong program | BSHM student scans BSIT-only event | "Not for your program" | | |
| P7 | No program | Old student without program scans targeted event | "Complete your profile" + Go to Profile | | |
| P8 | Closed event | Close event, then scan | "Event closed" | | |
| P9 | Student sign-up | BSED without major | "Please choose your major." | | |
| P10 | Teacher sign-up | Register as teacher | "Waiting for Approval" | | |
| P11 | Approval | Admin approves teacher | Teacher sees event form | | |
| P12 | Program lock | Save program, reopen Edit | Program read-only | | |
| P13 | Target programs | Create BSIT event | Card shows "For: BSIT"; students see it | | |
| P14 | Live panel | Student scans while teacher watches | Present +1, Not yet −1 without tapping | | |
| P15 | Absent | Close event, reopen panel | "Not yet" becomes "Absent" | | |
| P16 | Analytics | Admin → Insights (with seed data) | Rates by program, top events, trend | | |
| P17 | Login errors | Wrong password | "Wrong email or password." | | |
| P18 | Logout | Sign out | Back to login; tabs not reachable | | |
| P19 | No gallery | Open Scan | Camera only; no "choose from gallery" option | | |
| P20 | Projector mode | Teacher opens fullscreen QR, student scans | Counts rise within a few seconds; "First L." appears in the feed; closes only with ✕ | | |
| P21 | Full-screen result | Scan ok / late / duplicate / wrong program | Full-screen green / amber / red with the right message and buttons | | |
| P22 | Role-based Home | Log in as student, teacher, admin | Each sees its own Home with real numbers | | |
| P23 | Smart checks | Admin → Insights after running both seed scripts | Flags for the weak recent events and falling trend; "No issues found" on clean data | | |
| P24 | Long lists | Open Events, History and Admin users with seed data | Grouped sections, search and "Show more" work | | |

## 2b. RFID kiosk (after running `supabase/gate/gate-schema.sql`)

Automated: `supabase/tests/gate-checks.sql` ends with `RESULT: 58/58 checks passed`.

| # | Test | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| P25 | Kiosk starts | Run uvicorn in `gate/`, open `http://localhost:8000` | Dashboard loads, camera feed shows, `/api/status` has `"gate_key": true` | | |
| P26 | Reader reaches kiosk | Flash ESP32, tap any card | Serial shows `HTTP 404` and red short-short-long (unregistered), not a 503 | | |
| P27 | Register card | Admin → Users → student → Register card, tap card within 30 s | One long green, "Card registered" in app and dashboard | | |
| P28 | Kiosk event | Teacher → event (QR + Kiosk) → Use kiosk | Button shows "Kiosk on"; the dashboard dropdown lists the event | | |
| P28b | Two kiosk events | Turn the kiosk on for two open events, pick each in the dashboard dropdown, tap a card | Both stay "Kiosk on" in the app; the tap counts for the event picked in the dropdown | | |
| P29 | Compliant tap | Stand in polo, tap registered card | Dashboard shows a 3-2-1 countdown, then "checking 1/10"; 2 green chirps; sheet shows Card + In uniform; attendance Present | | |
| P30 | Non-compliant tap | Wear a civilian shirt, tap | 3 red buzzes; sheet shows Not in uniform; still Present | | |
| P31 | Repeat tap | Tap the same card again | No second attendance row; newest uniform result replaces the old one | | |
| P32 | Kiosk-only event | Set event to Kiosk only, scan its QR as a student | "Check in at the kiosk" | | |
| P33 | QR stays Not checked | Check in by QR on a QR + Kiosk event | Sheet shows QR + Not checked; teacher can mark uniform by hand | | |
| P34 | Wrong key | Change GATE_KEY in `secrets.h`, tap | Both LEDs + long beep; serial says wrong GATE_KEY; nothing saved | | |

## 3. Re-running the tests
1. Supabase → SQL Editor → run `supabase/schema.sql` (safe to re-run), then `supabase/gate/gate-schema.sql`.
2. Run `supabase/tests/hackathon-v2-checks.sql`. If asked about RLS, choose **Run without RLS** (it only creates temporary tables).
3. Read the error message at the end: it is the report and ends with `RESULT: n/n checks passed`.
