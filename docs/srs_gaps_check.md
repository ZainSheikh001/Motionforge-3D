# SRS gaps check: calories (FE-1, FE-2) and injury alternatives (FE-3)

Branch `feature/srs-gaps`, from `feature/nutrition-simple-2` at `7d0dac3`, which is equal to `main`.
Step 1 is read-only: what exists today. Step 2 lists what was built (see "Built" at the end).

Who can see what:
- **Nutrition** and **Journey** are menu items for "Workout + Nutrition" users only (`navConfig.js:11-12`, `nutritionOnly`).
- **Analytics**, **Session Summary**, **Workout Setup** and the **Injury Prevention** pages are for everyone.

## Calories burned today (before this branch)

**Formula.** `kcal = MET × body weight (kg) × active hours`:
- `motionforge-backend/app/nutrition/journey.py:21-26` (`workout_kcal`);
- sources S10 and S11 in `ml-pipeline/food/nutrition/targets_sources.md:20-21`.

**MET values.** One fixed value per exercise, with no adjustment for effort (`journey.py:11-17`):
- squat, push-up: **3.0** (2024 Compendium 02056, "Body weight resistance exercises … general");
- curl, row, side bend (and the hidden deadlift and hip thrust): **3.5** (02054, "Resistance (weight) training, multiple
  exercises, 8-15 reps at varied resistance").

**Inputs.**
- The exercise and the session's `active_seconds`.
- Body weight from `latest_weight()` (`journey_service.py:131-138`): the latest Journey weight log, otherwise the
  profile weight. With no weight the result is **0**: there is no default.
- **Reps are not used.**

**Where it's used.** Only by `journey_service.workouts()` (`journey_service.py:207-226`) for the Journey page's
"Workout calories (≈ estimate)" chart (`JourneyPage.jsx:139-142`).

## FE-1: estimate calories burned per session (exercise, repetitions, duration, body data)

| | |
|---|---|
| Met today | **Partly.** A per-day total on Journey (`journey_service.py:207-226`). Uses exercise, duration and body weight, **not repetitions**. |
| What the user sees | Journey → "Workout calories (≈ estimate)", per day. **Nothing per session**: the Session Summary shows no calories. |
| Workout-only users | **No.** Journey is hidden for them. |
| Gap | A per-session estimate on the Session Summary for every user; repetitions (pace) must count; a default weight when none is saved. |

## FE-2: show calorie trends alongside the performance analytics

| | |
|---|---|
| Met today | **Partly.** A trend exists only on Journey (`JourneyPage.jsx:139-160`), in weekly bars. |
| What the user sees | Analytics (`PerformanceDashboardPage.jsx`) has no calorie chart. |
| Workout-only users | **No.** |
| Gap | A "Calories burned" trend on Analytics with the same Day / Week / Month periods, a total, and the change against the previous period. |

## FE-3: suggest safer alternatives and load reduction when risk is high

| | |
|---|---|
| Met today | **Partly, for everyone.** |
| What the user sees | **Recommendations** (`RecommendationsPage.jsx:50-51`): for every region, "Safer alternative" lists *other tracked exercises* that don't load the region (from `injuryLibrary.js` `RECOMMENDATIONS`), plus general load advice. **Workout Setup**: a paused exercise shows "Paused for your knee…" with safer tracked exercises (`useInjuryGate.jsx:40, 61`). **Coach**: at High, it *proposes* "−1 set" for exercises loading the region (`app/injury/coaching.py:138-148`, `app/coach/rules.py:175-182`). The cut applies only after the user approves it. |
| Workout-only users | Yes: Injury Prevention and the Coach are not nutrition-only. |
| Gap | No easier versions of the same movement (regressions such as squat to a chair). Workout Setup says nothing when the chosen exercise loads a **High** region; a "−1 set" is visible only as a Coach proposal, with no reason shown on the setup screen. |

**Not changed (the brief):** the risk score, the gate (`coaching.gate`) and its precedence
(pain pause → High −1 set → …).

---

## Built (Step 2)

### A · FE-1: calories burned per session, all users

**Formula.** `kcal = MET × body weight (kg) × active hours`, with the MET **adjusted by pace within the exercise's
Compendium range**:

- **Pace** = valid reps per active minute.
- **At or below the "general" pace:** the general MET. **At or above the "high" pace:** the high MET. **Linear in between.**
- No valid reps → the general MET.

Code:
- one table in `motionforge-backend/app/analytics/calories.py`;
- a mirror in `motionforge-frontend/src/utils/calories.js`;
- a parity test compares the two.

**MET table** (Herrmann SD et al. *2024 Adult Compendium of Physical Activities*, J Sport Health Sci 2024;13(1):6–12,
[pacompendium.com → Conditioning exercise](https://pacompendium.com/conditioning-exercise/), read 2 December 2026):

| Exercise | General MET (code, description) | High MET (code, description) | Pace for general / high (reps per active min) |
|---|---|---|---|
| Squat, push-up | **3.0**: 02056 "Body weight resistance exercises (e.g., squat, lunge, push-up, crunch), general" | **6.5**: 02057 "Body weight resistance exercises (e.g., squat, lunge, push-up, crunch), high intensity" | ≤ 10 / ≥ 30 |
| Curl, row, side bend (and the hidden deadlift and hip thrust) | **3.5**: 02054 "Resistance (weight) training, multiple exercises, 8-15 reps at varied resistance" | **6.0**: 02050 "Resistance (weight lifting – free weight, nautilus or universal-type), power lifting or body building, vigorous effort" | ≤ 8 / ≥ 20 |
| Posture analysis | none (not a workout burn) | | |

- **DESIGN CHOICE:** the pace thresholds (10 / 30 and 8 / 20 reps per active minute). The Compendium gives effort
  levels, not paces.
- **Definition:** 1 MET = 1 kcal / kg / hour (Compendium definition of terms, S11).

**Body weight.** The profile weight. With none saved, **70 kg** (DESIGN CHOICE), and the summary says "based on 70 kg;
add your weight in Profile for accuracy".

**Shown on the Session Summary** of every **completed** session: "≈ N kcal burned (estimate)". Incomplete sessions show
nothing. It is computed from the saved record (exercise, valid reps, active seconds), with **no new column and no
migration**.

**One calculation everywhere (fix 1, 2 December 2026).** Journey now uses the same function as the Session Summary
and Analytics (`app/analytics/calories.session_kcal_whole`): the pace-adjusted MET, the **profile** weight, 70 kg with
the note when none is saved, and each session rounded once, half up. The same sessions give the same kcal on every
screen. `tests/test_calories.py` checks that Journey, Analytics and the Summary's numbers agree. Journey's old fixed-MET
helper (`journey.workout_kcal`) is kept only for its S10 / S11 unit tests.

### B · FE-2: "Calories burned" on Analytics, all users

- `GET /analytics/calories?period=day|week|month&tz=&mode=` uses the same periods, buckets, local-time rules and
  completed-session filter as `/analytics/progress`. It computes from saved sessions on the fly.
- **Shown:** the total for the period ("This week: N kcal"), and the change against the previous period. When there's no
  previous data it says "First week" / "First month" / "First day": never a made-up change.
- An empty state when there are no sessions.
- Workout-only users get it as well.

### C · FE-3: safer alternatives and visible load reduction

**One fixed list of easier versions per body region,** in `motionforge-frontend/src/utils/injuryAlternatives.js`. Each
item has its source. They are text suggestions, not new tracked exercises. A link to a tracked exercise is added only
where it really is the same movement (the incline / wall push-up → Push-up).

| Region | Easier versions (text) | Source |
|---|---|---|
| Knee | Partial squat (shallower depth), squat to a chair (box squat), wall slide, glute bridge | Mass General Brigham, *Rehabilitation protocol for patellofemoral pain syndrome* ("partial squat, squat to chair, wall slide…"; bridge in the paediatric version) |
| Back (spine) | Bird-dog, curl-up, side plank, glute bridge, dead bug | Harvard Health, *Three moves for better spine health* (McGill's curl-up, side plank, bird-dog); ACE Exercise Library *Bird Dog* and *Glute Bridge*; ACE *Spinal Stability: To Brace or Not to Brace?* (dead bug as the bird-dog's supine counterpart) |
| Shoulder / elbow | Incline or wall push-up (elbows close), lighter dumbbell curls, simple elbow bending and straightening, no heavy equipment until it settles | ACE *Be a Chest Day Champion* (incline push-up, wall or counter for less resistance); ACE *Push-Ups* (elbows close may reduce shoulder stress); NHS *Shoulder pain* ("do not … use heavy gym equipment"); NHS *Tennis elbow* ("avoid or reduce activities that make your symptoms worse", "bending and straightening your arm") |

**Recommendations page.** Each region at **Medium or High** gets a "Safer alternatives" block from that list. The
existing "Safer alternative" (other tracked exercises) stays.

**Workout Setup.** When the chosen exercise loads a **High** region, one non-blocking line appears:
- If a −1 set change has been **approved**: "<Part> risk is high: your plan has 1 set less (3 → 2). Safer options: …"
- Otherwise: "<Part> risk is high: do 1 set less today (your Coach suggests it on the AI Coach page). Safer options: …"

The line never claims a cut that isn't in the plan. Start never waits for it.

**Load reduction with its reason.** Today's plan card shows "−1 set: <part> risk High" when an approved set cut and a
High region meet. The pause line ("Paused for your knee… until you check in pain-free", pain 5+) already existed and is
unchanged.

**Unchanged:** the risk score, `coaching.gate` and the precedence.

### D · Calories per exercise on Analytics (all users)

- The Exercise Breakdown shows each exercise's calories for the selected period: "Squat · ≈ 120 kcal".
- The figures come from the **same** `GET /analytics/calories` response as the chart (`by_exercise`), with the same
  sessions, period and Mode filter.
- **Rounding:** each session's kcal is rounded once (half up, like the frontend's `Math.round`). The buckets, the
  exercises and the period total are then sums of the same whole numbers and always add up. The Session Summary shows
  the same rounded value.

### E · Expected calories for the planned workout (a preview)

**How it's estimated (fix 2, 2 December 2026: active time only):**
- Active time = planned sets × reps × **3 s per rep**. The rest between sets is **not** counted, the same as the
  Summary's active time, so the preview is comparable with the sets' actual figures.
- Then the FE-1 formula (MET by pace × body weight × hours), with 70 kg when no weight is saved.
- Code: `utils/plannedCalories.js`.

**DESIGN CHOICE: 3 s per rep for every exercise.** I could not verify the tempo wording in the ACSM 2009 position stand,
*Progression Models in Resistance Training for Healthy Adults*: the PDF couldn't be read without installing a tool. So
this number is **not sourced**.

**Where it shows:**
- Workout Setup → Today's plan: "… · ≈ N kcal (estimate)".
- My Plan (day view) and the Dashboard's Today's Workout card: "Today's plan ≈ N kcal (estimate)".

**It's only a preview.** The Session Summary shows the actual estimate from real valid reps and active time (part A).
The two differ only by how close the real pace and active time are to 3 s per rep.

**Wording:** neutral only. There is never "burn off", "earn back" or a link to food eaten (a test checks the calorie
texts), and calories never change the workout.
