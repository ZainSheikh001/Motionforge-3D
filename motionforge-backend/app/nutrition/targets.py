"""Daily targets — pure maths, no database. Every constant has a published source, listed in
ml-pipeline/food/nutrition/targets_sources.md (S1 … S11). Estimates, not medical advice.

    t = daily_targets(weight_kg=70, height_cm=175, age=25, sex="male", activity="light", goal="lose")
"""
from __future__ import annotations

# S1  Mifflin-St Jeor 1990: 10 × kg + 6.25 × cm − 5 × age + s
SEX_S = {"male": 5, "female": -161}
SEX_UNKNOWN_S = (SEX_S["male"] + SEX_S["female"]) / 2          # S1a: −78, the average of the two equations
# S2  FAO/WHO/UNU 2004, Table 5.1 worked examples (PAL = TDEE / BMR); S2b "sedentary" = 1.40, the lower limit
#     of FAO's "Sedentary or light activity lifestyle" range (1.40-1.69) and of sustainable PALs ("about 1.40 to 2.40")
ACTIVITY_PAL = {"sedentary": 1.40, "light": 1.53, "active": 1.76, "vigorous": 2.25}
DEFAULT_ACTIVITY = "light"          # everyone, until the user picks (Checkpoint 5 review)
# S3  NHLBI 1998: "Reduce caloric intake by 500 to 1,000 kcal per day" — the low end, also the user's cap
LOSE_DEFICIT_KCAL = 500
# S5  Helms 2014: "bodyweight losses of approximately 0.5 to 1%/wk"
LOSS_RATE_PCT = (0.5, 1.0)
# S6  Iraki 2019: "A hyper-energetic diet (~10-20%)" — the low end; "~0.25-0.5% of bodyweight/week"
GAIN_SURPLUS_PCT = 10
GAIN_RATE_PCT = (0.25, 0.5)
# S7  ISSN 2017: "1.4-2.0 g protein/kg body weight/day"
PROTEIN_G_PER_KG = {"maintain": 1.4, "lose": 2.0, "gain": 2.0}
# S8  IOM AMDR total fat 20–35 % of kcal; carbohydrate 45–65 %
FAT_PCT = 25
# S9  IOM: 14 g fibre per 1000 kcal
FIBRE_G_PER_1000_KCAL = 14
# S12 PROT-AGE (Bauer 2013): "≥ 1.2 g/kg body weight/d … for those who are exercising" — ages 65+
OLDER_AGE = 65
OLDER_PROTEIN_MIN_G_PER_KG = 1.2
# S13 WHO BMI bands: "Below 18.5 | Underweight", "30.0–34.9 | Obesity class I"
BMI_UNDERWEIGHT = 18.5
BMI_OBESITY = 30.0
# DESIGN CHOICE (no published source for a reference weight outside critical care): from BMI 30, protein is
# calculated on the weight at BMI 30 for the user's height, so g/kg of total weight isn't applied to fat mass
PROTEIN_CAP_BMI = 30.0
# DESIGN CHOICE: under 18 → maintain only (no deficit or surplus)
ADULT_AGE = 18

GOALS = ("lose", "maintain", "gain")
ACTIVITIES = tuple(ACTIVITY_PAL)
SEXES = ("male", "female", "unspecified")
FIELDS = ("kcal", "protein", "carbs", "fat", "fiber")

# workout_goal (profile) → nutrition goal, only as the suggestion; the user can change it
_GOAL_FROM_WORKOUT = {"weight": "lose", "calories": "lose", "muscle": "gain"}


def bmi(weight_kg: float, height_cm: float) -> float:
    return weight_kg / (height_cm / 100) ** 2


def allowed_goals(age: int | None, bmi_value: float | None) -> list[str]:
    """Under 18: maintain only. BMI < 18.5 (underweight): 'lose' is not offered."""
    if age is not None and age < ADULT_AGE:
        return ["maintain"]
    if bmi_value is not None and bmi_value < BMI_UNDERWEIGHT:
        return ["maintain", "gain"]
    return list(GOALS)


def suggest_goal(workout_goal: str | None, age: int | None = None, bmi_value: float | None = None) -> str:
    """65+ (and under 18): 'maintain' by default — 'lose' only if the user picks it."""
    if age is not None and (age >= OLDER_AGE or age < ADULT_AGE):
        return "maintain"
    g = _GOAL_FROM_WORKOUT.get(workout_goal or "", "maintain")
    return g if g in allowed_goals(age, bmi_value) else "maintain"


def suggest_activity(days_per_week: int | None = None) -> str:
    """Always 'light' (FAO 1.53). 'Active' / 'vigorous' only when the user picks them: planned workout days
    say nothing about the rest of the day."""
    return DEFAULT_ACTIVITY


def bmr(weight_kg: float, height_cm: float, age: int, sex: str = "unspecified") -> float:
    s = SEX_S.get(sex, SEX_UNKNOWN_S)
    return 10 * weight_kg + 6.25 * height_cm - 5 * age + s


def daily_targets(*, weight_kg: float, height_cm: float, age: int, sex: str = "unspecified",
                  activity: str = "light", goal: str = "maintain", overrides: dict | None = None) -> dict:
    """Calculated targets + what was used. Overrides replace a calculated value (kept, marked
    'set by you'); a kcal override below BMR is kept but flagged — the app never goes lower on its own."""
    if goal not in GOALS:
        raise ValueError(f"goal {goal!r}")
    if activity not in ACTIVITY_PAL:
        raise ValueError(f"activity {activity!r}")
    b = bmr(weight_kg, height_cm, age, sex)
    pal = ACTIVITY_PAL[activity]
    tdee = b * pal
    notes = []
    body_bmi = bmi(weight_kg, height_cm)
    allowed = allowed_goals(age, body_bmi)
    if age < ADULT_AGE:                          # the safety notes are always shown, not only when a goal is overridden
        notes.append("under_18_maintain")
    elif body_bmi < BMI_UNDERWEIGHT:
        notes.append("underweight_no_lose")
    if age >= OLDER_AGE:
        notes.append("age_65_plus")
    if goal not in allowed:                      # safety rules win over a saved goal
        goal = "maintain"
    if goal == "lose":
        kcal = max(b, tdee - LOSE_DEFICIT_KCAL)
        deficit = tdee - kcal
        if deficit < LOSE_DEFICIT_KCAL - 0.5:
            notes.append("floor_bmr")             # the BMR floor made the deficit smaller than 500
    elif goal == "gain":
        kcal = tdee * (1 + GAIN_SURPLUS_PCT / 100)
        deficit = 0.0
    else:
        kcal = tdee
        deficit = 0.0
    kcal = round(kcal)
    protein_kg = weight_kg
    if body_bmi >= PROTEIN_CAP_BMI:
        protein_kg = PROTEIN_CAP_BMI * (height_cm / 100) ** 2
        notes.append("protein_capped_bmi30")
    protein = PROTEIN_G_PER_KG[goal] * protein_kg
    protein_floor = None
    if age >= OLDER_AGE:
        protein_floor = round(OLDER_PROTEIN_MIN_G_PER_KG * weight_kg)
        if protein < protein_floor:
            notes.append("protein_floor_65")
        protein = max(protein, protein_floor)
    protein = round(protein)
    fat = round(kcal * FAT_PCT / 100 / 9)
    carbs = max(0, round((kcal - protein * 4 - fat * 9) / 4))
    fiber = round(kcal / 1000 * FIBRE_G_PER_1000_KCAL)
    calculated = dict(kcal=kcal, protein=protein, carbs=carbs, fat=fat, fiber=fiber)

    overrides = {k: v for k, v in (overrides or {}).items() if v is not None and k in FIELDS}
    targets = {**calculated, **{k: int(v) for k, v in overrides.items()}}
    warnings = []
    if protein_floor is not None and targets["protein"] < protein_floor:      # 65+: never below 1.2 g/kg
        targets["protein"] = protein_floor
        warnings.append("protein_raised_65")
    if "kcal" in overrides and overrides["kcal"] < b:
        warnings.append("below_bmr")
    rate = None
    if goal == "lose":
        rate = dict(min_kg=round(weight_kg * LOSS_RATE_PCT[0] / 100, 2), max_kg=round(weight_kg * LOSS_RATE_PCT[1] / 100, 2))
    elif goal == "gain":
        rate = dict(min_kg=round(weight_kg * GAIN_RATE_PCT[0] / 100, 2), max_kg=round(weight_kg * GAIN_RATE_PCT[1] / 100, 2))
    return dict(
        targets=targets, calculated=calculated, set_by_you=sorted(overrides),
        bmr=round(b), tdee=round(tdee), pal=pal, deficit=round(deficit),
        sex_used=sex if sex in SEX_S else "unspecified", activity=activity, goal=goal,
        weight_kg=weight_kg, height_cm=height_cm, age=age,
        safe_rate_per_week=rate, notes=notes, warnings=warnings,
        bmi=round(body_bmi, 1), allowed_goals=allowed, protein_floor=protein_floor,
        protein_weight_kg=round(protein_kg, 1),
    )
