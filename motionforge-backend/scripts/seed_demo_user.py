"""Demo data for testing and the viva — ONE clearly named demo account, never a real user.

Creates (or refreshes) demo@motionforge.local with ~6 weeks of realistic sessions across all
7 exercises: accuracy and depth improving over time, some rejected reps and injury flags, a few
incomplete sessions, and streaks with gaps. Every session goes through the same validation and
save path as the app (SessionRecordIn → sessions.service.save_record), which also awards XP,
badges and weekly challenges; a final backfill (gamification rebuild) makes it all consistent.

It also creates a few demo athletes ("Demo Ayesha", …, demo.athlete<N>@motionforge.local) so
the demo account has a leaderboard. All @motionforge.local accounts form a separate DEMO
leaderboard — real users never see them, and they never see real users.

Never runs automatically. It writes to whatever DATABASE_URL points at, so it asks for --yes.

  venv/Scripts/python scripts/seed_demo_user.py --yes            # create / top up
  venv/Scripts/python scripts/seed_demo_user.py --yes --reset    # delete the demo accounts' sessions first
  venv/Scripts/python scripts/seed_demo_user.py --yes --athletes 0   # demo user only
"""
import argparse
import os
import random
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

DEMO_EMAIL = "demo@motionforge.local"
ATHLETES = ["Demo Ayesha", "Demo Bilal", "Demo Sana", "Demo Omar", "Demo Hira", "Demo Usman"]
# never in the repo: set MF_DEMO_PASSWORD in the environment (shared privately with the team)
DEMO_PASSWORD = os.environ.get("MF_DEMO_PASSWORD", "")
TZ = "Asia/Karachi"
WEEKS = 6

# per exercise: (key metric start → end over the 6 weeks, typical errors, mode)
PROFILE = {
    "squat": ((112, 92), ["knee_valgus_left", "knee_valgus_right", "forward_lean", "heel_lift_left"], "gym"),
    "deadlift": ((128, 108), ["elbows_bent", "bar_drift"], "gym"),
    "dumbbell_bicep_curl": ((70, 52), ["elbow_drift_left", "upper_arm_swing_right", "body_swing"], "gym"),
    "hip_thrust": ((148, 162), ["knees_extending"], "gym"),
    "pushup": ((112, 96), ["hip_sag", "elbow_flare", "head_drop"], "athlete"),
    "dumbbell_side_bend": ((14, 22), ["forward_lean", "arm_drift_left"], "gym"),
    "dumbbell_bent_over_row": ((105, 84), ["elbow_wide_left", "torso_swing", "forearm_path_right"], "gym"),
}
PER_ARM = {"dumbbell_bicep_curl", "dumbbell_bent_over_row"}
REJECT_REASONS = ["partial_range", "arm_swing", "back_moved", "body_swing", "different_movement"]


def build_record(rng: random.Random, exercise: str, when_local: datetime, progress: float, incomplete: bool) -> dict:
    (km0, km1), errs, mode = PROFILE[exercise]
    base_acc = 68 + 22 * progress + rng.uniform(-4, 4)
    n = 2 if incomplete else rng.randint(8, 16)
    reps, valid_no = [], 0
    for i in range(n):
        acc = max(35.0, min(99.0, rng.gauss(base_acc, 6)))
        valid = acc >= 55 and rng.random() > 0.08
        errors = []
        if rng.random() < 0.35 - 0.2 * progress:
            k = rng.choice(errs)
            errors.append({"key": k, "first_ms": rng.randint(150, 900), "peak_severity": round(rng.uniform(1.0, 1.6), 2),
                           "duration_ms": rng.randint(150, 900)})
        if valid:
            valid_no += 1
        km = km0 + (km1 - km0) * progress + rng.gauss(0, 3)
        reps.append({
            "rep_number": valid_no if valid else None, "valid": valid,
            "rejected_reason": None if valid else rng.choice(REJECT_REPS_FOR.get(exercise, REJECT_REASONS)),
            "accuracy_score": round(acc, 1), "duration_ms": rng.randint(1400, 2600), "key_metric": round(km, 1),
            "side": (["left", "right"][i % 2] if exercise in PER_ARM else "body"), "errors": errors,
        })
    error_counts: dict[str, int] = {}
    for r in reps:
        for e in r["errors"]:
            error_counts[e["key"]] = error_counts.get(e["key"], 0) + 1
    rejected: dict[str, int] = {}
    for r in reps:
        if not r["valid"]:
            rejected[r["rejected_reason"]] = rejected.get(r["rejected_reason"], 0) + 1
    duration = 25 if incomplete else rng.randint(150, 420)
    start_utc = when_local.astimezone(timezone.utc)
    injury_score = max(0, min(100, int(55 - 35 * progress + rng.uniform(-15, 25))))
    level = "LOW" if injury_score <= 30 else "MODERATE" if injury_score <= 60 else "HIGH"
    flags = []
    if level == "HIGH" and error_counts:
        top = max(error_counts, key=error_counts.get)
        flags.append({"risk_level": "high", "body_part": BODY_PART.get(top.rsplit("_", 1)[0], "general"),
                      "description": f"Repeated {top.replace('_', ' ')}"})
    return {
        "client_session_id": str(uuid.uuid4()),
        "started_at": start_utc.isoformat(), "ended_at": (start_utc + timedelta(seconds=duration)).isoformat(),
        "timezone": TZ, "duration_seconds": duration, "active_seconds": 12 if incomplete else duration - rng.randint(5, 30),
        "mode": mode, "exercise_type": exercise, "camera_view": rng.choice(["front", "side", "diagonal"]),
        "plan": None, "reps_valid": valid_no, "reps_rejected": n - valid_no, "rejected_reasons": rejected,
        "accuracy_avg": round(sum(r["accuracy_score"] for r in reps) / n, 1),
        "accuracy_best_rep": max(r["accuracy_score"] for r in reps), "reps": reps, "error_counts": error_counts,
        "mismatch_episodes": [], "app_version": "demo-seed",
        "injury": {"overall_score": injury_score, "overall_level": level, "regions": {}, "flags": flags},
    }


REJECT_REPS_FOR = {"dumbbell_bicep_curl": ["partial_range", "body_swing"], "squat": ["partial_range", "back_moved"]}
BODY_PART = {"knee_valgus": "knees", "knee_valgus_left": "knees", "forward_lean": "lower_back", "heel_lift": "ankles",
             "elbows_bent": "elbows", "bar_drift": "lower_back", "elbow_drift": "shoulders", "upper_arm_swing": "shoulders",
             "body_swing": "lower_back", "knees_extending": "knees", "hip_sag": "lower_back", "elbow_flare": "shoulders",
             "head_drop": "neck", "arm_drift": "shoulders", "elbow_wide": "shoulders", "torso_swing": "lower_back",
             "forearm_path": "elbows"}


def _account(db, email: str, full_name: str):
    if len(DEMO_PASSWORD) < 8:
        raise SystemExit("Set MF_DEMO_PASSWORD (at least 8 characters) before creating demo accounts.")
    from sqlalchemy import text
    from app.auth.service import hash_password
    from app.users.models import User
    user = db.query(User).filter(User.email == email).first()
    if user is None:
        user = User(email=email, hashed_password=hash_password(DEMO_PASSWORD), onboarding_step="completed")
        db.add(user)
        db.commit()
        db.refresh(user)
        print(f"created {email} (password: from MF_DEMO_PASSWORD)")
    # display name for the (demo) leaderboard — only user_id + full_name, so it works on any schema version
    db.execute(text("INSERT INTO profiles (user_id, full_name) VALUES (:u, :n) ON CONFLICT (user_id) DO NOTHING"),
               {"u": user.id, "n": full_name})
    db.commit()
    return user


def seed_sessions(db, user, rng: random.Random, weeks: int, train_share: float, exercises: list[str]) -> int:
    from app.sessions.schemas import SessionRecordIn
    from app.sessions.service import save_record
    tz = ZoneInfo(TZ)
    today = datetime.now(tz).date()
    first = today - timedelta(weeks=weeks)
    saved = 0
    day = first
    while day <= today:
        # streaks with gaps: ~train_share of days trained, a 3-day break in week 3, rest days at random
        week = (day - first).days // 7
        skip = rng.random() > train_share or (week == 2 and day.weekday() in (2, 3, 4))
        if not skip:
            for k in range(rng.choice([1, 1, 2])):
                ex = exercises[(saved + k) % len(exercises)]
                when = datetime(day.year, day.month, day.day, rng.choice([7, 8, 18, 19, 20]), rng.randint(0, 59), tzinfo=tz)
                if when > datetime.now(tz):
                    continue
                progress = (day - first).days / max(1, (today - first).days)
                rec = build_record(rng, ex, when, progress, incomplete=rng.random() < 0.06)
                save_record(db, user, SessionRecordIn.model_validate(rec))
                saved += 1
        day += timedelta(days=1)
    return saved


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--yes", action="store_true", help="really write demo data to DATABASE_URL")
    ap.add_argument("--reset", action="store_true", help="delete the demo accounts' existing sessions first")
    ap.add_argument("--athletes", type=int, default=4, help=f"demo athletes for the demo leaderboard (max {len(ATHLETES)})")
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    if not args.yes:
        ap.error("refusing to run without --yes (writes to the database in DATABASE_URL)")

    from app.database import SessionLocal
    from app.gamification.service import rebuild_profile
    from app.sessions.models import WorkoutSession

    db = SessionLocal()
    accounts = [(_account(db, DEMO_EMAIL, "Demo User"), WEEKS, 0.65, list(PROFILE))]
    for i, name in enumerate(ATHLETES[:max(0, args.athletes)]):
        # each athlete trains a little differently: fewer weeks / days, a subset of exercises
        exercises = list(PROFILE)[i % 3:] + list(PROFILE)[:i % 3]
        accounts.append((_account(db, f"demo.athlete{i + 1}@motionforge.local", name), 3 + i % 4, 0.35 + 0.1 * (i % 4),
                         exercises[:4 + i % 4]))
    if args.reset:
        for user, *_ in accounts:
            n = db.query(WorkoutSession).filter(WorkoutSession.user_id == user.id).delete()
            db.commit()
            print(f"deleted {n} sessions of {user.email}")

    for k, (user, weeks, share, exercises) in enumerate(accounts):
        saved = seed_sessions(db, user, random.Random(args.seed + 101 * k), weeks, share, exercises)
        ctx = rebuild_profile(db, user)          # backfill: XP, badges, challenges, streaks — idempotent
        db.commit()
        print(f"saved {saved} sessions for {user.email} ({weeks} weeks, {TZ}): "
              f"{ctx['profile'].xp_points} XP, level {ctx['profile'].level}")
    db.close()


if __name__ == "__main__":
    main()
