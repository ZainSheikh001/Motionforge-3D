"""E2E findings 2 + 3 (2026-12-06), backend side (same rules as motionforge-frontend/tests/injuryE2eFixes.test.mjs):
short reached sets count in the body check; the shoulder press's cue-only checks never raise joint risk."""
from app.injury import catalog as C
from app.injury import tracker


def rep(keys=(), ms=2000, **kw):
    return {"valid": True, "rejected_reason": None, "duration_ms": ms,
            "errors": [{"key": k, "duration_ms": ms * 0.6} for k in keys], **kw}


def sess(**o):
    return {"id": "s1", "exercise_type": "squat", "camera_view": "front", "started_at": "2026-12-06T10:00:00Z",
            "mismatch_episodes": [], **o}


def test_short_reached_set_counts():
    r5 = [rep() for _ in range(5)]
    assert tracker.eligible(sess(active_seconds=8, target_reached=True, reps_valid=5, reps=r5))
    assert not tracker.eligible(sess(active_seconds=8, target_reached=False, reps_valid=5, reps=r5))
    assert not tracker.eligible(sess(active_seconds=8, target_reached=True, reps_valid=4, reps=r5[:4]))
    s = tracker.build_injury_summary([sess(id="a", active_seconds=8, target_reached=True, reps_valid=5, reps=r5),
                                      sess(id="b", active_seconds=16, target_reached=True, reps_valid=5, reps=r5,
                                           started_at="2026-12-06T10:10:00Z")],
                                     now="2026-12-06T12:00:00Z", today="2026-12-06")
    assert s["sessions_used"] == 2 and s["regions"]["knee"]["covered"] is True


def test_press_cue_only_checks_never_raise_joint_risk():
    def press(keys=(), reason=None):
        reps = [rep(keys) if not reason else {**rep(keys), "valid": False, "rejected_reason": reason} for _ in range(5)]
        return sess(exercise_type="dumbbell_shoulder_press", camera_view="diagonal", active_seconds=14, reps=reps)
    assert tracker.session_scores(press(("shrug_left",)))["regions"]["shoulder"]["score"] == 0
    assert tracker.session_scores(press(("hips_moving", "knees_moving")))["regions"]["spine"]["score"] == 0
    assert tracker.session_scores(press(reason="shrug"))["regions"]["shoulder"]["score"] == 0
    assert tracker.session_scores(press(("elbow_flare_left",)))["regions"]["shoulder"]["score"] > 30
    curl = sess(exercise_type="dumbbell_bicep_curl", active_seconds=14, reps=[rep(("shrug_left",)) for _ in range(5)])
    assert tracker.session_scores(curl)["regions"]["shoulder"]["score"] > 0          # other exercises unchanged
    assert list(C.IGNORED_CHECKS) == ["dumbbell_shoulder_press"]
