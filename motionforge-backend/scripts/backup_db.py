"""Data backup of the app's database (all tables in the public schema) to CSV + a manifest — no pg_dump
needed (Supabase runs Postgres 17; pg_dump must be at least that version).

  venv/Scripts/python scripts/backup_db.py --out D:/MotionForge-backups

Writes <out>/<UTC timestamp>/<table>.csv (COPY … TO STDOUT, CSV with header) and manifest.json (row count +
SHA-256 per file, server version, the last migration in the repo). READ-ONLY on the database: one
REPEATABLE READ transaction, so every table comes from the same moment.

Restore (into an empty database): run migrations/*.sql in order, TRUNCATE food_items (017 seeds it), then for
each table in manifest order `COPY <table> (<the CSV header's columns>) FROM STDIN WITH (FORMAT csv, HEADER true)`.
Name the columns: Supabase's column order differs from a database built from the migrations. Tested
2026-11-28: every table restored with matching row counts (scripts/backup_db.py --restore is deliberately not
provided: restoring over a live database must be a human decision).

The output holds user data (emails, password hashes, health answers): keep it private, never in Git.
"""
import argparse
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import psycopg2

ROOT = Path(__file__).resolve().parents[1]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    url = next(l.split("=", 1)[1].strip().strip('"') for l in (ROOT / ".env").read_text(encoding="utf-8").splitlines()
               if l.startswith("DATABASE_URL="))
    out = Path(a.out) / datetime.now(timezone.utc).strftime("%Y-%m-%dT%H%M%SZ")
    if ROOT.parent in out.resolve().parents:
        sys.exit("Refusing to write a backup inside the repository.")
    out.mkdir(parents=True)
    conn = psycopg2.connect(url, connect_timeout=30)
    conn.set_session(isolation_level="REPEATABLE READ", readonly=True)
    manifest = {"created_utc": out.name, "tables": []}
    with conn, conn.cursor() as cur:
        cur.execute("SHOW server_version")
        manifest["server_version"] = cur.fetchone()[0]
        # parents before children (FK order) so a restore can follow the list
        cur.execute("""
            WITH RECURSIVE t AS (
              SELECT c.oid, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'r'),
            dep AS (SELECT conrelid AS child, confrelid AS parent FROM pg_constraint WHERE contype = 'f'
                    AND conrelid IN (SELECT oid FROM t) AND confrelid IN (SELECT oid FROM t) AND conrelid <> confrelid),
            lvl AS (SELECT oid, 0 AS d FROM t UNION ALL SELECT dep.child, lvl.d + 1 FROM lvl JOIN dep ON dep.parent = lvl.oid)
            SELECT t.relname, max(lvl.d) FROM t JOIN lvl ON lvl.oid = t.oid GROUP BY t.relname ORDER BY 2, 1""")
        tables = [r[0] for r in cur.fetchall()]
        for t in tables:
            f = out / f"{t}.csv"
            with f.open("w", encoding="utf-8", newline="") as fh:
                cur.copy_expert(f'COPY public."{t}" TO STDOUT WITH (FORMAT csv, HEADER true)', fh)
            cur.execute(f'SELECT count(*) FROM public."{t}"')
            n = cur.fetchone()[0]
            manifest["tables"].append(dict(table=t, rows=n, file=f.name, sha256=hashlib.sha256(f.read_bytes()).hexdigest()))
    conn.close()
    migs = sorted(p.name for p in (ROOT / "migrations").glob("*.sql"))
    manifest["last_migration_in_repo"] = migs[-1]
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    print(f"backup: {out}  ({len(tables)} tables, {sum(t['rows'] for t in manifest['tables'])} rows)")
    for t in manifest["tables"]:
        print(f"  {t['table']:<26}{t['rows']:>7}")


if __name__ == "__main__":
    main()
