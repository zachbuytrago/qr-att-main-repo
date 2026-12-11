# TapIn Gate — RFID + Uniform Check Kiosk

A laptop with a webcam and an ESP32 + RC522 card reader. A student taps their ID card:

1. the kiosk finds the student and the **Kiosk event** (a teacher switches the kiosk on in the TapIn app; the dropdown on the dashboard picks which kiosk-on event taps count for),
2. after a 3-second countdown (`TAP_DELAY_S`) the webcam checks the uniform (YOLOv8: polo = compliant, civilian shirt = non-compliant),
3. **attendance is recorded** and the **uniform result is saved** in TapIn's Supabase database,
4. the ESP32 shows the result with LEDs/buzzer and the laptop screen shows it live.

Students can still check in with the rotating QR in the app; those check-ins are marked
**Not checked** for uniform (never penalized). A later card tap adds the uniform result to the same attendance.

```
ESP32 + RC522 --Wi-Fi POST /trigger--> gate/backend (FastAPI + webcam + YOLO) --service_role--> Supabase
                                              |                                          |
                                         dashboard on the laptop screen        TapIn app (teacher/admin/student)
```

## One-time setup

1. **Database** — in the Supabase SQL editor run `supabase/schema.sql`, then `supabase/gate/gate-schema.sql`.
   (If you ever re-run `schema.sql`, run `gate-schema.sql` again right after.)
2. **Laptop**
   ```powershell
   cd gate
   python -m venv venv
   .\venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   copy .env.example .env      # then fill it in (service_role key, GATE_KEY)
   ```
   Put the trained weights at `gate/models/best.pt` (shared separately; `*.pt` is not in git).
3. **ESP32** — open `firmware/uniform_gate/uniform_gate.ino` in Arduino IDE (board: ESP32, library: MFRC522).
   Copy `secrets.example.h` to `secrets.h` and fill in Wi-Fi, the laptop's IP, and the same `GATE_KEY`.
   Wiring (unchanged): SDA 5, RST 22, SCK 18, MISO 19, MOSI 23, green LED 25, red LED 26, buzzer 33.

## Run it

```powershell
cd gate
.\venv\Scripts\Activate.ps1
uvicorn backend.main:app --host 0.0.0.0 --port 8000
```
Open `http://localhost:8000` on the laptop for the live dashboard. The laptop and ESP32 must be on the same Wi-Fi
(allow Python through Windows Firewall when asked).

## Using it

| Who | What |
|---|---|
| Teacher | In the app, open the event and tap **Use kiosk**. Several events can have it on. The first one is picked automatically; with more than one, whoever is at the kiosk picks the event in the dropdown next to "Card taps count for" on the dashboard. |
| Admin | In the app, open a student → **Register card**, then tap the card on the reader within 30 s. |
| Student | Stand in front of the camera, tap the card. |

**Reader signals:** 2 green chirps = in uniform · 3 red buzzes = not in uniform · green/red blips = nothing clear, tap again ·
red short-short-long = card not registered · 1 long green = card registered · 2 red = card refused (belongs to someone else) ·
both LEDs + long beep = Wi-Fi/server/key problem.

## Privacy and security

- The dashboard, video and logs are reachable **only from this laptop** unless `GATE_ALLOW_LAN_DASHBOARD=1`.
- Taps need the `X-Gate-Key` header; without a configured `GATE_KEY` the kiosk refuses taps.
- The kiosk dashboard and its local log show the student's full name (the screen is only on this laptop). The phone projector feed still shows first name + last initial only. Card IDs are never logged in full.
- After a card tap the student has `TAP_DELAY_S` seconds (default 3) in front of the camera before the 10-frame check starts, so nobody can take a photo of the uniform for them in advance. Set `TAP_DELAY_S=0` in `gate/.env` to turn it off.
- Snapshots stay on this laptop and are deleted after `SNAPSHOT_DAYS` (default 7). Nothing from the camera is uploaded.
- The dashboard "Check uniform" test button saves nothing to the database.

## Folder map

`backend/` kiosk server · `frontend/` live dashboard · `firmware/` ESP32 sketch · `scripts/` dataset/training helpers
(from the original Uniform Compliance project) · `models/` put `best.pt` here.
