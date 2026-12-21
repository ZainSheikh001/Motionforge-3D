"""PyTest setup: a throwaway local PostgreSQL 16 (pgserver, embedded — no Docker, never the
Supabase database), migrations 001–009 applied, the FastAPI app pointed at it.

  venv/Scripts/python -m pip install -r requirements-dev.txt
  venv/Scripts/python -m pytest
"""
import os
import tempfile
import uuid
from datetime import datetime, timedelta
from pathlib import Path

import pgserver
import psycopg2
import pytest

ROOT = Path(__file__).resolve().parents[1]

# The embedded Windows build ships without the IANA timezone database (Supabase has it).
# PostgreSQL reads standard TZif files, which is exactly what the tzdata package contains.
_pg_tz = Path(pgserver.__file__).parent / "pginstall" / "share" / "postgresql" / "timezone"
if not (_pg_tz / "Asia" / "Karachi").exists():
    import shutil
    import tzdata
    shutil.copytree(Path(tzdata.__file__).parent / "zoneinfo", _pg_tz, dirs_exist_ok=True)

_tmp = tempfile.mkdtemp(prefix="mf_pg_")
_srv = pgserver.get_server(_tmp, cleanup_mode="delete")
_base = _srv.get_uri()                                   # postgresql://postgres:@127.0.0.1:<port>/postgres
assert "127.0.0.1" in _base or "localhost" in _base, "tests only ever run against a local database"
_conn = psycopg2.connect(_base)
_conn.autocommit = True
_conn.cursor().execute("DROP DATABASE IF EXISTS motionforge_test")
_conn.cursor().execute("CREATE DATABASE motionforge_test")
_conn.close()
DB_URL = _base.rsplit("/", 1)[0] + "/motionforge_test"

# environment variables win over .env in pydantic-settings — the real DATABASE_URL is never read
os.environ.update(DATABASE_URL=DB_URL, SUPABASE_URL="http://localhost", SUPABASE_ANON_KEY="test",
                  SUPABASE_JWT_SECRET="test", SECRET_KEY="test-secret-key-0123456789abcdef", APP_ENV="test")

with psycopg2.connect(DB_URL) as c:
    c.autocommit = True
    for f in sorted((ROOT / "migrations").glob("*.sql")):
        c.cursor().execute(f.read_text(encoding="utf-8"))

from fastapi.testclient import TestClient  # noqa: E402

from app.auth.service import create_access_token  # noqa: E402
from app.database import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.users.models import User  # noqa: E402

assert str(engine.url).startswith("postgresql://postgres") and "127.0.0.1" in str(engine.url)


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(autouse=True)
def clean_db():
    yield
    with engine.begin() as conn:
        conn.exec_driver_sql("TRUNCATE users CASCADE")


@pytest.fixture
def allow_self_mode(monkeypatch):
    """"I'll manage my own plan" is switched off in the app (app.preferences.service.EVERYONE_GUIDED,
    docs/nutrition-modes.md) but kept in the code: the tests that cover that mode switch it back on."""
    monkeypatch.setattr("app.preferences.service.EVERYONE_GUIDED", False)


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.close()


def make_user(email: str | None = None, created_days_ago: int | None = None) -> tuple[User, dict]:
    """created_days_ago: an established account (the weekly review waits for the user's first full plan week)."""
    s = SessionLocal()
    u = User(email=email or f"u{uuid.uuid4().hex[:8]}@test.local", hashed_password="x")
    if created_days_ago is not None:
        from datetime import datetime as _dt, timedelta as _td, timezone as _tz
        u.created_at = _dt.now(_tz.utc).replace(tzinfo=None) - _td(days=created_days_ago)
    s.add(u)
    s.commit()
    s.refresh(u)
    s.expunge(u)
    s.close()
    return u, {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}


@pytest.fixture
def user():
    return make_user()


def make_record(started_at: datetime | None = None, *, exercise="squat", tz="UTC", reps=None, accuracy=None,
                active_seconds=60, **overrides) -> dict:
    """A valid session record like LiveWorkoutPage.handleEnd builds."""
    started_at = started_at or datetime(2026, 10, 12, 10, 0)
    if reps is None:
        reps = [{"rep_number": i + 1, "valid": True, "accuracy_score": 85.0, "duration_ms": 1800, "key_metric": 95.0,
                 "side": "body", "errors": []} for i in range(10)]
    valid = [r for r in reps if r["valid"]]
    acc = accuracy if accuracy is not None else (
        round(sum(r["accuracy_score"] for r in reps) / len(reps), 1) if reps else None)
    rec = {
        "client_session_id": str(uuid.uuid4()),
        "started_at": started_at.isoformat() + "Z",
        "ended_at": (started_at + timedelta(minutes=5)).isoformat() + "Z",
        "timezone": tz, "duration_seconds": 300, "active_seconds": active_seconds,
        "mode": "gym", "exercise_type": exercise, "camera_view": "front", "plan": None,
        "reps_valid": len(valid), "reps_rejected": len(reps) - len(valid),
        "rejected_reasons": {}, "accuracy_avg": acc,
        "accuracy_best_rep": max((r["accuracy_score"] for r in reps), default=None),
        "reps": reps, "error_counts": {}, "mismatch_episodes": [], "injury": None, "app_version": "test",
    }
    rec.update(overrides)
    return rec
