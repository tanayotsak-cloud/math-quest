# -*- coding: utf-8 -*-
"""
MATH QUEST server : เว็บทบทวนคณิต A-Level
รันด้วย:  python server.py        (ไม่ต้องติดตั้งอะไรเพิ่ม ใช้ Python 3.8+)
นักเรียนเข้า:   http://<ip-เครื่องนี้>:8000/
แอดมินเข้า:    http://<ip-เครื่องนี้>:8000/admin   (ต้องใส่รหัสผ่าน)
"""
import base64, hashlib, hmac, json, os, secrets, sys, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, unquote

ROOT = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(ROOT, "public")
ADMIN_UI = os.path.join(ROOT, "admin_ui")
DATA_DIR = os.path.join(ROOT, "data")
DB_FILE = os.path.join(DATA_DIR, "db.json")
ADMIN_FILE = os.path.join(DATA_DIR, "admin.json")
PAPERS = {"2566", "2567", "2568", "2569"}  # PDF ข้อสอบจริงในโฟลเดอร์นี้
PORT = int(os.environ.get("PORT", "8000"))

TOPIC_IDS = ["set", "logic", "real", "power", "func", "explog", "line", "conic", "trig",
             "matrix", "vector", "complex", "seq", "calc", "count", "prob", "stat", "dist"]

MIME = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
        ".ico": "image/x-icon", ".json": "application/json; charset=utf-8", ".pdf": "application/pdf"}

lock = threading.Lock()
os.makedirs(DATA_DIR, exist_ok=True)


def load_json(path, default):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def save_db():
    tmp = DB_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(DB, f, ensure_ascii=False, indent=1)
    os.replace(tmp, DB_FILE)


DB = load_json(DB_FILE, {"students": {}, "sessions": {}})

# ---------- admin password ----------
ADMIN = load_json(ADMIN_FILE, None)
if os.environ.get("ADMIN_PASSWORD"):
    ADMIN = {"user": os.environ.get("ADMIN_USER", "admin"), "password": os.environ["ADMIN_PASSWORD"]}
elif not ADMIN:
    ADMIN = {"user": "admin", "password": secrets.token_urlsafe(9)}
    with open(ADMIN_FILE, "w", encoding="utf-8") as f:
        json.dump(ADMIN, f, ensure_ascii=False, indent=1)


def hash_pin(pin, salt):
    return hashlib.pbkdf2_hmac("sha256", pin.encode(), salt.encode(), 60000).hex()


def now():
    return int(time.time())


def new_student(sid, name, pin):
    salt = secrets.token_hex(8)
    return {"id": sid, "name": name, "salt": salt, "pin": hash_pin(pin, salt),
            "created": now(), "lastSeen": now(), "seconds": 0, "xp": 0,
            "topics": {}, "exams": [], "games": {}, "log": [], "badges": []}


def topic_rec(st, tid):
    return st["topics"].setdefault(tid, {"visits": 0, "first": now(), "last": now(), "read": False,
                                         "readAt": None, "best": 0, "bestTotal": 0, "attempts": 0,
                                         "seconds": 0, "sections": []})


def public_view(st):
    """ข้อมูลที่ส่งให้นักเรียน (ไม่มี pin)"""
    return {k: v for k, v in st.items() if k not in ("salt", "pin", "log")}


def add_log(st, kind, detail):
    st["log"].append({"t": now(), "k": kind, "d": detail})
    if len(st["log"]) > 400:
        st["log"] = st["log"][-400:]


def apply_event(st, ev):
    typ = ev.get("type")
    tid = ev.get("topic")
    if tid is not None and tid not in TOPIC_IDS:
        return
    st["lastSeen"] = now()
    gain = 0
    if typ == "visit" and tid:
        r = topic_rec(st, tid)
        if r["visits"] == 0:
            gain += 10
        r["visits"] += 1
        r["last"] = now()
        add_log(st, "เปิดบทเรียน", tid)
    elif typ == "section" and tid:
        r = topic_rec(st, tid)
        i = int(ev.get("index", -1))
        if 0 <= i < 30 and i not in r["sections"]:
            r["sections"].append(i)
            gain += 3
    elif typ == "read" and tid:
        r = topic_rec(st, tid)
        if not r["read"]:
            r["read"] = True
            r["readAt"] = now()
            gain += 50
            add_log(st, "อ่านจบ", tid)
    elif typ == "practice" and tid:
        r = topic_rec(st, tid)
        score, total = int(ev.get("score", 0)), max(1, int(ev.get("total", 1)))
        score = max(0, min(score, total))
        r["attempts"] += 1
        if r["bestTotal"] == 0 or score / total > r["best"] / max(1, r["bestTotal"]):
            gain += max(0, score - r["best"]) * 15
            r["best"], r["bestTotal"] = score, total
        gain += 5
        add_log(st, "ทำแบบฝึกหัด", f"{tid} {score}/{total}")
    elif typ == "heartbeat":
        sec = max(0, min(int(ev.get("seconds", 0)), 120))
        st["seconds"] += sec
        if tid:
            topic_rec(st, tid)["seconds"] += sec
    elif typ == "exam":
        kind = str(ev.get("kind", "mock"))[:20]
        score = float(ev.get("score", 0))
        total = float(ev.get("total", 1)) or 1
        by_topic = ev.get("byTopic") if isinstance(ev.get("byTopic"), dict) else {}
        by_topic = {k: v for k, v in by_topic.items() if k in TOPIC_IDS}
        st["exams"].append({"kind": kind, "score": score, "total": total, "at": now(),
                            "seconds": int(ev.get("seconds", 0)), "byTopic": by_topic})
        st["exams"] = st["exams"][-60:]
        gain += int(20 + 100 * score / total)
        add_log(st, "สอบ", f"{kind} {score:g}/{total:g}")
    elif typ == "game":
        g = str(ev.get("game", ""))[:20]
        score = int(ev.get("score", 0))
        rec = st["games"].setdefault(g, {"best": 0, "plays": 0, "last": 0})
        rec["plays"] += 1
        rec["last"] = now()
        if score > rec["best"]:
            rec["best"] = score
        gain += min(60, 5 + score // 20)
        add_log(st, "เล่นเกม", f"{g} {score}")
    elif typ == "badge":
        b = str(ev.get("badge", ""))[:30]
        if b and b not in st["badges"]:
            st["badges"].append(b)
            gain += 25
    st["xp"] += gain
    return gain


def summarize(st):
    done = sum(1 for t in TOPIC_IDS if is_done(st["topics"].get(t)))
    started = sum(1 for t in TOPIC_IDS if st["topics"].get(t, {}).get("visits", 0) > 0)
    exams = st["exams"]
    reals = [e["score"] / e["total"] * 100 for e in exams if e["kind"] == "real"]
    best_real = max(reals) if reals else None
    return {"id": st["id"], "name": st["name"], "created": st["created"], "lastSeen": st["lastSeen"],
            "seconds": st["seconds"], "xp": st["xp"], "done": done, "started": started,
            "total": len(TOPIC_IDS), "exams": len(exams), "bestReal": best_real,
            "status": {t: status_of(st["topics"].get(t)) for t in TOPIC_IDS}}


def is_done(r):
    return bool(r and r.get("read") and r.get("bestTotal") and r["best"] / r["bestTotal"] >= 0.6)


def status_of(r):
    if not r or r.get("visits", 0) == 0:
        return "none"
    return "done" if is_done(r) else "doing"


class H(BaseHTTPRequestHandler):
    server_version = "MathQuest/1.0"

    def log_message(self, fmt, *args):
        pass

    # ---------- helpers ----------
    def send(self, code, body, ctype="application/json; charset=utf-8", extra=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        n = int(self.headers.get("Content-Length", 0) or 0)
        if n > 200000:
            return {}
        try:
            return json.loads(self.rfile.read(n) or b"{}")
        except Exception:
            return {}

    def student(self):
        tok = self.headers.get("X-Token", "")
        sid = DB["sessions"].get(tok)
        return DB["students"].get(sid) if sid else None

    def is_admin(self):
        h = self.headers.get("Authorization", "")
        if not h.startswith("Basic "):
            return False
        try:
            u, p = base64.b64decode(h[6:]).decode().split(":", 1)
        except Exception:
            return False
        return hmac.compare_digest(u, ADMIN["user"]) and hmac.compare_digest(p, ADMIN["password"])

    def need_admin(self):
        self.send(401, {"error": "auth"}, extra={"WWW-Authenticate": 'Basic realm="admin", charset="UTF-8"'})

    def static(self, base, rel):
        rel = rel.lstrip("/") or "index.html"
        path = os.path.normpath(os.path.join(base, rel))
        if not path.startswith(base) or not os.path.isfile(path):
            return self.send(404, "not found", "text/plain; charset=utf-8")
        with open(path, "rb") as f:
            data = f.read()
        self.send(200, data, MIME.get(os.path.splitext(path)[1], "application/octet-stream"))

    # ---------- routes ----------
    def do_GET(self):
        p = unquote(urlparse(self.path).path)
        if p == "/admin" or p.startswith("/admin/"):
            if not self.is_admin():
                return self.need_admin()
            return self.static(ADMIN_UI, p[len("/admin"):])
        if p.startswith("/api/admin/"):
            if not self.is_admin():
                return self.need_admin()
            with lock:
                if p == "/api/admin/students":
                    return self.send(200, [summarize(s) for s in DB["students"].values()])
                if p.startswith("/api/admin/student/"):
                    st = DB["students"].get(p.rsplit("/", 1)[1])
                    if not st:
                        return self.send(404, {"error": "notfound"})
                    out = public_view(st)
                    out["log"] = st["log"][-150:]
                    out["summary"] = summarize(st)
                    return self.send(200, out)
            return self.send(404, {"error": "notfound"})
        if p == "/api/me":
            with lock:
                st = self.student()
                if not st:
                    return self.send(401, {"error": "login"})
                return self.send(200, public_view(st))
        if p == "/api/leaderboard":
            with lock:
                if not self.student():
                    return self.send(401, {"error": "login"})
                rows = sorted(DB["students"].values(), key=lambda s: -s["xp"])[:20]
                return self.send(200, [{"name": s["name"], "xp": s["xp"],
                                        "done": summarize(s)["done"]} for s in rows])
        if p.startswith("/papers/"):
            name = p[len("/papers/"):].replace(".pdf", "")
            if name in PAPERS and os.path.isfile(os.path.join(ROOT, name + ".pdf")):
                with open(os.path.join(ROOT, name + ".pdf"), "rb") as f:
                    return self.send(200, f.read(), "application/pdf")
            return self.send(404, "not found", "text/plain")
        return self.static(PUBLIC, p)

    def do_POST(self):
        p = urlparse(self.path).path
        data = self.body()
        if p == "/api/login":
            name = str(data.get("name", "")).strip()[:30]
            pin = str(data.get("pin", "")).strip()
            if len(name) < 2 or not pin.isdigit() or len(pin) != 4:
                return self.send(400, {"error": "ชื่อต้องยาว 2 ตัวขึ้นไป และ PIN เป็นตัวเลข 4 หลัก"})
            sid = hashlib.sha1(name.lower().encode()).hexdigest()[:12]
            with lock:
                st = DB["students"].get(sid)
                created = False
                if st is None:
                    if data.get("mode") != "register":
                        return self.send(404, {"error": "ยังไม่มีชื่อนี้ กด \"สมัครใหม่\" ได้เลย"})
                    st = DB["students"][sid] = new_student(sid, name, pin)
                    created = True
                elif not hmac.compare_digest(st["pin"], hash_pin(pin, st["salt"])):
                    return self.send(403, {"error": "PIN ไม่ถูกต้อง" if data.get("mode") != "register"
                                           else "ชื่อนี้มีคนใช้แล้ว ลองชื่ออื่น หรือกด \"เข้าสู่ระบบ\""})
                tok = secrets.token_urlsafe(24)
                DB["sessions"][tok] = sid
                st["lastSeen"] = now()
                add_log(st, "สมัคร" if created else "เข้าสู่ระบบ", "")
                save_db()
                return self.send(200, {"token": tok, "me": public_view(st)})
        if p == "/api/logout":
            with lock:
                DB["sessions"].pop(self.headers.get("X-Token", ""), None)
                save_db()
            return self.send(200, {"ok": True})
        if p == "/api/event":
            with lock:
                st = self.student()
                if not st:
                    return self.send(401, {"error": "login"})
                evs = data.get("events") if isinstance(data.get("events"), list) else [data]
                gain = 0
                for ev in evs[:50]:
                    if isinstance(ev, dict):
                        gain += apply_event(st, ev) or 0
                save_db()
                return self.send(200, {"gain": gain, "me": public_view(st)})
        if p.startswith("/api/admin/"):
            if not self.is_admin():
                return self.need_admin()
            with lock:
                if p == "/api/admin/delete":
                    sid = data.get("id")
                    DB["students"].pop(sid, None)
                    DB["sessions"] = {k: v for k, v in DB["sessions"].items() if v != sid}
                    save_db()
                    return self.send(200, {"ok": True})
                if p == "/api/admin/resetpin":
                    st = DB["students"].get(data.get("id"))
                    pin = str(data.get("pin", ""))
                    if not st or not (pin.isdigit() and len(pin) == 4):
                        return self.send(400, {"error": "bad"})
                    st["salt"] = secrets.token_hex(8)
                    st["pin"] = hash_pin(pin, st["salt"])
                    save_db()
                    return self.send(200, {"ok": True})
            return self.send(404, {"error": "notfound"})
        return self.send(404, {"error": "notfound"})


def local_ips():
    import socket
    ips = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ips.add(s.getsockname()[0])
        s.close()
    except Exception:
        pass
    return sorted(ips) or ["127.0.0.1"]


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), H)
    print("=" * 60)
    print(" MATH QUEST พร้อมใช้งาน")
    print(f"  นักเรียน : http://localhost:{PORT}/")
    for ip in local_ips():
        print(f"  (มือถือในวง Wi-Fi เดียวกัน) http://{ip}:{PORT}/")
    print(f"  แอดมิน   : http://localhost:{PORT}/admin")
    print(f"     user = {ADMIN['user']}   password = {ADMIN['password']}")
    print("     (เปลี่ยนรหัสได้ที่ไฟล์ data/admin.json แล้วรันใหม่)")
    print("  กด Ctrl+C เพื่อปิด")
    print("=" * 60)
    sys.stdout.flush()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
