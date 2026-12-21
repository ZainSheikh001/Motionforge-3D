"""The demo seed script builds records that pass the same validation as the app, and only ever
touches the demo account."""
import random
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from app.sessions.schemas import SessionRecordIn

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import seed_demo_user as seed  # noqa: E402


def test_seed_records_validate_for_every_exercise():
    rng = random.Random(1)
    when = datetime(2026, 9, 1, 19, tzinfo=ZoneInfo(seed.TZ))
    for ex in seed.PROFILE:
        for progress in (0.0, 0.5, 1.0):
            SessionRecordIn.model_validate(seed.build_record(rng, ex, when, progress, incomplete=False))
        SessionRecordIn.model_validate(seed.build_record(rng, ex, when, 0.5, incomplete=True))


def test_seed_needs_explicit_yes(monkeypatch):
    import pytest
    monkeypatch.setattr(sys, "argv", ["seed_demo_user.py"])
    with pytest.raises(SystemExit):
        seed.main()
    assert seed.DEMO_EMAIL.endswith("@motionforge.local")


def test_seed_runs_end_to_end_on_the_test_database(client, monkeypatch):
    from sqlalchemy import text
    from app.auth.service import create_access_token
    from app.database import engine
    monkeypatch.setattr(sys, "argv", ["seed_demo_user.py", "--yes"])
    monkeypatch.setattr(seed, "DEMO_PASSWORD", "local-test-pass-1")     # the real one is never in the repo
    seed.main()
    with engine.connect() as c:
        uid = c.execute(text("SELECT id::text FROM users WHERE email = :e"), {"e": seed.DEMO_EMAIL}).scalar()
        emails = [r[0] for r in c.execute(text("SELECT email FROM users"))]
        statuses = dict(c.execute(text("SELECT status, COUNT(*) FROM workout_sessions WHERE user_id = :u GROUP BY 1"),
                                  {"u": uid}).all())
        exercises = c.execute(text("SELECT COUNT(DISTINCT exercise_type) FROM workout_sessions WHERE user_id = :u"),
                              {"u": uid}).scalar()
    assert len(emails) == 5 and all(e.endswith("@motionforge.local") for e in emails)
    assert statuses.get("completed", 0) > 20 and exercises == 7
    h = {"Authorization": f"Bearer {create_access_token({'sub': uid})}"}
    ov = client.get("/api/v1/analytics/overview?tz=Asia/Karachi", headers=h).json()
    assert ov["total_sessions"] == statuses["completed"] and ov["avg_accuracy"] is not None
    km = client.get("/api/v1/analytics/key-metrics?weeks=8&tz=Asia/Karachi", headers=h).json()["exercises"]
    assert {e["exercise_type"] for e in km} == set(seed.PROFILE)

    # gamification backfilled: levels, badges, challenges, and a demo-only leaderboard
    g = client.get("/api/v1/gamification/me?tz=Asia/Karachi", headers=h).json()
    assert g["level"] > 1 and g["badges_earned"] >= 3 and g["xp_points"] > 0
    lb = client.get("/api/v1/gamification/leaderboard?period=all", headers=h).json()
    assert lb["demo"] and lb["ranked_users"] == 5 and all(r["display_name"].startswith("Demo") for r in lb["rows"])
    # running the backfill again changes nothing in the ledger
    with engine.connect() as c:
        before = c.execute(text("SELECT COUNT(*), SUM(amount) FROM xp_events")).one()
    from app.database import SessionLocal
    from app.gamification.service import rebuild_profile
    from app.users.models import User
    db = SessionLocal()
    for u in db.query(User).all():
        rebuild_profile(db, u)
    db.commit()
    db.close()
    with engine.connect() as c:
        assert c.execute(text("SELECT COUNT(*), SUM(amount) FROM xp_events")).one() == before


def test_seed_refuses_without_a_password(monkeypatch):
    import pytest
    monkeypatch.setattr(seed, "DEMO_PASSWORD", "")
    with pytest.raises(SystemExit, match="MF_DEMO_PASSWORD"):
        seed._account(None, seed.DEMO_EMAIL, "Demo user")
