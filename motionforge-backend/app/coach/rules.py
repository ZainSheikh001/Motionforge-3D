"""Adaptive Coach rules — pure, no database. Changes ONLY the plan's target sets / reps, and only as
a proposal the user approves. It never reads or changes the exercise engine, validators, rep counting,
scoring or XP.

    decide(exercise_stats, nutrition, plan) → a Decision (action 'none' | 'hold' | 'propose')

Rules, first match wins (per exercise, last 7 days):
  0 missing   no weight / height / age                          → none ("needs …")
  1 no data   < 2 completed sessions of the exercise            → none
    (meals logged on < 4 days, or targets off → "based on workouts only": rule 2 is skipped; rule 4 gives
     +2 reps only when weight logs exist and weight isn't falling > 1 %/wk, never +1 set; otherwise hold)
  2 deficit   intake < 80 % of target, or > 500 kcal below TDEE, or weight falling > 1 %/wk
              → never more volume: hold (or −1 set if rule 3 also applies)
  3 struggling  set completion < 60 %, or accuracy < 60 %, or injury risk High, or ≥ 3 reps rejected
              for the same safety fault → −1 set (never below 2)
  4 ready     every planned set reached on ≥ 2 days, accuracy ≥ 85 %, injury risk Low, protein ≥ 80 %
              of target → +2 reps (+1 set if reps are at the top of the band)
  5 otherwise hold
Increase gates (Checkpoint 5b; design choices, not from a source):
  - health screening with symptoms or known disease → no increases (decreases still offered)
  - pregnant / breastfeeding → no increases
  - age 65+ → only +2 reps (never +1 set), at most once every 2 weeks per exercise
Bounds (hard, checked again on approve): ±1 set or ±2 reps per exercise per week, sets 2–5, reps in
the level's band.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from dataclasses import field as dc_field

MIN_SESSIONS = 2
MIN_MEAL_DAYS = 4
OLDER_AGE = 65
OLDER_MIN_WEEKS_BETWEEN_INCREASES = 2
DEFICIT_INTAKE_PCT = 80
DEFICIT_BELOW_TDEE_KCAL = 500
DEFICIT_LOSS_RATE_PCT = 1.0          # S5 (Helms 2014): faster than ~1 %/wk of body weight
STRUGGLE_SET_COMPLETION = 0.60
STRUGGLE_ACCURACY = 60
STRUGGLE_SAFETY_REJECTS = 3
READY_FULL_DAYS = 2
READY_ACCURACY = 85
READY_PROTEIN_PCT = 80
SETS_RANGE = (2, 5)
STEP = {"sets": 1, "reps": 2}        # the most a value may move in one week

# rejected-rep reasons of checks marked safety: true in utils/movementSpecs.js
SAFETY_FAULTS = {"knee_valgus": "knees caving in", "back_moved": "back position", "hip_sag": "hips sagging",
                 "hip_pike": "hips piking", "forward_lean": "leaning forward", "body_swing": "body swinging",
                 "back_arch": "arching the back"}

NAMES = {"squat": "squats", "pushup": "push-ups", "dumbbell_bicep_curl": "bicep curls",
         "dumbbell_bent_over_row": "rows", "dumbbell_side_bend": "side bends", "deadlift": "deadlifts",
         "hip_thrust": "hip thrusts", "dumbbell_shoulder_press": "shoulder presses"}


@dataclass
class ExerciseStats:
    exercise: str
    sessions: int = 0                   # completed sessions, last 7 days
    accuracy: float | None = None       # rep-weighted session score
    plan_sessions: int = 0              # completed sessions that ran a plan set
    plan_sets_reached: int = 0          # of those, how many reached their reps
    full_days: int = 0                  # days on which every planned set was reached
    injury_levels: list = dc_field(default_factory=list)   # overall_level of each session ('low' | 'moderate' | 'high')
    safety_rejects: dict = dc_field(default_factory=dict)  # reason → rejected reps

    @property
    def set_completion(self) -> float | None:
        return self.plan_sets_reached / self.plan_sessions if self.plan_sessions else None


@dataclass
class Nutrition:
    missing: list = dc_field(default_factory=list)        # 'weight' | 'height' | 'age'
    meal_days: int = 0
    intake_pct: float | None = None     # mean kcal over logged days / target × 100
    below_tdee: float | None = None     # TDEE − mean kcal
    protein_pct: float | None = None
    weight_rate_pct: float | None = None   # % body weight per week (negative = losing)
    targets_off: bool = False           # pregnant / breastfeeding: no targets, no meal-based rules
    age: int | None = None
    clearance_advised: bool = False     # screening: symptoms or known disease
    weeks_since_increase: int | None = None   # this exercise's last approved increase (None = never)

    @property
    def workout_only(self) -> bool:
        return self.targets_off or self.meal_days < MIN_MEAL_DAYS


@dataclass
class Plan:
    sets: int                           # the plan's current value (generated + approved changes)
    reps: int
    reps_band: tuple                    # (lo, hi) for the user's level and mode


@dataclass
class Decision:
    exercise: str
    action: str                         # none | hold | propose
    rule: str                           # missing | no_data | deficit | struggling | ready | hold
    message: str
    field: str | None = None
    delta: int | None = None
    from_value: int | None = None
    to_value: int | None = None
    inputs: dict = dc_field(default_factory=dict)

    def to_dict(self):
        return asdict(self)


def bounded(field_name: str, delta: int, current: int, plan: Plan) -> int | None:
    """The new value, or None when it would break a bound."""
    if field_name not in STEP or abs(delta) != STEP[field_name]:
        return None
    lo, hi = SETS_RANGE if field_name == "sets" else plan.reps_band
    new = current + delta
    return new if lo <= new <= hi else None


def _pct(x):
    return None if x is None else round(x)


def _struggle_reasons(s: ExerciseStats) -> list[str]:
    why = []
    if s.set_completion is not None and s.set_completion < STRUGGLE_SET_COMPLETION:
        why.append(f"you finished {s.plan_sets_reached} of {s.plan_sessions} sets ({_pct(s.set_completion * 100)} %)")
    if s.accuracy is not None and s.accuracy < STRUGGLE_ACCURACY:
        why.append(f"form averaged {_pct(s.accuracy)} %")
    if "high" in s.injury_levels:
        why.append("injury risk was High")
    for reason, n in sorted(s.safety_rejects.items(), key=lambda kv: -kv[1]):
        if n >= STRUGGLE_SAFETY_REJECTS:
            why.append(f"{n} reps were not counted for {SAFETY_FAULTS.get(reason, reason)}")
            break
    return why


def _deficit_reasons(n: Nutrition) -> list[str]:
    why = []
    if n.intake_pct is not None and n.intake_pct < DEFICIT_INTAKE_PCT:
        why.append(f"you ate {_pct(n.intake_pct)} % of your calorie target")
    if n.below_tdee is not None and n.below_tdee > DEFICIT_BELOW_TDEE_KCAL:
        why.append(f"{round(n.below_tdee)} kcal a day below your daily needs")
    if n.weight_rate_pct is not None and n.weight_rate_pct < -DEFICIT_LOSS_RATE_PCT:
        why.append(f"weight falling {abs(n.weight_rate_pct):.1f} % a week")
    return why


def decide(s: ExerciseStats, n: Nutrition, plan: Plan, inj=None) -> Decision:
    """`inj` (app.injury.coaching.InjuryContext) only when the app's `injury` flag is on: then the injury module's
    precedence applies (most cautious first): 1 joint pause (score High) → 2 region High (−1 set, unreachable) → 3 nutrition guards (hold) →
    4 not enough data → 5 progress (blocked for a region still recovering). Without it: unchanged."""
    if inj is not None and inj.used:
        return _decide_with_injury(s, n, plan, inj)
    return _decide(s, n, plan)


def _decide_with_injury(s: ExerciseStats, n: Nutrition, plan: Plan, inj) -> Decision:
    """The injury module's precedence, through the ONE shared gate (app.injury.coaching.gate, also used by the weekly
    review): pause → reduce (−1 set) → [nutrition guards → not enough data → progress, an increase held for a Medium or
    recovering region]."""
    from app.injury.coaching import LABEL, gate, hold_message, pause_message
    name = NAMES.get(s.exercise, s.exercise)
    base = _decide(s, n, plan, deficit_first=True)
    inputs = {**base.inputs, "injury": dict(paused=inj.paused, high=inj.high, medium=inj.medium, recovering=inj.recovering)}
    g = gate(inj, s.exercise, increase=base.action == "propose" and (base.delta or 0) > 0)
    if g is None:
        base.inputs = inputs
        return base
    if g["action"] == "pause":                     # 1 · not a plan change
        return Decision(s.exercise, "pause", "joint_pause", pause_message(name, g["pause"]), inputs=inputs)
    if g["action"] == "reduce":                    # 2 · −1 set (a safety reduction: never blocked by "one change a week")
        why = f"your {LABEL[g['region']]} form risk is High"
        to = bounded("sets", -1, plan.sets, plan)
        if to is None:
            return Decision(s.exercise, "hold", "form_risk_high",
                            f"{name.capitalize()}: {why}. Already at the fewest sets ({plan.sets}): hold, no increases.",
                            inputs=inputs)
        return Decision(s.exercise, "propose", "form_risk_high", f"{name.capitalize()}: {why}. −1 set ({plan.sets} → {to})?",
                        field="sets", delta=-1, from_value=plan.sets, to_value=to, inputs=inputs)
    return Decision(s.exercise, "hold", g["rule"], hold_message(name, g), inputs=inputs)     # Medium / recovering


def _decide(s: ExerciseStats, n: Nutrition, plan: Plan, deficit_first: bool = False) -> Decision:
    name = NAMES.get(s.exercise, s.exercise)
    wo = n.workout_only
    inputs = dict(sessions=s.sessions, accuracy=s.accuracy, plan_sessions=s.plan_sessions,
                  plan_sets_reached=s.plan_sets_reached, full_days=s.full_days, injury_levels=s.injury_levels,
                  safety_rejects=s.safety_rejects, meal_days=n.meal_days, intake_pct=n.intake_pct,
                  below_tdee=n.below_tdee, protein_pct=n.protein_pct, weight_rate_pct=n.weight_rate_pct,
                  sets=plan.sets, reps=plan.reps, reps_band=list(plan.reps_band), basis="workouts" if wo else "workouts_meals",
                  age=n.age, clearance_advised=n.clearance_advised, targets_off=n.targets_off,
                  weeks_since_increase=n.weeks_since_increase)
    tag = " (based on workouts only)" if wo else ""
    D = lambda action, rule, msg, **kw: Decision(s.exercise, action, rule, msg + (tag if action != "none" else ""),  # noqa: E731
                                                 inputs=inputs, **kw)

    # 0 · missing inputs
    if n.missing:
        return D("none", "missing", f"Add your {', '.join(n.missing)} in your profile so the Coach can check {name}.")
    # injury module order (3 nutrition guards before 4 not enough data): a big deficit holds even without workouts
    if deficit_first and s.sessions < MIN_SESSIONS and not wo and _deficit_reasons(n):
        return D("hold", "deficit", f"Eat closer to your target before adding volume to {name} "
                                    f"({'; '.join(_deficit_reasons(n))}).")
    # 1 · not enough workout data (no meal logs → workout-only, not "no data")
    if s.sessions < MIN_SESSIONS:
        return D("none", "no_data", f"Not enough data this week for {name}: {s.sessions} of {MIN_SESSIONS} sessions.")

    struggle = _struggle_reasons(s)
    deficit = [] if wo else _deficit_reasons(n)

    def minus_set(rule, why):
        to = bounded("sets", -1, plan.sets, plan)
        if to is None:
            return D("hold", rule, f"{name.capitalize()}: {why}. Already at the fewest sets ({plan.sets}): hold.")
        return D("propose", rule, f"{name.capitalize()}: {why}. −1 set ({plan.sets} → {to}) for now?",
                 field="sets", delta=-1, from_value=plan.sets, to_value=to)

    # 2 · big deficit: never more volume (needs meal logs)
    if deficit:
        if struggle:
            return minus_set("deficit", "; ".join(struggle + deficit))
        return D("hold", "deficit", f"Eat closer to your target before adding volume to {name} "
                                    f"({'; '.join(deficit)}).")
    # 3 · struggling
    if struggle:
        return minus_set("struggling", "; ".join(struggle))
    # 4 · ready
    low_risk = all(lv == "low" for lv in s.injury_levels if lv)
    fuel_ok = True if wo else (n.protein_pct is not None and n.protein_pct >= READY_PROTEIN_PCT)
    if not (s.full_days >= READY_FULL_DAYS and s.accuracy is not None and s.accuracy >= READY_ACCURACY and low_risk and fuel_ok):
        return D("hold", "hold", f"{name.capitalize()}: keep going with the plan.")
    lead = f"You reached all {plan.sets} sets of {name} on {s.full_days} days at {_pct(s.accuracy)} % form"
    # increase gates
    if n.clearance_advised:
        return D("hold", "clearance", f"{lead}. Please get clearance from a doctor before adding volume.")
    if n.targets_off:
        return D("hold", "pregnancy", f"{lead}. No increases while pregnant or breastfeeding: keep the current plan.")
    older = n.age is not None and n.age >= OLDER_AGE
    if older and n.weeks_since_increase is not None and n.weeks_since_increase < OLDER_MIN_WEEKS_BETWEEN_INCREASES:
        return D("hold", "older_pace", f"{lead}. Last increase was this week or last: hold for now (at most one "
                                       f"increase every {OLDER_MIN_WEEKS_BETWEEN_INCREASES} weeks from age {OLDER_AGE}).")
    if wo and (n.weight_rate_pct is None or n.weight_rate_pct < -DEFICIT_LOSS_RATE_PCT):
        why = "log your weight to unlock increases" if n.weight_rate_pct is None else \
            f"weight is falling {abs(n.weight_rate_pct):.1f} % a week"
        return D("hold", "workout_only_hold", f"{lead}, but {why}: hold.")
    to = bounded("reps", 2, plan.reps, plan)
    if to is not None:
        return D("propose", "ready", f"{lead}; +2 reps ({plan.reps} → {to})?",
                 field="reps", delta=2, from_value=plan.reps, to_value=to)
    if older or wo:
        return D("hold", "ready", f"{lead}. Reps are at the top of your range: hold.")
    to = bounded("sets", 1, plan.sets, plan)
    if to is not None:
        return D("propose", "ready", f"{lead}; reps are at the top of your range, +1 set ({plan.sets} → {to})?",
                 field="sets", delta=1, from_value=plan.sets, to_value=to)
    return D("hold", "ready", f"{lead}. Your plan for {name} is already at its maximum.")
