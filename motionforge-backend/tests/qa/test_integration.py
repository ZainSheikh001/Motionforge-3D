"""Part C (5.4) integration tests — interfaces and data flow between modules, through the real
FastAPI app and a throwaway local PostgreSQL (tests/conftest.py: pgserver + migrations; never
Supabase). Sessions are created through POST /sessions/complete with realistic records (the
camera is not needed for these interfaces). Where a frontend module is part of the interface
(exercise catalog, plan generator, plan completion, offline outbox) the REAL module is run
through tests/qa/tools/bridge.mjs on the data the API returned.

    venv/Scripts/python -m pytest tests/qa/test_integration.py -q
"""
import json
import socket
import subprocess
import tempfile
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text

from app.database import engine
from tests.conftest import make_record, make_user
from tests.qa.harness import fmt, qa_table

API = "/api/v1"
KHI = ZoneInfo("Asia/Karachi")
FRONTEND = Path(__file__).resolve().parents[3] / "motionforge-frontend"


# ── helpers ──────────────────────────────────────────────────────────────────
def sql(q, **p):
    with engine.connect() as c:
        return [dict(r._mapping) for r in c.execute(text(q), p)]


def one(q, **p):
    rows = sql(q, **p)
    return list(rows[0].values())[0] if rows else None


def utc_iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(tzinfo=None).isoformat() + "Z"


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def reps(n_valid, acc=92.0, n_rejected=0, rej_acc=45.0, errors=None, metric=95.0):
    out = [{"rep_number": i + 1, "valid": True, "accuracy_score": acc, "duration_ms": 1900, "key_metric": metric, "side": "body",
            "errors": list(errors or [])} for i in range(n_valid)]
    out += [{"rep_number": None, "valid": False, "rejected_reason": "partial_range", "accuracy_score": rej_acc, "duration_ms": 1400,
             "key_metric": 121.0, "side": "body", "errors": []} for _ in range(n_rejected)]
    return out


def rec(start: datetime, *, exercise="squat", n_valid=8, acc=92.0, n_rejected=0, rej_acc=45.0, score=None, tz="Asia/Karachi",
        active=60, outcome="completed", **kw):
    rr = reps(n_valid, acc, n_rejected, rej_acc)
    sc = score if score is not None else (round(sum(r["accuracy_score"] for r in rr) / len(rr), 1) if rr else None)
    r = make_record(start.astimezone(timezone.utc).replace(tzinfo=None), exercise=exercise, tz=tz, reps=rr, accuracy=sc,
                    active_seconds=active, outcome=outcome, rejected_reasons={"partial_range": n_rejected} if n_rejected else {})
    r["started_at"] = utc_iso(start)
    r["ended_at"] = utc_iso(start + timedelta(minutes=3))
    r.update(kw)
    return r


def post(client, h, r):
    return client.post(f"{API}/sessions/complete", json=r, headers=h)


def bridge(cmd, data):
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
        json.dump(data, f)
    p = subprocess.run(["node", "--import", "./scripts/esm-loader.mjs", "tests/qa/tools/bridge.mjs", cmd, f.name],
                       cwd=FRONTEND, capture_output=True, text=True, timeout=120, encoding="utf-8")
    try:
        return json.loads(p.stdout)
    except json.JSONDecodeError:
        return {"error": (p.stdout + p.stderr)[-500:]}


def named_user(client, name, email=None):
    u, h = make_user(email)
    client.post(f"{API}/profile/me", json={"full_name": name, "age": 25, "height_cm": 175, "weight_kg": 70, "fitness_level": "beginner"}, headers=h)
    return u, h


IT_OBJ = "To ensure {what} and the interface between module '{a}' and module '{b}' is running correctly."


def table(key, n, scenario, what, a, b, iface):
    return qa_table(__name__, key, level="integration", number=n, title=f"Integration Testing {n}: {scenario}", interface=iface,
                    objective=IT_OBJ.format(what=what, a=a, b=b))


# ── IT-1 Workout ↔ Session API ↔ Database ───────────────────────────────────
T1 = table("IT-1", 1, "Workout session record → Session API → Database", "a finished workout is stored once, with exactly the numbers the app showed,",
           "Live Workout (session record)", "Session API / Database", "Live Workout ↔ POST /sessions/complete ↔ PostgreSQL")


def test_it1_session_record_to_db(client):
    u, h = make_user()
    start = now_utc() - timedelta(minutes=30)
    r = rec(start, exercise="pushup", n_valid=8, acc=92, n_rejected=2, rej_acc=45, mode="athlete", camera_view="side",
            target={"sets": 3, "reps": 8, "rest_s": 45}, source="plan", set_number=1, target_reached=True, group_id="grp-it1")
    res = post(client, h, r)
    sid = res.json().get("id")
    T1.soft(1, "Save the record", "8 valid + 2 rejected push-ups, athlete, set 1/3", "201 Created", res.status_code, res.status_code == 201)
    row = (sql("SELECT * FROM workout_sessions WHERE id = :i", i=sid) or [{}])[0]
    got = {k: (float(row[k]) if k == "overall_score" else row[k]) for k in ("reps_valid", "reps_rejected", "total_reps", "overall_score", "status", "outcome", "mode", "set_number", "group_id", "source")}
    want = {"reps_valid": 8, "reps_rejected": 2, "total_reps": 10, "overall_score": r["accuracy_avg"], "status": "completed", "outcome": "completed",
            "mode": "athlete", "set_number": 1, "group_id": "grp-it1", "source": "plan"}
    T1.soft(2, "workout_sessions row = record", "SELECT … FROM workout_sessions", fmt(want), got, got == want)
    T1.soft(3, "Target stored", "workout_sessions.target", "{sets 3, reps 8, rest_s 45}", row.get("target"), row.get("target") == {"sets": 3, "reps": 8, "rest_s": 45})
    sets = sql("SELECT exercise_type, rep_count FROM exercise_sets WHERE session_id = :i", i=sid)
    T1.soft(4, "One exercise_sets row", "SELECT FROM exercise_sets", "1 row, pushup, rep_count 8", sets, sets == [{"exercise_type": "pushup", "rep_count": 8}])
    rd = sql("SELECT r.valid, r.rep_number, r.accuracy_score FROM rep_data r JOIN exercise_sets s ON s.id = r.set_id WHERE s.session_id = :i ORDER BY r.attempt_index", i=sid)
    T1.soft(5, "Every attempt stored in rep_data", "SELECT FROM rep_data", "10 rows: 8 valid numbered 1–8, 2 rejected without a number",
            f"{len(rd)} rows, valid {sum(1 for x in rd if x['valid'])}, numbers {[x['rep_number'] for x in rd]}",
            len(rd) == 10 and [x["rep_number"] for x in rd if x["valid"]] == list(range(1, 9)) and all(x["rep_number"] is None for x in rd if not x["valid"]))
    again = post(client, h, r)
    n = one("SELECT count(*) FROM workout_sessions WHERE client_session_id = :c", c=r["client_session_id"])
    T1.soft(6, "Same client_session_id again (retry)", "POST the same record twice", "200, same id, still 1 row",
            f"{again.status_code}, same id {again.json().get('id') == sid}, rows {n}", again.status_code == 200 and again.json().get("id") == sid and n == 1)
    g = client.get(f"{API}/sessions/{sid}", headers=h).json()
    T1.soft(7, "GET /sessions/{id} returns the stored numbers", "GET detail", "reps 8/2, score, set 1, group, mode athlete",
            {k: g.get(k) for k in ("reps_valid", "reps_rejected", "accuracy_avg", "set_number", "group_id", "mode")},
            (g.get("reps_valid"), g.get("reps_rejected"), g.get("accuracy_avg"), g.get("set_number"), g.get("group_id"), g.get("mode")) == (8, 2, r["accuracy_avg"], 1, "grp-it1", "athlete"))
    T1.soft(8, "Times returned in UTC ISO with Z", "started_at", "ends with 'Z', equals the sent instant",
            g.get("started_at"), str(g.get("started_at", "")).endswith("Z") and g["started_at"][:19] == r["started_at"][:19])
    bad = rec(start, n_valid=3)
    bad["pose_landmarks"] = [[0.1, 0.2, 0.3]] * 33
    rb = post(client, h, bad)
    nb = one("SELECT count(*) FROM workout_sessions WHERE client_session_id = :c", c=bad["client_session_id"])
    T1.soft(9, "Record carrying landmarks is refused", "extra key pose_landmarks (33 × xyz)", "422, nothing stored", f"{rb.status_code}, rows {nb}", rb.status_code == 422 and nb == 0)
    big = rec(start, n_valid=3)
    big["notes_blob"] = "x" * (205 * 1024)
    rg = post(client, h, big)
    T1.soft(10, "Record over 200 KB is refused", "205 KB body", "413", rg.status_code, rg.status_code == 413)
    nw = rec(start + timedelta(minutes=5), n_valid=0, n_rejected=6, outcome="needs_work")
    rn = post(client, h, nw)
    T1.soft(11, "0 valid reps → saved as incomplete", "outcome needs_work, 6 rejected", "201, status incomplete",
            f"{rn.status_code}, {rn.json().get('status')}", rn.status_code == 201 and rn.json().get("status") == "incomplete")
    T1.finish()


# ── IT-2 Session ↔ Gamification ─────────────────────────────────────────────
T2 = table("IT-2", 2, "Session save → Gamification ledger → Profile XP / level / badges / challenges", "XP is awarded once per session, exactly as the summary shows it,",
           "Session API", "Gamification", "POST /sessions/complete ↔ gamification.service (xp_events, user_badges, user_challenges) ↔ GET /gamification/me")


def test_it2_session_gamification(client):
    u, h = make_user()
    t0 = now_utc() - timedelta(hours=2)
    ch_before = client.get(f"{API}/gamification/challenges?tz=Asia/Karachi", headers=h).json()
    r1 = rec(t0, n_valid=8, acc=92, score=92, error_counts={"knee_valgus": 2})
    ev = post(client, h, r1).json()["gamification_events"]
    bd = ev["breakdown"]
    T2.soft(1, "SDS example through the save path", "8 valid ≥ 90 %, score 92, knee_valgus cue in session", "session XP 190 = 50 + 40 + 0 + 100",
            f"{ev['xp_earned']} = {bd['base']} + {bd['rep_xp']} + {bd['perfect_set_xp']} + {bd['perfect_session_xp']}",
            ev["xp_earned"] == 190 and bd["base"] + bd["rep_xp"] + bd["perfect_set_xp"] + bd["perfect_session_xp"] == 190)
    led = sql("SELECT source, source_id, amount FROM xp_events WHERE user_id = :u ORDER BY created_at, source", u=u.id)
    T2.soft(2, "Ledger rows for the session", "SELECT FROM xp_events", "session 190 + badge first_session 100 (+ challenge rows if completed)",
            [(x["source"], x["amount"]) for x in led], ("session", 190) in [(x["source"], x["amount"]) for x in led] and ("badge", 100) in [(x["source"], x["amount"]) for x in led])
    me = client.get(f"{API}/gamification/me?tz=Asia/Karachi", headers=h).json()
    total = one("SELECT COALESCE(SUM(amount),0) FROM xp_events WHERE user_id = :u", u=u.id)
    cache = one("SELECT xp_points FROM gamification_profiles WHERE user_id = :u", u=u.id)
    T2.soft(3, "Ledger sum = profile cache = /gamification/me", "SUM(xp_events), gamification_profiles.xp_points, me.xp_points", "all equal, = total_xp_earned",
            f"{total} / {cache} / {me['xp_points']} / {ev['total_xp_earned']}", total == cache == me["xp_points"] == ev["total_xp_earned"])
    T2.soft(4, "Level and title from the formula", f"xp {me['xp_points']}", "level 1 'Beginner', 500 XP span", f"level {me['level']} '{me['level_title']}', span {me['xp_level_span']}",
            me["level"] == 1 and me["level_title"] == "Beginner" and me["xp_level_span"] == 500)
    b = {x["key"]: x for x in me["badges"]}
    T2.soft(5, "first_session badge earned once", "me.badges + SELECT user_badges", "earned, 1 user_badges row",
            f"earned {b['first_session']['earned']}, rows {one('SELECT count(*) FROM user_badges WHERE user_id = :u AND badge_key = :k', u=u.id, k='first_session')}",
            b["first_session"]["earned"] and one("SELECT count(*) FROM user_badges WHERE user_id = :u AND badge_key = 'first_session'", u=u.id) == 1)
    n_before = one("SELECT count(*) FROM xp_events WHERE user_id = :u", u=u.id)
    post(client, h, r1)
    client.get(f"{API}/gamification/me?tz=Asia/Karachi", headers=h)
    n_after = one("SELECT count(*) FROM xp_events WHERE user_id = :u", u=u.id)
    T2.soft(6, "Saving the same session again awards nothing", "POST r1 again + GET /me", "xp_events count unchanged", f"{n_before} → {n_after}", n_before == n_after)
    # level-up: enough sessions to pass 500 XP
    lv = None
    for i in range(1, 5):
        e = post(client, h, rec(t0 + timedelta(minutes=10 * i), n_valid=8, acc=92, score=92, error_counts={"knee_valgus": 1})).json()["gamification_events"]
        if e.get("leveled_up"):
            lv = e
            break
    from app.gamification.catalog import level_for_xp
    tot = one("SELECT COALESCE(SUM(amount),0) FROM xp_events WHERE user_id = :u", u=u.id)
    T2.soft(7, "Level-up reported on the session that crossed 500 XP", "more 190-XP sessions (+ any weekly challenge they complete)",
            "leveled_up true, level 1 → level_for_xp(ledger total) (≥ 2)",
            f"{lv['level_before']} → {lv['level_after']} ({lv['total_xp_earned']} XP that session, ledger {tot} → level {level_for_xp(tot)})" if lv else "never leveled up",
            bool(lv) and lv["level_before"] == 1 and lv["level_after"] >= 2 and lv["level_after"] == level_for_xp(tot))
    dup = sql("SELECT user_id, source, source_id, count(*) n FROM xp_events GROUP BY 1, 2, 3 HAVING count(*) > 1")
    T2.soft(8, "No duplicate ledger rows (SQL)", "GROUP BY user_id, source, source_id HAVING count > 1", "0 rows", f"{len(dup)} rows", len(dup) == 0)
    ch_after = client.get(f"{API}/gamification/challenges?tz=Asia/Karachi", headers=h).json()
    key = lambda c: c["key"]  # noqa: E731
    before = {key(c): c["progress"] for c in ch_before.get("active", [])}
    after_list = ch_after.get("active", [])
    cons = [c for c in after_list if c["key"] in ("consistency_5", "streak_3", "volume_150", "quality_3")]
    T2.soft(9, "Weekly challenge progress follows the sessions", "consistency / quality challenge before vs after 5 sessions", "progress increased",
            {c["key"]: f"{before.get(c['key'], 0)} → {c['progress']}" for c in cons}, bool(cons) and all(c["progress"] > before.get(c["key"], 0) for c in cons))
    nw = post(client, h, rec(t0 + timedelta(minutes=90), n_valid=0, n_rejected=5, outcome="needs_work")).json()
    led_nw = one("SELECT count(*) FROM xp_events WHERE user_id = :u AND source_id = :s", u=u.id, s=nw["id"])
    T2.soft(10, "Incomplete session earns nothing", "needs_work session", "eligible false, no ledger row", f"eligible {nw['gamification_events'].get('eligible')}, rows {led_nw}",
            nw["gamification_events"].get("eligible") is False and led_nw == 0)
    T2.finish()


def test_it2_daily_cap(client):
    u, h = make_user()
    t0 = now_utc() - timedelta(hours=3)
    got = []
    for i in range(9):   # 9 × 400-XP sessions (50 base + 250 rep cap + 100) = 3,600 uncapped
        e = post(client, h, rec(t0 + timedelta(minutes=5 * i), n_valid=60, acc=95, score=95, error_counts={"hip_sag": 1}, active=300)).json()["gamification_events"]
        got.append(e["xp_earned"])
    sess = one("SELECT COALESCE(SUM(amount),0) FROM xp_events WHERE user_id = :u AND source = 'session'", u=u.id)
    T2.soft(11, "Daily cap 1,500 session XP through the save path", "9 sessions × 400 XP on one local day", "session XP total 1,500; later sessions 0",
            f"per session {got}, total {sess}", sess == 1500 and got[-1] == 0)
    T2.finish()


# ── IT-3 Dashboard ↔ Analytics ↔ History ────────────────────────────────────
T3 = table("IT-3", 3, "Saved sessions → Dashboard / Analytics / History / Gamification numbers", "the same sessions give the same numbers on every screen,",
           "Session API", "Analytics / Dashboard / History", "workout_sessions ↔ GET /analytics/overview, /progress, /exercises ↔ GET /sessions ↔ GET /gamification/me")


def test_it3_numbers_everywhere(client):
    u, h = make_user()
    now_k = datetime.now(KHI)
    today = now_k.date()
    yday = today - timedelta(days=1)
    t_today = now_utc() - timedelta(minutes=40)
    t_yday = datetime(yday.year, yday.month, yday.day, 12, 0, tzinfo=KHI)
    # 00:30 Karachi today = the previous day in UTC (19:30Z) → must count on the Karachi date
    t_mid = datetime(today.year, today.month, today.day, 0, 30, tzinfo=KHI)
    rs = [
        rec(t_today, n_valid=10, acc=90, n_rejected=2, rej_acc=40, group_id="g-day", set_number=1, target={"sets": 2, "reps": 10, "rest_s": 90}, target_reached=True, source="plan"),
        rec(t_today + timedelta(minutes=5), n_valid=10, acc=80, group_id="g-day", set_number=2, target={"sets": 2, "reps": 10, "rest_s": 90}, target_reached=True, source="plan"),
        rec(t_yday, exercise="pushup", n_valid=6, acc=70),
        rec(t_mid, exercise="dumbbell_side_bend", n_valid=5, acc=86),
        rec(t_today + timedelta(minutes=10), n_valid=0, n_rejected=4, outcome="needs_work"),
    ]
    for r in rs:
        post(client, h, r)
    completed = rs[:4]
    attempts = sum(len(r["reps"]) for r in completed)
    wacc = round(sum(r["accuracy_avg"] * len(r["reps"]) for r in completed) / attempts, 1)
    valid = sum(r["reps_valid"] for r in completed)
    ov = client.get(f"{API}/analytics/overview?tz=Asia/Karachi", headers=h).json()
    me = client.get(f"{API}/gamification/me?tz=Asia/Karachi", headers=h).json()
    hist = client.get(f"{API}/sessions?limit=50", headers=h).json()
    hist_c = client.get(f"{API}/sessions?limit=50&status=completed", headers=h).json()
    ex = client.get(f"{API}/analytics/exercises?period=week&tz=Asia/Karachi", headers=h).json()
    pr = client.get(f"{API}/analytics/progress?period=week&tz=Asia/Karachi", headers=h).json()
    T3.soft(1, "Accuracy = rep-weighted mean over all attempts of completed sessions", "4 completed (12, 10, 6, 5 attempts) + 1 incomplete", f"{wacc}",
            ov.get("avg_accuracy"), ov.get("avg_accuracy") == wacc)
    T3.soft(2, "Valid reps (completed sessions only)", "10 + 10 + 6 + 5 (+0 incomplete)", str(valid), ov.get("total_valid_reps"), ov.get("total_valid_reps") == valid)
    T3.soft(3, "Workouts counted by group_id (2 sets = 1 workout)", "g-day set 1 + set 2, 1 push-up, 1 side bend", "3 on Dashboard and Gamification",
            f"dashboard {ov.get('total_sessions')}, gamification {me.get('total_sessions')}", ov.get("total_sessions") == 3 and me.get("total_sessions") == 3)
    T3.soft(4, "History lists every saved session; filter completed", "GET /sessions, ?status=completed", "5 rows, 4 completed",
            f"{hist.get('total')} rows, {hist_c.get('total')} completed", hist.get("total") == 5 and hist_c.get("total") == 4)
    inc = [x for x in hist["items"] if x["status"] == "incomplete"]
    T3.soft(5, "Incomplete session kept in History, labelled by outcome", "needs_work row", "status incomplete, outcome needs_work",
            [(x["status"], x["outcome"]) for x in inc], [(x["status"], x["outcome"]) for x in inc] == [("incomplete", "needs_work")])
    T3.soft(6, "Streak in Karachi local days (Dashboard = Gamification)", f"sessions on {yday} and {today} (PKT)", "2 days on both",
            f"dashboard {ov.get('current_streak_days')}, gamification {me.get('current_streak')}", ov.get("current_streak_days") == 2 and me.get("current_streak") == 2)
    day_bucket = {b["key"]: b for b in pr.get("buckets", [])}
    today_valid = sum(r["reps_valid"] for r in completed if datetime.fromisoformat(r["started_at"].replace("Z", "+00:00")).astimezone(KHI).date() == today)
    T3.soft(7, "00:30 Karachi session on its Karachi date", f"side bend at {today} 00:30 PKT = {t_mid.astimezone(timezone.utc):%Y-%m-%d %H:%M} UTC",
            f"bucket {today} = {today_valid} valid reps (incl. its 5)", day_bucket.get(str(today), {}).get("valid_reps"),
            day_bucket.get(str(today), {}).get("valid_reps") == today_valid)
    ex_valid = sum(e["total_valid_reps"] for e in ex.get("exercises", []))
    week_start = today - timedelta(days=today.weekday())
    wk_valid = sum(r["reps_valid"] for r in completed if datetime.fromisoformat(r["started_at"].replace("Z", "+00:00")).astimezone(KHI).date() >= week_start)
    T3.soft(8, "Exercise breakdown (this week) sums to the same valid reps", f"week from {week_start}", str(wk_valid), ex_valid, ex_valid == wk_valid)
    last = ov.get("last_session") or {}
    T3.soft(9, "Recent session on Dashboard = latest History row", "overview.last_session vs /sessions[0]", "same id",
            f"{str(last.get('id'))[:8]} vs {str(hist['items'][0]['id'])[:8]}", last.get("id") == hist["items"][0]["id"])
    T3.finish()


# ── IT-4 My Plan ↔ Setup ↔ Live (set-per-session) ↔ Plan adherence ──────────
T4 = table("IT-4", 4, "My Plan → Workout Setup → Live (one set per session) → Plan adherence", "each plan set is its own session and the plan shows the day done only after the last set,",
           "Workout Setup / Live Workout (sets)", "Session API / My Plan (planCompletion)", "GET /sessions/set-progress ↔ POST /sessions/complete ↔ GET /sessions ↔ planCompletion.buildCompletionMap")


def test_it4_sets_and_plan(client):
    u, h = make_user()
    tgt = {"sets": 3, "reps": 10, "rest_s": 90}
    q = f"{API}/sessions/set-progress?exercise=squat&source=plan&sets=3&reps=10&tz=Asia/Karachi"
    sp = lambda: client.get(q, headers=h).json()  # noqa: E731
    p0 = sp()
    T4.soft(1, "New day starts at Set 1", "no sessions today", "next_set 1, sets_done 0", f"next {p0['next_set']}, done {p0['sets_done']}", p0["next_set"] == 1 and p0["sets_done"] == 0)
    t = now_utc() - timedelta(minutes=50)
    s1 = post(client, h, rec(t, n_valid=10, set_number=1, target=tgt, target_reached=True, source="plan", group_id="g4")).json()
    p1 = sp()
    T4.soft(2, "Set 1 reached → Set 2 next", "set 1, 10/10 valid", "next_set 2, sets_done 1, group g4", f"next {p1['next_set']}, done {p1['sets_done']}, group {p1['group_id']}",
            p1["next_set"] == 2 and p1["sets_done"] == 1 and p1["group_id"] == "g4")
    post(client, h, rec(t + timedelta(minutes=3), n_valid=6, set_number=2, target=tgt, target_reached=False, source="plan", group_id="g4"))
    p2 = sp()
    T4.soft(3, "Early End (6/10) repeats the set", "set 2 ended at 6 valid reps", "next_set still 2", f"next {p2['next_set']}", p2["next_set"] == 2)
    s2 = post(client, h, rec(t + timedelta(minutes=6), n_valid=10, set_number=2, target=tgt, target_reached=True, source="plan", group_id="g4")).json()
    T4.soft(4, "Base XP only on Set 1 of the group", "breakdown.base of set 1 / set 2", "50 / 0",
            f"{s1['gamification_events']['breakdown']['base']} / {s2['gamification_events']['breakdown']['base']}",
            s1["gamification_events"]["breakdown"]["base"] == 50 and s2["gamification_events"]["breakdown"]["base"] == 0)
    post(client, h, rec(t + timedelta(minutes=9), n_valid=10, set_number=3, target=tgt, target_reached=True, source="plan", group_id="g4"))
    p3 = sp()
    T4.soft(5, "Last set reached → today's sets done", "sets 1, 2, 3 reached", "done true, sets_done 3", f"done {p3['done']}, sets_done {p3['sets_done']}", p3["done"] is True and p3["sets_done"] == 3)
    post(client, h, rec(t + timedelta(minutes=12), n_valid=10, set_number=1, target={"sets": 2, "reps": 10, "rest_s": 90}, target_reached=True, source="custom", group_id="g4c"))
    pc = client.get(f"{API}/sessions/set-progress?exercise=squat&source=custom&sets=2&reps=10&tz=Asia/Karachi", headers=h).json()
    T4.soft(6, "Custom sets tracked separately from the plan", "custom 2 × 10, set 1 reached", "custom next_set 2; plan still done", f"custom next {pc['next_set']}, plan done {sp()['done']}",
            pc["next_set"] == 2 and sp()["done"] is True)
    p12 = client.get(f"{API}/sessions/set-progress?exercise=squat&source=plan&sets=3&reps=12&tz=Asia/Karachi", headers=h).json()
    T4.soft(7, "Changed target values start again at Set 1", "plan 3 × 12 instead of 3 × 10", "next_set 1", f"next {p12['next_set']}", p12["next_set"] == 1)
    yday = datetime.now(KHI) - timedelta(days=1)
    post(client, h, rec(yday.replace(hour=12, minute=0), exercise="pushup", n_valid=10, set_number=1, target=tgt, target_reached=True, source="plan", group_id="g4y"))
    py = client.get(f"{API}/sessions/set-progress?exercise=pushup&source=plan&sets=3&reps=10&tz=Asia/Karachi", headers=h).json()
    T4.soft(8, "Yesterday's sets don't count today", "push-up set 1 reached yesterday", "today next_set 1", f"next {py['next_set']}", py["next_set"] == 1)
    # plan adherence needs a planned workout day: the last Mon–Fri before today (today may be a rest day)
    wd = datetime.now(KHI).date() - timedelta(days=1)
    while wd.weekday() > 4:
        wd -= timedelta(days=1)
    tw = datetime(wd.year, wd.month, wd.day, 10, 0, tzinfo=KHI)
    for n in (1, 2, 3):
        post(client, h, rec(tw + timedelta(minutes=4 * n), n_valid=10, set_number=n, target=tgt, target_reached=True, source="plan", group_id="g4w"))
    post(client, h, rec(tw + timedelta(minutes=20), n_valid=10, set_number=1, target={"sets": 1, "reps": 10, "rest_s": 90}, target_reached=True, source="custom", group_id="g4wc"))
    rows = client.get(f"{API}/sessions?limit=50&status=completed&exercise=squat", headers=h).json()["items"]
    plan_rows = [x for x in rows if x["group_id"] in ("g4w", "g4wc")]
    adh = bridge("completion", {"rows": plan_rows, "mode": "gym", "exercise": "squat"})
    e = adh.get("entry") or {}
    T4.soft(9, "Plan adherence (frontend planCompletion on the API rows)", f"{wd}: 3 plan sets reached + 1 custom set", "squat full, sets 3/3, custom not counted (reps 30)",
            f"{e.get('status')}, sets {e.get('sets_done')}/{e.get('sets_total')}, reps {e.get('reps_done')} (plan {adh.get('prefs')})" if e else adh,
            e.get("status") == "full" and e.get("sets_done") == 3 and e.get("reps_done") == 30)
    T4.finish()


# ── IT-5 Profile mode ↔ Setup ↔ Plan generator ↔ Session.mode ──────────────
T5 = table("IT-5", 5, "Profile mode → Workout Setup exercise list → Plan generator → saved session mode", "the training mode chosen in the profile drives the exercise list, the plan and the saved sessions,",
           "Profile API", "Workout Setup / Plan generator / Session API", "PATCH /profile/me/mode ↔ exerciseCatalog / workoutPlanGenerator ↔ POST /sessions/complete ↔ GET /analytics/overview?mode=")


def test_it5_mode_flow(client):
    u, h = named_user(client, "Mode Tester")
    r = client.patch(f"{API}/profile/me/mode", json={"preferred_mode": "athlete"}, headers=h)
    prof = client.get(f"{API}/profile/me", headers=h).json()
    T5.soft(1, "Switch to Athlete", "PATCH /profile/me/mode {athlete}", "200, profile mode athlete", f"{r.status_code}, {prof.get('preferred_mode')}", r.status_code == 200 and prof.get("preferred_mode") == "athlete")
    ex = bridge("exercises", {"mode": prof.get("preferred_mode")})
    T5.soft(2, "Setup list for the profile's mode", "exerciseCatalog.getExercisesForMode(profile mode)", "4 exercises, no bicep curl (row hidden, shoulder press added 2026-12-05)", ex,
            len(ex.get("keys", [])) == 4 and "dumbbell_bicep_curl" not in ex.get("keys", []))
    pd = bridge("planDays", {"mode": prof.get("preferred_mode"), "goal": "stamina"})
    T5.soft(3, "Plan generator for the profile's mode", "planDays(athlete, stamina)", "Conditioning A / B / C", [d["name"] for d in pd.get("days", [])],
            [d["name"] for d in pd.get("days", [])] == ["Conditioning A", "Conditioning B", "Conditioning C"])
    s = post(client, h, rec(now_utc() - timedelta(minutes=20), exercise="pushup", mode=prof.get("preferred_mode"))).json()
    T5.soft(4, "Session saved with the profile's mode", "record.mode = profile mode", "stored mode athlete", one("SELECT mode FROM workout_sessions WHERE id = :i", i=s["id"]),
            one("SELECT mode FROM workout_sessions WHERE id = :i", i=s["id"]) == "athlete")
    a = client.get(f"{API}/analytics/overview?tz=Asia/Karachi&mode=athlete", headers=h).json()
    g = client.get(f"{API}/analytics/overview?tz=Asia/Karachi&mode=gym", headers=h).json()
    T5.soft(5, "Analytics mode filter", "overview ?mode=athlete / ?mode=gym", "1 / 0 sessions", f"{a.get('total_sessions')} / {g.get('total_sessions')}", a.get("total_sessions") == 1 and g.get("total_sessions") == 0)
    client.patch(f"{API}/profile/me/mode", json={"preferred_mode": "gym"}, headers=h)
    prof2 = client.get(f"{API}/profile/me", headers=h).json()
    ex2 = bridge("exercises", {"mode": prof2.get("preferred_mode")})
    T5.soft(6, "Switch back to Gym", "PATCH {gym} → exercise list", "5 exercises incl. curl (row hidden, shoulder press added 2026-12-05)", ex2, len(ex2.get("keys", [])) == 5 and "dumbbell_bicep_curl" in ex2.get("keys", []))
    T5.soft(7, "Earlier session keeps its mode", "after switching to Gym", "stored mode still athlete", one("SELECT mode FROM workout_sessions WHERE id = :i", i=s["id"]),
            one("SELECT mode FROM workout_sessions WHERE id = :i", i=s["id"]) == "athlete")
    bad = client.patch(f"{API}/profile/me/mode", json={"preferred_mode": "trainer"}, headers=h)
    T5.soft(8, "Unknown mode refused", "PATCH {trainer}", "422", bad.status_code, bad.status_code == 422)
    T5.finish()


# ── IT-6 Offline outbox ↔ Sync ↔ XP (real frontend outbox ↔ live API) ──────
T6 = table("IT-6", 6, "Offline save → Outbox → Sync → Session API → XP", "a workout finished offline is saved once when the connection returns and earns XP once,",
           "Frontend outbox (sessionOutbox.js)", "Session API / Gamification", "createSessionOutbox (Node) ↔ HTTP POST /sessions/complete (uvicorn) ↔ xp_events")


@pytest.fixture
def live_server():
    import uvicorn
    from app.main import app
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    srv = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    th = threading.Thread(target=srv.run, daemon=True)
    th.start()
    for _ in range(100):
        if srv.started:
            break
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}"
    srv.should_exit = True
    th.join(timeout=5)


def test_it6_offline_outbox(client, live_server):
    from app.auth.service import create_access_token
    u, _ = make_user()
    tok = create_access_token({"sub": str(u.id)})
    t = now_utc() - timedelta(minutes=30)
    r1, r2 = rec(t, n_valid=8, acc=92, score=92, error_counts={"knee_valgus": 1}), rec(t + timedelta(minutes=10), n_valid=6, acc=91)
    out = bridge("outbox", {"base": live_server, "token": tok, "records": [r1, r2]})
    st = out.get("steps", {})
    T6.soft(1, "Finish offline: record kept in the outbox", "send fails (Network Error)", "synced false, 1 pending", st.get("offline_save"),
            st.get("offline_save") == {"synced": False, "pending": 1})
    T6.soft(2, "Back online: flush sends it", "flush()", "0 left, HTTP 201", f"{st.get('reconnect_flush')}, http {out.get('http', [])[:1]}",
            st.get("reconnect_flush", {}).get("left") == 0 and (out.get("http") or [{}])[0].get("status") == 201)
    T6.soft(3, "Second flush sends nothing", "flush() again", "0 left, no extra request", f"{st.get('second_flush')}, requests {len(out.get('http', []))} so far",
            st.get("second_flush", {}).get("left") == 0)
    T6.soft(4, "Response lost after the server stored it", "server saved r2, app saw a network error", "record stays pending", st.get("lost_response_save"),
            st.get("lost_response_save", {}).get("pending") == 1)
    T6.soft(5, "Retry is idempotent", "flush() → POST r2 again", "HTTP 200 (existing), outbox empty", f"{st.get('retry_flush')}, http {[x['status'] for x in out.get('http', [])]}",
            st.get("retry_flush", {}).get("left") == 0 and [x["status"] for x in out.get("http", [])] == [201, 201, 200])
    n = one("SELECT count(*) FROM workout_sessions WHERE user_id = :u", u=u.id)
    xs = sql("SELECT source_id, count(*) n FROM xp_events WHERE user_id = :u AND source = 'session' GROUP BY 1", u=u.id)
    T6.soft(6, "One session per record, XP once each (SQL)", "workout_sessions + xp_events", "2 sessions, 2 session XP rows (1 each)", f"{n} sessions, xp rows {[x['n'] for x in xs]}",
            n == 2 and len(xs) == 2 and all(x["n"] == 1 for x in xs))
    T6.finish()


# ── IT-7 Delete ↔ Gamification ↔ Analytics ──────────────────────────────────
T7 = table("IT-7", 7, "Delete session → Gamification revoke → Analytics / History", "deleting a session removes it everywhere and takes back exactly what it earned,",
           "History (DELETE /sessions)", "Gamification / Analytics", "DELETE /sessions/{id} ↔ xp_events (revoke) / user_badges ↔ GET /analytics/overview, /sessions, /gamification/me")


def test_it7_delete(client):
    u, h = make_user()
    t = now_utc() - timedelta(hours=1)
    a = post(client, h, rec(t, n_valid=8, acc=92, score=92, error_counts={"hip_sag": 1})).json()
    earned = one("SELECT COALESCE(SUM(amount),0) FROM xp_events WHERE user_id = :u", u=u.id)
    d = client.delete(f"{API}/sessions/{a['id']}", headers=h)
    T7.soft(1, "Delete the only session", "DELETE /sessions/{id}", "204", d.status_code, d.status_code == 204)
    rev = sql("SELECT source, amount FROM xp_events WHERE user_id = :u AND source = 'revoke'", u=u.id)
    T7.soft(2, "Revoke rows written, ledger untouched", "SELECT revoke rows", f"negative rows summing to −{earned}", [x["amount"] for x in rev], sum(x["amount"] for x in rev) == -earned)
    me = client.get(f"{API}/gamification/me?tz=Asia/Karachi", headers=h).json()
    T7.soft(3, "XP back to 0 everywhere", "SUM(xp_events), me.xp_points", "0 / 0", f"{one('SELECT COALESCE(SUM(amount),0) FROM xp_events WHERE user_id = :u', u=u.id)} / {me['xp_points']}",
            one("SELECT COALESCE(SUM(amount),0) FROM xp_events WHERE user_id = :u", u=u.id) == 0 and me["xp_points"] == 0)
    T7.soft(4, "first_session badge removed", "user_badges + me.badges", "0 rows, not earned",
            f"rows {one('SELECT count(*) FROM user_badges WHERE user_id = :u', u=u.id)}, earned {[b['earned'] for b in me['badges'] if b['key'] == 'first_session']}",
            one("SELECT count(*) FROM user_badges WHERE user_id = :u", u=u.id) == 0 and not [b for b in me["badges"] if b["key"] == "first_session"][0]["earned"])
    ov = client.get(f"{API}/analytics/overview?tz=Asia/Karachi", headers=h).json()
    hs = client.get(f"{API}/sessions", headers=h).json()
    T7.soft(5, "Analytics and History updated", "overview + /sessions", "0 sessions, 0 valid reps, no rows", f"{ov['total_sessions']} / {ov['total_valid_reps']} / {hs['total']}",
            ov["total_sessions"] == 0 and ov["total_valid_reps"] == 0 and hs["total"] == 0)
    g = client.get(f"{API}/sessions/{a['id']}", headers=h)
    d2 = client.delete(f"{API}/sessions/{a['id']}", headers=h)
    T7.soft(6, "Deleted session is gone", "GET / DELETE again", "404 / 404", f"{g.status_code} / {d2.status_code}", g.status_code == 404 and d2.status_code == 404)
    T7.soft(7, "Child rows removed (SQL)", "exercise_sets / rep_data of the session", "0 / 0",
            f"{one('SELECT count(*) FROM exercise_sets WHERE session_id = :i', i=a['id'])} / {one('SELECT count(*) FROM rep_data r JOIN exercise_sets s ON s.id = r.set_id WHERE s.session_id = :i', i=a['id'])}",
            one("SELECT count(*) FROM exercise_sets WHERE session_id = :i", i=a["id"]) == 0)
    b1 = post(client, h, rec(t + timedelta(minutes=5), n_valid=8, acc=92)).json()
    b2 = post(client, h, rec(t + timedelta(minutes=10), n_valid=8, acc=92)).json()
    client.delete(f"{API}/sessions/{b2['id']}", headers=h)
    me2 = client.get(f"{API}/gamification/me?tz=Asia/Karachi", headers=h).json()
    keep = one("SELECT COALESCE(SUM(amount),0) FROM xp_events WHERE user_id = :u", u=u.id)
    T7.soft(8, "Badge kept when another session still earns it", "2 sessions, delete the 2nd", "first_session still earned; XP = what the 1st earned",
            f"earned {[b['earned'] for b in me2['badges'] if b['key'] == 'first_session']}, xp {me2['xp_points']} (ledger {keep})",
            [b for b in me2["badges"] if b["key"] == "first_session"][0]["earned"] and me2["xp_points"] == keep == b1["gamification_events"]["total_xp_earned"])
    T7.finish()


# ── IT-8 Leaderboard ↔ Privacy toggle ↔ Other users ─────────────────────────
T8 = table("IT-8", 8, "Leaderboard ranking ↔ Privacy toggle ↔ Other users", "the leaderboard ranks users by XP with shared ranks for ties, shows only 'First L.' names and respects the privacy toggle,",
           "Gamification (leaderboard)", "Users (privacy setting)", "GET /gamification/leaderboard ↔ PUT /users/me/leaderboard ↔ users.show_on_leaderboard")


def test_it8_leaderboard_privacy(client, monkeypatch):
    # No weekly challenges here: they're picked per user id (random in tests) and new users get 60 % targets, so a
    # 2-session user could complete one (e.g. streak_3 → target 2) and break the planned XP tie — the test was flaky.
    # Challenges are tested in their own tests; this one is about ranking, ties and privacy.
    from app.gamification import engine as gamification_engine
    monkeypatch.setattr(gamification_engine, "assign_week", lambda *a, **k: [])
    t = now_utc() - timedelta(hours=2)
    people = {}
    for name, n_sessions in [("Alice Khan", 3), ("Bilal Ahmed", 2), ("Chen Wei", 2), ("Dua Raza", 1)]:
        u, h = named_user(client, name)
        for i in range(n_sessions):
            # 70 % reps: no rep XP and (challenges off, above) equal sessions give exactly equal XP → a real tie
            # one session a day (base XP is once per exercise per day since 2026-12-06)
            post(client, h, rec(t - timedelta(days=i) + timedelta(minutes=len(people)), n_valid=8, acc=70, score=70, error_counts={"hip_sag": 1}))
        people[name] = (u, h)
    _, h_none = named_user(client, "Ehsan NoWorkout")
    du, dh = named_user(client, "Demo Person", email=f"demo{uuid.uuid4().hex[:6]}@motionforge.local")
    post(client, dh, rec(t, n_valid=8, acc=92))
    lb = client.get(f"{API}/gamification/leaderboard?period=all", headers=people["Alice Khan"][1]).json()
    rows = [(r["rank"], r["display_name"], r["xp"]) for r in lb["rows"]]
    ranks = [r[0] for r in rows]
    T8.soft(1, "Ranked by XP, ties share a rank", "Alice 3 sessions, Bilal 2, Chen 2, Dua 1", "ranks 1, 2, 2, 4", rows, ranks == [1, 2, 2, 4])
    T8.soft(2, "Tie order: whoever reached the XP first", "Bilal's sessions saved before Chen's", "Bilal before Chen", [r[1] for r in rows[1:3]], [r[1] for r in rows[1:3]] == ["Bilal A.", "Chen W."])
    raw = json.dumps(lb)
    T8.soft(3, "Only 'First L.' names, no emails or ids", "response body", "names 'Alice K.' …; no '@', no user ids",
            f"names {[r[1] for r in rows]}, '@' in body {'@' in raw}, user id in body {str(people['Alice Khan'][0].id) in raw}",
            [r[1] for r in rows] == ["Alice K.", "Bilal A.", "Chen W.", "Dua R."] and "@" not in raw and str(people["Alice Khan"][0].id) not in raw)
    T8.soft(4, "No-workout and demo users not on the real board", "Ehsan (0 sessions), demo@motionforge.local", "absent", [r[1] for r in rows],
            "Ehsan N." not in [r[1] for r in rows] and "Demo P." not in [r[1] for r in rows])
    pr = client.put(f"{API}/users/me/leaderboard", json={"show": False}, headers=people["Bilal Ahmed"][1])
    lb2 = client.get(f"{API}/gamification/leaderboard?period=all", headers=people["Alice Khan"][1]).json()
    rows2 = [(r["rank"], r["display_name"]) for r in lb2["rows"]]
    T8.soft(5, "Hidden user disappears for others; ranks recomputed", "Bilal: PUT /users/me/leaderboard {show:false}", "Alice 1, Chen 2, Dua 3",
            f"{pr.status_code}, {rows2}", pr.status_code == 200 and rows2 == [(1, "Alice K."), (2, "Chen W."), (3, "Dua R.")])
    meb = client.get(f"{API}/gamification/leaderboard?period=all", headers=people["Bilal Ahmed"][1]).json()["me"]
    T8.soft(6, "Hidden user's own card", "Bilal's me", "hidden true, rank null", f"hidden {meb.get('hidden')}, rank {meb.get('rank')}", meb.get("hidden") is True and meb.get("rank") is None)
    au = client.get(f"{API}/auth/me", headers=people["Bilal Ahmed"][1]).json()
    T8.soft(7, "Setting persisted", "GET /auth/me", "show_on_leaderboard false", au.get("show_on_leaderboard"), au.get("show_on_leaderboard") is False)
    client.put(f"{API}/users/me/leaderboard", json={"show": True}, headers=people["Bilal Ahmed"][1])
    rows3 = [r["display_name"] for r in client.get(f"{API}/gamification/leaderboard?period=all", headers=people["Alice Khan"][1]).json()["rows"]]
    T8.soft(8, "Shown again", "{show:true}", "Bilal back at rank 2", rows3, rows3[:2] == ["Alice K.", "Bilal A."])
    mea = lb["me"]
    T8.soft(9, "Fewer than 10 ranked → no percentile", "4 ranked users", "percentile null, '#1 of 4'", f"rank {mea.get('rank')}, ranked {mea.get('ranked_users')}, percentile {mea.get('percentile')}",
            mea.get("percentile") is None and mea.get("ranked_users") == 4)
    dlb = client.get(f"{API}/gamification/leaderboard?period=all", headers=dh).json()
    T8.soft(10, "Demo accounts see a separate demo board", "demo user's leaderboard", "demo true, only demo users", f"demo {dlb.get('demo')}, rows {[r['display_name'] for r in dlb['rows']]}",
            dlb.get("demo") is True and [r["display_name"] for r in dlb["rows"]] == ["Demo P."])
    T8.finish()


# ── IT-9 Auth ↔ all APIs (user isolation) ───────────────────────────────────
T9 = table("IT-9", 9, "Authentication ↔ every data API (user isolation)", "one user can never read or change another user's data and invalid tokens are refused,",
           "Auth (JWT)", "Sessions / Profile / Analytics / Gamification APIs", "get_current_active_user ↔ /sessions, /profile, /analytics, /gamification, /users")


def test_it9_isolation(client):
    u1, h1 = named_user(client, "Tester One")
    u2, h2 = named_user(client, "Tester Two")
    s = post(client, h1, rec(now_utc() - timedelta(minutes=30), n_valid=8)).json()
    sid = s["id"]
    T9.soft(1, "tester2 reads tester1's session", "GET /sessions/{tester1 id} as tester2", "404", client.get(f"{API}/sessions/{sid}", headers=h2).status_code,
            client.get(f"{API}/sessions/{sid}", headers=h2).status_code == 404)
    d = client.delete(f"{API}/sessions/{sid}", headers=h2)
    T9.soft(2, "tester2 deletes tester1's session", "DELETE as tester2", "404 and the session still exists", f"{d.status_code}, exists {one('SELECT count(*) FROM workout_sessions WHERE id = :i', i=sid) == 1}",
            d.status_code == 404 and one("SELECT count(*) FROM workout_sessions WHERE id = :i", i=sid) == 1)
    l2 = client.get(f"{API}/sessions", headers=h2).json()
    T9.soft(3, "tester2's history", "GET /sessions as tester2", "0 rows", l2["total"], l2["total"] == 0)
    ov2 = client.get(f"{API}/analytics/overview?tz=Asia/Karachi", headers=h2).json()
    T9.soft(4, "tester2's analytics", "overview as tester2", "0 sessions, 0 reps", f"{ov2['total_sessions']} / {ov2['total_valid_reps']}", ov2["total_sessions"] == 0 and ov2["total_valid_reps"] == 0)
    p2 = client.get(f"{API}/profile/me", headers=h2).json()
    T9.soft(5, "Profile is the caller's own", "GET /profile/me as tester2", "full_name 'Tester Two'", p2.get("full_name"), p2.get("full_name") == "Tester Two")
    sets = client.get(f"{API}/sessions/{sid}/sets", headers=h2).status_code
    T9.soft(6, "Fine-grained endpoints isolated too", "GET /sessions/{id}/sets as tester2", "404", sets, sets == 404)
    T9.soft(7, "No token", "GET /sessions without Authorization", "401", client.get(f"{API}/sessions").status_code, client.get(f"{API}/sessions").status_code == 401)
    from jose import jwt as _jwt
    from app.config import settings
    exp_tok = _jwt.encode({"sub": str(u1.id), "exp": datetime.now(timezone.utc) - timedelta(seconds=5)}, settings.secret_key, algorithm=settings.algorithm)
    T9.soft(8, "Expired token", "exp 5 s ago", "401", client.get(f"{API}/sessions", headers={"Authorization": f"Bearer {exp_tok}"}).status_code,
            client.get(f"{API}/sessions", headers={"Authorization": f"Bearer {exp_tok}"}).status_code == 401)
    forged = _jwt.encode({"sub": str(u1.id), "exp": datetime.now(timezone.utc) + timedelta(minutes=5)}, "attacker-secret-0000", algorithm="HS256")
    T9.soft(9, "Token signed with another key (impersonation)", "sub = tester1, wrong secret", "401", client.get(f"{API}/sessions", headers={"Authorization": f"Bearer {forged}"}).status_code,
            client.get(f"{API}/sessions", headers={"Authorization": f"Bearer {forged}"}).status_code == 401)
    rb = client.post(f"{API}/gamification/rebuild/{u1.id}", headers=h2).status_code
    T9.soft(10, "Admin-only rebuild as a normal user", "POST /gamification/rebuild/{id}", "403", rb, rb == 403)
    dl = client.delete(f"{API}/users/me", headers=h2)
    after = client.get(f"{API}/sessions", headers=h2).status_code
    T9.soft(11, "Deleted account's token stops working", "DELETE /users/me, then GET /sessions", "200 then 401", f"{dl.status_code} then {after}", dl.status_code == 200 and after == 401)
    T9.finish()


# ── IT-10 Athlete 60 s challenge ↔ athlete_metrics ↔ server PB ↔ History ────
T10 = table("IT-10", 10, "Athlete 60 s challenge → athlete_metrics → server personal best → History", "the 60-second challenge score is stored with the session and the personal best is decided by the server,",
            "Live Workout (60 s challenge, athleteMetrics)", "Session API (personal best) / History", "record.athlete_metrics.challenge ↔ POST /sessions/complete ↔ GET /sessions/personal-best ↔ GET /sessions")


def challenge_rec(t, score, prev_local=None):
    r = rec(t, exercise="pushup", n_valid=score, acc=88, mode="athlete", source="challenge", active=60)
    r["duration_seconds"] = 60
    r["athlete_metrics"] = {"reps_per_min": float(score), "consistency_pct": 90.0,
                            "challenge": {"duration_s": 60, "score": score, "personal_best": max(score, prev_local or 0), "previous_best": prev_local}}
    return r


def test_it10_challenge(client):
    u, h = make_user()
    t = now_utc() - timedelta(hours=1)
    pb0 = client.get(f"{API}/sessions/personal-best?exercise=pushup", headers=h).json()
    T10.soft(1, "No challenge yet", "GET /sessions/personal-best?exercise=pushup", "personal_best null", pb0.get("personal_best"), pb0.get("personal_best") is None)
    s1 = post(client, h, challenge_rec(t, 18))
    T10.soft(2, "First challenge saved", "athlete push-up, score 18 in 60 s", "201, source challenge, no target", f"{s1.status_code}, {s1.json().get('source')}, target {s1.json().get('target')}",
            s1.status_code == 201 and s1.json().get("source") == "challenge" and s1.json().get("target") is None)
    T10.soft(3, "Server personal best", "after score 18", "18", client.get(f"{API}/sessions/personal-best?exercise=pushup", headers=h).json().get("personal_best"),
            client.get(f"{API}/sessions/personal-best?exercise=pushup", headers=h).json().get("personal_best") == 18)
    s2 = post(client, h, challenge_rec(t + timedelta(minutes=5), 15, prev_local=None)).json()   # the app's offline guess says "new best"
    ch2 = (s2.get("athlete_metrics") or {}).get("challenge") or {}
    T10.soft(4, "Lower score: server keeps the best (app's guess overridden)", "score 15, app sent previous_best null", "PB 18; stored challenge previous_best 18, personal_best 18",
            f"PB {client.get(f'{API}/sessions/personal-best?exercise=pushup', headers=h).json().get('personal_best')}, stored {ch2}",
            client.get(f"{API}/sessions/personal-best?exercise=pushup", headers=h).json().get("personal_best") == 18 and ch2.get("previous_best") == 18 and ch2.get("personal_best") == 18)
    post(client, h, challenge_rec(t + timedelta(minutes=10), 21, prev_local=18))
    T10.soft(5, "New best", "score 21", "21", client.get(f"{API}/sessions/personal-best?exercise=pushup", headers=h).json().get("personal_best"),
             client.get(f"{API}/sessions/personal-best?exercise=pushup", headers=h).json().get("personal_best") == 21)
    T10.soft(6, "Personal best is per exercise", "squat PB", "null", client.get(f"{API}/sessions/personal-best?exercise=squat", headers=h).json().get("personal_best"),
             client.get(f"{API}/sessions/personal-best?exercise=squat", headers=h).json().get("personal_best") is None)
    items = client.get(f"{API}/sessions?limit=10", headers=h).json()["items"]
    am = [(x["athlete_metrics"] or {}).get("reps_per_min") for x in items]
    T10.soft(7, "History rows carry the athlete stats", "GET /sessions", "3 rows with reps_per_min 21, 15, 18 and source challenge",
             f"{am}, sources {[x['source'] for x in items]}", am == [21.0, 15.0, 18.0] and all(x["source"] == "challenge" for x in items))
    spg = client.get(f"{API}/sessions/set-progress?exercise=pushup&source=plan&sets=3&reps=10&tz=Asia/Karachi", headers=h).json()
    T10.soft(8, "Challenges never advance plan sets", "set-progress pushup plan 3 × 10", "next_set 1", spg.get("next_set"), spg.get("next_set") == 1)
    T10.finish()
