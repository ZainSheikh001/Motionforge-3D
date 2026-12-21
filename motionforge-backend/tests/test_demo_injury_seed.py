"""The demo account's injury story on a LOCAL database (injury load rules, 2026-12-05).

Runs the real scripts/seed_nutrition_demo.py against the test Postgres (conftest: pgserver on 127.0.0.1 — never
Supabase), its HTTP calls going to the app in-process, then checks what the demo shows: knee form risk Medium and the
weekly review "Level up: Start → Build … Squats stay at 2 × 8 while knee form risk is Medium."
"""
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import seed_demo_user  # noqa: E402
import seed_nutrition_demo as demo  # noqa: E402

from app.main import app  # noqa: E402

TZ = "Asia/Karachi"
# the app's Gym beginner plan, as WeeklyReviewCard sends it (planVolume week 1 = 3 × 8, reps band 8-12)
PLAN = [{"exercise": e, "sets": 3, "reps": 8, "reps_band": [8, 12]}
        for e in ("squat", "dumbbell_side_bend", "dumbbell_bicep_curl", "dumbbell_shoulder_press", "pushup")]   # press in the row's slot (2026-12-05)


def test_demo_seed_knee_medium_and_weekly_level_up_on_a_local_database(client, monkeypatch):
    from app.database import engine
    assert "127.0.0.1" in str(engine.url)                                   # the local test database only
    monkeypatch.setattr(seed_demo_user, "DEMO_PASSWORD", "local-test-pass-1")
    monkeypatch.setattr(demo.httpx, "Client", lambda base_url, timeout: TestClient(app, base_url="http://testserver/api/v1"))
    today = datetime.now(ZoneInfo(TZ)).date().isoformat()
    monkeypatch.setattr(sys, "argv", ["seed_nutrition_demo.py", "--yes", "--today", today])
    demo.main()

    tok = client.post("/api/v1/auth/login", json={"email": demo.EMAIL, "password": "local-test-pass-1"}).json()["access_token"]
    h = {"Authorization": f"Bearer {tok}"}
    s = client.get("/api/v1/injury/summary", params={"tz": TZ}, headers=h).json()
    knee = s["regions"]["knee"]
    assert knee["level"] == "Medium" and knee["level_source"] == "tracker", knee
    assert s["regions"]["spine"]["level"] in (None, "Low") and s["regions"]["shoulder"]["level"] in (None, "Low")
    assert knee["top_error"]["key"] == "knee_valgus"

    r = client.post("/api/v1/coach/weekly-review", json={"plan": PLAN, "tz": TZ, "injury": True}, headers=h)
    assert r.status_code == 200, r.text
    msg = r.json()["review"]["message"] if "review" in r.json() else r.json()["message"]
    assert "Level up: Start → Build" in msg, msg
    assert msg.endswith("Squats stay at 2 × 8 while knee form risk is Medium."), msg
    print(f"LOCAL DEMO: knee {knee['score']} {knee['level']} | review: {msg}")
