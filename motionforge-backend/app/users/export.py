"""GET /users/me/export — the signed-in user's own data as one JSON document (Privacy page →
Export My Data). Only rows whose user_id is the caller's; never the password hash, never other
users' data, never raw pose data (the app doesn't store any)."""
from datetime import datetime, timezone

from fastapi.encoders import jsonable_encoder
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.gamification.models import UserBadge, UserChallenge, XpEvent
from app.injury.models import InjurySettings, PainCheckin
from app.profiles.models import Profile
from app.sessions.models import WorkoutSession
from app.sessions.service import to_summary
from app.timeutil import iso
from app.users.models import User

EXPORT_VERSION = 1


def export_user_data(db: Session, user: User) -> dict:
    uid = user.id
    profile = db.execute(select(Profile).where(Profile.user_id == uid)).scalar_one_or_none()
    sessions = db.execute(select(WorkoutSession).where(WorkoutSession.user_id == uid)
                          .order_by(WorkoutSession.started_at)).scalars().all()
    xp = db.execute(select(XpEvent).where(XpEvent.user_id == uid).order_by(XpEvent.created_at)).scalars().all()
    badges = db.execute(select(UserBadge).where(UserBadge.user_id == uid).order_by(UserBadge.earned_at)).scalars().all()
    challenges = db.execute(select(UserChallenge).where(UserChallenge.user_id == uid)
                            .order_by(UserChallenge.week_start, UserChallenge.challenge_key)).scalars().all()
    return jsonable_encoder({
        "export_version": EXPORT_VERSION,
        "exported_at": iso(datetime.now(timezone.utc)),
        "account": user.to_dict(),                     # no hashed_password
        "profile": profile.to_dict() if profile else None,
        "sessions": [to_summary(s) for s in sessions],
        "xp_events": [{"source": e.source, "source_id": e.source_id, "amount": e.amount,
                       "breakdown": e.breakdown or {}, "created_at": iso(e.created_at)} for e in xp],
        "badges": [{"badge_key": b.badge_key, "earned_at": iso(b.earned_at),
                    "session_id": b.session_id} for b in badges],
        "challenges": [{"challenge_key": c.challenge_key, "week_start": c.week_start, "target": c.target,
                        "progress": c.progress, "xp_reward": c.xp_reward, "status": c.status,
                        "completed_at": iso(c.completed_at)} for c in challenges],
        "meals": _meals(db, user),
        **_journey(db, user),
        "pain_checkins": [p.to_dict() for p in db.execute(select(PainCheckin).where(PainCheckin.user_id == uid)
                                                          .order_by(PainCheckin.local_date)).scalars().all()],
        "injury_consent": (lambda c: {"consent_at": iso(c.consent_at), "version": c.consent_version} if c else None)(
            db.get(InjurySettings, uid)),
        "chat_history": _chat(db, user),               # AI Chatbot Assistant (migration 005)
    })


def _chat(db: Session, user: User) -> list[dict]:
    from app.chatbot.service import history
    return history(db, user, limit=100000)


def _meals(db: Session, user: User) -> list[dict]:
    """Logged meals (nutrition module, migration 016): the same shape as GET /meals, oldest first."""
    from app.nutrition.service import list_meals
    return list(reversed(list_meals(db, user, None, None, limit=100000, offset=0)["meals"]))


def _journey(db: Session, user: User) -> dict:
    """Phase 5 (migrations 018-019): weight log, targets settings, health screening answers, target history,
    every Coach suggestion and decision."""
    from app.coach.service import state
    from app.nutrition.journey_service import get_profile, get_screening, target_history, weights
    return {"weights": weights(db, user), "nutrition_profile": get_profile(db, user),
            "health_screening": get_screening(db, user), "target_history": target_history(db, user),
            "plan_adjustments": list(reversed(state(db, user)["history"])), "preferences": _prefs(db, user)}


def _prefs(db: Session, user: User) -> dict:
    """Checkpoint 6a (migration 020): nutrition layer, set-up answers, routine, workout window, coaching style."""
    from sqlalchemy import select
    from app.coach.weekly_models import WeeklyReview
    from app.preferences.service import get
    o = get(db, user)
    from app.meals.models import MealPlan, TemplateFeedback
    o["meal_plans"] = [dict(date=r.local_date.isoformat(), fixed=r.fixed) for r in
                       db.execute(select(MealPlan).where(MealPlan.user_id == user.id).order_by(MealPlan.local_date)).scalars()]
    o["template_feedback"] = [dict(template_id=r.template_id, picks=r.picks, hidden=r.hidden) for r in
                              db.execute(select(TemplateFeedback).where(TemplateFeedback.user_id == user.id)).scalars()]
    o["weekly_reviews"] = [dict(week_start=r.week_start.isoformat(), outcome=r.outcome, message=r.message, answer=r.answer)
                           for r in db.execute(select(WeeklyReview).where(WeeklyReview.user_id == user.id)
                                               .order_by(WeeklyReview.week_start)).scalars()]
    return o
