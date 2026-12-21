"""Weekly review (Checkpoint 6b) — pure. Diagnose, then propose AT MOST ONE plan change (the user approves).
First "yes" decides, in the agreed order:

  1 pain / injury       injury risk High, ≥ 3 reps rejected for one safety fault, or "pain" given as last week's why
                        → REDUCE: one level down (at Start: hold, rest advice)
  2 < 60 % of planned sessions done (the existing 60 % threshold)
                        → SIMPLIFY: one level down (at Start: hold) + ask why (time / tired / pain / motivation / other)
  3 weight flat 2–3 weeks (7-day average, goal "lose")
                        → CALORIES: −100 kcal, only if the new target stays ≥ BMR and within 500 kcal of daily needs;
                          at the limit: KEEP the plan, no calorie change, and offer two checks (is the activity level
                          still right? log every meal and snack for a week)
  4 progressing 2 weeks in a row (every planned session done, form ≥ 85 %, no pain)
                        → LEVEL UP (start → build → strong), or +2 reps on the best exercise at Strong
  5 otherwise           → KEEP

Safety on top (5b rules): health check advising clearance → no increase; pregnancy → no level up, no calorie
change; 65+ → no level up, +2 reps at most every 2 weeks; under 18 → no calorie change. A struggling or skipping
user is never offered a level up: rows 1–2 come first, and row 4 needs both weeks clean.

DESIGN CHOICES: −100 kcal step; "flat" = |weekly change| < 0.25 % of body weight (half the lower end of S5's
0.5–1 %/wk) over ≥ 14 days with ≥ 2 weigh-ins a week; "progressing" as defined in row 4.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from dataclasses import field as dc_field

from app.coach import levels as L

COMPLETION_MIN = 0.60
PROGRESS_ACCURACY = 85
FLAT_RATE_PCT = 0.25
KCAL_STEP = 100
MAX_DEFICIT = 500
OLDER_AGE = 65
OLDER_MIN_WEEKS = 2


@dataclass
class WeeklyInputs:
    level: str                                   # start | build | strong
    planned: int                                 # sessions planned last week (= the level's sessions)
    done: int                                    # workouts done (distinct days with a completed plan set)
    pain: bool = False
    pain_why: str = ""
    weight_flat: bool | None = None              # None = not enough weigh-ins
    goal: str = "maintain"
    target_kcal: int | None = None
    tdee: int | None = None
    bmr: int | None = None
    progressing_weeks: int = 0                   # consecutive clean weeks (this one included), 0–2
    best_exercise: str | None = None             # for +2 reps at Strong
    best_reps: int | None = None
    reps_band: tuple = (8, 12)
    age: int | None = None
    clearance_advised: bool = False
    pregnant: bool = False
    weeks_since_increase: int | None = None
    answer_last_week: str | None = None
    # injury module (I4; only when the app's `injury` flag is on and there is injury data — else the old proxy above)
    injury_used: bool = False
    inj_pause: dict | None = None                # {region, rule, score, exercises} — a joint at High (score)
    inj_high_region: str | None = None           # a region at High now
    inj_high_exercise: str | None = None         # the plan exercise loading it that was trained most (−1 set)
    inj_high_sets: int | None = None             # its current sets
    inj_recovering: list = dc_field(default_factory=list)   # regions with no increases yet (blocks every increase:
                                                             # a level up raises all exercises)
    inj_changes: list = dc_field(default_factory=list)      # "Knee form risk went from High to Medium."
    nutrition_guard: str = ""                    # precedence 3 (flag on): big deficit / weight falling fast → hold
    inj_holds: list = dc_field(default_factory=list)   # R1: [{exercise, region, sets, reps}] — no increase while Medium
    inj_paused_days: int = 0                     # R2: days of the last 7 with a pause (not counted as skipped)
    best_exercise_hold: str = ""                 # the shared gate's hold message for the +2 reps exercise (C1)


@dataclass
class WeeklyDecision:
    outcome: str                                 # reduce | simplify | calories | progress | keep
    message: str
    ask_why: bool = False
    tips: list = dc_field(default_factory=list)  # plateau at the limit: 'activity_level' | 'log_everything'
    field: str | None = None                     # level | kcal | reps
    exercise: str | None = None                  # '_level' | '_kcal' | an exercise key
    delta: int | None = None
    from_value: int | None = None
    to_value: int | None = None
    inputs: dict = dc_field(default_factory=dict)

    def to_dict(self):
        return asdict(self)


def decide(i: WeeklyInputs) -> WeeklyDecision:
    d = _decide(i)
    if i.injury_used and i.inj_changes:                  # weekly check-in line: "Knee form risk went from High to Medium."
        d.message = f"{d.message} {' '.join(i.inj_changes)}"
    return d


def _injury_step(i: WeeklyInputs, D):
    """Injury module step 1 (replaces the old proxy when there is injury data). None = no injury reason."""
    from app.injury.coaching import LABEL
    if i.inj_pause:
        p = i.inj_pause
        score = f" (score {round(p['score'])})" if p.get("score") is not None else ""
        msg = (f"Your {LABEL[p['region']]} form risk is High{score}. Pause "
               f"{', '.join(e.replace('_', ' ') for e in p.get('exercises') or []) or 'those exercises'} and train what "
               f"doesn't load it until the score drops below High. The pause costs no XP and no plan progress.")
        return D("reduce", msg)
    if i.inj_high_region:
        why = f"Your {LABEL[i.inj_high_region]} form risk is High"
        if i.inj_high_exercise and i.inj_high_sets is not None and i.inj_high_sets - 1 >= 2:
            name = i.inj_high_exercise.replace("_", " ")
            return D("reduce", f"{why}. Ease off: −1 set on {name} ({i.inj_high_sets} → {i.inj_high_sets - 1}) for now? "
                               f"No increases there until it has been Low for 2 weeks.",
                     field="sets", exercise=i.inj_high_exercise, delta=-1, from_value=i.inj_high_sets,
                     to_value=i.inj_high_sets - 1)
        return D("reduce", f"{why}. Keep those exercises light (already at the fewest sets): no increases there until it "
                           f"has been Low for 2 weeks.")
    if i.answer_last_week == "pain":
        return D("reduce", "You told us something hurt last week. Keep sessions light, tell the app how it feels at Start, and see a "
                           "doctor if the pain stays.")
    return None


def _decide(i: WeeklyInputs) -> WeeklyDecision:
    inputs = asdict(i)
    D = lambda outcome, msg, **kw: WeeklyDecision(outcome, msg, inputs=inputs, **kw)  # noqa: E731
    lvl = L.LEVELS[i.level]["label"]
    down = L.step(i.level, -1)

    # 1 · pain / injury → reduce (injury module data first; the old proxy is the fallback)
    if i.injury_used:
        step = _injury_step(i, D)
        if step is not None:
            return step
    elif i.pain or i.answer_last_week == "pain":
        why = i.pain_why or "you told us something hurt"
        if down:
            return D("reduce", f"{why.capitalize()}. Ease off: {lvl} → {L.LEVELS[down]['label']} "
                               f"({L.sets_text(down)}) for now?",
                     field="level", exercise="_level", delta=-1, from_value=L.number(i.level), to_value=L.number(down))
        return D("reduce", f"{why.capitalize()}. You're on Start already: keep sessions light, rest when it hurts, "
                           f"and see a doctor if the pain stays.")
    # 2 · < 60 % of planned sessions → simplify + ask why
    planned = i.planned
    if i.injury_used and i.inj_paused_days:      # R2: paused days are not skipped days (DESIGN CHOICE: pro rata)
        planned = max(0, i.planned - round(i.planned * min(7, i.inj_paused_days) / 7))
    if planned and i.done / planned < COMPLETION_MIN:
        msg = f"You did {i.done} of {planned} planned sessions last week" +             (f" (days paused for a High joint left out)." if planned != i.planned else ".")
        if down:
            return D("simplify", f"{msg} Make it easier to fit in: {lvl} → {L.LEVELS[down]['label']} "
                                 f"({L.sets_text(down)})?", ask_why=True,
                     field="level", exercise="_level", delta=-1, from_value=L.number(i.level), to_value=L.number(down))
        return D("simplify", f"{msg} You're on Start, the lightest level. What got in the way?", ask_why=True)
    # 3 · weight flat 2–3 weeks, goal lose → −100 kcal within the limits
    if i.weight_flat and i.goal == "lose":
        if i.injury_used and (i.inj_high_region or i.inj_pause):     # at High the deficit never deepens; protein unchanged
            return D("keep", "Your weight has been steady, but the calorie target doesn't go lower while a body region "
                             "is at High form risk. Protein stays the same.")
        if i.pregnant or (i.age is not None and i.age < 18):
            return D("keep", "Your weight has been steady, but calorie targets don't change for you (safety rule). Keep going.")
        if None in (i.target_kcal, i.tdee, i.bmr):
            return D("keep", "Your weight has been steady; add your targets to get calorie suggestions.")
        new = i.target_kcal - KCAL_STEP
        floor = max(i.bmr, i.tdee - MAX_DEFICIT)
        if new < floor:
            # Checkpoint 6b fix: at the limit there is no calorie change; offer two checks instead, keep the plan
            return D("keep", "Your weight has held steady for 2–3 weeks. Your calorie target is already as low as it "
                             "safely goes, so it stays as it is. Two things worth checking:",
                     tips=["activity_level", "log_everything"])
        return D("calories", f"Your weight has been steady for 2–3 weeks on {i.target_kcal} kcal. Try {new} kcal "
                             f"({KCAL_STEP} less, still within your limits)?",
                 field="kcal", exercise="_kcal", delta=-KCAL_STEP, from_value=i.target_kcal, to_value=new)
    # 4 · progressing 2 weeks → level up (or +2 reps at Strong / for 65+)
    if i.progressing_weeks >= 2:
        if i.clearance_advised:
            return D("keep", "Two strong weeks. Please get clearance from a doctor before adding more.")
        if i.nutrition_guard:
            return D("keep", f"Two strong weeks, but hold for now: {i.nutrition_guard}. Eat closer to your target first.")
        if i.injury_used and i.inj_recovering:
            from app.injury.coaching import LABEL
            names = " and ".join(LABEL[r] for r in i.inj_recovering)
            return D("keep", f"Two strong weeks. No increases yet: your {names} form risk was High recently. Increases "
                             f"come back after 2 weeks at Low.")
        older = i.age is not None and i.age >= OLDER_AGE
        up = L.step(i.level, +1)
        if up and not older and not i.pregnant:
            stay = ""
            if i.injury_used and i.inj_holds:    # R1: the level up is allowed; Medium-region exercises keep their volume
                from app.injury.coaching import LABEL
                stay = " " + " ".join(f"{h['exercise_name'][0].upper() + h['exercise_name'][1:]} stay at {h['sets']} × {h['reps']} "
                                      f"while {LABEL[h['region']]} form risk is Medium." for h in i.inj_holds)
            return D("progress", f"Two weeks in a row with every session done at good form. Level up: {lvl} → "
                                 f"{L.LEVELS[up]['label']} ({L.sets_text(up)})?{stay}",
                     field="level", exercise="_level", delta=+1, from_value=L.number(i.level), to_value=L.number(up))
        if i.pregnant:
            return D("keep", "Two strong weeks. No increases while pregnant or breastfeeding: keep the current plan.")
        if older and i.weeks_since_increase is not None and i.weeks_since_increase < OLDER_MIN_WEEKS:
            return D("keep", "Two strong weeks. Your last increase was recent: hold for now (at most one every 2 weeks from 65).")
        if i.injury_used and i.best_exercise_hold:
            return D("keep", f"Two strong weeks. {i.best_exercise_hold}")
        if i.best_exercise and i.best_reps is not None and i.best_reps + 2 <= i.reps_band[1]:
            return D("progress", f"Two strong weeks at {lvl}. +2 reps on {i.best_exercise.replace('_', ' ')} "
                                 f"({i.best_reps} → {i.best_reps + 2})?",
                     field="reps", exercise=i.best_exercise, delta=2, from_value=i.best_reps, to_value=i.best_reps + 2)
        return D("keep", "Two strong weeks, and your plan is at its top for now. Keep it up.")
    # 5 · keep
    return D("keep", "Steady week. Keep the plan as it is.")
