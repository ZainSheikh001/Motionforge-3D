"""Part B (5.2) functional tests at the API level (black-box over HTTP through the real app and a
throwaway local PostgreSQL): registration, login, password reset / change, profile, account
settings, data export, and response time of the Dashboard's calls.

    venv/Scripts/python -m pytest tests/qa/test_functional_api.py -q
"""
import statistics
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from jose import jwt

from app.auth.service import create_reset_token, hash_password
from app.config import settings
from app.main import app
from tests.conftest import make_user
from tests.qa.harness import qa_table
from tests.qa.test_integration import now_utc, one, post, rec

API = "/api/v1"


def ftable(key, n, feature, objective):
    return qa_table(__name__, key, level="functional", number=n, title=f"Functional Testing {n}: {feature}", objective=objective)


@pytest.fixture(scope="module")
def raw():
    """A client that returns 500 responses instead of raising (to record what the user gets)."""
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


def email():
    return f"qa.{uuid.uuid4().hex[:8]}@example.com"


def register(c, e, pw="Secret#2026", name="Qa Tester"):
    return c.post(f"{API}/auth/register", json={"email": e, "password": pw, "full_name": name})


# ── registration ─────────────────────────────────────────────────────────────
FA = ftable("FA-register", 101, "Registration (API)", "To verify that an account is created only for a valid, new email and an acceptable password, with a clear message otherwise.")


def test_register(raw):
    e = email()
    r = register(raw, e)
    FA.soft(1, "Valid registration", f"email {e}, password 'Secret#2026', name", "201, token + user, onboarding not_started",
            f"{r.status_code}, token {bool(r.json().get('access_token'))}, step {r.json().get('user', {}).get('onboarding_step')}",
            r.status_code == 201 and r.json().get("access_token") and r.json()["user"].get("onboarding_step") == "not_started")
    d = register(raw, e)
    FA.soft(2, "Existing email", "same email again", "400 'Email already registered'", f"{d.status_code} {d.json().get('detail')}", d.status_code == 400 and d.json().get("detail") == "Email already registered")
    up = register(raw, e.upper().replace("@EXAMPLE.COM", "@example.com"))
    FA.soft(3, "Existing email in different letter case", f"{e.split('@')[0].upper()}@example.com", "400 (email addresses are case-insensitive)",
            f"{up.status_code} {up.json().get('detail', '')}", up.status_code == 400)
    for i, (name, body, want) in enumerate([
        ("Invalid email", {"email": "not-an-email", "password": "Secret#2026"}, 422),
        ("Empty email", {"email": "", "password": "Secret#2026"}, 422),
        ("Missing password", {"email": email()}, 422),
        ("Weak password (5 characters)", {"email": email(), "password": "abc12"}, 400),
    ]):
        r = raw.post(f"{API}/auth/register", json=body)
        FA.soft(4 + i, name, str({k: (v if k != "password" else f"'{v}'") for k, v in body.items()}), str(want), f"{r.status_code} {str(r.json().get('detail'))[:80]}", r.status_code == want)
    r6 = register(raw, email(), pw="abc12345")                 # the minimum is 8 since 2026-12-06 (E2E finding 20)
    FA.soft(8, "Password of exactly 8 characters", "'abc12345'", "201", r6.status_code, r6.status_code == 201)
    r73 = register(raw, email(), pw="Long-passphrase-" + "x" * 57)
    # expected aligned with the D-5 decision (422 + friendly message); intent unchanged: a clear client error, never 500
    FA.soft(9, "73-byte passphrase", "16 + 57 characters", "201, or 4xx (422 per D-5) with a clear 'too long' message", f"{r73.status_code} {r73.text[:120]}",
            r73.status_code == 201 or (r73.status_code in (400, 422) and "too long" in r73.text))
    rl = raw.post(f"{API}/auth/register", json={"email": "demo2@motionforge.local", "password": "Secret#2026"})
    FA.soft(10, "Reserved .local domain", "demo2@motionforge.local", "422 (only seeded demo accounts use it)", rl.status_code, rl.status_code == 422)
    FA.finish()


# ── login / logout ───────────────────────────────────────────────────────────
FL = ftable("FA-login", 102, "Login and logout (API)", "To verify that only correct credentials log in, that wrong email and wrong password give the same message, and that disabled accounts cannot log in.")


def test_login(raw):
    e = email()
    register(raw, e)
    ok = raw.post(f"{API}/auth/login", json={"email": e, "password": "Secret#2026"})
    FL.soft(1, "Valid login", "registered email + password", "200 + token", f"{ok.status_code}, token {bool(ok.json().get('access_token'))}", ok.status_code == 200 and ok.json().get("access_token"))
    wp = raw.post(f"{API}/auth/login", json={"email": e, "password": "wrong-pass"})
    un = raw.post(f"{API}/auth/login", json={"email": email(), "password": "Secret#2026"})
    FL.soft(2, "Wrong password", "registered email, wrong password", "401 'Invalid email or password'", f"{wp.status_code} {wp.json().get('detail')}", wp.status_code == 401 and wp.json().get("detail") == "Invalid email or password")
    FL.soft(3, "Unknown user: same message (no enumeration)", "unregistered email", "401, same message as wrong password", f"{un.status_code} {un.json().get('detail')}",
            un.status_code == 401 and un.json().get("detail") == wp.json().get("detail"))
    em = raw.post(f"{API}/auth/login", json={"email": "", "password": ""})
    FL.soft(4, "Empty fields", "email '', password ''", "422", em.status_code, em.status_code == 422)
    up = raw.post(f"{API}/auth/login", json={"email": e.upper(), "password": "Secret#2026"})
    FL.soft(5, "Email typed in capitals", e.upper(), "200 (email addresses are case-insensitive)", up.status_code, up.status_code == 200)
    sp = raw.post(f"{API}/auth/login", json={"email": f"  {e} ", "password": "Secret#2026"})
    FL.soft(6, "Email with surrounding spaces", f"'  {e} '", "200 (trimmed)", sp.status_code, sp.status_code == 200)
    from app.database import SessionLocal
    from app.users.models import User
    s = SessionLocal()
    s.add(User(email=f"demo{uuid.uuid4().hex[:6]}@motionforge.local", hashed_password=hash_password("Demo#2026")))
    s.commit()
    demo = s.query(User).filter(User.email.like("demo%@motionforge.local")).first().email
    dz = User(email=f"off{uuid.uuid4().hex[:6]}@example.com", hashed_password=hash_password("Secret#2026"), is_active=False)
    s.add(dz)
    s.commit()
    dz_email = dz.email
    s.close()
    dl = raw.post(f"{API}/auth/login", json={"email": demo, "password": "Demo#2026"})
    FL.soft(7, "Seeded demo account (.local)", demo, "200", dl.status_code, dl.status_code == 200)
    dis = raw.post(f"{API}/auth/login", json={"email": dz_email, "password": "Secret#2026"})
    FL.soft(8, "Disabled account", "is_active false, right password", "403 'Account is disabled'", f"{dis.status_code} {dis.json().get('detail')}", dis.status_code == 403)
    tok = ok.json()["access_token"]
    lo = raw.post(f"{API}/auth/logout", headers={"Authorization": f"Bearer {tok}"})
    FL.soft(9, "Logout", "POST /auth/logout with token", "200 'Logged out successfully'", f"{lo.status_code} {lo.json().get('message')}", lo.status_code == 200)
    me = raw.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {tok}"})
    FL.soft(10, "Token after logout (stateless JWT)", "GET /auth/me with the old token", "200 until it expires (60 min); the app deletes it on logout",
            me.status_code, me.status_code == 200)
    FL.finish()


# ── password reset / change ──────────────────────────────────────────────────
FP = ftable("FA-password", 103, "Forgot, reset and change password (API)", "To verify the password reset link flow and password change, including invalid tokens and weak passwords.")


def test_password(raw):
    e = email()
    register(raw, e)
    f1 = raw.post(f"{API}/auth/forgot-password", json={"email": e})
    f2 = raw.post(f"{API}/auth/forgot-password", json={"email": email()})
    FP.soft(1, "Forgot password, known and unknown email", "registered / unregistered", "200 with the same message (no enumeration)",
            f"{f1.status_code} / {f2.status_code}, same {f1.json() == f2.json()}", f1.status_code == f2.status_code == 200 and f1.json() == f2.json())
    tok = create_reset_token(e)
    rs = raw.post(f"{API}/auth/reset-password", json={"token": tok, "new_password": "NewPass#1"})
    li = raw.post(f"{API}/auth/login", json={"email": e, "password": "NewPass#1"})
    old = raw.post(f"{API}/auth/login", json={"email": e, "password": "Secret#2026"})
    FP.soft(2, "Reset with a valid link", "reset token, new password 'NewPass#1'", "200; new password logs in, old one doesn't",
            f"{rs.status_code}; new {li.status_code}, old {old.status_code}", rs.status_code == 200 and li.status_code == 200 and old.status_code == 401)
    acc = li.json()["access_token"]
    ra = raw.post(f"{API}/auth/reset-password", json={"token": acc, "new_password": "Another#1"})
    FP.soft(3, "Access token used as a reset link", "login token", "400 'Invalid or expired reset token'", f"{ra.status_code} {ra.json().get('detail')}", ra.status_code == 400)
    expd = jwt.encode({"sub": e, "type": "reset", "exp": datetime.now(timezone.utc) - timedelta(minutes=1)}, settings.secret_key, algorithm=settings.algorithm)
    rx = raw.post(f"{API}/auth/reset-password", json={"token": expd, "new_password": "Another#1"})
    FP.soft(4, "Expired reset link", "exp 1 min ago", "400", rx.status_code, rx.status_code == 400)
    rw = raw.post(f"{API}/auth/reset-password", json={"token": create_reset_token(e), "new_password": "abc"})
    FP.soft(5, "Reset to a weak password", "'abc'", "400", rw.status_code, rw.status_code == 400)
    h = {"Authorization": f"Bearer {acc}"}
    cw = raw.put(f"{API}/auth/change-password", json={"current_password": "wrong", "new_password": "Changed#1"}, headers=h)
    FP.soft(6, "Change password, wrong current password", "current 'wrong'", "400 'Current password is incorrect'", f"{cw.status_code} {cw.json().get('detail')}", cw.status_code == 400)
    cs = raw.put(f"{API}/auth/change-password", json={"current_password": "NewPass#1", "new_password": "abc"}, headers=h)
    FP.soft(7, "Change to a weak password", "new 'abc'", "400", cs.status_code, cs.status_code == 400)
    co = raw.put(f"{API}/auth/change-password", json={"current_password": "NewPass#1", "new_password": "Changed#1"}, headers=h)
    l2 = raw.post(f"{API}/auth/login", json={"email": e, "password": "Changed#1"})
    FP.soft(8, "Change password", "current 'NewPass#1' → 'Changed#1'", "200; logs in with the new password", f"{co.status_code}; login {l2.status_code}", co.status_code == 200 and l2.status_code == 200)
    cl = raw.put(f"{API}/auth/change-password", json={"current_password": "Changed#1", "new_password": "P" * 80}, headers=h)
    FP.soft(9, "Change to an 80-character passphrase", "'P' × 80", "200, or 4xx (422 per D-5) with a clear 'too long' message", f"{cl.status_code} {cl.text[:120]}",
            cl.status_code == 200 or (cl.status_code in (400, 422) and "too long" in cl.text))
    FP.finish()


# ── profile ──────────────────────────────────────────────────────────────────
FPR = ftable("FA-profile", 104, "Profile and onboarding data (API)", "To verify a new user's profile, onboarding saves and edits persist and invalid values are refused with 422.")


def test_profile(raw):
    e = email()
    tok = register(raw, e, name="Sara Malik").json()["access_token"]
    h = {"Authorization": f"Bearer {tok}"}
    p0 = raw.get(f"{API}/profile/me", headers=h)
    FPR.soft(1, "New user's profile", "GET /profile/me after register", "200, name from registration, defaults beginner / null mode", f"{p0.status_code} {p0.json().get('full_name')} {p0.json().get('fitness_level')}",
             p0.status_code == 200 and p0.json().get("full_name") == "Sara Malik")
    c = raw.post(f"{API}/profile/me", json={"full_name": "Sara Malik", "age": 24, "height_cm": 165, "weight_kg": 58, "fitness_level": "intermediate"}, headers=h)
    FPR.soft(2, "Onboarding step 1 (profile)", "age 24, 165 cm, 58 kg, intermediate", "200/201", c.status_code, c.status_code in (200, 201))
    m = raw.patch(f"{API}/profile/me/mode", json={"preferred_mode": "gym"}, headers=h)
    pr = raw.patch(f"{API}/profile/me/preferences", json={"workout_goal": "muscle", "days_per_week": 4}, headers=h)
    st = raw.put(f"{API}/auth/onboarding-step", json={"step": "completed"}, headers=h)
    FPR.soft(3, "Onboarding steps 2–3 (mode, preferences) + completed", "gym; muscle, 4 days", "200 / 200 / 200", f"{m.status_code} / {pr.status_code} / {st.status_code}", m.status_code == pr.status_code == st.status_code == 200)
    up = raw.put(f"{API}/profile/me", json={"weight_kg": 60.5, "full_name": "Sara M. Malik"}, headers=h)
    again = raw.get(f"{API}/profile/me", headers=h).json()
    FPR.soft(4, "Edit profile, reload persists", "PUT weight 60.5, name; GET again", "60.5, 'Sara M. Malik', goal muscle, 4 days",
             f"{up.status_code}: {again.get('weight_kg')}, {again.get('full_name')}, {again.get('workout_goal')}, {again.get('days_per_week')}",
             float(again.get("weight_kg") or 0) == 60.5 and again.get("full_name") == "Sara M. Malik" and again.get("workout_goal") == "muscle" and again.get("days_per_week") == 4)
    me = raw.get(f"{API}/auth/me", headers=h).json()
    FPR.soft(5, "Onboarding state on the account", "GET /auth/me", "onboarding_step completed", me.get("onboarding_step"), me.get("onboarding_step") == "completed")
    for i, (name, path, method, body) in enumerate([
        ("Age 9", "/profile/me", "post", {"age": 9}),
        ("Height 300 cm", "/profile/me", "post", {"height_cm": 300}),
        ("7 days per week", "/profile/me/preferences", "patch", {"workout_goal": "muscle", "days_per_week": 7}),
        ("Mode 'trainer'", "/profile/me", "put", {"preferred_mode": "trainer"}),
        ("Unknown onboarding step", "/auth/onboarding-step", "put", {"step": "hacked"}),
    ]):
        r = getattr(raw, method)(f"{API}{path}", json=body, headers=h)
        want = 400 if "onboarding" in path else 422
        FPR.soft(6 + i, name, f"{method.upper()} {path} {body}", str(want), r.status_code, r.status_code == want)
    FPR.finish()


# ── account settings, export, delete ─────────────────────────────────────────
FU = ftable("FA-account", 105, "Account settings, data export and account deletion (API)", "To verify notification and leaderboard settings persist, the Privacy page's data export works, and deleting the account removes all the user's data.")


def test_account(raw):
    u, h = make_user()
    post(raw, h, rec(now_utc() - timedelta(minutes=30), n_valid=6))
    n = raw.put(f"{API}/users/me/notifications", json={"level_up": False, "badge_unlocked": True}, headers=h)
    ns = raw.get(f"{API}/auth/me", headers=h).json().get("notifications_settings")
    FU.soft(1, "Notification settings persist", "PUT {level_up:false, badge_unlocked:true}", "200; GET /auth/me returns them", f"{n.status_code}; {ns}", n.status_code == 200 and ns == {"level_up": False, "badge_unlocked": True})
    lb = raw.put(f"{API}/users/me/leaderboard", json={"show": False}, headers=h)
    FU.soft(2, "Hide from leaderboard", "PUT {show:false}", "200, show_on_leaderboard false", f"{lb.status_code} {lb.json()}", lb.status_code == 200 and lb.json().get("show_on_leaderboard") is False)
    ex = raw.get(f"{API}/users/me/export", headers=h)
    FU.soft(3, "Export my data (Privacy page button)", "GET /users/me/export (called by services/api.js)", "200 with the user's profile and sessions as JSON",
            f"{ex.status_code} {ex.text[:60]}", ex.status_code == 200)
    sessions_before = one("SELECT count(*) FROM workout_sessions WHERE user_id = :u", u=u.id)
    d = raw.delete(f"{API}/users/me", headers=h)
    left = {t: one(f"SELECT count(*) FROM {t} WHERE user_id = :u", u=u.id) for t in ("workout_sessions", "exercise_sets", "xp_events", "user_badges", "profiles", "gamification_profiles")}
    FU.soft(4, "Delete account cascades", f"DELETE /users/me ({sessions_before} session saved)", "200; 0 rows left in every user table", f"{d.status_code}; {left}", d.status_code == 200 and not any(left.values()))
    FU.finish()


# ── response time ────────────────────────────────────────────────────────────
FT = ftable("FA-perf", 106, "Dashboard API response time (non-functional)", "To verify each API call the Dashboard makes answers in under 300 ms (local database; median of 5 calls after a warm-up).")


def test_dashboard_latency(raw):
    u, h = make_user()
    t = now_utc() - timedelta(hours=3)
    for i in range(12):
        post(raw, h, rec(t + timedelta(minutes=10 * i), exercise=["squat", "pushup", "dumbbell_bicep_curl"][i % 3], n_valid=8, n_rejected=1))
    calls = ["/analytics/overview?tz=Asia/Karachi", "/gamification/me?tz=Asia/Karachi", "/sessions?limit=5",
             "/sessions/set-progress?exercise=squat&source=plan&sets=3&reps=10&tz=Asia/Karachi", "/analytics/progress?period=week&tz=Asia/Karachi",
             "/gamification/leaderboard?period=week", "/gamification/challenges?tz=Asia/Karachi"]
    for i, p in enumerate(calls):
        raw.get(f"{API}{p}", headers=h)
        ms = []
        for _ in range(5):
            t0 = time.perf_counter()
            r = raw.get(f"{API}{p}", headers=h)
            ms.append((time.perf_counter() - t0) * 1000)
        med = statistics.median(ms)
        FT.soft(i + 1, f"GET {p.split('?')[0]}", "12 saved sessions, local PostgreSQL", "200 in < 300 ms (median)", f"{r.status_code}, median {med:.0f} ms (max {max(ms):.0f})", r.status_code == 200 and med < 300)
    FT.finish()
