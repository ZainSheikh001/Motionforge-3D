"""SDS 5.3 Business Rules Testing — decision tables over the pure backend rule functions
(gamification catalog / engine, sessions status_of / set_reached / assert_no_raw_pose).
No server, no database. Every row is recorded (inputs, expected, actual) to
docs/testing/results/business-rules/backend.json, then asserted."""
import json
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.gamification import catalog as C
from app.gamification import engine as E
from app.sessions.service import assert_no_raw_pose, set_reached, status_of

OUT = Path(__file__).resolve().parents[2] / "docs" / "testing" / "results" / "business-rules" / "backend.json"
ROWS: list[dict] = []
FILE = "motionforge-backend/tests/test_business_rules.py"


@pytest.fixture(scope="module", autouse=True)
def _write_rows():
    yield
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(ROWS, indent=1, ensure_ascii=False), encoding="utf-8")


def check(test, rows):
    """rows: (rule_id, conditions, expected, actual). Records all rows, then asserts them."""
    bad = []
    for rid, cond, exp, act in rows:
        ok = exp == act
        ROWS.append({"rule": rid, "conditions": cond, "expected": str(exp), "actual": str(act),
                     "result": "Pass" if ok else "Fail", "test": f"{FILE}::{test}"})
        if not ok:
            bad.append((rid, exp, act))
    assert not bad, bad


def fact(i, day, ex="squat", score=92.0, valid=8, acc=95.0, errors=(), set_number=None, sess_errors=()):
    t = datetime.combine(day, datetime.min.time()) + timedelta(hours=10, minutes=i)
    return E.Fact(id=f"s{i}", exercise=ex, started_at=t, ended_at=t + timedelta(minutes=5), local_date=day, score=score,
                  reps=[E.Rep(True, acc, tuple(errors)) for _ in range(valid)], session_errors=tuple(sess_errors),
                  set_number=set_number)


D0 = date(2026, 10, 1)


def xp(f, day_used=0):
    return E.compute_session_xp(f, day_used)


# ── BR-1 session XP ──────────────────────────────────────────────────────────
def test_br1_session_xp():
    bd = lambda f, k: xp(f)[1][k]  # noqa: E731
    s190 = fact(0, D0, errors=("knee_valgus_left",))          # 50 + 40 + 0 + 100
    nonform = ("range_left", "partial_range", "travel_hips", "exercise_mismatch")
    rec = lambda **kw: {"status": None, "outcome": "completed", "reps_valid": 8, "accuracy_avg": 92,  # noqa: E731
                        "reps": [{"valid": True, "accuracy_score": 95, "errors": []}] * 8, **kw}
    check("test_br1_session_xp", [
        ("BR-1.1", "set_number = None (single session / 60-s challenge)", 50, bd(fact(0, D0, set_number=None), "base")),
        ("BR-1.2", "set_number = 1", 50, bd(fact(0, D0, set_number=1), "base")),
        ("BR-1.3", "set_number = 2", 0, bd(fact(0, D0, set_number=2), "base")),
        ("BR-1.4", "set_number = 3", 0, bd(fact(0, D0, set_number=3), "base")),
        ("BR-1.5", "1 valid rep at accuracy 89", 0, bd(fact(0, D0, valid=1, acc=89), "rep_xp")),
        ("BR-1.6", "1 valid rep at accuracy 90", 5, bd(fact(0, D0, valid=1, acc=90), "rep_xp")),
        ("BR-1.7", "49 valid reps ≥ 90", 245, bd(fact(0, D0, valid=49), "rep_xp")),
        ("BR-1.8", "50 valid reps ≥ 90", 250, bd(fact(0, D0, valid=50), "rep_xp")),
        ("BR-1.9", "51 valid reps ≥ 90 (cap 50)", 250, bd(fact(0, D0, valid=51), "rep_xp")),
        ("BR-1.10", "4 valid reps, no form errors", 0, bd(fact(0, D0, valid=4), "perfect_set_xp")),
        ("BR-1.11", "5 valid reps, no form errors", 20, bd(fact(0, D0, valid=5), "perfect_set_xp")),
        ("BR-1.12", "5 valid reps, knee_valgus_left on the reps", 0, bd(fact(0, D0, valid=5, errors=("knee_valgus_left",)), "perfect_set_xp")),
        ("BR-1.13", "5 valid reps, form error only in the session's error_counts (between reps)", 0,
         bd(fact(0, D0, valid=5, sess_errors=("heels_lifted",)), "perfect_set_xp")),
        ("BR-1.14", "record: 5 valid reps, only range / partial_range / travel_ / exercise_mismatch keys (reps + error_counts)", 20,
         xp(rec(status="completed", reps_valid=5, reps=[{"valid": True, "accuracy_score": 95, "errors": [{"key": k} for k in nonform]}] * 5,
                error_counts={k: 1 for k in nonform}))[1]["perfect_set_xp"]),
        ("BR-1.15", "score 90.0, 8 valid", 0, bd(fact(0, D0, score=90.0), "perfect_session_xp")),
        ("BR-1.16", "score 90.1, 8 valid", 100, bd(fact(0, D0, score=90.1), "perfect_session_xp")),
        ("BR-1.17", "score 99, 4 valid", 0, bd(fact(0, D0, score=99, valid=4), "perfect_session_xp")),
        ("BR-1.18", "SDS check: 8 valid ≥ 90, score 92, set had errors → 50+40+0+100", 190,
         xp(fact(0, D0, errors=("knee_valgus_left",)))[0]),
        ("BR-1.19", "190-XP session, 1,310 already earned today (total 1,500)", (190, False),
         (xp(s190, 1310)[0], bool(xp(s190, 1310)[1].get("capped")))),
        ("BR-1.20", "190-XP session, 1,400 already earned today", (100, True),
         (xp(s190, 1400)[0], bool(xp(s190, 1400)[1].get("capped")))),
        ("BR-1.21", "190-XP session, 1,500 already earned today", 0, xp(s190, 1500)[0]),
        ("BR-1.22", "record status 'incomplete' (8 valid, score 92)", 0, xp(rec(status="incomplete"))[0]),
        ("BR-1.23", "record without status, outcome needs_work", 0, xp(rec(outcome="needs_work"))[0]),
        ("BR-1.24", "record status 'completed'", 210, xp(rec(status="completed"))[0]),
    ])


# ── BR-2 levels ──────────────────────────────────────────────────────────────
def test_br2_levels():
    rows = [(f"BR-2.{i + 1}", f"total XP {x}", lv, C.level_for_xp(x)) for i, (x, lv) in enumerate(
        [(0, 1), (499, 1), (500, 2), (1099, 2), (1100, 3), (1799, 3), (1800, 4), (2599, 4), (2600, 5), (8099, 9), (8100, 10)])]
    n = len(rows)
    rows += [(f"BR-2.{n + i + 1}", f"total XP to reach level {lv} = 500(L−1) + 50(L−1)(L−2)", x, C.total_xp_for_level(lv))
             for i, (lv, x) in enumerate([(1, 0), (2, 500), (3, 1100), (5, 2600), (10, 8100)])]
    n = len(rows)
    rows += [(f"BR-2.{n + i + 1}", f"title at level {lv}", t, C.level_title(lv)) for i, (lv, t) in enumerate(
        [(1, "Beginner"), (4, "Beginner"), (5, "Active Mover"), (9, "Active Mover"), (10, "Fitness Enthusiast"),
         (14, "Fitness Enthusiast"), (15, "Form Specialist"), (19, "Form Specialist"), (20, "Movement Master"),
         (29, "Movement Master"), (30, "MotionForge Elite")])]
    check("test_br2_levels", rows)


# ── BR-3 server session status ───────────────────────────────────────────────
def rec3(active, valid, outcome="completed", reached=None, target_reps=None, set_number=None):
    return SimpleNamespace(active_seconds=active, reps_valid=valid, outcome=outcome, target_reached=reached,
                           target=SimpleNamespace(reps=target_reps) if target_reps else None, set_number=set_number)


def test_br3_session_status():
    check("test_br3_session_status", [
        ("BR-3.1", "outcome completed, active 20 s, 1 valid", "completed", status_of(rec3(20, 1))),
        ("BR-3.2", "outcome completed, active 19 s, 1 valid, no set", "incomplete", status_of(rec3(19, 1))),
        ("BR-3.3", "outcome completed, active 20 s, 0 valid", "incomplete", status_of(rec3(20, 0))),
        ("BR-3.4", "outcome needs_work, active 60 s, 3 valid", "incomplete", status_of(rec3(60, 3, "needs_work"))),
        ("BR-3.5", "outcome too_short, set reached (5 / 5)", "incomplete", status_of(rec3(10, 5, "too_short", True, 5, 1))),
        ("BR-3.6", "no outcome (old record), active 20 s, 1 valid", "completed", status_of(rec3(20, 1, None))),
        ("BR-3.7", "outcome completed, active 10 s, set reached, 5 valid, target 5", "completed", status_of(rec3(10, 5, "completed", True, 5, 1))),
        ("BR-3.8", "active 10 s, set reached flag, 4 valid, target 4 (needs max(5, 4) = 5)", "incomplete",
         status_of(rec3(10, 4, "completed", True, 4, 1))),
        ("BR-3.9", "active 10 s, set reached flag, 9 valid, target 10", "incomplete", status_of(rec3(10, 9, "completed", True, 10, 1))),
        ("BR-3.10", "active 10 s, 10 valid, target 10, set_number missing", "incomplete", status_of(rec3(10, 10, "completed", True, 10, None))),
        ("BR-3.11", "set_reached(): 10 valid, target 10, reached, set 2", True, set_reached(rec3(10, 10, "completed", True, 10, 2))),
        ("BR-3.12", "set_reached(): target_reached false", False, set_reached(rec3(10, 10, "completed", False, 10, 2))),
    ])


# ── BR-7 badges and weekly challenges ────────────────────────────────────────
def met(facts, today=date(2026, 10, 31)):
    return {k for k, s in E.badge_states(facts, today).items() if s["met"]}


def test_br7_badges():
    d0 = date(2026, 9, 1)
    days = [d0 + timedelta(days=i) for i in range(12)]
    mon = date(2026, 9, 7)
    allx = list(C.ALL_ROUNDER_EXERCISES)
    form7 = [fact(i, days[i], score=86) for i in range(7)]
    rows = []

    def pair(n, key, below, at):
        rows.append((f"BR-7.{n}a", f"{key}: target − 1", False, key in met(below)))
        rows.append((f"BR-7.{n}b", f"{key}: at target", True, key in met(at)))

    pair(1, "first_session", [], [fact(0, d0)])
    pair(2, "perfect_form", [fact(0, d0, score=94.9)], [fact(0, d0, score=95, valid=5)])
    pair(3, "ten_sessions", [fact(i, days[i]) for i in range(9)], [fact(i, days[i]) for i in range(10)])
    pair(4, "no_knee_valgus", [fact(0, d0, valid=49)], [fact(0, d0, valid=50)])
    pair(5, "streak_master", [fact(i, days[i]) for i in range(6)], [fact(i, days[i]) for i in range(7)])
    pair(6, "form_master", form7[:6], form7)
    pair(7, "week_warrior", [fact(i, mon + timedelta(days=i)) for i in range(4)], [fact(i, mon + timedelta(days=i)) for i in range(5)])
    pair(8, "century", [fact(0, d0, valid=99)], [fact(0, d0, valid=100)])
    pair(9, "all_rounder", [fact(i, d0, ex=e) for i, e in enumerate(allx[:-1])], [fact(i, d0, ex=e) for i, e in enumerate(allx)])
    rows += [
        ("BR-7.10", "perfect_form: score 99 but only 4 valid reps", False, "perfect_form" in met([fact(0, d0, score=99, valid=4)])),
        ("BR-7.11", "form_master: 6 above 85, one at 85.0, then 1 above (run resets)", False,
         "form_master" in met(form7[:6] + [fact(6, days[6], score=85.0), fact(7, days[7], score=86)])),
        ("BR-7.12", "all_rounder: 4 selectable + deadlift + hip thrust (hidden don't count)", False,
         "all_rounder" in met([fact(i, d0, ex=e) for i, e in enumerate(allx[:-1])] + [fact(8, d0, ex="deadlift"), fact(9, d0, ex="hip_thrust")])),
        ("BR-7.13", "condition lost: century recomputed after its qualifying session is gone (99 left)", False,
         "century" in met([fact(0, d0, valid=99), fact(1, d0, valid=1)][:1])),
        ("BR-7.14", "9 badges in the catalog", 9, len(C.BADGES)),
    ]
    check("test_br7_badges", rows)


def test_br7_challenges():
    ws = date(2026, 10, 12)                       # a Monday
    a = E.assign_week("user-1", ws, {"squat", "pushup"}, 10)
    keys = [x["key"] for x in a]
    groups = (C.CHALLENGE_BY_KEY[keys[0]]["exercise"] is not None, keys[1] in C.CONSISTENCY_CHALLENGES,
              keys[2] == "quality_3" or C.CHALLENGE_BY_KEY[keys[2]]["group"] == "form")
    hard = E.assign_week("user-1", ws, {"squat"}, 3)
    easy = E.assign_week("user-1", ws, {"squat"}, 2)
    same_as_last = 0
    hidden_assigned = 0
    for u in range(40):
        for w in range(6):
            wk = ws + timedelta(days=7 * w)
            prev = [x["key"] for x in E.assign_week(f"u{u}", wk - timedelta(days=7), {"squat", "deadlift", "hip_thrust"}, 10)]
            cur = [x["key"] for x in E.assign_week(f"u{u}", wk, {"squat", "deadlift", "hip_thrust"}, 10, prev)]
            same_as_last += set(cur) == set(prev)
            hidden_assigned += any(C.CHALLENGE_BY_KEY[k]["exercise"] in ("deadlift", "hip_thrust") for k in cur)
    only_hidden = E.assign_week("user-3", ws, {"deadlift", "hip_thrust"}, 10)
    ch = C.CHALLENGE_BY_KEY["deep_pushups_20"]
    wk_facts = lambda n: [fact(0, ws, ex="pushup", valid=n)]  # noqa: E731
    check("test_br7_challenges", [
        ("BR-7.15", "assign_week: number of challenges", 3, len(a)),
        ("BR-7.16", "assign_week: 1 exercise, 1 consistency, 1 quality / form", (True, True, True), groups),
        ("BR-7.17", "same user + week → same challenges (deterministic)", True, a == E.assign_week("user-1", ws, {"squat", "pushup"}, 10)),
        ("BR-7.18", "week_start of Sunday 2026-10-18", "2026-10-12", E.week_start(date(2026, 10, 18)).isoformat()),
        ("BR-7.19", "week_start of Monday 2026-10-12", "2026-10-12", E.week_start(date(2026, 10, 12)).isoformat()),
        ("BR-7.20", "new user (2 completed sessions) → targets × 0.6", [max(1, round(x["target"] * 0.6)) for x in hard], [x["target"] for x in easy]),
        ("BR-7.21", "3 completed sessions → full targets", [C.CHALLENGE_BY_KEY[x["key"]]["target"] for x in hard], [x["target"] for x in hard]),
        ("BR-7.22", "240 user-weeks: exact same set as last week", 0, same_as_last),
        ("BR-7.23", "240 user-weeks with deadlift / hip thrust in the pool: hidden-exercise challenge assigned", 0, hidden_assigned),
        ("BR-7.24", "pool only deadlift + hip thrust → falls back to squat", "squat", C.CHALLENGE_BY_KEY[only_hidden[0]["key"]]["exercise"]),
        ("BR-7.25", "deep_pushups_20: 19 valid push-ups", (19, False), (lambda r: (r[0], r[1] is not None))(E.challenge_progress(ch, wk_facts(19), 20))),
        ("BR-7.26", "deep_pushups_20: 20 valid push-ups", (20, True), (lambda r: (r[0], r[1] is not None))(E.challenge_progress(ch, wk_facts(20), 20))),
    ])


# ── BR-8 privacy and integrity (pure part) ───────────────────────────────────
def guard(obj):
    try:
        assert_no_raw_pose(obj)
        return 200
    except HTTPException as e:
        return e.status_code


def test_br8_raw_pose_guard():
    rows = [(f"BR-8.{i + 1}", f"record with key '{k}'", 422, guard({"client_session_id": "x", k: [1, 2]}))
            for i, k in enumerate(["landmarks", "keypoints", "frames", "video", "image", "pixel_data"])]
    rows += [
        ("BR-8.7", "key nested in reps[0] ('world_landmark')", 422, guard({"reps": [{"world_landmark": [0.1]}]})),
        ("BR-8.8", "key in mixed case ('VideoBlob')", 422, guard({"VideoBlob": "x"})),
        ("BR-8.9", "normal session record keys only", 200, guard({"client_session_id": "x", "reps": [{"accuracy_score": 90, "errors": []}],
                                                                  "error_counts": {"knee_valgus": 1}})),
    ]
    check("test_br8_raw_pose_guard", rows)
