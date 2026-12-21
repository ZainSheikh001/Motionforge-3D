"""Part A (5.1) backend unit tests — pure functions only (no HTTP): auth hashing / JWT, request
schema boundaries, the raw-pose guard, session status rule, level formula, session XP, badges,
weekly challenge assignment, leaderboard names and analytics metrics.

    venv/Scripts/python -m pytest tests/qa -q
Every case records its actual value into docs/testing/results/raw/backend/test_unit_core.json.
"""
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from jose import jwt
from pydantic import ValidationError

from app.analytics import metrics as M
from app.auth import service as A
from app.auth.schemas import LoginRequest, RegisterRequest
from app.config import settings
from app.gamification import catalog as C
from app.gamification import engine as E
from app.gamification.service import display_name, initials
from app.profiles.schemas import ModeUpdate, PreferencesUpdate, ProfileCreate
from app.sessions.schemas import SessionRecordIn
from app.sessions.service import assert_no_raw_pose, set_reached, status_of
from tests.qa.harness import fmt, qa_table

# ── auth: hashing + tokens ───────────────────────────────────────────────────
T_AUTH = qa_table(__name__, "UB-auth", level="unit", unit="hash_password / verify_password / create_access_token / verify_token",
                  file="app/auth/service.py",
                  title="hash_password() / verify_token() password hashing and JWT checks",
                  objective="To verify that passwords are stored as salted bcrypt hashes, that only the right password verifies, "
                            "and that expired, tampered, wrongly signed or unsigned tokens and access tokens used as reset tokens are rejected.")


def _try(fn):
    try:
        return fn()
    except Exception as e:  # noqa: BLE001 — the actual outcome is what we record
        return f"{type(e).__name__}: {e}"


def _expired():
    return jwt.encode({"sub": "u1", "exp": datetime.utcnow() - timedelta(seconds=5)}, settings.secret_key, algorithm=settings.algorithm)


def _tampered():
    t = A.create_access_token({"sub": "u1"})
    h, p, s = t.split(".")
    return f"{h}.{p}.{s[:-2]}{'AA' if not s.endswith('AA') else 'BB'}"


AUTH_CASES = [
    ("Correct password verifies", "verify('Secret#2026', hash('Secret#2026'))", "True",
     lambda: A.verify_password("Secret#2026", A.hash_password("Secret#2026")), lambda v: v is True),
    ("Wrong password rejected", "verify('secret#2026', hash('Secret#2026'))", "False",
     lambda: A.verify_password("secret#2026", A.hash_password("Secret#2026")), lambda v: v is False),
    ("Hash is not the plain password and is salted", "hash('abc123') twice", "bcrypt $2b$, two different hashes",
     lambda: (lambda a, b: (a.startswith("$2b$"), a != b, "abc123" not in a))(A.hash_password("abc123"), A.hash_password("abc123")),
     lambda v: all(v)),
    ("Unicode password", "verify('pässwörd✓', hash('pässwörd✓'))", "True",
     lambda: A.verify_password("pässwörd✓", A.hash_password("pässwörd✓")), lambda v: v is True),
    ("72-byte password (bcrypt maximum)", "'a' × 72", "hashed and verifies",
     lambda: A.verify_password("a" * 72, A.hash_password("a" * 72)), lambda v: v is True),
    # retest after D-5: the password goes through the request validation first (as on the API),
    # so a 73-byte password is refused with a clear message before hash_password is reached
    ("73-byte password", "'a' × 73 through RegisterRequest → hash_password", "hashed and verifies (or a clear validation error before hashing)",
     lambda: _try(lambda: A.verify_password("a" * 73, A.hash_password(RegisterRequest(email="a@example.com", password="a" * 73).password))),
     lambda v: v is True or (isinstance(v, str) and "Password is too long" in v)),
    ("Access token round trip", "create_access_token({sub:'u1'})", "payload sub 'u1' with exp",
     lambda: A.verify_token(A.create_access_token({"sub": "u1"})), lambda v: v and v["sub"] == "u1" and "exp" in v),
    ("Expiry is 60 minutes", "exp − now", "≈ 3600 s",
     lambda: round(A.verify_token(A.create_access_token({"sub": "u1"}))["exp"] - datetime.now(timezone.utc).timestamp()),
     lambda v: 3590 <= v <= 3600),
    ("Expired token", "exp = now − 5 s", "None", lambda: A.verify_token(_expired()), lambda v: v is None),
    ("Tampered signature", "last 2 signature chars changed", "None", lambda: A.verify_token(_tampered()), lambda v: v is None),
    ("Signed with another secret", "jwt.encode(…, 'other-secret')", "None",
     lambda: A.verify_token(jwt.encode({"sub": "u1", "exp": datetime.utcnow() + timedelta(minutes=5)}, "other-secret-xyz", algorithm="HS256")),
     lambda v: v is None),
    ("Unsigned token (alg none)", "header {alg:none}", "None",
     lambda: A.verify_token("eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiJ1MSJ9."), lambda v: v is None),
    ("Garbage token", "'not.a.token'", "None", lambda: A.verify_token("not.a.token"), lambda v: v is None),
    ("Reset token gives the email", "create_reset_token('a@b.com')", "'a@b.com'",
     lambda: A.verify_reset_token(A.create_reset_token("a@b.com")), lambda v: v == "a@b.com"),
    ("Access token is not a reset token", "verify_reset_token(access token)", "None",
     lambda: A.verify_reset_token(A.create_access_token({"sub": "a@b.com"})), lambda v: v is None),
]


@pytest.mark.parametrize("i", range(len(AUTH_CASES)), ids=[c[0] for c in AUTH_CASES])
def test_auth(i):
    name, attr, exp, run, ok = AUTH_CASES[i]
    v = run()
    T_AUTH.check(i + 1, name, attr, exp, v, bool(ok(v)))


# ── request schemas ──────────────────────────────────────────────────────────
T_SCHEMA = qa_table(__name__, "UB-schemas", level="unit", unit="RegisterRequest / LoginRequest / ProfileCreate / PreferencesUpdate / ModeUpdate",
                    file="app/auth/schemas.py, app/profiles/schemas.py",
                    title="Request schemas: field boundaries for register, login and profile",
                    objective="To verify each input boundary (email format, age 10–100, height 50–250 cm, weight 10–300 kg, "
                              "fitness level, goal, 3–5 days, mode) accepts the limit and rejects one step past it.")


def _ok(model, **kw):
    try:
        model(**kw)
        return "accepted"
    except ValidationError as e:
        return "rejected: " + e.errors()[0]["msg"][:80]


SCHEMA_CASES = [
    ("Register: valid email", RegisterRequest, dict(email="a@example.com", password="x"), True),
    ("Register: missing @", RegisterRequest, dict(email="a.example.com", password="x"), False),
    ("Register: reserved .local domain", RegisterRequest, dict(email="demo@motionforge.local", password="x"), False),
    ("Login: demo .local account allowed", LoginRequest, dict(email="demo@motionforge.local", password="x"), True),
    ("Login: not an email", LoginRequest, dict(email="hello", password="x"), False),
    ("Profile: age 10", ProfileCreate, dict(age=10), True),
    ("Profile: age 9", ProfileCreate, dict(age=9), False),
    ("Profile: age 100", ProfileCreate, dict(age=100), True),
    ("Profile: age 101", ProfileCreate, dict(age=101), False),
    ("Profile: height 50", ProfileCreate, dict(height_cm=50), True),
    ("Profile: height 49.9", ProfileCreate, dict(height_cm=49.9), False),
    ("Profile: height 250", ProfileCreate, dict(height_cm=250), True),
    ("Profile: height 250.1", ProfileCreate, dict(height_cm=250.1), False),
    ("Profile: weight 10", ProfileCreate, dict(weight_kg=10), True),
    ("Profile: weight 9.9", ProfileCreate, dict(weight_kg=9.9), False),
    ("Profile: weight 300", ProfileCreate, dict(weight_kg=300), True),
    ("Profile: weight 300.1", ProfileCreate, dict(weight_kg=300.1), False),
    ("Profile: fitness 'expert'", ProfileCreate, dict(fitness_level="expert"), False),
    ("Preferences: 3 days", PreferencesUpdate, dict(workout_goal="strength", days_per_week=3), True),
    ("Preferences: 2 days", PreferencesUpdate, dict(workout_goal="strength", days_per_week=2), True),   # training days: 1–6
    ("Preferences: 0 days", PreferencesUpdate, dict(workout_goal="strength", days_per_week=0), False),
    ("Preferences: 5 days", PreferencesUpdate, dict(workout_goal="stamina", days_per_week=5), True),
    ("Preferences: 6 days", PreferencesUpdate, dict(workout_goal="stamina", days_per_week=6), True),
    ("Preferences: 7 days (no rest day)", PreferencesUpdate, dict(workout_goal="stamina", days_per_week=7), False),
    ("Preferences: unknown goal", PreferencesUpdate, dict(workout_goal="yoga", days_per_week=4), False),
    ("Mode: gym", ModeUpdate, dict(preferred_mode="gym"), True),
    ("Mode: 'rehab' (not offered)", ModeUpdate, dict(preferred_mode="rehab"), False),
]


@pytest.mark.parametrize("i", range(len(SCHEMA_CASES)), ids=[c[0] for c in SCHEMA_CASES])
def test_schemas(i):
    name, model, kw, want = SCHEMA_CASES[i]
    v = _ok(model, **kw)
    T_SCHEMA.check(i + 1, name, fmt(kw), "accepted" if want else "rejected (422)", v, v.startswith("accepted") == want)


# ── session record schema + privacy guard + status ───────────────────────────
T_REC = qa_table(__name__, "UB-session-record", level="unit", unit="SessionRecordIn / assert_no_raw_pose",
                 file="app/sessions/schemas.py, app/sessions/service.py",
                 title="SessionRecordIn() session record validation and raw-pose guard",
                 objective="To verify that the backend accepts a valid ~2 KB session summary and rejects out-of-range values, "
                           "inconsistent counts, unknown fields, and anything that looks like landmarks / frames / video.")


def base_record(**kw):
    r = dict(client_session_id="7f6c2c1e-3b1a-4c51-9d2e-5f9a0c8b1a11", started_at="2026-10-17T10:00:00Z", ended_at="2026-10-17T10:01:00Z",
             timezone="Asia/Karachi", duration_seconds=60, active_seconds=55, mode="gym", exercise_type="squat",
             reps_valid=2, reps_rejected=1, accuracy_avg=80.0,
             reps=[dict(valid=True, accuracy_score=90), dict(valid=True, accuracy_score=88), dict(valid=False, rejected_reason="partial_range", accuracy_score=50)],
             outcome="completed")
    r.update(kw)
    return r


def _rec(**kw):
    try:
        SessionRecordIn(**base_record(**kw))
        return "accepted"
    except ValidationError as e:
        err = e.errors()[0]
        return f"rejected: {'.'.join(map(str, err['loc']))} {err['msg'][:70]}"


many = lambda n: [dict(valid=True, accuracy_score=90)] * n  # noqa: E731
REC_CASES = [
    ("Valid record", {}, True),
    ("accuracy_avg 0", dict(accuracy_avg=0), True),
    ("accuracy_avg 100", dict(accuracy_avg=100), True),
    ("accuracy_avg −0.1", dict(accuracy_avg=-0.1), False),
    ("accuracy_avg 100.1", dict(accuracy_avg=100.1), False),
    ("accuracy_avg null (no score)", dict(accuracy_avg=None), True),
    ("500 reps", dict(reps=many(500), reps_valid=500, reps_rejected=0), True),
    ("501 reps", dict(reps=many(501), reps_valid=501, reps_rejected=0), False),
    ("Unknown exercise 'lunge'", dict(exercise_type="lunge"), False),
    ("Hidden exercise 'deadlift' still accepted", dict(exercise_type="deadlift"), True),
    ("Posture analysis", dict(exercise_type="posture_analysis", mode="posture"), True),
    ("Unknown field 'landmarks'", dict(landmarks=[[0.1, 0.2, 0.3]]), False),
    ("Unknown field inside a rep 'frames'", dict(reps=[dict(valid=True, accuracy_score=90, frames=[1, 2])] * 2 + [dict(valid=False, accuracy_score=40)]), False),
    ("Unknown timezone", dict(timezone="Mars/Base"), False),
    ("Ended before started", dict(ended_at="2026-10-17T09:59:00Z"), False),
    ("Counts don't match the reps list", dict(reps_valid=3), False),
    ("Target 1 × 5 (minimum total)", dict(target=dict(sets=1, reps=5, rest_s=60), set_number=1), True),
    ("Target 1 × 4 (< 5 reps total)", dict(target=dict(sets=1, reps=4, rest_s=60), set_number=1), False),
    ("Target 6 sets", dict(target=dict(sets=6, reps=10, rest_s=60)), False),
    ("Target 71 reps", dict(target=dict(sets=1, reps=71, rest_s=60)), False),
    ("Mode 'trainer'", dict(mode="trainer"), False),
    ("Rep duration 600 001 ms", dict(reps=[dict(valid=True, accuracy_score=90, duration_ms=600_001)] * 2 + [dict(valid=False, accuracy_score=40)]), False),
]


@pytest.mark.parametrize("i", range(len(REC_CASES)), ids=[c[0] for c in REC_CASES])
def test_record_schema(i):
    name, kw, want = REC_CASES[i]
    v = _rec(**kw)
    attr = ", ".join(f"{k}={fmt(x) if not isinstance(x, list) else f'[{len(x)} items]'}" for k, x in kw.items()) or "baseline record"
    T_REC.check(i + 1, name, attr, "accepted" if want else "rejected (422)", v, v.startswith("accepted") == want)


GUARD_CASES = [
    ("Top-level 'pose_landmarks'", {"pose_landmarks": [1]}, False),
    ("Nested 'videoFrames'", {"reps": [{"extra": {"videoFrames": "…"}}]}, False),
    ("Nested 'keypoints'", {"a": {"b": {"keypoints": []}}}, False),
    ("'angle_stream'", {"angle_stream": [120, 119]}, False),
    ("Normal summary keys", {"reps": [{"key_metric": 98.2, "errors": [{"key": "knee_valgus"}]}], "error_counts": {"hip_sag": 1}}, True),
]


@pytest.mark.parametrize("i", range(len(GUARD_CASES)), ids=[c[0] for c in GUARD_CASES])
def test_raw_pose_guard(i):
    name, obj, want = GUARD_CASES[i]
    try:
        assert_no_raw_pose(obj)
        v = "accepted"
    except HTTPException as e:
        v = f"rejected {e.status_code}"
    T_REC.check(100 + i + 1, f"Raw-pose guard: {name}", fmt(obj)[:90], "accepted" if want else "rejected 422", v, (v == "accepted") == want)


T_STATUS = qa_table(__name__, "UB-status", level="unit", unit="status_of / set_reached", file="app/sessions/service.py",
                    title="status_of() completed vs incomplete session",
                    objective="To verify a session counts as completed only with outcome 'completed', ≥ 20 s active and ≥ 1 valid rep, "
                              "or as a reached set (≥ 5 valid reps); a record can never count itself in with another outcome.")
STATUS_CASES = [
    ("20 s, 1 valid, completed", dict(active_seconds=20, reps_valid=1, reps_rejected=0, reps=many(1)), "completed"),
    ("19 s, 2 valid", dict(active_seconds=19, reps=None), "incomplete"),
    ("0 valid reps", dict(reps_valid=0, reps_rejected=1, reps=[dict(valid=False, accuracy_score=40)], outcome="needs_work"), "incomplete"),
    ("Outcome too_short even with reps", dict(outcome="too_short"), "incomplete"),
    ("No outcome (old record), base rule met", dict(outcome=None), "completed"),
    ("Reached set, 12 s, 8 valid", dict(active_seconds=12, duration_seconds=12, reps_valid=8, reps_rejected=0, reps=many(8),
                                        target=dict(sets=3, reps=8, rest_s=90), set_number=1, target_reached=True, source="plan"), "completed"),
    ("Reached set of 4 reps (< 5), 12 s", dict(active_seconds=12, reps_valid=4, reps_rejected=0, reps=many(4),
                                               target=dict(sets=2, reps=4, rest_s=90), set_number=1, target_reached=True), "incomplete"),
    ("target_reached but valid < target", dict(active_seconds=12, reps_valid=6, reps_rejected=0, reps=many(6),
                                               target=dict(sets=3, reps=8, rest_s=90), set_number=1, target_reached=True), "incomplete"),
]


@pytest.mark.parametrize("i", range(len(STATUS_CASES)), ids=[c[0] for c in STATUS_CASES])
def test_status(i):
    name, kw, want = STATUS_CASES[i]
    kw = dict(kw)
    if kw.get("reps", 0) is None:
        kw.pop("reps")
        kw["reps"] = base_record()["reps"]
    rec = SessionRecordIn(**base_record(**kw))
    v = status_of(rec)
    T_STATUS.check(i + 1, name, f"active {rec.active_seconds} s, valid {rec.reps_valid}, outcome {rec.outcome}, set reached {set_reached(rec)}",
                   want, v, v == want)


# ── levels ───────────────────────────────────────────────────────────────────
T_LVL = qa_table(__name__, "UB-level", level="unit", unit="total_xp_for_level / level_for_xp / level_title", file="app/gamification/catalog.py",
                 title="level_for_xp() level formula and titles",
                 objective="To verify that level N → N+1 costs 500 + (N−1) × 100 XP (L2 500, L3 1,100, L5 2,600, L10 8,100), "
                           "that the level changes exactly at each threshold and that titles change at levels 5, 10, 15, 20 and 30.")
LVL_CASES = (
    [(f"XP to reach level {L}", f"total_xp_for_level({L})", str(x), (lambda L=L: C.total_xp_for_level(L)), x)
     for L, x in [(1, 0), (2, 500), (3, 1100), (4, 1800), (5, 2600), (6, 3500), (10, 8100), (20, 26600)]]
    + [(f"Level at {x} XP", f"level_for_xp({x})", str(L), (lambda x=x: C.level_for_xp(x)), L)
       for x, L in [(0, 1), (499, 1), (500, 2), (1099, 2), (1100, 3), (8099, 9), (8100, 10), (-50, 1), (10_000_000, None)]]
    + [(f"Title at level {L}", f"level_title({L})", t, (lambda L=L: C.level_title(L)), t)
       for L, t in [(1, "Beginner"), (4, "Beginner"), (5, "Active Mover"), (9, "Active Mover"), (10, "Fitness Enthusiast"),
                    (15, "Form Specialist"), (19, "Form Specialist"), (20, "Movement Master"), (29, "Movement Master"), (30, "MotionForge Elite"), (99, "MotionForge Elite")]]
)


@pytest.mark.parametrize("i", range(len(LVL_CASES)), ids=[c[0] for c in LVL_CASES])
def test_levels(i):
    name, attr, exp, run, want = LVL_CASES[i]
    v = run()
    if want is None:   # very large XP: consistent with the formula (no cap)
        ok = C.total_xp_for_level(v) <= 10_000_000 < C.total_xp_for_level(v + 1)
        exp = "level L with total(L) ≤ 10,000,000 < total(L+1)"
    else:
        ok = v == want
    T_LVL.check(i + 1, name, attr, exp, v, ok)


# ── session XP ───────────────────────────────────────────────────────────────
T_XP = qa_table(__name__, "UB-session-xp", level="unit", unit="compute_session_xp", file="app/gamification/engine.py",
                title="compute_session_xp() XP for one session",
                objective="To verify base 50 (set 1 only) + 5 per valid rep ≥ 90 % (max 50 reps) + 20 for a clean set of ≥ 5 valid reps "
                          "+ 100 for a score > 90 with ≥ 5 valid reps, the 1,500 XP daily cap, and that ineligible sessions earn nothing.")


def xp_rec(valid_accs, score, errors_on_rep=None, error_counts=None, set_number=None, status="completed", rejected=0):
    reps = [dict(valid=True, accuracy_score=a, errors=[{"key": errors_on_rep}] if errors_on_rep and i == 0 else []) for i, a in enumerate(valid_accs)]
    reps += [dict(valid=False, accuracy_score=40)] * rejected
    return dict(status=status, accuracy_avg=score, reps=reps, error_counts=error_counts or {}, set_number=set_number)


XP_CASES = [
    ("SDS example: 8 reps ≥ 90 %, score 92, set had errors", xp_rec([92] * 8, 92, error_counts={"knee_valgus": 2}), 0, 190),
    ("Clean set: 5 reps ≥ 90 %, score 95, no errors", xp_rec([95] * 5, 95), 0, 195),
    ("Score exactly 90 → no perfect-session bonus", xp_rec([95] * 5, 90), 0, 95),
    ("4 valid reps → no set / session bonus", xp_rec([99] * 4, 99), 0, 70),
    ("Rep at 89.9 % earns no rep XP", xp_rec([89.9] * 6, 80), 0, 70),
    ("60 reps ≥ 90 % → rep XP capped at 250", xp_rec([95] * 60, 85, error_counts={"hip_sag": 1}), 0, 300),
    ("Set 2 of a group → no base XP", xp_rec([95] * 5, 95, set_number=2), 0, 145),
    ("Range error doesn't break a clean set", xp_rec([95] * 5, 85, errors_on_rep="partial_range"), 0, 95),
    ("Form error on a valid rep breaks it", xp_rec([95] * 5, 85, errors_on_rep="knee_valgus"), 0, 75),
    ("Rejected reps earn nothing", xp_rec([95] * 2, 70, rejected=6), 0, 60),
    ("Daily cap: 1,400 used, 195 earned", xp_rec([95] * 5, 95), 1400, 100),
    ("Daily cap reached: 1,500 used", xp_rec([95] * 5, 95), 1500, 0),
    ("Incomplete session earns nothing", xp_rec([95] * 5, 95, status="incomplete"), 0, 0),
]


@pytest.mark.parametrize("i", range(len(XP_CASES)), ids=[c[0] for c in XP_CASES])
def test_session_xp(i):
    name, rec, used, want = XP_CASES[i]
    amount, bd = E.compute_session_xp(rec, day_used=used)
    v = f"{amount} (base {bd['base']} + reps {bd['rep_xp']} + set {bd['perfect_set_xp']} + session {bd['perfect_session_xp']}{', capped' if bd.get('capped') else ''})"
    valid = [r for r in rec["reps"] if r["valid"]]
    attr = f"{len(valid)} valid, score {rec['accuracy_avg']}, day used {used}" + (f", set {rec['set_number']}" if rec["set_number"] else "")
    T_XP.check(i + 1, name, attr, str(want), v, amount == want)


# ── badges ───────────────────────────────────────────────────────────────────
T_BADGE = qa_table(__name__, "UB-badges", level="unit", unit="badge_states", file="app/gamification/engine.py",
                   title="badge_states() the 9 badges at their thresholds",
                   objective="To verify each badge is earned exactly at its threshold and not one step before, counting only "
                             "valid reps and completed workouts (sets of one group = one workout).")
D0 = date(2026, 10, 5)  # a Monday


def fact(i, day=None, ex="squat", score=80.0, valid=5, acc=90.0, errors=(), group=None, set_no=None, rejected=0):
    d = day if day is not None else D0 + timedelta(days=i)
    t = datetime(d.year, d.month, d.day, 10, 0) + timedelta(minutes=i)
    reps = [E.Rep(True, acc, tuple(errors)) for _ in range(valid)] + [E.Rep(False, 40.0) for _ in range(rejected)]
    return E.Fact(id=f"s{i}", exercise=ex, started_at=t, ended_at=t + timedelta(minutes=2), local_date=d, score=score,
                  reps=reps, group_id=group, set_number=set_no)


BADGE_CASES = [
    ("first_session", "1 completed session", [fact(0)], True),
    ("first_session", "no sessions", [], False),
    ("ten_sessions", "10 sessions", [fact(i) for i in range(10)], True),
    ("ten_sessions", "9 sessions", [fact(i) for i in range(9)], False),
    ("ten_sessions", "10 sessions = 3 sets × 3 groups + 1 → 4 workouts", [fact(i, day=D0, group=f"g{i // 3}", set_no=i % 3 + 1) for i in range(10)], False),
    ("perfect_form", "score 95, 5 valid", [fact(0, score=95)], True),
    ("perfect_form", "score 94.9, 5 valid", [fact(0, score=94.9)], False),
    ("perfect_form", "score 99, 4 valid", [fact(0, score=99, valid=4)], False),
    ("no_knee_valgus", "50 clean valid squat reps", [fact(i, valid=10) for i in range(5)], True),
    ("no_knee_valgus", "49 clean + 10 with knee_valgus_left", [fact(i, valid=10) for i in range(4)] + [fact(4, valid=9), fact(5, valid=10, errors=("knee_valgus_left",))], False),
    ("no_knee_valgus", "50 clean reps of push-ups", [fact(i, ex="pushup", valid=10) for i in range(5)], False),
    ("streak_master", "7 days in a row", [fact(i) for i in range(7)], True),
    ("streak_master", "6 days, gap, 1 day", [fact(i) for i in range(6)] + [fact(7)], False),
    ("form_master", "7 sessions in a row > 85", [fact(i, score=86) for i in range(7)], True),
    ("form_master", "7 sessions, the 4th exactly 85", [fact(i, score=85 if i == 3 else 90) for i in range(7)], False),
    ("week_warrior", "5 workouts Mon–Fri", [fact(i) for i in range(5)], True),
    ("week_warrior", "5 workouts Thu–Mon (2 weeks)", [fact(i, day=D0 + timedelta(days=3 + i)) for i in range(5)], False),
    ("century", "100 valid reps", [fact(i, valid=20) for i in range(5)], True),
    ("century", "99 valid + 30 rejected", [fact(i, valid=20) for i in range(4)] + [fact(4, valid=19, rejected=30)], False),
    ("all_rounder", "all selectable exercises", [fact(i, ex=e) for i, e in enumerate(C.ALL_ROUNDER_EXERCISES)], True),
    ("all_rounder", "all selectable but one + deadlift", [fact(i, ex=e) for i, e in enumerate(list(C.ALL_ROUNDER_EXERCISES[:-1]) + ["deadlift"])], False),
]


@pytest.mark.parametrize("i", range(len(BADGE_CASES)), ids=[f"{c[0]}:{c[1]}" for c in BADGE_CASES])
def test_badges(i):
    key, desc, facts, want = BADGE_CASES[i]
    today = max((f.local_date for f in facts), default=D0)
    st = E.badge_states(facts, today)[key]
    v = f"{'earned' if st['met'] else 'not earned'} (progress {st['progress']}/{st['target']})"
    T_BADGE.check(i + 1, f"{key}: {desc}", desc, "earned" if want else "not earned", v, st["met"] == want)


# ── weekly challenges ────────────────────────────────────────────────────────
T_CH = qa_table(__name__, "UB-challenges", level="unit", unit="assign_week / challenge_progress / challenge_hint", file="app/gamification/engine.py",
                title="assign_week() weekly challenge assignment and progress",
                objective="To verify 3 challenges per week (1 exercise, 1 consistency, 1 quality), deterministic per user and week, "
                          "never the same set two weeks running, 60 % targets for new users, and progress / hint text.")
WS = date(2026, 10, 12)


def _types(keys):
    ex = sum(1 for k in keys if C.CHALLENGE_BY_KEY[k].get("exercise"))
    cons = sum(1 for k in keys if k in C.CONSISTENCY_CHALLENGES)
    return ex, cons


CH_CASES = [
    ("3 challenges: 1 exercise, 1 consistency, 1 quality", "user u1, pool {squat}, 5 sessions before",
     "3 keys, ≥ 1 exercise, 1 consistency, distinct",
     lambda: [c["key"] for c in E.assign_week("u1", WS, {"squat"}, 5)],
     lambda v: len(v) == 3 and len(set(v)) == 3 and _types(v)[0] >= 1 and _types(v)[1] == 1),
    ("Deterministic for the same user and week", "assign twice", "identical",
     lambda: (E.assign_week("u1", WS, {"squat", "pushup"}, 5), E.assign_week("u1", WS, {"squat", "pushup"}, 5)),
     lambda v: v[0] == v[1]),
    ("Never the same set as last week", "prev_keys = this week's own pick", "a different set",
     lambda: (lambda first: (first, [c["key"] for c in E.assign_week("u1", WS, {"squat"}, 5, prev_keys=first)]))([c["key"] for c in E.assign_week("u1", WS, {"squat"}, 5)]),
     lambda v: set(v[0]) != set(v[1])),
    ("New user (< 3 sessions) → 60 % targets", "sessions_before 2", "each target = round(0.6 × catalog target)",
     lambda: [(c["key"], c["target"], C.CHALLENGE_BY_KEY[c["key"]]["target"]) for c in E.assign_week("u2", WS, {"squat"}, 2)],
     lambda v: all(t == max(1, round(full * 0.6)) for _, t, full in v)),
    ("3 sessions before → full targets", "sessions_before 3", "catalog targets",
     lambda: [(c["key"], c["target"], C.CHALLENGE_BY_KEY[c["key"]]["target"]) for c in E.assign_week("u2", WS, {"squat"}, 3)],
     lambda v: all(t == full for _, t, full in v)),
    ("No recent exercises → squat challenge", "pool ∅", "exercise challenge is a squat one",
     lambda: [C.CHALLENGE_BY_KEY[c["key"]].get("exercise") for c in E.assign_week("u3", WS, set(), 5)],
     lambda v: "squat" in v),
    ("Hidden exercise in the pool is not used", "pool {deadlift}", "no deadlift / hip-thrust challenge",
     lambda: [c["key"] for c in E.assign_week("u4", WS, {"deadlift"}, 5)],
     lambda v: "neutral_deadlift_20" not in v and "glute_drive_25" not in v),
    ("Progress: consistency_5 counts training days (2026-12-06)", "3 sets of group g + 1 other session, same day; + 1 next day", "2",
     lambda: E.challenge_progress(C.CHALLENGE_BY_KEY["consistency_5"], [fact(0, day=WS, group="g", set_no=1), fact(1, day=WS, group="g", set_no=2), fact(2, day=WS, group="g", set_no=3), fact(3, day=WS), fact(4, day=WS + timedelta(days=1))], 5)[0],
     lambda v: v == 2),
    ("Progress: volume_150 counts valid reps only", "2 sessions × 10 valid + 5 rejected", "20",
     lambda: E.challenge_progress(C.CHALLENGE_BY_KEY["volume_150"], [fact(0, day=WS, valid=10, rejected=5), fact(1, day=WS, valid=10, rejected=5)], 150)[0],
     lambda v: v == 20),
    ("Hint at 32 / 50", "challenge_hint(32, 50, 'reps')", "'18 more reps needed'", lambda: E.challenge_hint(32, 50, "reps"), lambda v: v == "18 more reps needed"),
    ("Hint above 70 %", "challenge_hint(40, 50, 'reps')", "'Almost there — 10 more to go'", lambda: E.challenge_hint(40, 50, "reps"), lambda v: v == "Almost there — 10 more to go"),
    ("Hint when done", "challenge_hint(50, 50, 'reps')", "'Completed'", lambda: E.challenge_hint(50, 50, "reps"), lambda v: v == "Completed"),
]


@pytest.mark.parametrize("i", range(len(CH_CASES)), ids=[c[0] for c in CH_CASES])
def test_challenges(i):
    name, attr, exp, run, ok = CH_CASES[i]
    v = run()
    T_CH.check(i + 1, name, attr, exp, v, bool(ok(v)))


# ── leaderboard names ────────────────────────────────────────────────────────
T_LB = qa_table(__name__, "UB-leaderboard-names", level="unit", unit="display_name / initials", file="app/gamification/service.py",
                title="display_name() leaderboard privacy: first name + last initial",
                objective="To verify the leaderboard never shows an email or a full surname: 'First L.' or 'Athlete'.")
LB_CASES = [
    ("Two names", "Zain Hamza", "Zain H."), ("Three names → last initial", "syed hamza ali", "Syed A."), ("One name", "zain", "Zain"),
    ("Email as name", "zain@gmail.com", "Athlete"), ("Empty", "", "Athlete"), ("None", None, "Athlete"),
    ("Very long first name cut to 20", "A" * 30 + " Khan", "A" + "a" * 19 + " K."),
]


@pytest.mark.parametrize("i", range(len(LB_CASES)), ids=[c[0] for c in LB_CASES])
def test_leaderboard_names(i):
    name, full, want = LB_CASES[i]
    v = display_name(full)
    T_LB.check(i + 1, name, f"full_name={fmt(full)}", f"'{want}'", v, v == want)


def test_initials():
    v = [initials("Zain H."), initials("Athlete")]
    T_LB.check(len(LB_CASES) + 1, "Initials", "initials('Zain H.'), initials('Athlete')", "['ZH', 'A']", v, v == ["ZH", "A"])


# ── analytics metrics ────────────────────────────────────────────────────────
T_MET = qa_table(__name__, "UB-metrics", level="unit", unit="weighted_accuracy / streaks / accuracy_delta / best_bucket / sessions_delta_text",
                 file="app/analytics/metrics.py",
                 title="Analytics metrics: accuracy, streaks and improvement text",
                 objective="To verify the rep-weighted accuracy, the local-day streak (today without a session doesn't break it), "
                           "and that improvement text is only produced from real data.")
T0 = date(2026, 10, 17)
MET_CASES = [
    ("Rep-weighted accuracy", "(90, 10 reps), (60, 2 reps)", "85.0", lambda: M.weighted_accuracy([(90, 10), (60, 2)]), lambda v: v == 85.0),
    ("Null accuracy ignored", "(None, 5), (80, 5)", "80.0", lambda: M.weighted_accuracy([(None, 5), (80, 5)]), lambda v: v == 80.0),
    ("No reps → None (not 0, not 100)", "[]", "None", lambda: M.weighted_accuracy([]), lambda v: v is None),
    ("Streak through today", "days 15, 16, 17; today 17", "(3, 3)", lambda: M.streaks({T0 - timedelta(2), T0 - timedelta(1), T0}, T0), lambda v: v == (3, 3)),
    ("No session yet today keeps the streak", "days 15, 16; today 17", "(2, 2)", lambda: M.streaks({T0 - timedelta(2), T0 - timedelta(1)}, T0), lambda v: v == (2, 2)),
    ("Missed yesterday breaks it", "days 14, 15; today 17", "(0, 2)", lambda: M.streaks({T0 - timedelta(3), T0 - timedelta(2)}, T0), lambda v: v == (0, 2)),
    ("Best run kept", "days 1–5, 16, 17", "(2, 5)", lambda: M.streaks({date(2026, 10, d) for d in (1, 2, 3, 4, 5, 16, 17)}, T0), lambda v: v == (2, 5)),
    ("No days", "∅", "(0, 0)", lambda: M.streaks(set(), T0), lambda v: v == (0, 0)),
    ("Accuracy delta", "cur 82.5, prev 80.2", "(2.3, '+2.3% vs last 30 days')", lambda: M.accuracy_delta(82.5, 80.2), lambda v: v == (2.3, "+2.3% vs last 30 days")),
    ("No previous period", "cur 82.5, prev None", "(None, 'First 30 days, keep going')", lambda: M.accuracy_delta(82.5, None), lambda v: v == (None, "First 30 days, keep going")),
    ("No sessions text", "0, 0, total 0", "'No sessions yet'", lambda: M.sessions_delta_text(0, 0, 0), lambda v: v == "No sessions yet"),
    ("First week text", "this 3, prev 0, total 3", "'First week, keep going'", lambda: M.sessions_delta_text(3, 0, 3), lambda v: v == "First week, keep going"),
    ("Weekly delta text", "this 3, prev 2, total 9", "'+3 this week'", lambda: M.sessions_delta_text(3, 2, 9), lambda v: v == "+3 this week"),
    ("Best bucket: tie → more valid reps", "A 90 % / 10 reps, B 90 % / 25 reps", "B",
     lambda: M.best_bucket([{"k": "A", "sessions": 1, "accuracy": 90, "valid_reps": 10}, {"k": "B", "sessions": 2, "accuracy": 90, "valid_reps": 25}])["k"], lambda v: v == "B"),
    ("Best bucket ignores empty buckets", "A no sessions 99 %, B 70 %", "B",
     lambda: M.best_bucket([{"k": "A", "sessions": 0, "accuracy": 99}, {"k": "B", "sessions": 1, "accuracy": 70}])["k"], lambda v: v == "B"),
    ("Error key left/right merged", "error_base('knee_valgus_left')", "('knee_valgus', 'left')", lambda: M.error_base("knee_valgus_left"), lambda v: v == ("knee_valgus", "left")),
]


@pytest.mark.parametrize("i", range(len(MET_CASES)), ids=[c[0] for c in MET_CASES])
def test_metrics(i):
    name, attr, exp, run, ok = MET_CASES[i]
    v = run()
    T_MET.check(i + 1, name, attr, exp, v, bool(ok(v)))
