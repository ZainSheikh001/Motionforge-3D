"""Injury load rules Part A (2026-12-05), backend side (the frontend tests the same rules in
motionforge-frontend/tests/injuryCoverage.test.mjs; shared cases in tests/fixtures/injury_tracker_cases.json)."""
from app.injury import tracker

NOW = "2026-12-05T12:00:00Z"
TODAY = "2026-12-05"


def rep(errors=(), **kw):
    return {"valid": True, "rejected_reason": None, "accuracy_score": 90, "duration_ms": 2000, "errors": list(errors), **kw}


def knee_squat(i, hours_ago):
    # 2 × 1240 ms of knee valgus (not in a row → no streak flag) in 60 s: 100·2480/60000 + 50·2480/60000 = 6.2
    v = {"key": "knee_valgus", "duration_ms": 1240}
    return {"id": f"sq{i}", "started_at": f"2026-12-05T{12 - hours_ago:02d}:00:00Z", "active_seconds": 60,
            "exercise_type": "squat", "camera_view": "front", "reps": [rep([v]), rep(), rep([v]), rep()]}


def curl(i, hours_ago, **kw):
    return {"id": f"c{i}", "started_at": f"2026-12-05T{12 - hours_ago:02d}:00:00Z", "active_seconds": 60,
            "exercise_type": "dumbbell_bicep_curl", "camera_view": "side", "reps": [rep() for _ in range(8)], **kw}


def summary(sessions):
    return tracker.build_injury_summary(sessions, now=NOW, today=TODAY)


def test_a2_knee_unchanged_after_a_curl_only_session():
    before = summary([knee_squat(1, 5), knee_squat(2, 4)])["regions"]["knee"]
    after = summary([knee_squat(1, 5), knee_squat(2, 4), curl(1, 1)])["regions"]["knee"]
    assert before["score"] == 6.2 and after["score"] == 6.2
    assert after["trend"] == before["trend"] and after["flags"] == before["flags"]
    assert after["not_checked"] is None                         # a curl isn't "knee not checked": it just doesn't load it


def test_a2_a_region_no_session_covers_has_no_score():
    s = summary([knee_squat(1, 5), knee_squat(2, 4)])
    assert s["regions"]["shoulder"]["score"] is None and s["regions"]["shoulder"]["level"] is None


def test_a5_level_is_the_form_score_only():
    s = summary([knee_squat(1, 5), knee_squat(2, 4)])
    k = s["regions"]["knee"]
    assert k["score"] == 6.2 and k["tracker_level"] == "Low" and k["level"] == "Low" and k["level_source"] == "tracker"


def test_a4_mismatch_time_is_left_out_of_the_active_time():
    run = [rep([{"key": "upper_arm_swing", "duration_ms": 400}]), rep([{"key": "upper_arm_swing", "duration_ms": 400}]), rep()]
    with_ep = curl(1, 1, active_seconds=47, reps=run, mismatch_episodes=[{"detected_as": "squat", "start_ms": 9000, "duration_ms": 18000}])
    without = curl(2, 2, active_seconds=29, reps=run)
    a, b = tracker.session_scores(with_ep), tracker.session_scores(without)
    assert a["regions"]["shoulder"]["score"] == b["regions"]["shoulder"]["score"] > 0
    assert tracker.effective_active_ms(with_ep) == 29000
    # nothing but the other movement → under 20 s effective → not used
    only = curl(3, 3, active_seconds=30, mismatch_episodes=[{"detected_as": "squat", "duration_ms": 25000}])
    assert summary([knee_squat(1, 5), knee_squat(2, 4), only])["sessions_used"] == 2
    assert summary([knee_squat(1, 5), knee_squat(2, 4), with_ep])["regions"]["knee"]["score"] == 6.2
