# Injury module, Checkpoint I-A (I0 + I1 + I2)

**For:** the team reviewing the injury module before screens are built.
**Branch:** `feature/injury-module` (from `main` `da7efd6`), not merged. Everything is behind the existing `injury` flag
(off). No screens yet.

## I0. What exists today (on `main`)

| Area | What is there |
|---|---|
| `/injury` (flag `injuryRisk`, **on**) | `InjuryRiskPage` + `utils/injuryRiskReport.js`: built from saved sessions (last 14 days, ≥ 20 s active). Per region (knee / spine / shoulder), the **share of rep attempts** with a fault there → Low / Medium / High (10 % / 25 %, ≥ 2 faulty reps); trend = last 7 days vs the 7 before. Recommendations: `utils/injuryRecommendations.js` (static cues per region, only visible exercises, disclaimer). |
| Old preview pages (flag `injury`, **off**) | `InjuryAnalysisPage`, `RecommendationsPage`: static mock-ups (hard-coded bars and cards, no data). |
| Live tracker | `utils/injuryRisk.js` `sessionInjury`, run by `movementSession` every time an error or rep is added; saved as `record.injury` (`overall_score`, `overall_level`, `regions`, `flags`). +5 per shown cue (rising edge), +10 for a safety check, +20 and a flag for the same error on 3 reps in a row; capped at 100. The live indicator on the workout page is hidden (flag `injury`), but the tracker always runs and saves. |
| `injury_flags` table (migration 003) | `id, session_id, user_id, set_id, risk_level, body_part, description, flagged_at`. Written by `POST /sessions/complete` from `record.injury.flags`; also `POST /sessions/{id}/injury-flags`, `GET /sessions/{id}/injury-flags`, `GET /users/me/injury-flags` (all user-filtered). RLS on (006, no policies). |
| `app/injury` backend module | Empty stub router (registered under `/api/v1`). |
| Profile | `profiles.injury_history`: free TEXT (onboarding / Edit profile). |
| "Injury risk" / "pain" in the Coach | **On `main`:** the local AI Coach preview (`/coach`) only shows the injury disclaimer. **On `feature/nutrition-module` (Phase 5 / 6b, not on main):** `app/coach/rules.py` reads each session's `injury_summary.overall_level` ("High" → struggling; "Low" in all sessions needed for "ready"). `weekly_service._week_facts` sets **pain** when a session's injury level was High, or ≥ 3 reps were rejected for one safety fault, or the user answered "pain" last week. There is no pain score anywhere yet. |

**Per-rep error data the saved record already contains** (`reps[].errors`, stored in `rep_data.errors_detected`, in
attempt order via `attempt_index`):

| Field | Meaning |
|---|---|
| `key` | The check id, without side (`knee_valgus`, `heel_lift_left`, `hip_sag`, a forbidden id, or `range`) |
| `first_ms` | When it first appeared, measured from the rep's start |
| `peak_severity` | Peak exceedance ratio (1.3 = 30 % past the limit) |
| `duration_ms` | Time past the limit **during that rep** (the engine's `onMs`, capped at the rep's length) |

Errors are recorded only if they were past the limit continuously for ≥ SHOW_MS and (non-safety) clearly past at some
point.

Also saved:
- per rep: `valid`, `rejected_reason`, `duration_ms`;
- per session: `error_counts` (rising-edge counts with a side suffix, between-rep cues included), `active_seconds`,
  `injury`.

Severity is **not** saved per error. It follows from the spec's `safety: true` flag for that exercise.

**Every engine error key** (from `movementSpecs` + `movementValidator` + `movementSession`):
- **Stabilizers:**
  - forward_lean*, knee_valgus*, knee_asymmetry, heel_lift_left, heel_lift_right
  - elbows_bent, bar_drift
  - upper_arm_swing, elbow_flare, elbow_drift, body_swing*, shrug, hips_moving, knees_moving
  - knees_extending, trunk_not_supported
  - hip_pike*, hip_sag*, knees_down, head_drop
  - facing, forward_lean_abs*, arm_drift, over_bend, twist
  - too_upright*, too_low*, torso_swing*, elbow_wide, forearm_path

  (* = safety check in at least one exercise)
- **Rejection reasons:** back_moved, asymmetry, heels_lifted, arms_bent, arm_swing, body_swing, legs_moved,
  different_movement, rotated, forward_lean, arm_path, partial_range, too_fast, too_slow.
- **Forbidden patterns:**
  - side_lean, lying_back, hinge_not_squat, horizontal_body, arms_working, squat_bottom, deep_knee_bend
  - arm_raise, trunk_hinge, knee_bend, face_down, standing, standing_legs, deep_pike
  - forward_hinge, elbow_curl, lateral_raise, arm_reach, reverse_fly, curl_in_hinge
  - standing_up, upright_standing, plank_position, prone_legs
- **Other:** range, travel_avgHipAngle, travel_trunkInclineDeg, travel_ElbowBehindTorso, exercise_mismatch.

## I1. Tracker from saved data

**Region map:** `INJURY_REGION_OF_KEY` (new export in `src/utils/constants.js`; the engine's constants are unchanged).
DESIGN CHOICE: the region of the joint the check measures. It agrees with the existing Injury Risk page map on every
key both list.

| Region | Keys |
|---|---|
| knee | knee_valgus, knee_asymmetry, asymmetry, heel_lift_left, heel_lift_right, heel_lift, heels_lifted |
| spine | forward_lean, forward_lean_abs, back_moved, too_upright, too_low, torso_swing, body_swing, hips_moving, hip_sag, hip_pike, head_drop, over_bend, twist, rotated |
| shoulder (shoulder / elbow) | upper_arm_swing, elbow_flare, elbow_drift, arm_swing, shrug, elbow_wide, forearm_path, arm_path, arm_drift |
| none: range / tempo / wrong movement | range, partial_range, travel_*, different_movement, exercise_mismatch, too_fast, too_slow |
| none: set-up / stance / support | knees_moving, legs_moved, knees_down, knees_extending, trunk_not_supported, elbows_bent, arms_bent, bar_drift, facing |
| none: forbidden patterns | all 24 forbidden ids |

`tests/injuryTracker.test.mjs` fails when an engine key is neither mapped nor listed as form-only.

**`too_low` stays under spine (reviewed at I-B):** it is a row **back-position** check, not depth or range. It fires
when the torso drops past `ROW.TOO_LOW_INCLINE` (judged on the start pose), is marked `safety: true` on the torso
joints, cues "Raise your chest — torso about 45° to the floor, back flat", and its rejection reason is `back_moved`.

**Rules:** `src/utils/injuryTracker.js`, mirrored in `app/injury/tracker.py`. Both are tested against
`tests/fixtures/injury_tracker_cases.json`.

- **Per session and region:**
  - `score = min(100, 100·t_error/t_active + 50·t_high/t_active + k·flags)`, where k = `INJURY.RISK_PER_FLAG` (20,
    the existing value).
  - t_error = the region's error `duration_ms` summed per rep, capped at the rep's `duration_ms`.
  - t_high = the same, for the exercise's safety checks only.
  - t_active = `active_seconds`.
- **Flags:** the same error key on 3 reps in a row (`CONSECUTIVE_REPS_THRESHOLD`), or 2 in a row
  (`HISTORY_CONSECUTIVE_THRESHOLD`, new) for a region in the user's injury history. Raised once per streak; a rep
  without the error ends the streak.
- **Skipped reps:** reps rejected as `different_movement` are skipped. They neither extend nor break a streak.
- **Over 14 days:**
  - weight `0.5^(age_days/7)`; region score = weighted mean; level ≤ 30 Low, ≤ 60 Medium, > 60 High (existing
    thresholds); overall = worst region;
  - trend: mean of the newer half of the sessions minus the older half; < 5 points = steady;
  - skipped: sessions with < 20 s active, and posture analysis; < 2 sessions = `not_enough_data` (score null, never
    invented).
- **Injury history regions:** whole words in `profiles.injury_history` (DESIGN CHOICE):

  | Region | Words |
  |---|---|
  | knee | knee(s), acl, mcl, meniscus, patella, kneecap |
  | spine | back, spine, spinal, lumbar, disc, sciatica, neck |
  | shoulder | shoulder(s), rotator, elbow(s) |

  Anything else is ignored.

  **Roman Urdu (added at I-B):**

  | Region | Words, with spelling variants |
  |---|---|
  | knee | ghutna / gutna / ghutnay / ghutne / ghutnon |
  | spine (back) | kamar / kammar / kamr |
  | spine (neck) | gardan / gerdan / gardn |
  | shoulder | kandha / khandha / kandhay / kandhe / kandhon |

  "qamar" is never matched, because it is a common name.

**What isn't saved today**, and the smallest way to capture it without changing the engine:
1. **Error time between reps** (start-pose cues): only rising-edge counts in `error_counts`, no durations. The tracker
   uses in-rep time only, when the joints are loaded. **Decision (I-B): kept as a limitation; not captured.**
   - If wanted: in `movementSession.summary()` (a session-summary helper, not the validator), sum the time each shown
     cue key is on and save it as `record.cue_time_ms: {key: ms}`. That is a read of the existing per-frame `errors`
     output, plus one optional record field and a backend schema field.
   - Not done: it needs your OK, because `movementSession` sits next to the engine.
2. **Overlap of two errors in the same region within a rep:** `duration_ms` is a total, not an interval, so the two are
   summed and capped at the rep's length. This can count overlapping time twice, never past the rep. No change
   proposed.
3. **Older records without `duration_ms`:** counted for streaks, 0 time, and reported as `untimed_errors`. No change
   proposed.

**Live "3 reps in a row" banner: not a blocker.** The per-frame output already carries `fr.injury.flags`, from the
existing `sessionInjury` in `movementSession`. A banner can read it, and `sessionReps` for the 2-in-a-row history rule,
in the page's render code only, with no engine logic changed. Not built: screens come later.

## I2. Backend

- **Migration `023_pain_checkins.sql`:**
  - `pain_checkins` (region knee / spine / shoulder / other, score 0–10, `sharp_pain`, `swelling`, `numbness`,
    `pain_at_rest`, `local_date`);
  - one per user + region + day (a later check-in that day replaces it);
  - `ON DELETE CASCADE`; RLS on + an owner policy where Supabase's `auth.uid()` exists;
  - in `GET /users/me/export` as `pain_checkins`.
- **Pain override** (`tracker.pain_level`; can only raise a level), using check-ins of the last 14 days:

  | Check-in | Result |
  |---|---|
  | Any red flag in the last 7 days | **High** + "Please see a medical professional…" |
  | Score ≥ 5 in the last 7 days | **High** (for 7 days) |
  | The two latest check-ins both ≥ 3 (latest in the last 7 days) | **High** + "consider seeing a professional" |
  | Latest (last 7 days) 3–4 | at least **Medium** |
  | 0–2 | no change |

  - **Source** (Silbernagel KG, Thomeé R, Eriksson BI, Karlsson J. *Am J Sports Med* 2007;35(6):897-906,
    doi:10.1177/0363546506298279). Model as printed in
    [Silbernagel's own course handout, p. 4](https://www.mckenzieinstituteusa.org/forms/SYLLABUS_Tendinopathy%20and%20Sport%20KGS%20handout.pdf):
    > "1. The pain is allowed to reach 5 on the NPRS during the activity. 2. The pain after completion of the activity
    > is allowed to reach 5 on the NPRS. 3. The pain the morning after the activity should not exceed a 5 on the NPRS.
    > 4. Pain and stiffness is not allowed to increase from week to week."

    Zones: Safe 0–2, Acceptable 2–5, High risk 5–10.
  - **DESIGN CHOICES:**
    - the 0–2 / 3–4 / 5+ integer split, with 5 treated as High (the model allows 5; this is stricter);
    - the 7-day hold (from rule 4, week to week);
    - "two check-ins in a row";
    - the four red flags.
- **Endpoints** (`/api/v1`, every query filtered by the signed-in user):
  - `POST /injury/pain-checkins`
  - `GET /injury/pain-checkins?days=`
  - `GET /injury/flags`
  - `GET /injury/summary?tz=`

  The summary has the same shape as `buildInjurySummary`, plus `today` and `history_regions`.

## Migration status

`023_pain_checkins.sql` is **written and tested locally** (the test database is built from all migrations).
**Not applied to Supabase:** waiting for a backup and your OK.

## Tests (2026-11-29)

| Suite | Result |
|---|---|
| Backend `pytest` | **308 / 308**: 295 existing + 13 new in `test_injury.py` (corrected at I-B: it was reported as 294 + 14): fixture parity, formula, flags / history, form-only, pain rules + source, migration 023, save / replace / list, validation + 401, summary from saved sessions, history threshold, pain overrides via the API, **user A can't read user B**, export + account deletion |
| Frontend `npm test` | **241 / 241**: 231 existing + 10 new in `injuryTracker.test.mjs`: every engine key mapped, agreement with the Injury Risk map, side suffixes, formula (hand-checked 27.5), once per streak + history, history words, pain rules, not enough data, fixture parity, backend catalog parity (numbers, map, safety keys) |
| QA `npm run test:qa` | 439 / 443: the same 4 `UF-bound-end` failures (QA D-4). Engine regression identical |
| Build | OK |

## Changed files (engine freeze: no engine, validator, spec, mismatch, set-tracking, scoring, classifier, form_rules or LiveWorkoutPage file touched)

| Type | Files |
|---|---|
| New | `motionforge-backend/app/injury/{catalog,tracker,service}.py`<br>`motionforge-backend/migrations/023_pain_checkins.sql`<br>`motionforge-backend/tests/test_injury.py`<br>`motionforge-backend/tests/fixtures/injury_tracker_cases.json`<br>`motionforge-frontend/src/utils/injuryTracker.js`<br>`motionforge-frontend/tests/injuryTracker.test.mjs`<br>`motionforge-frontend/tests/injuryTrackerCases.mjs`<br>this report |
| Edited | `motionforge-backend/app/injury/{models,router,schemas}.py` (were empty stubs)<br>`motionforge-backend/app/users/export.py` (+ `pain_checkins`)<br>`motionforge-frontend/src/utils/constants.js` (additions only: new `INJURY` keys + `INJURY_REGION_OF_KEY`; no existing value changed) |
