"""Kiosk backend for ITEX TapIn: RFID card + camera uniform check.

Run from the gate/ folder:
    uvicorn backend.main:app --host 0.0.0.0 --port 8000

How a card tap works
    ESP32 (RC522 reader) --POST /trigger?wait=true {"uid": ...} + X-Gate-Key-->
      1. gate_identify(uid)    TapIn database: who owns this card, which event?
      0. (the event card taps count for is the one picked in the dashboard dropdown, among the
         events a teacher switched the kiosk on for)
      2. the student gets TAP_DELAY_S (3 s) to face the camera, then the camera takes 10 frames
         and the YOLO model votes: compliant / noncompliant / retry
      3. record_gate_tap(...)  TapIn database: attendance + uniform result
      4. the ESP32 gets the result back and shows it on its LEDs / buzzer

Who may call what
    POST /trigger with a card uid   anyone on the network WITH the gate key (the ESP32)
    everything else                 only this laptop (the dashboard on the kiosk screen)
    Set GATE_ALLOW_LAN_DASHBOARD=1 to open the dashboard to other devices (not for real use:
    the camera feed shows students).

Endpoints (dashboard, this laptop only)
    GET  /video_feed    MJPEG stream of the annotated webcam
    POST /trigger       "Check uniform" test button: runs the camera, saves NOTHING to the database
    GET  /api/status    state, camera, model
    GET  /api/kiosk     which event card taps currently count for
    GET  /api/logs      recent results (newest first)
    GET  /captures/<f>  saved snapshots
    WS   /ws            live messages: state, result, unregistered, card_registered, card_in_use
"""
import asyncio
import datetime
import hmac
import json
import math
import os
import pathlib
import threading
import time
import urllib.request
from contextlib import asynccontextmanager
from typing import Optional

import cv2
import numpy as np
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from ultralytics import YOLO

load_dotenv()

# ---------- settings ----------
MODEL_PATH = os.getenv("MODEL_PATH", "models/best.pt")
CAM_INDEX = int(os.getenv("CAM_INDEX", "0"))
CONF = 0.25          # minimum confidence for any detection
POLO_CONF = 0.60     # a polo must be at least this confident to count
FRAMES = 10          # frames examined per check
COOLDOWN_S = 3       # pause after a result so one student is not logged twice
TAP_DELAY_S = float(os.getenv("TAP_DELAY_S", "3"))   # card taps: wait this long before the 10-frame check
                                                    # (so a photo of the uniform cannot be taken for them in advance)
WAIT_TIMEOUT_S = 14  # how long a tap waits for its result: TAP_DELAY_S + the check (ESP32 timeout is 15 s)
ESP32_URL = os.getenv("ESP32_URL", "")                     # optional: push the result to the ESP32
SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SUPABASE_KEY = os.getenv("SUPABASE_KEY", "")               # the SECRET key; stays on this laptop
GATE_KEY = os.getenv("GATE_KEY", "")                       # shared secret with the ESP32
ALLOW_LAN_DASHBOARD = os.getenv("GATE_ALLOW_LAN_DASHBOARD", "") == "1"
SNAPSHOT_DAYS = int(os.getenv("SNAPSHOT_DAYS", "7"))       # snapshots are photos of students: delete after this

CAPTURES = pathlib.Path("captures")
CAPTURES.mkdir(exist_ok=True)
LOG_FILE = CAPTURES / "log.jsonl"
LOCAL_HOSTS = {"127.0.0.1", "::1", "localhost"}


# ---------- decision rule (same as scripts/live_detect.py) ----------
def top(r):
    if len(r.boxes) == 0:
        return None, 0.0
    i = int(r.boxes.conf.argmax())
    return int(r.boxes.cls[i]), float(r.boxes.conf[i])


def decide(votes):
    n = len(votes)
    polo = sum(1 for c, p in votes if c == 1 and p >= POLO_CONF)
    civ = sum(1 for c, p in votes if c == 0)
    if polo >= 0.7 * n:
        return "COMPLIANT"
    if civ >= 0.5 * n:
        return "NON-COMPLIANT"
    return "NO RESULT - RETRY"


def result_confidence(votes, result):
    """Average confidence (0 to 1) of the frames that produced the result."""
    if result == "COMPLIANT":
        picked = [p for c, p in votes if c == 1 and p >= POLO_CONF]
    elif result == "NON-COMPLIANT":
        picked = [p for c, p in votes if c == 0]
    else:
        picked = []
    return round(sum(picked) / len(picked), 3) if picked else None


def status_word(result):
    """'COMPLIANT' -> 'compliant', 'NON-COMPLIANT' -> 'noncompliant', anything else -> 'retry'."""
    return {"COMPLIANT": "compliant", "NON-COMPLIANT": "noncompliant"}.get(result, "retry")


def short_name(full):
    """Name shown on the kiosk dashboard. Shows the full name ('Maria Santos').
    (Kept under this name so the callers do not change. To go back to 'Maria S.',
    return f"{parts[0]} {parts[-1][0].upper()}." for names with 2+ words.)"""
    text = (full or "").strip()
    if not text:
        return "Student"
    if "@" in text:   # no real name saved: fall back to the part of the email before the dot/dash
        local = text.split("@")[0]
        for sep in "._-":
            local = local.split(sep)[0]
        return local[:1].upper() + local[1:] if local else "Student"
    return " ".join(text.split())


# ---------- TapIn database (Supabase) ----------
supabase = None
if SUPABASE_URL and SUPABASE_KEY:
    try:
        from supabase import create_client
        supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
    except Exception as e:  # package missing or bad keys: keep running locally
        print("Supabase disabled:", e)


def rpc(name, params):
    """Call a database function and return its JSON answer (a dict)."""
    data = supabase.rpc(name, params).execute().data
    return data if isinstance(data, dict) else {}


_kiosk_cache = {"at": 0.0, "value": {"event": None, "event_id": None, "options": []}}


def parse_ts(value):
    if not value:
        return None
    try:
        return datetime.datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def kiosk_info():
    """Which event card taps count for, plus every event that has the kiosk on (cached for a few seconds).
    Teachers switch the kiosk on per event in the app; the dropdown on this dashboard picks one of them."""
    if not supabase:
        return {"event": None, "event_id": None, "options": [], "configured": False}
    if time.time() - _kiosk_cache["at"] < 5:
        return _kiosk_cache["value"]
    value = {"event": None, "event_id": None, "options": [], "configured": True}
    try:
        rows = supabase.table("gate_settings").select("kiosk_event_id").limit(1).execute().data
        selected = rows[0]["kiosk_event_id"] if rows else None
        evs = (supabase.table("events").select("id,title,start_time,end_time")
               .eq("kiosk_on", True).eq("status", "open").neq("checkin_mode", "qr")
               .execute().data) or []
        now = datetime.datetime.now(datetime.timezone.utc)
        live = []
        for e in evs:
            start, end = parse_ts(e.get("start_time")), parse_ts(e.get("end_time"))
            if (start is None or start <= now) and (end is None or now <= end):
                live.append(e)
        live.sort(key=lambda e: (e.get("title") or "").lower())
        value["options"] = [{"id": e["id"], "title": e["title"]} for e in live]
        chosen = next((e for e in live if e["id"] == selected), None)
        if chosen is None and len(live) == 1:
            # exactly one kiosk-on event and nothing picked yet: pick it so nobody has to
            res = rpc("gate_select_event", {"p_event_id": live[0]["id"]})
            if res.get("ok"):
                chosen = live[0]
        if chosen:
            value["event"], value["event_id"] = chosen["title"], chosen["id"]
    except Exception as e:
        print("kiosk lookup failed:", e)
        value["error"] = True
    _kiosk_cache.update(at=time.time(), value=value)
    return value


def notify_esp32(result):
    """Optional: push the result to the ESP32's own web server. Fire and forget."""
    if not ESP32_URL:
        return
    try:
        urllib.request.urlopen(f"{ESP32_URL}/result?status={status_word(result)}", timeout=2)
    except Exception as e:
        print("ESP32 notify failed:", e)


def purge_old_snapshots():
    """Snapshots are photos of students (minors): keep them only for SNAPSHOT_DAYS."""
    if SNAPSHOT_DAYS <= 0:
        return
    cutoff = time.time() - SNAPSHOT_DAYS * 86400
    removed = 0
    for f in CAPTURES.glob("*.jpg"):
        try:
            if f.stat().st_mtime < cutoff:
                f.unlink()
                removed += 1
        except OSError:
            pass
    if removed:
        print(f"Deleted {removed} snapshot(s) older than {SNAPSHOT_DAYS} days")


# ---------- shared state ----------
class State:
    def __init__(self):
        self.lock = threading.Lock()
        self.jpeg = None            # latest annotated frame (bytes)
        self.mode = "idle"          # idle | countdown | collecting | cooldown
        self.go_at = 0.0            # when the countdown ends and the 10 frames start
        self.votes = []
        self.t_start = 0.0
        self.cooldown_until = 0.0
        self.last_result = None
        self.uid = None             # card of the check in progress (None = dashboard test)
        self.student = None         # {"id", "name", "short", ...} for that card
        self.check = None           # {"done": Event, "entry": dict} of the check in progress
        self.camera_ok = False
        self.logs = []
        self.clients = set()
        self.loop = None
        self.stop = False


S = State()
model = None


def broadcast(msg):
    """Called from other threads; delivers to all websocket clients."""
    if not S.loop:
        return

    async def send_all():
        dead = []
        for ws in list(S.clients):
            try:
                await ws.send_json(msg)
            except Exception:
                dead.append(ws)
        for ws in dead:
            S.clients.discard(ws)

    asyncio.run_coroutine_threadsafe(send_all(), S.loop)


def set_mode(mode):
    S.mode = mode
    broadcast({"type": "state", "state": mode})


def commit_check(check, entry, uid):
    """Runs off the camera thread: save to the database (card taps only),
    then log, announce and release the waiting /trigger request."""
    try:
        if uid:
            try:
                res = rpc("record_gate_tap", {
                    "p_uid": uid,
                    "p_result": status_word(entry["result"]),
                    "p_confidence": entry["confidence"],
                    "p_seconds": entry["seconds"],
                    "p_snapshot": entry["snapshot"],
                })
                if res.get("ok"):
                    entry["attendance"] = res.get("attendance")      # present | late | already | none
                    entry["event"] = res.get("event_title")
                    entry["reason"] = res.get("reason")              # why there is no event, if none
                else:
                    entry["attendance"] = "error"
                    print("record_gate_tap refused:", res)
            except Exception as e:
                entry["attendance"] = "error"                        # student can simply tap again
                print("record_gate_tap failed:", e)
        entry["time"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        S.last_result = entry
        S.logs.insert(0, entry)
        del S.logs[200:]
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry) + "\n")
        print(entry["result"], entry.get("student"), entry.get("attendance"))
        broadcast({"type": "result", **entry})
    finally:
        check["entry"] = entry
        check["done"].set()
    notify_esp32(entry["result"])


def finish_check(frame):
    """Called by the camera thread (holding S.lock) when enough frames are collected."""
    result = decide(S.votes)
    seconds = round(time.time() - S.t_start, 2)
    stamp = time.strftime("%Y%m%d_%H%M%S")
    fname = f"{stamp}_{result.split()[0]}.jpg"
    cv2.imwrite(str(CAPTURES / fname), frame)
    student = S.student
    entry = {
        "time": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "result": result,
        "compliant": result == "COMPLIANT",
        "snapshot": fname,
        "seconds": seconds,
        "confidence": result_confidence(S.votes, result),
        "student": student["short"] if student else None,
        "student_id": student["id"] if student else None,
        "attendance": None,
        "event": None,
    }
    check, uid = S.check, S.uid
    S.cooldown_until = time.time() + COOLDOWN_S
    set_mode("cooldown")
    threading.Thread(target=commit_check, args=(check, entry, uid), daemon=True).start()


def camera_loop():
    cap = cv2.VideoCapture(CAM_INDEX)
    print(f"Opening camera index {CAM_INDEX}: {'opened' if cap.isOpened() else 'FAILED to open'}")
    fails = 0
    while not S.stop:
        ok, frame = cap.read()
        if not ok:
            S.camera_ok = False
            fails += 1
            if fails in (1, 10) or fails % 60 == 0:
                print(f"Camera: no frame (attempt {fails}). Is another program using the webcam, "
                      f"or is CAM_INDEX={CAM_INDEX} the wrong camera?")
            time.sleep(0.5)
            cap.release()
            cap = cv2.VideoCapture(CAM_INDEX)   # try to reconnect
            continue
        fails = 0
        if not S.camera_ok:
            print("Camera ready")
        S.camera_ok = True
        r = model.predict(frame, conf=CONF, verbose=False)[0]
        view = r.plot()

        with S.lock:
            if S.mode == "countdown":
                left = S.go_at - time.time()
                if left <= 0:
                    S.votes = []
                    S.t_start = time.time()
                    set_mode("collecting")
                else:
                    h, w = view.shape[:2]
                    cv2.putText(view, "Face the camera", (20, 40),
                                cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255, 255, 255), 2)
                    cv2.putText(view, str(math.ceil(left)), (w // 2 - 40, h // 2 + 50),
                                cv2.FONT_HERSHEY_SIMPLEX, 4.0, (255, 255, 255), 8)
            if S.mode == "collecting":
                S.votes.append(top(r))
                cv2.putText(view, f"checking {len(S.votes)}/{FRAMES}", (20, 30),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)
                if len(S.votes) >= FRAMES:
                    finish_check(frame)
            elif S.mode == "cooldown" and time.time() >= S.cooldown_until:
                set_mode("idle")

        ok2, buf = cv2.imencode(".jpg", view, [cv2.IMWRITE_JPEG_QUALITY, 80])
        if ok2:
            S.jpeg = buf.tobytes()
    cap.release()


# ---------- who may call what ----------
def is_local(host):
    return ALLOW_LAN_DASHBOARD or host in LOCAL_HOSTS


def require_local(request: Request):
    host = request.client.host if request.client else ""
    if not is_local(host):
        raise HTTPException(status_code=403, detail="Only available on the kiosk laptop.")


# ---------- app ----------
@asynccontextmanager
async def lifespan(app):
    global model
    model = YOLO(MODEL_PATH)
    model.predict(np.zeros((480, 640, 3), dtype=np.uint8), verbose=False)  # warm-up
    S.loop = asyncio.get_running_loop()
    purge_old_snapshots()
    if LOG_FILE.exists():   # reload recent history after a restart
        lines = LOG_FILE.read_text(encoding="utf-8").splitlines()[-200:]
        S.logs = [json.loads(l) for l in reversed(lines) if l.strip()]
    print(f"TapIn database: {'connected' if supabase else 'NOT configured (taps will be refused)'}")
    print(f"Gate key: {'set' if GATE_KEY else 'NOT SET (card taps will be refused)'}")
    t = threading.Thread(target=camera_loop, daemon=True)
    t.start()
    yield
    S.stop = True


app = FastAPI(title="ITEX TapIn Kiosk", lifespan=lifespan)


class TriggerIn(BaseModel):
    uid: Optional[str] = None   # RFID UID from the ESP32; omit for the dashboard test button


def reply(status, http, **extra):
    return JSONResponse({"ok": http == 200, "status": status, **extra}, status_code=http)


@app.post("/trigger")
def trigger(request: Request, body: Optional[TriggerIn] = None, wait: bool = False,
            x_gate_key: Optional[str] = Header(None)):
    """Start one check.
    Card tap (ESP32): {"uid": "..."} + header X-Gate-Key. Recorded in TapIn.
    Dashboard button: no body, this laptop only. Runs the camera, records nothing.
    With ?wait=true the reply is held until the result is ready, so the ESP32
    can drive its LEDs and buzzer straight from the response."""
    uid = body.uid.strip() if body and body.uid else None
    student = None

    if uid:
        if not GATE_KEY or not supabase:
            return reply("error", 503, error="kiosk not configured (GATE_KEY or database missing)")
        if not x_gate_key or not hmac.compare_digest(x_gate_key.encode(), GATE_KEY.encode()):
            return reply("error", 401, error="bad gate key")
        try:
            ident = rpc("gate_identify", {"p_uid": uid})
        except Exception as e:
            print("gate_identify failed:", e)
            return reply("error", 503, error="database unreachable")

        code = ident.get("code")
        name = short_name(ident.get("name"))
        if code == "card_registered":
            broadcast({"type": "card_registered", "student": name})
            return reply("registered", 200, student=name)
        if code == "card_in_use":
            broadcast({"type": "card_in_use", "student": name})
            return reply("card_in_use", 403, student=name)
        if code == "unregistered":
            broadcast({"type": "unregistered", "uid": "…" + (ident.get("uid") or "")[-4:]})
            return reply("unregistered", 404)
        if code == "not_student":
            return reply("not_student", 403)
        if code == "invalid_uid":
            return reply("invalid", 400)
        if code != "student":
            return reply("error", 503, error="unexpected answer from the database")
        student = {"id": ident.get("student_id"), "short": name}
    else:
        require_local(request)   # the test button runs from the kiosk laptop only

    with S.lock:
        if S.mode != "idle":
            return reply("busy", 409, state=S.mode)
        if not S.camera_ok:
            return reply("error", 503, error="camera not available")
        S.votes = []
        S.uid = uid
        S.student = student
        S.check = {"done": threading.Event(), "entry": None}
        check = S.check
        S.t_start = time.time()
        if uid and TAP_DELAY_S > 0:
            # Card tap: the student must wait a few seconds in front of the camera first.
            S.go_at = time.time() + TAP_DELAY_S
            set_mode("countdown")
        else:
            set_mode("collecting")   # dashboard test button: no delay

    if not wait:
        return {"ok": True, "state": S.mode}
    if not check["done"].wait(timeout=WAIT_TIMEOUT_S):
        return reply("timeout", 504)
    e = check["entry"]
    return {"ok": True, "status": status_word(e["result"]), "student": e["student"],
            "attendance": e["attendance"], "event": e["event"], "seconds": e["seconds"]}


@app.get("/api/status")
def status(request: Request):
    require_local(request)
    return {"state": S.mode, "camera": S.camera_ok, "model": MODEL_PATH,
            "last_result": S.last_result, "supabase": bool(supabase),
            "gate_key": bool(GATE_KEY), "esp32": bool(ESP32_URL)}


@app.get("/api/kiosk")
def kiosk(request: Request):
    require_local(request)
    return kiosk_info()


class KioskSelectIn(BaseModel):
    event_id: Optional[str] = None   # a kiosk-on event; null clears the choice


@app.post("/api/kiosk/select")
def kiosk_select(request: Request, body: KioskSelectIn):
    """Dashboard dropdown: choose which kiosk-on event card taps count for (this laptop only)."""
    require_local(request)
    if not supabase:
        raise HTTPException(status_code=503, detail="Database not configured.")
    try:
        res = rpc("gate_select_event", {"p_event_id": body.event_id})
    except Exception as e:
        print("gate_select_event failed:", e)
        raise HTTPException(status_code=503, detail="Database unreachable.")
    _kiosk_cache["at"] = 0.0   # show the change right away
    if not res.get("ok"):
        raise HTTPException(status_code=409, detail=res.get("message") or "That event is not available.")
    return kiosk_info()


@app.get("/api/logs")
def logs(request: Request, limit: int = 50):
    require_local(request)
    return S.logs[:limit]


def mjpeg():
    while True:
        if S.jpeg:
            yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + S.jpeg + b"\r\n"
        time.sleep(0.04)   # ~25 fps cap


@app.get("/video_feed")
def video_feed(request: Request):
    require_local(request)
    return StreamingResponse(mjpeg(), media_type="multipart/x-mixed-replace; boundary=frame")


@app.websocket("/ws")
async def ws(websocket: WebSocket):
    host = websocket.client.host if websocket.client else ""
    if not is_local(host):
        await websocket.close(code=1008)
        return
    await websocket.accept()
    S.clients.add(websocket)
    await websocket.send_json({"type": "state", "state": S.mode})
    try:
        while True:
            await websocket.receive_text()   # keep the connection open
    except WebSocketDisconnect:
        S.clients.discard(websocket)


@app.get("/captures/{name}")
def get_capture(name: str, request: Request):
    # Snapshots are photos of students: only this laptop may view them.
    if request.client.host not in LOCAL_HOSTS:
        raise HTTPException(status_code=403)
    path = (CAPTURES / name).resolve()
    if path.suffix.lower() != ".jpg" or CAPTURES.resolve() not in path.parents or not path.is_file():
        raise HTTPException(status_code=404)
    return FileResponse(path)


# Serves the dashboard at http://localhost:8000/ once frontend/index.html exists.
# (Only static files; all data endpoints above are limited to this laptop.)
if pathlib.Path("frontend/index.html").exists():
    app.mount("/", StaticFiles(directory="frontend", html=True), name="frontend")
