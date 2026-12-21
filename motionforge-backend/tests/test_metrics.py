"""Unit tests for the analytics definitions (app/analytics/metrics.py)."""
from datetime import date

from app.analytics import metrics as M


def test_weighted_accuracy_is_rep_weighted():
    # 90% over 10 reps and 60% over 30 reps → 67.5, not the session mean 75
    assert M.weighted_accuracy([(90, 10), (60, 30)]) == 67.5
    assert M.weighted_accuracy([(None, 5), (80, 0)]) is None


def test_streaks_count_back_from_today_and_keep_best():
    d = lambda day: date(2026, 10, day)
    days = {d(1), d(2), d(3), d(6), d(7)}
    assert M.streaks(days, d(7)) == (2, 3)
    # today without a session doesn't break the streak until the day ends
    assert M.streaks(days, d(8)) == (2, 3)
    assert M.streaks(days, d(9)) == (0, 3)
    assert M.streaks(set(), d(9)) == (0, 0)


def test_improvement_text_never_invents_a_delta():
    assert M.accuracy_delta(82.3, 80.0) == (2.3, "+2.3% vs last 30 days")
    assert M.accuracy_delta(78.0, 80.5) == (-2.5, "-2.5% vs last 30 days")
    assert M.accuracy_delta(80.0, None) == (None, "First 30 days, keep going")
    assert M.accuracy_delta(None, None)[0] is None
    assert M.sessions_delta_text(3, 0, 3) == "First week, keep going"
    assert M.sessions_delta_text(3, 2, 10) == "+3 this week"
    assert M.sessions_delta_text(0, 0, 0) == "No sessions yet"


def test_best_bucket_tie_breaks_on_reps():
    b = [{"label": "Mon", "sessions": 1, "accuracy": 88.0, "valid_reps": 10},
         {"label": "Tue", "sessions": 2, "accuracy": 88.0, "valid_reps": 25},
         {"label": "Wed", "sessions": 0, "accuracy": None, "valid_reps": 0},
         {"label": "Thu", "sessions": 1, "accuracy": 80.0, "valid_reps": 40}]
    assert M.best_bucket(b)["label"] == "Tue"
    assert M.best_bucket([{"sessions": 0, "accuracy": None}]) is None


def test_error_keys_merge_left_and_right():
    assert M.error_base("knee_valgus_left") == ("knee_valgus", "left")
    assert M.error_base("elbow_drift_right") == ("elbow_drift", "right")
    assert M.error_base("forward_lean") == ("forward_lean", "body")
    assert M.error_label("knee_valgus") == "Knee valgus"
    assert M.error_label("some_new_check") == "Some new check"


def test_key_metric_trend_direction_depends_on_exercise():
    assert M.trend(105, 92, "lower") == "improving"     # squat knee angle at depth went down
    assert M.trend(140, 152, "higher") == "improving"   # hip thrust lockout went up
    assert M.trend(92, 105, "lower") == "declining"
    assert M.trend(100, 100.4, "lower") == "steady"
    assert M.trend(None, 90, "lower") is None
