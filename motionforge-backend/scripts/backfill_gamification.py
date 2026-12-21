"""Backfill XP, badges, weekly challenges and streaks from existing completed sessions.

Run once after applying migration 009 — safe to run again (idempotent: every session has one
award event, keyed by its id; badges and challenges are unique per user). It writes to whatever
DATABASE_URL points at, so it asks for --yes.

  venv/Scripts/python scripts/backfill_gamification.py --yes            # every user
  venv/Scripts/python scripts/backfill_gamification.py --yes --email a@b.c
  venv/Scripts/python scripts/backfill_gamification.py --yes --recompute   # also correct existing
                                       # session awards to the current XP rules (revoke + re-award)
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def backfill(db, users, recompute: bool = False) -> list[tuple[str, int, int]]:
    from app.gamification.service import rebuild_profile
    out = []
    for u in users:
        ctx = rebuild_profile(db, u, recompute=recompute)
        db.commit()
        out.append((u.email, ctx["profile"].xp_points, ctx["profile"].level))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--yes", action="store_true", help="really write to the database in DATABASE_URL")
    ap.add_argument("--email", help="only this user")
    ap.add_argument("--recompute", action="store_true", help="correct existing session awards to the current XP rules")
    args = ap.parse_args()
    if not args.yes:
        ap.error("refusing to run without --yes (writes to the database in DATABASE_URL)")

    from app.database import SessionLocal
    from app.users.models import User

    db = SessionLocal()
    q = db.query(User)
    if args.email:
        q = q.filter(User.email == args.email)
    for email, xp, level in backfill(db, q.order_by(User.created_at).all(), recompute=args.recompute):
        print(f"{email}: {xp} XP, level {level}")
    db.close()


if __name__ == "__main__":
    main()
