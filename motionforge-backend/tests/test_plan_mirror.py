"""The weekly report's backend plan (app/coach/plan_mirror.py) = the app's planner (workoutPlanGenerator.js).
Runs the JS planner (motionforge-frontend/scripts/plan-mirror-fixture.mjs) and compares every combination."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from app.coach import plan_mirror as P

FRONTEND = Path(__file__).resolve().parents[2] / "motionforge-frontend"


@pytest.fixture(scope="module")
def js():
    if not shutil.which("node"):
        pytest.skip("node not installed")
    p = subprocess.run(["node", "--import", "./scripts/esm-loader.mjs", "scripts/plan-mirror-fixture.mjs"], cwd=FRONTEND,
                       capture_output=True, text=True, timeout=120, encoding="utf-8")
    assert p.returncode == 0, p.stderr[-800:]
    return json.loads(p.stdout)


def test_plan_days_match_the_app(js):
    for key, days in js["days"].items():
        mode, goal = key.split("|")
        assert [[n, ex] for n, ex in P.plan_days(mode, goal)] == days, key


def test_volumes_and_bands_match_the_app(js):
    for key, (sets, reps, rest) in js["volume"].items():
        mode, level, week = key.split("|")
        v = P.volume(mode, level, int(week))
        assert (v["sets"], v["reps"], v["rest_s"]) == (sets, reps, rest), key
    for key, band in js["band"].items():
        mode, level = key.split("|")
        assert list(P.reps_band(mode, level)) == band, key


def test_training_days_and_rotation_match_the_app(js):
    for key, days in js["training"].items():
        kind, val = key.split("|")
        if kind == "count":
            assert P.training_days(None, int(val)) == days, key
        else:
            picked = [int(x) for x in val.split(",")]
            assert P.training_days({"training_days": picked}, len(picked)) == days, key
    for key, idx in js["rotation"].items():
        days, d = key.split("|")
        assert P.rotation_index([int(x) for x in days.split(",")], int(d)) == idx, key
