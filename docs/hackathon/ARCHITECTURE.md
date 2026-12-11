# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Phone["Mobile app (Expo / React Native + TypeScript)"]
    UI["Screens<br/>app/ (login, register, tabs)"]
    LIB["Logic<br/>lib/ (auth, events, attendance,<br/>analytics, realtime, QR)"]
    STORE[("SecureStore<br/>session tokens")]
    UI --> LIB
    LIB --> STORE
  end

  subgraph Supabase
    AUTH["Auth<br/>email + password"]
    API["REST / RPC API<br/>(anon key + user JWT)"]
    DB[("PostgreSQL<br/>tables + RLS +<br/>functions + triggers")]
    RT["Realtime<br/>change feed"]
    AUTH --> DB
    API --> DB
    DB --> RT
  end

  LIB -- "sign in / sign up" --> AUTH
  LIB -- "queries + RPC calls" --> API
  RT -- "attendance / events changed" --> LIB
```

- **The app only holds the public (anon) key.** Every request also carries the signed-in user's token, and the database decides what that user may read or change (Row Level Security). The secret service key is never in the app or the repo.
- **Business rules live in the database**, not only in the app: attendance can only be recorded through the `record_attendance()` function, which does every check in one place. Changing the app cannot skip them.
- **The kiosk** (`gate/`) is a laptop with a webcam running a FastAPI server, plus an ESP32 + RC522 card reader. It talks to Supabase with a secret service key that exists only on that laptop (`gate/.env`). See [RFID_KIOSK.md](RFID_KIOSK.md) for its flow.
- **Live updates** use Supabase Realtime: when an `attendance` or `events` row changes, open screens get a message and reload (`lib/realtime.ts`, `useRealtimeRefresh`).

## Code layout

| Folder / file | Purpose |
|---|---|
| `app/login.tsx`, `app/register.tsx` | Sign in / sign up (role, program, major) |
| `app/(tabs)/index.tsx` | Role-based Home (student / teacher / admin dashboards, pull to refresh) |
| `app/(tabs)/scan.tsx` | Student camera scanner (camera only, no gallery import) + full-screen result |
| `app/(tabs)/events.tsx` | Student events grouped as Happening now / Coming up / Past, with eligibility badges |
| `app/(tabs)/teacher.tsx` | Event form (target programs), Live / Upcoming / Past event lists, rotating QR and projector mode, approval waiting screen |
| `app/(tabs)/history.tsx` | Student history / teacher live panel (Expected · Present · Late · Absent) |
| `app/(tabs)/admin.tsx` | Users (approve teachers), events, records, Insights (analytics) |
| `app/(tabs)/profile.tsx` | Profile, program picker, "complete your profile" |
| `lib/useRotatingQR.ts` | Fetches a fresh QR token every 15 s and runs the countdown |
| `lib/attendance.ts` | Record attendance, history, live counts, missing students |
| `lib/analytics.ts` | Admin analytics |
| `lib/smartChecks.ts` | Rule-based flags computed from the analytics (thresholds in one place, no AI model) |
| `lib/liveCounts.ts` | Live Present / Late / Absent counts and the recent check-in feed (first name + last initial) |
| `lib/home.ts`, `lib/useLoad.ts` | Data for the role-based Home screens, shared loading hook |
| `lib/events.ts`, `lib/profiles.ts`, `lib/admin.ts`, `lib/programs.ts` | Data access + program list |
| `lib/cards.ts` | Register, replace and remove a student's ID card; read card status |
| `components/` | Reusable UI: projector QR (`FullscreenQRModal`, `CountdownRing`, `LiveCounts`), `ScanResultCard`, `SmartChecks`, `AnalyticsPanel`, `TextField`, chip pickers |
| `components/ui/`, `components/home/`, `constants/theme.ts` | Shared Card / Badge / StatCard / Skeleton / EmptyState / FadeIn plus Button, SegmentedControl, FilterSheet, StatusPill and the floating TabBar, the three Home screens, and design tokens |
| `supabase/schema.sql` | The whole database: tables, constraints, triggers, RLS, functions (safe to re-run) |
| `supabase/tests/hackathon-v2-checks.sql` | 24 automated database checks (roll back after running) |
| `supabase/seed/` | Demo data (`demo-seed.sql`, `demo-seed-flags.sql`, `demo-seed-gate.sql`) + script to remove it |
| `supabase/gate/gate-schema.sql` | Kiosk tables, columns and functions (run after `schema.sql`); `rollback.sql` removes them |
| `supabase/tests/gate-checks.sql` | 58 automated checks for the kiosk rules |
| `gate/` | Kiosk: `backend/` (FastAPI + YOLOv8), `frontend/` (local dashboard), `firmware/` (ESP32 sketch), `scripts/`, `models/` |

## Rotating QR — how one check-in works

```mermaid
sequenceDiagram
  participant T as Teacher phone
  participant DB as Supabase database
  participant S as Student phone

  loop every 15 seconds
    T->>DB: get_event_qr(event code)
    DB-->>T: token = HMAC(secret, current 15-s window), expires_at
    Note over T: QR shows {event, token}<br/>"New code in 15s"
  end

  S->>T: camera reads the QR
  S->>DB: record_attendance(event code, token)
  DB->>DB: token = current or previous window?
  DB->>DB: open? started? not ended? right program? not a duplicate?
  DB-->>S: ok / late / expired / not_eligible / duplicate / ...
  DB-->>T: Realtime: new attendance row
  Note over T: Present +1, Absent −1
```

- The **secret** is stored in `event_secrets`, a table no app user can read. Only database functions use it.
- A **token** is the first 32 hex characters of `HMAC-SHA256(secret, window)`, where `window = floor(unix time / 15)`. The database accepts the current and previous window (about 15–30 s). A token from up to 10 minutes ago is answered with a clear "expired" message instead of "invalid".
- "Regenerate QR" replaces the secret, so every earlier token stops working immediately.

## Why these choices

| Choice | Reason |
|---|---|
| Supabase instead of a custom backend | Auth, database, security rules and realtime in one service; fits a small team and short deadline |
| Checks inside one database function | One place to read and defend; the app can't bypass it |
| Server-computed QR tokens | The phone showing the QR never learns the secret, so it can't be copied to make future codes |
| No offline scanning | A short-lived token must be checked against the server's clock |

## RFID kiosk: how one tap works

```mermaid
sequenceDiagram
  participant R as ESP32 + RC522
  participant K as Kiosk laptop (FastAPI + webcam + YOLOv8)
  participant DB as Supabase database
  participant T as Teacher phone

  R->>K: card id + X-Gate-Key
  K->>DB: gate_identify(card)
  DB-->>K: student + kiosk event
  K->>K: 3-second countdown (anti-proxy)
  K->>K: 10 webcam frames, YOLOv8 vote
  K->>DB: record_gate_tap(card, result)
  DB-->>K: attendance recorded + uniform saved
  K-->>R: LEDs and buzzer
  DB-->>T: Realtime: new attendance row
```

- `gate_identify` and `record_gate_tap` can be called only with the secret service key, which stays on the kiosk laptop.
- Only the result (compliant / non-compliant, confidence, seconds) goes to the database; camera snapshots stay on the laptop for 7 days.
