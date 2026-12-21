"""A persistent LOCAL PostgreSQL for manual testing (the same embedded pgserver build the tests use; no Docker).

  venv/Scripts/python scripts/localdb.py start     # init on first run, start on 127.0.0.1:54329, apply new migrations
  venv/Scripts/python scripts/localdb.py stop
  venv/Scripts/python scripts/localdb.py status
  venv/Scripts/python scripts/localdb.py migrate   # apply migrations not applied yet (start does this too)

Data lives in motionforge-backend/.localdb/ (gitignored). The connection settings go to
motionforge-backend/.env.local-test (gitignored), never to .env. Run a backend on it with
  venv/Scripts/python -m uvicorn app.main:app --host 127.0.0.1 --port 8001 --env-file .env.local-test
(environment variables beat .env in pydantic-settings, so this backend never reads the Supabase URL).
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

import pgserver
import psycopg2

ROOT = Path(__file__).resolve().parents[1]
HOME = ROOT / ".localdb"
PGDATA = HOME / "pgdata"
LOG = HOME / "postgres.log"
ENV_FILE = ROOT / ".env.local-test"
HOST, PORT, DB = "127.0.0.1", 54329, "motionforge_local"
BIN = Path(pgserver.__file__).parent / "pginstall" / "bin"
URL = f"postgresql://postgres@{HOST}:{PORT}/{DB}"
ADMIN_URL = f"postgresql://postgres@{HOST}:{PORT}/postgres"


def _exe(name: str) -> str:
    return str(BIN / (name + (".exe" if sys.platform == "win32" else "")))


def _timezones() -> None:
    """The embedded Windows build has no IANA timezone files (Asia/Karachi); copy them from tzdata (as conftest does)."""
    tz = Path(pgserver.__file__).parent / "pginstall" / "share" / "postgresql" / "timezone"
    if not (tz / "Asia" / "Karachi").exists():
        import tzdata
        shutil.copytree(Path(tzdata.__file__).parent / "zoneinfo", tz, dirs_exist_ok=True)


def running() -> bool:
    return subprocess.run([_exe("pg_ctl"), "-D", str(PGDATA), "status"], capture_output=True).returncode == 0


def write_env() -> None:
    ENV_FILE.write_text(
        "# LOCAL test database only (scripts/localdb.py). Never put this URL in .env; never commit this file.\n"
        f"DATABASE_URL={URL}\n"
        "APP_ENV=development\n"
        "CORS_ORIGINS=http://localhost:5174,http://127.0.0.1:5174\n"
        "FRONTEND_URL=http://localhost:5174\n"
        "DB_POOL_SIZE=5\n",
        encoding="utf-8")


def migrate() -> list[str]:
    """Apply migrations/*.sql in order, each once (recorded in _local_migrations)."""
    c = psycopg2.connect(URL)
    c.autocommit = True
    try:
        cur = c.cursor()
        cur.execute("CREATE TABLE IF NOT EXISTS _local_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())")
        cur.execute("SELECT name FROM _local_migrations")
        done = {r[0] for r in cur.fetchall()}
        new = []
        for f in sorted((ROOT / "migrations").glob("*.sql")):
            if f.name in done:
                continue
            cur.execute(f.read_text(encoding="utf-8"))
            cur.execute("INSERT INTO _local_migrations (name) VALUES (%s)", (f.name,))
            new.append(f.name)
    finally:
        c.close()
    return new


def start() -> None:
    HOME.mkdir(exist_ok=True)
    _timezones()
    if not (PGDATA / "PG_VERSION").exists():
        subprocess.run([_exe("initdb"), "-D", str(PGDATA), "-U", "postgres", "--auth=trust", "-E", "UTF8",
                        "--locale=C"], check=True, capture_output=True)
        print(f"initialised {PGDATA}")
    if running():
        print(f"already running on {HOST}:{PORT}")
    else:
        subprocess.run([_exe("pg_ctl"), "-D", str(PGDATA), "-l", str(LOG), "-w", "-t", "30",
                        "-o", f'-h {HOST} -p {PORT}', "start"], check=True,
                       # no pipes: the server process inherits them on Windows and the call would never return
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        print(f"started on {HOST}:{PORT}")
    c = psycopg2.connect(ADMIN_URL)          # not `with`: that opens a transaction, and CREATE DATABASE can't run in one
    c.autocommit = True
    try:
        cur = c.cursor()
        cur.execute("SELECT 1 FROM pg_database WHERE datname = %s", (DB,))
        if cur.fetchone() is None:
            cur.execute(f"CREATE DATABASE {DB}")
            print(f"created database {DB}")
    finally:
        c.close()
    new = migrate()
    print(f"migrations applied now: {len(new)}" + (f" ({new[0]} … {new[-1]})" if new else " (up to date)"))
    write_env()
    print(f"wrote {ENV_FILE.name}: DATABASE_URL={URL}")


def stop() -> None:
    if not running():
        print("not running")
        return
    subprocess.run([_exe("pg_ctl"), "-D", str(PGDATA), "-w", "stop", "-m", "fast"], check=True, capture_output=True)
    print("stopped")


def status() -> None:
    print(f"{'running' if running() else 'stopped'} · {URL} · data {PGDATA}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    {"start": start, "stop": stop, "status": status,
     "migrate": lambda: print(f"migrations applied now: {migrate()}")}.get(cmd, status)()
