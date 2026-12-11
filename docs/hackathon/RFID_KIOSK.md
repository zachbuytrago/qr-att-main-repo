# RFID + Uniform Kiosk (dual check-in)

Students check in to an event two ways, and both land in the same attendance list:

| Way | Where | Attendance | Uniform |
|---|---|---|---|
| **Rotating QR** | Student's phone, Scan tab | Recorded | **Not checked** (never penalized) |
| **ID card tap** | Kiosk (laptop + webcam + ESP32 reader) | Recorded, tagged **Card** | **In uniform** / **Not in uniform** from the camera |

A teacher can mark any checked-in student's uniform by hand, and a later card tap adds the uniform result to the same attendance (no duplicate record).

## How a tap works

```
ESP32 + RC522 --Wi-Fi: card id + X-Gate-Key--> gate/backend (FastAPI + webcam + YOLOv8)
                                                    |  1. gate_identify(card)      who is it? (or registering a card)
                                                    |  2. 3-second countdown,      polo >= 70% -> compliant,
                                                    |     then 10 webcam frames    civilian >= 50% -> non-compliant, else retry
                                                    |  3. record_gate_tap(...)     attendance + uniform result
                                                    v
                                   Supabase (service_role key lives only on the laptop)
                                                    |
                    TapIn app: teacher/admin sheets, student History, Admin Insights (live)
```

The reader answers with LEDs and a buzzer: 2 green chirps = in uniform, 3 red buzzes = not in uniform, green/red blips = retry,
red short-short-long = unregistered card, 1 long green = card registered, 2 red = card refused, both + long beep = Wi-Fi/server/key problem.

## Rules (all enforced in the database, `supabase/gate/gate-schema.sql`)

- **Check-in method per event:** QR only / Kiosk only / QR + Kiosk (default). Kiosk-only events refuse QR scans ("Check in at the kiosk").
- **Kiosk event:** a teacher taps *Use kiosk* on an event; several events can have the kiosk on at the same time. The dropdown next to "Card taps count for" on the kiosk dashboard picks which one card taps count for (with only one kiosk-on event it is picked automatically). If none is picked and exactly one eligible event is ongoing, that one is used.
- **Card registration:** an admin taps *Register card* on a student, then taps the card within 30 seconds. One card per student, one student per card. Cards can be replaced or removed.
- **Late/present** follows the event's grace period, same as QR.
- **Retry** (nothing clear on camera) still records attendance but saves no uniform result.
- **Unknown or not-eligible taps** record nothing.

## Privacy and security

| Control | Detail |
|---|---|
| Anti-proxy delay | After a card tap the camera waits 3 seconds (`TAP_DELAY_S`, shown as a countdown on the dashboard) and only then takes its 10 frames. The student has to stand in front of the camera for that time, so a friend cannot show a picture of a uniform at the moment of the tap. |
| Camera images stay local | Snapshots are saved only on the kiosk laptop and deleted after 7 days (`SNAPSHOT_DAYS`). Only the result (compliant / non-compliant, confidence, seconds) goes to the database. |
| Dashboard is private | Live video, logs and the dashboard answer only to the kiosk laptop itself unless `GATE_ALLOW_LAN_DASHBOARD=1`. |
| Taps need a shared secret | The ESP32 sends `X-Gate-Key`; without it (or with a wrong one) the kiosk answers 401. If no key is configured it refuses all taps (503). |
| Service key stays on the laptop | The Supabase secret key is only in `gate/.env` (git-ignored). The phone app still has only the public key. |
| Wi-Fi password stays off git | `firmware/uniform_gate/secrets.h` is git-ignored; `secrets.example.h` is committed. |
| Card ids are separate and masked | Card UIDs are in their own table that teachers cannot read; the dashboard and logs show only the last 4 characters. |
| Names on screen | The kiosk dashboard shows the full name; it is only reachable from the kiosk laptop. The projector feed in the app shows first name + last initial only. |
| Row-level security | Students see only their own card and uniform results; teachers see uniform results of their own events; admins see all. |

Limits to say openly: a borrowed ID card can be tapped by someone else (the camera checks the uniform, not the face); the uniform model (YOLOv8) can misjudge in poor light, which is why uncertain cases return *retry* instead of guessing.

## Setup and running

See [`gate/README.md`](../../gate/README.md). Short version: run `supabase/schema.sql` then `supabase/gate/gate-schema.sql`, fill in `gate/.env` and `secrets.h`, then in `gate/` run `uvicorn backend.main:app --host 0.0.0.0 --port 8000` and open `http://localhost:8000`.
If `schema.sql` is ever re-run, run `gate-schema.sql` again right after (it replaces three functions with their kiosk-aware versions). Demo data: `supabase/seed/demo-seed-gate.sql` (after `demo-seed.sql`).

## Demo script (about 2 minutes)

1. Teacher app: open the live event, tap **Use kiosk**. Kiosk dashboard shows "Card taps count for: <event>" (a dropdown when several events have the kiosk on).
2. Student A scans the rotating QR on their phone: checked in, uniform **Not checked**.
3. Student B taps their ID in front of the camera in a polo: green chirps, projector shows "In uniform · Attendance recorded".
4. Student C taps in a civilian shirt: red buzzes, "Not in uniform", still counted present.
5. Teacher History sheet: Card/QR tags and uniform badges; mark Student A's uniform by hand.
6. Admin Insights: uniform compliance by program and a Smart check.

## Tests

- Database: `supabase/tests/gate-checks.sql` (58 checks; ends with `RESULT: 58/58 checks passed`).
- Kiosk backend: tested during development against the real database functions with a stand-in camera and model (access rules, wrong key, unknown card, card registration, compliant / non-compliant / retry, repeat tap, busy, database down, snapshot cleanup). Those test scripts are not stored in this repo; on the real hardware use the checklist below.
- Hardware and app: checklist P25 to P34 in [TESTING.md](TESTING.md).

## Rollback

`supabase/gate/rollback.sql` restores the three original functions and removes the kiosk tables and columns. The `demo-v1` tag and `main` branch contain the app exactly as it was before this feature.
