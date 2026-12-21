"""Preferences: partial updates, the suggested workout window, and the set-up progress. Diet rules and cuisines
are stored exactly as the user chose them — never inferred from country or language."""
from __future__ import annotations

from datetime import time

from sqlalchemy.orm import Session

from app.preferences import window
from app.preferences.models import UserPreferences
from app.timeutil import utcnow
from app.users.models import User

STEPS = ("goal", "food", "routine", "window")
TIME_FIELDS = ("wake_time", "work_start", "work_end", "workout_time")


def _t(v: time | None) -> str | None:
    return v.strftime("%H:%M") if v else None


def out(p: UserPreferences | None) -> dict:
    if p is None:                                   # no row = existing user: layer OFF, nothing set up
        return dict(nutrition_enabled=False, setup_done=False, setup_steps=[], cuisines=[], diet_rules=[], allergies=[],
                    wake_time=None, work_start=None, work_end=None, meal_times=[], workout_time=None, workout_window=None,
                    coaching_style="guided", meal_split=None, saved=False)
    return dict(nutrition_enabled=p.nutrition_enabled, setup_done=p.setup_done, setup_steps=list(p.setup_steps or []),
                cuisines=list(p.cuisines or []), diet_rules=list(p.diet_rules or []), allergies=list(p.allergies or []),
                wake_time=_t(p.wake_time), work_start=_t(p.work_start), work_end=_t(p.work_end),
                meal_times=[_t(m) for m in (p.meal_times or [])], workout_time=_t(p.workout_time),
                workout_window=p.workout_window, coaching_style=p.coaching_style, meal_split=p.meal_split, saved=True)


def get(db: Session, user: User) -> dict:
    """+ the weekly level (Checkpoint 6b): only for layer ON + Guided; first level from the plan's days."""
    from sqlalchemy import select
    from app.coach import levels as L
    from app.profiles.models import Profile
    p = db.get(UserPreferences, user.id)
    o = out(p)
    prof = db.execute(select(Profile).where(Profile.user_id == user.id)).scalar_one_or_none()
    lvl, src = L.effective(p.level if p else None, prof.days_per_week if prof else None)
    o["levels_active"] = bool(p and p.nutrition_enabled and effective_style(p) == "guided")
    o["level"] = lvl if o["levels_active"] else None
    o["level_source"] = src if o["levels_active"] else None
    o["level_info"] = {k: v for k, v in L.LEVELS[lvl].items()} if o["levels_active"] else None
    return o


# docs/nutrition-modes.md: everyone is Guided. A saved "self" ("I'll manage my own plan") is kept in
# the database but read as "guided" while this is True; set it to False to bring the self-directed mode back.
EVERYONE_GUIDED = True


def effective_style(p: UserPreferences | None) -> str:
    """The coaching style the Coach and the levels use: 'guided' unless self-directed mode is switched back on."""
    if p is None or EVERYONE_GUIDED:
        return "guided"
    return p.coaching_style or "guided"


def coaching_style(db: Session, user: User) -> str:
    return effective_style(db.get(UserPreferences, user.id))


def put(db: Session, user: User, data: dict) -> dict:
    """Only the fields sent change. `step` marks a set-up step as saved; `finish` completes the set-up."""
    p = db.get(UserPreferences, user.id)
    if p is None:
        p = UserPreferences(user_id=user.id, nutrition_enabled=False, setup_done=False, setup_steps=[], cuisines=[],
                            diet_rules=[], allergies=[], meal_times=[], coaching_style="guided")
        db.add(p)
    step = data.pop("step", None)
    finish = data.pop("finish", False)
    for k, v in data.items():
        if k in TIME_FIELDS:
            v = time.fromisoformat(v) if v else None
        elif k == "meal_times":
            v = sorted(time.fromisoformat(x) for x in v)
        setattr(p, k, v)
    if step:
        p.setup_steps = sorted(set(p.setup_steps or []) | {step}, key=STEPS.index)
    if finish:
        p.setup_done = True
    p.updated_at = utcnow()
    db.commit()
    return get(db, user)


def suggest_window(prefs: dict, session_min: int) -> dict:
    return window.suggest(wake=prefs.get("wake_time"), work_start=prefs.get("work_start"), work_end=prefs.get("work_end"),
                          meals=prefs.get("meal_times") or [], preferred=prefs.get("workout_time"), session_min=session_min)
