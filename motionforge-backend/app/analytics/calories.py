"""Calories burned per session (SRS FE-1) — pure. docs/srs_gaps_check.md.

kcal = MET × body weight (kg) × active hours (1 MET = 1 kcal / kg / hour, Compendium definition of terms).
The MET follows the session's pace inside the exercise's Compendium range: valid reps per ACTIVE minute at or below the
"general" pace → the general MET, at or above the "high" pace → the high MET, linear in between.

MET values: Herrmann SD et al. 2024 Adult Compendium of Physical Activities, J Sport Health Sci 2024;13(1):6–12,
https://pacompendium.com/conditioning-exercise/ (read 2026-12-02):
  02056 3.0 "Body weight resistance exercises (e.g., squat, lunge, push-up, crunch), general"
  02057 6.5 "Body weight resistance exercises (e.g., squat, lunge, push-up, crunch), high intensity"
  02054 3.5 "Resistance (weight) training, multiple exercises, 8-15 reps at varied resistance"
  02050 6.0 "Resistance (weight lifting – free weight, nautilus or universal-type), power lifting or body building, vigorous effort"
The dumbbell shoulder press (2026-12-05) uses the same dumbbell range (02054 / 02050): the Compendium has no
press-specific entry; it lists free-weight resistance training by effort, not by exercise.
DESIGN CHOICES (not from the Compendium): the pace thresholds, and 70 kg when no body weight is saved.
Mirrored in motionforge-frontend/src/utils/calories.js (parity-tested).
"""
from __future__ import annotations

BODYWEIGHT = {"met": (3.0, 6.5), "codes": ("02056", "02057"), "pace": (10.0, 30.0)}
DUMBBELL = {"met": (3.5, 6.0), "codes": ("02054", "02050"), "pace": (8.0, 20.0)}
MET_RANGE = {
    "squat": BODYWEIGHT, "pushup": BODYWEIGHT,
    "dumbbell_bicep_curl": DUMBBELL, "dumbbell_bent_over_row": DUMBBELL, "dumbbell_side_bend": DUMBBELL,
    "deadlift": DUMBBELL, "hip_thrust": DUMBBELL, "dumbbell_shoulder_press": DUMBBELL,
}
DEFAULT_WEIGHT_KG = 70.0


def met_for(exercise: str, valid_reps: int | None, active_seconds: float | None) -> float | None:
    """The session's MET inside its exercise's range (None: no MET, e.g. posture analysis)."""
    r = MET_RANGE.get(exercise)
    if r is None:
        return None
    lo, hi = r["met"]
    p0, p1 = r["pace"]
    if not valid_reps or not active_seconds:
        return lo
    pace = valid_reps / (active_seconds / 60)
    share = min(max((pace - p0) / (p1 - p0), 0.0), 1.0)
    return round(lo + (hi - lo) * share, 2)


def session_kcal(exercise: str, valid_reps: int | None, active_seconds: float | None, weight_kg: float | None) -> dict | None:
    """{kcal, met, weight_kg, default_weight} for one session, or None (no MET / no active time)."""
    met = met_for(exercise, valid_reps, active_seconds)
    if met is None or not active_seconds:
        return None
    kg = float(weight_kg) if weight_kg else DEFAULT_WEIGHT_KG
    return {"kcal": round(met * kg * (active_seconds / 3600), 1), "met": met, "weight_kg": kg,
            "default_weight": not weight_kg}


def session_kcal_whole(exercise: str, valid_reps: int | None, active_seconds: float | None, weight_kg: float | None) -> int | None:
    """One session's kcal as the whole number EVERY screen shows (Session Summary, Analytics, Journey): rounded once,
    half up (like the frontend's Math.round), so totals are sums of the same numbers. None: no MET / no active time."""
    k = session_kcal(exercise, valid_reps, active_seconds, weight_kg)
    return int(k["kcal"] + 0.5) if k else None


def profile_weight(db, user) -> float | None:
    """The body weight for calories burned on every screen: the profile weight (the Session Summary's too); None → the
    callers use DEFAULT_WEIGHT_KG and say so."""
    from sqlalchemy import select
    from app.profiles.models import Profile
    p = db.execute(select(Profile).where(Profile.user_id == user.id)).scalar_one_or_none()
    return float(p.weight_kg) if p is not None and p.weight_kg else None
