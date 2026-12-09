# Smart QR Campus Attendance — Hackathon Documentation

SmartScan 2026 · CCS · Team ITEX

| Document | What it covers |
|---|---|
| [README.md](README.md) | System overview, problem → impact, major features (this page) |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the app, database and live updates fit together |
| [DATABASE.md](DATABASE.md) | Database design (ERD), tables, functions and triggers |
| [EVENT_FLOW.md](EVENT_FLOW.md) | Important events as Event → Handler → Action → Result |
| [SECURITY.md](SECURITY.md) | Every security control and where it lives |
| [TESTING.md](TESTING.md) | Automated database checks and phone test results |
| [RFID_KIOSK.md](RFID_KIOSK.md) | Dual check-in: RFID card + uniform camera kiosk alongside the rotating QR |

---

## 1. System overview

A mobile app (Android, built with Expo / React Native) that records school-event attendance with QR codes. It started as each member's Part 1 final project (basic QR attendance) and was extended for the hackathon into a smarter, harder-to-cheat campus attendance system.

Three roles:

| Role | Can do |
|---|---|
| **Student** | Sign up with their program, see events for their program, scan the live QR, see their own history and attendance rate |
| **Teacher** | (after admin approval) Create events for chosen programs, show the rotating QR (with a projector view), watch Expected / Present / Late / Absent live |
| **Admin** | Approve teachers, manage users, events and attendance records, see campus-wide analytics and smart checks |

## 2. Problem → Users → Solution → Technology → Innovation → Impact

| | |
|---|---|
| **Problem** | Roll calls at school events are slow, and QR attendance is easy to cheat: a student sends a photo of the QR to a friend who isn't there. Teachers also can't tell who is *missing* until they count by hand afterward. |
| **Users** | Students (check in), teachers (run events), administrators (campus overview). |
| **Solution** | A QR that changes every 15 seconds, so shared screenshots stop working. Events can be limited to specific programs. Teachers see who is present, late, and still missing in real time. Admins get analytics by program. |
| **Technology** | Expo (React Native + TypeScript), Supabase (PostgreSQL, Auth, Row Level Security, Realtime, database functions). |
| **Innovation** | Server-side rotating QR (HMAC tokens, the secret never reaches any phone); course-based eligibility enforced by the database; live absent tracking; teacher approval workflow; analytics. |
| **Impact** | Check-in takes seconds, proxy attendance via screenshots is blocked, teachers know who is missing during the event, and admins can see which programs and events need attention. |

## 3. Major features

### Kept from Part 1
- Email/password sign-up, login, logout, secure sessions
- Role-based access (student / teacher / admin)
- Event management: create, edit, view, close, with name, date, time, venue, description, status
- QR attendance with confirmation, duplicate prevention, closed-event checks, late detection (grace minutes)
- Attendance history for students; attendance records for teachers and admins
- Row Level Security on every table

### New for the hackathon
1. **Rotating QR (anti-screenshot).** The teacher's QR changes every 15 seconds with a visible countdown. Codes older than ~30 seconds are rejected with "QR code expired".
2. **Programs and course-based events.** Students pick their program (BSIT, BSHM, BSEntrep, BPED, BEED, BSED + major) at sign-up. Teachers choose who can attend each event. Students from other programs are told "This event is only for … students."
3. **Live Expected / Present / Late / Absent panel.** Counts update by themselves as students scan, with a list of who hasn't scanned yet.
4. **Admin analytics.** Attendance % and late % by program, most attended events, and a trend chart of recent events.
5. **Smart checks (rule-based).** The analytics screen flags programs under 60% attendance, programs well below the campus average, more than 30% late check-ins, recent low-turnout events, and a falling trend over the last three events. These are plain rules computed on the phone, not an AI model, and no data leaves the app.
6. **Projector mode.** The teacher's fullscreen QR shows a big rotating code, a countdown ring, giant live Present / Late / Absent counts and a "Just checked in" feed that shows only first name and last initial (for example "Maria S.").
7. **Role-based Home.** Each role gets its own Home: students see the event open now, the next event and their rate; teachers see live events; admins see campus totals and pending approvals.
8. **Scrolling that scales.** Events, history and admin users are grouped (Live / Upcoming / Past, by month, by program) with search, filters and "Show more", so long lists stay usable.
9. **Teacher approval.** Anyone can register as a teacher, but they get no teacher powers until an admin approves them. Nobody can make themselves an admin.
10. **Clearer feedback.** Each scan outcome fills the phone screen in green, amber or red with its own icon, the event name, the time recorded and a next step (expired, not eligible, complete your profile, closed, duplicate, late, …). Scanning is camera-only: choosing a photo from the gallery was removed so a saved screenshot can't be scanned.

### Honest limitations
- A rotating QR stops *remote* sharing, but a student standing next to a friend can still scan for them on the friend's phone if they know the friend's login.
- "Expected" uses each student's *current* program, so a program change by an admin also changes past expected counts.
- No offline mode: offline scanning would conflict with short-lived QR tokens (the server must check the time).
- Demo analytics use clearly marked seed data (`@seed.tapin.local` accounts, `SEED-` events) that can be removed with one script.
- Smart checks are fixed rules, not machine learning. They need a few events of data and skip programs with fewer than 5 expected check-ins.
- RFID tap-in and uniform checking are planned for a later phase and are not part of this build.
