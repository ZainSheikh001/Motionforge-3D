# Injury module: summary for the project report

**For:** the project report (examiners and readers new to MotionForge). Feature flag: `injury` (off in production
until the team turns it on).

## What it does

The injury module gives each user a **body check**: a "form risk" level (Low / Medium / High) for three body regions
(knee, back, shoulder / elbow). It is built from:

- **saved workouts:** the form faults the exercise engine already records per rep;
- **pain check-ins:** a quick, skippable question after (and for some users before) a session.

It then makes training more cautious when needed:

- **Pause:** an exercise is paused after pain of 5 or more, or a warning sign (sharp pain, swelling, numbness or tingling,
  pain at rest). It stays paused until the user checks in pain-free.
- **Reduce:** −1 set for exercises that load a High region.
- **Hold:** no increases for exercises that load a Medium region, or a region that was recently High.

The module only **reads** what the engine saves. It never changes how reps are counted or scored, and no video or
landmarks leave the browser.

## Data used

| Data | Source | Used for |
|---|---|---|
| Per-rep form errors | the engine's saved session record (`reps[].errors[{key, duration_ms}]`, in rep order) | time past a limit per region; "same fault on 3 reps in a row" flags |
| Active time | `active_seconds` | the score's denominator; sessions under 20 s are skipped |
| Camera view | `camera_view` | a region is not counted from a view that can't see its safety checks (knee valgus: front only) |
| Pain check-ins | new table `pain_checkins` (migration 023, with `exercise` from 024) | the pain override, pauses, "pain-free" |
| Injury history | the profile's free text (English + Roman Urdu words) | a stricter flag (2 reps in a row) for that region |

## Rules (with sources)

**Region score per session** (DESIGN CHOICE, heuristic weights):

> score = min(100, 100 × t_error / t_active + 50 × t_high / t_active + 20 × flags)

- **t_error:** time past a limit on that region's checks.
- **t_high:** the same, for the engine's safety checks only.
- **Flags:** the same fault on 3 reps in a row (2 for a region in the injury history), once per streak.

**Over 14 days** (DESIGN CHOICES):

| | |
|---|---|
| Recency weight | 0.5^(age in days / 7) |
| Levels | ≤ 30 Low, ≤ 60 Medium, > 60 High (the app's existing thresholds) |
| Trend | newer half vs older half; < 5 points = steady |
| Minimum data | fewer than 2 sessions = "not enough data"; one session shows its own summary |

**Pain override:** Silbernagel et al. 2007, *Am J Sports Med* 35(6):897-906, doi:10.1177/0363546506298279. Model as
printed in Silbernagel's handout:

> "1. The pain is allowed to reach 5 on the NPRS during the activity. … 4. Pain and stiffness is not allowed to increase
> from week to week."

Zones: Safe 0–2, Acceptable 2–5, High risk 5–10.

| Check-in | Result |
|---|---|
| 0–2 | No change, and counts as pain-free |
| 3–4 | At least Medium |
| 5 or more | High for 7 days, and the exercise is paused |
| Pain on 2 check-ins in a row | High + "consider seeing a professional" |
| Any warning sign | High + pause + "please see a medical professional" |

Treating 5 as High is stricter than the model, which allows pain to reach 5 (a design choice).

**Coach precedence** (most cautious wins; one shared gate for both Coach paths):
1. Pause.
2. Region High → −1 set.
3. Nutrition guards → hold.
4. Not enough data → no suggestion.
5. Progress, which the user approves.

Other Coach rules:
- Medium regions get no increases, including inside a level up.
- After High: no increases until 2 weeks at Low and a pain-free check-in.
- Safety reductions are never blocked by "one change a week".
- Paused days are not counted as skipped.

## Design choices (labelled in the code)

- The score weights (100 / 50 / 20).
- The 14-day window and 7-day half-life.
- The 5-point steady band.
- The exercise → region table.
- The camera-view rule.
- The 7-day "consider seeing a professional" prompt.
- 12-month retention of check-ins.
- The history word list.
- "Pain-free" = 0–2.

## Behaviour test (simulated sessions, the real tracker)

`motionforge-backend/scripts/injury_behaviour_sim.py`, asserted in `tests/test_injury_partc.py`.

**Scenario:**
- one squat session a day, front view, 16 reps, 150 s active;
- days 1–12: the number of knee-caving reps rises by one a day, in runs of 3;
- days 13–20: the worst level is held;
- day 21 on: clean sessions.

**Result:**
- Low → Medium on day 7, → High on day 13.
- The score rises every day while errors grow and falls every day once sessions are clean.
- Back to Medium on day 24 and Low on day 28.
- 0 from about day 35.

| Day | Knee-caving reps (of 16) | That session's knee score | 14-day knee score | Level |
|---|---|---|---|---|
| 1 | 1 | 2.0 | – | not enough data |
| 2 | 2 | 4.0 | 3.0 | Low |
| 3 | 3 | 26.0 | 11.5 | Low |
| 4 | 4 | 28.0 | 16.2 | Low |
| 5 | 5 | 30.0 | 19.6 | Low |
| 6 | 6 | 52.0 | 26.4 | Low |
| 7 | 7 | 54.0 | 31.6 | Medium |
| 8 | 8 | 56.0 | 35.8 | Medium |
| 9 | 9 | 78.0 | 42.5 | Medium |
| 10 | 10 | 80.0 | 48.2 | Medium |
| 11 | 11 | 82.0 | 53.0 | Medium |
| 12 | 12 | 100.0 | 59.3 | Medium |
| 13 | 12 | 100.0 | 64.6 | High |
| 14 | 12 | 100.0 | 69.1 | High |
| 15 | 12 | 100.0 | 75.1 | High |
| 16 | 12 | 100.0 | 80.4 | High |
| 17 | 12 | 100.0 | 84.6 | High |
| 18 | 12 | 100.0 | 88.3 | High |
| 19 | 12 | 100.0 | 91.6 | High |
| 20 | 12 | 100.0 | 93.9 | High |
| 21 | 0 | 0.0 | 83.4 | High |
| 22 | 0 | 0.0 | 73.8 | High |
| 23 | 0 | 0.0 | 64.3 | High |
| 24 | 0 | 0.0 | 55.8 | Medium |
| 25 | 0 | 0.0 | 47.9 | Medium |
| 26 | 0 | 0.0 | 40.3 | Medium |
| 27 | 0 | 0.0 | 33.3 | Medium |
| 28 | 0 | 0.0 | 27.0 | Low |
| 29 | 0 | 0.0 | 21.4 | Low |
| 30 | 0 | 0.0 | 16.2 | Low |
| 31 | 0 | 0.0 | 11.5 | Low |
| 32 | 0 | 0.0 | 7.3 | Low |
| 33 | 0 | 0.0 | 3.5 | Low |
| 34 | 0 | 0.0 | 0.0 | Low |
| 35 | 0 | 0.0 | 0.0 | Low |
| 36 | 0 | 0.0 | 0.0 | Low |
| 37 | 0 | 0.0 | 0.0 | Low |
| 38 | 0 | 0.0 | 0.0 | Low |
| 39 | 0 | 0.0 | 0.0 | Low |
| 40 | 0 | 0.0 | 0.0 | Low |
| 41 | 0 | 0.0 | 0.0 | Low |
| 42 | 0 | 0.0 | 0.0 | Low |
| 43 | 0 | 0.0 | 0.0 | Low |
| 44 | 0 | 0.0 | 0.0 | Low |
| 45 | 0 | 0.0 | 0.0 | Low |

## Limitations

- **Heuristic weights.** The score's weights and thresholds are design choices, not fitted to injury outcomes.
- **No clinical validation.** The body check is a form-risk indicator and general training guidance, not a diagnosis.
  No injury data was used to validate it.
- **2D pose accuracy.** MediaPipe estimates depth (z) from one camera. Errors near a limit depend on landmark noise;
  the engine's own filters reduce, but don't remove, this.
- **Camera view.** Some faults can only be seen from some views (knee valgus front-on). Those regions are shown as "not
  checked" instead of Low.
- **Between-rep time.** Error time is measured during reps only; cues between reps (in the start pose) are counted
  but not timed.
- **Self-reported pain.** Check-ins are voluntary. A skipped check-in is unknown, never pain-free.
- **Exercises paused for "other"** only when the user names the exercise.
