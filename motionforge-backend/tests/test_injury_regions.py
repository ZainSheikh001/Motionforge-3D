"""Bug fix (2026-12-02): a new account did ONE bicep curl session and Injury Prevention showed "YOUR FIRST SESSION ·
KNEE LOW". Cause: the first-session card (and the 14-day overall region) picked the worst of ALL regions, and regions a
session never touches score 0, so with every score 0 the first region in the list (knee) won. Now only the regions a
session COVERS are shown: checked in its camera view AND loaded by its exercise (catalog.EXERCISE_REGIONS), or with a
recorded form error. Scores, levels, the 14-day window, the gate and the precedence are unchanged."""
import pytest

from app.injury import catalog as C
from app.injury import tracker

NOW = "2026-12-02T12:00:00Z"
TODAY = "2026-12-02"
EXERCISES = list(C.EXERCISE_REGIONS)          # squat, pushup, row, side bend, curl, press, deadlift, hip thrust


def rep(errors=()):
    return {"valid": True, "rejected_reason": None, "accuracy_score": 90, "duration_ms": 2000, "errors": list(errors)}


def sess(i, exercise, hours_ago=1, reps=None, **kw):
    return {"id": f"s{i}", "started_at": f"2026-12-02T{12 - hours_ago:02d}:00:00Z", "active_seconds": 60,
            "exercise_type": exercise, "reps": reps if reps is not None else [rep() for _ in range(8)], **kw}


def summary(sessions):
    return tracker.build_injury_summary(sessions, now=NOW, today=TODAY)


def test_every_tracked_exercise_has_a_region_mapping():
    assert set(EXERCISES) == {"squat", "pushup", "dumbbell_bent_over_row", "dumbbell_side_bend", "dumbbell_bicep_curl",
                              "deadlift", "hip_thrust", "dumbbell_shoulder_press"}
    assert all(set(C.EXERCISE_REGIONS[e]) <= set(C.REGIONS) and C.EXERCISE_REGIONS[e] for e in EXERCISES)


@pytest.mark.parametrize("exercise", EXERCISES)
def test_one_session_shows_only_that_exercises_regions(exercise):
    ls = summary([sess(1, exercise)])["latest_session"]
    want = [r for r in C.REGIONS if r in C.EXERCISE_REGIONS[exercise]]
    assert ls["covered"] == want, exercise
    assert ls["region"] in want                                         # never a region the exercise doesn't load
    for r in C.REGIONS:
        assert (ls["regions"][r]["score"] is not None) == (r in want), (exercise, r)


def test_the_reported_bug_one_curl_never_shows_the_knee():
    ls = summary([sess(1, "dumbbell_bicep_curl")])["latest_session"]
    # joint scope (2026-12-06): curl = shoulder / elbow + back
    assert ls["region"] in ("shoulder", "spine") and ls["covered"] == ["spine", "shoulder"]
    assert ls["regions"]["knee"]["score"] is None and ls["regions"]["knee"]["level"] is None


@pytest.mark.parametrize("a,b", [("dumbbell_bicep_curl", "squat"), ("dumbbell_side_bend", "pushup"),
                                 ("hip_thrust", "dumbbell_bicep_curl"), ("dumbbell_bent_over_row", "deadlift")])
def test_two_exercises_show_both_sets_of_regions_and_nothing_else(a, b):
    s = summary([sess(1, a, hours_ago=3), sess(2, b, hours_ago=1)])
    want = set(C.EXERCISE_REGIONS[a]) | set(C.EXERCISE_REGIONS[b])
    assert {r for r in C.REGIONS if s["regions"][r]["covered"]} == want, (a, b)
    assert s["overall"]["region"] in want | {None}


def test_a_recorded_error_counts_as_real_data_even_outside_the_loaded_regions():
    """A curl that swings the body records a back error (body_swing → spine): real data, shown with its real score."""
    swing = [rep([{"key": "body_swing", "duration_ms": 800}]) for _ in range(4)]
    ls = summary([sess(1, "dumbbell_bicep_curl", reps=swing)])["latest_session"]
    assert ls["covered"] == ["spine", "shoulder"] and ls["regions"]["spine"]["score"] > 0
    assert ls["regions"]["knee"]["score"] is None


def test_a_region_not_checked_in_that_camera_view_is_not_covered():
    ls = summary([sess(1, "squat", camera_view="side")])["latest_session"]       # knee valgus is judged front-on only
    assert ls["covered"] == ["spine"] and ls["regions"]["knee"]["loads"] and not ls["regions"]["knee"]["checked"]


def test_scores_and_levels_are_unchanged_only_the_display_choice():
    """Changed 2026-12-05 (injury load rules A2): a region's 14-day score averages only the sessions that COVER it, so
    curls no longer give the knee a 0 that dilutes it — the knee has no score (was 0) and isn't covered."""
    s = summary([sess(1, "dumbbell_bicep_curl", hours_ago=3), sess(2, "dumbbell_bicep_curl", hours_ago=1)])
    assert s["regions"]["knee"]["score"] is None and s["regions"]["knee"]["covered"] is False
    assert s["regions"]["shoulder"]["covered"] is True and s["overall"]["region"] in ("shoulder", "spine")
    assert s["regions"]["spine"]["covered"] is True                       # curl loads the back since 2026-12-06
