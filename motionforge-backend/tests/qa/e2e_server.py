"""Backend for the Playwright E2E run: a throwaway embedded PostgreSQL (pgserver, like
tests/conftest.py — never Supabase), all migrations applied, the demo accounts seeded, then
uvicorn on E2E_API_PORT (default 8010). Started by motionforge-frontend/e2e/playwright.config.mjs.

    venv/Scripts/python tests/qa/e2e_server.py
"""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import pgserver
import psycopg2

BACK = Path(__file__).resolve().parents[2]
PORT = os.environ.get("E2E_API_PORT", "8010")

_pg_tz = Path(pgserver.__file__).parent / "pginstall" / "share" / "postgresql" / "timezone"
if not (_pg_tz / "Asia" / "Karachi").exists():
    import tzdata
    shutil.copytree(Path(tzdata.__file__).parent / "zoneinfo", _pg_tz, dirs_exist_ok=True)

tmp = tempfile.mkdtemp(prefix="mf_pg_e2e_")
srv = pgserver.get_server(tmp, cleanup_mode="delete")
base = srv.get_uri()
assert "127.0.0.1" in base or "localhost" in base, "E2E only ever runs against a local database"
c = psycopg2.connect(base)
c.autocommit = True
c.cursor().execute("DROP DATABASE IF EXISTS motionforge_e2e")
c.cursor().execute("CREATE DATABASE motionforge_e2e")
c.close()
db = base.rsplit("/", 1)[0] + "/motionforge_e2e"
with psycopg2.connect(db) as c:
    c.autocommit = True
    for f in sorted((BACK / "migrations").glob("*.sql")):
        c.cursor().execute(f.read_text(encoding="utf-8"))

env = dict(os.environ, DATABASE_URL=db, SUPABASE_URL="http://localhost", SUPABASE_ANON_KEY="e2e", SUPABASE_JWT_SECRET="e2e",
           SECRET_KEY="e2e-secret-key-0123456789abcdef0123", APP_ENV="test",
           CORS_ORIGINS="http://localhost:5175,http://127.0.0.1:5175", PYTHONIOENCODING="utf8",
           SMTP_USER="", SMTP_PASSWORD="", MF_DEMO_PASSWORD="local-test-pass-1")
subprocess.run([sys.executable, "scripts/seed_demo_user.py", "--yes", "--athletes", "4"], cwd=BACK, env=env, check=True)
print(f"E2E DB READY {db}", flush=True)
sys.exit(subprocess.run([sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", PORT], cwd=BACK, env=env).returncode)
