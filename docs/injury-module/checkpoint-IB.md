# Injury module, Checkpoint I-B (I3 screens + I4 Coach / nutrition integration)

**For:** the team reviewing the injury module.
**Branch:** `feature/injury-module`, not merged. Everything is behind the `injury` flag (off in production). Engine
freeze held: no engine, validator, spec, mismatch, set-tracking, scoring, classifier or form_rules file changed. The
live page change is only placing one component.

## 0. Merge and migration

| | |
|---|---|
| Merge | `origin/main` did **not** contain the nutrition module on 2026-11-29 (still `da7efd6`), so the approved nutrition head `origin/feature/nutrition-module` (`9c34a58`) was merged instead: commit `97dcdda`. When `main` gets the PR, merging `main` again will be a no-op for those commits. |
| Conflicts | One: `app/users/export.py` (both sides added export keys). Both were kept: `meals`, journey, `pain_checkins`. |
| Counts after the merge | Backend 462 / 462 (449 nutrition + 13 injury) · frontend 303 / 303 · QA 439 / 443 (the same 4 D-4) · build OK |
| Migration 023 | **Applied to Supabase** 2026-11-29 after a backup (`D:\MotionForge-backups\2026-11-29T091610Z`, 25 tables, 2,119 rows) that was **restore-tested** (all tables match). Verified: columns, RLS on, `pain_checkins_owner` policy, 5 constraints, 0 rows, users unchanged (33). |

## 1. I-A decisions applied

- Error time between reps: not captured, recorded as a limitation (I-A report).
- `too_low`: kept under spine. It is a row back-position check (torso below the band, `safety: true`, reason
  `back_moved`), not depth; justified in the I-A report.
- Roman Urdu history words: ghutna (knee), kamar (back), gardan (neck), kandha (shoulder) + spelling variants;
  "qamar" (a name) never matches. Tested in both languages.
- Live banner: built as a separate component that only reads the engine's own flags (section 2).

## 2. Screens (I3)

All screens use real data only and the existing design. Wording uses "form risk" / "body check". The footer:
"General training guidance, not medical advice. Stop and consult a professional if you feel pain."

| Screen | What it shows | Screenshot (`docs/injury-module/screenshots/`, not in Git) |
|---|---|---|
| Body check, empty | "Complete 2 workouts to see your body check" | `01_body_check_empty.png` |
| Dashboard line (Medium / High only) | "Body check: Knee Medium · knee caved in on 26 of 72 squat reps this week" | `02a_dashboard_body_check_line.png` |
| Body check, Medium | Body figure by region level, overall level + trend, region cards with the top error in plain words, "Based on 22 sessions in 14 days" | `02b_body_check_knee_medium.png` |
| Recommendations | One card per region, High → Low: form cue, mobility drills, safer **supported** alternative, load advice | `02c_recommendations_sorted.png` |
| After-session check-in | Region, 0–10, four red-flag boxes, Save / Skip (once per session, right after it) | `02d_after_session_checkin_sheet.png` |
| Summary line | "Body check: Knee Medium (knee caved in on 6 of 24 squat reps)" | `02e_summary_body_check_line.png` |
| Before-session check-in | For 65+, or an exercise loading a region in the injury history (here "purana ghutna dard" → knee) | `02f_before_session_checkin_history.png` |
| Body check, High + red flag | "Please see a medical professional…", "Paused: squat (Knee), until you check in pain-free", level raised by the check-in | `03a_body_check_high_red_flag_paused.png` |
| Workout Setup, paused | Start disabled for that exercise; Check in / Safer options | `03b_setup_paused.png` |
| Check-in saved | Pain ≥ 5: "exercises that load this area are paused until you check in pain-free" | `03c_checkin_saved_message.png` |
| Weekly review, pain | "You reported pain 7/10 in your knee. Stop and pause squat until you check in pain-free. The pause costs no XP and no plan progress." | `03d_weekly_review_pain_pause.png` |
| Body check, High | Knee 78 | `04a_body_check_high.png` |
| Weekly review, High | "Your knee form risk is High. Ease off: −1 set on squat (3 → 2) for now?" (Approve / Not now) | `04b_weekly_review_high_minus_one_set.png` |
| Live banner | "Knee caving on 3 reps: slow down or end the set" + Slow down / End set (component preview: the live page needs a camera) | `05_live_flag_banner_preview.png` |

**Live banner, how it reads the engine:**
- **Component:** `components/injury/LiveFlagBanner.jsx` calls the same `sessionInjury` the workout session runs
  (`movementSession` → `injuryRisk.js`), on the same rep objects the page already holds (`sessionReps`).
- **Live page change:** the import and `<LiveFlagBanner reps={sessionReps} exercise={exerciseType} onEndSet={handleEnd} />`,
  3 lines in total, checked by a test.
- **Buttons:** End set calls the page's existing End.
- **Style:** `.glass-solid`, no backdrop-filter.

## 3. Coach and nutrition integration (I4): precedence, most cautious wins

Applied only when the app sends `injury: true`, i.e. the flag is on. Without it, the Coach and the weekly review are
unchanged (tested).

| # | Rule | Coach (per exercise, `rules.decide`) | Weekly review (`weekly.decide`) |
|---|---|---|---|
| 1 | Red flag or pain ≥ 5 | `pause`: "Stop squats today… paused until you check in pain-free" (+ "Please see a medical professional" for a red flag). A pending increase is withdrawn | `reduce`, no plan change: stop + pause message |
| 2 | Region High | −1 set for exercises loading it (at 2 sets: hold) | −1 set on the plan exercise loading it that was trained most (one change a week) |
| 2b | After High | No increases for that region's exercises until 2 weeks at Low and pain-free | Level up / +2 reps held: "No increases yet…" |
| 3 | Nutrition guards (big deficit, weight falling fast) | Hold (now before "not enough data") | Hold instead of level up |
| 4 | Not enough data | No suggestion | (unchanged) |
| 5 | Progress | +2 reps / +1 set (the user approves) | Level up / +2 reps (the user approves) |

- **Pain step:** the weekly review's pain / injury step uses the pain check-ins and region levels. The old proxy (a
  session's saved injury level High, safety rejections) is the fallback when there is no injury data.
- **Calories at High:** the calorie step never deepens the deficit while a region is High or paused. Protein is
  unchanged.
- **Check-in line:** the weekly message ends with "Knee form risk went from High to Medium." when a level changed vs
  7 days ago.
- **A pause is not a plan change:** it never costs XP or plan progress, never uses the week's one change, and lasts
  until a pain-free check-in. Pain-free = 0–2 with no red flag, the model's safe zone; a 3–4 check-in keeps the pause.
- **Exercise → region:** `INJURY_EXERCISE_REGIONS` (DESIGN CHOICE; mirrored in the backend, parity tested):

  | Exercise | Regions |
  |---|---|
  | Squat | knee, back |
  | Push-up | back, shoulder |
  | Row | back, shoulder |
  | Side bend | back |
  | Curl | shoulder / elbow |

**Precedence tests** (`tests/test_injury_coach.py`, 18):

| Test | What it checks |
|---|---|
| `test_red_flag_pauses_and_beats_everything` | A red flag pauses even when ready, in a deficit, with no data or with missing inputs; the professional line |
| `test_pain_5_plus_pauses_without_the_professional_line` | Pain ≥ 5 pauses, without the professional line |
| `test_a_pause_only_stops_exercises_loading_that_region` | A knee pause leaves curls alone |
| `test_pause_lasts_until_a_pain_free_check_in` | 3–4 keeps the pause; 0–2 ends it; a red flag isn't downgraded |
| `test_region_high_reduces_only_and_beats_deficit_and_progress` | High → −1 set; at 2 sets → hold |
| `test_nutrition_guard_holds_before_not_enough_data_when_the_flag_is_on` | Flag on: deficit holds first; flag off: the old order |
| `test_not_enough_data_gives_no_suggestion` | No data → no suggestion |
| `test_progress_unless_the_region_is_still_recovering` | Recovery blocks increases only for exercises loading that region |
| `test_flag_off_or_no_injury_data_is_unchanged` | Identical decisions with the flag off or no injury data |
| `test_recovery_needs_two_weeks_at_low_and_no_pain` | Recovery rule + the "went from High to Medium" line |
| `test_weekly_pause_and_red_flag` | Weekly pause messages |
| `test_weekly_high_reduces_one_set_and_never_deepens_the_deficit` | Weekly −1 set; the calorie step never runs at High |
| `test_weekly_nutrition_guard_and_recovery_block_a_level_up` | Both block a level up |
| `test_weekly_check_in_line_and_old_proxy_fallback` | The level-change line; the old proxy only without injury data |
| `test_coach_api_pause_only_with_the_flag` | API: pause only with the flag |
| `test_pause_costs_no_xp_and_no_plan_progress` | API: XP and sessions unchanged; the pause ends on a pain-free check-in |
| `test_a_pending_increase_is_withdrawn_by_a_pause` | API: a pending increase is withdrawn |
| `test_weekly_api_high_region_proposes_minus_one_set_once_a_week` | API: −1 set, approvable, one change a week |

## 4. Demo account (demo data only)

**What the seed adds** (`scripts/seed_nutrition_demo.py` `knee_errors`, tagged `demo-seed`):
- squat reps 1–3 of every set have knee caving, a heel lifting and uneven knees;
- the day before the evaluation day has one more knee-caving rep.

**Result** (the real tracker on those sessions, and on the local stack after the refresh):

| Region | Result |
|---|---|
| Knee | **35.5 = Medium**: "knee caved in on 21 of 48 squat reps this week" |
| Back, shoulder | Low |

The saved scores and each record's own injury summary are unchanged. The demo's weekly review is still
"**Level up: Start → Build**", with the flag off and on (checked).

**What the refresh does** (`scripts/refresh_demo_dates.py`):
- re-creates the same data, because it re-runs the seed;
- now also clears the demo's pain check-ins, so a rehearsal check-in can't leave squats paused on the demo day.

Tested twice locally: 21 sessions with no duplicates, XP ledger = cache, knee Medium, the pause cleared. Not run on
Supabase (that happens on the evaluation day, after a backup, as in the merge guide).

## 5. Tests (2026-11-29)

| Suite | Result |
|---|---|
| Backend `pytest` | **480 / 480**: 462 after the merge + 18 in `test_injury_coach.py` |
| Frontend `npm test` | **311 / 311**: 303 + 8 in `injuryPartB.test.mjs`: Roman Urdu words, exercise-region parity, alternatives supported and not loading the region, plain words for every region key, the exact footer and no "injury detected", the summary line from the record, the banner reads the engine's flag wording without blur, the live page change is only the placement |
| QA `npm run test:qa` | 439 / 443: the same 4 `UF-bound-end` failures (QA D-4). Engine regression identical |
| Build | OK |

## 6. Limitations / open points

- **Existing live-page text:** "High injury risk detected. Consider resting or reducing intensity." already exists
  behind the `injury` flag. It goes against the wording rule but was left untouched, because the live page change was
  limited to placing the banner. Proposed: "High form risk: consider resting or reducing intensity." (one string) on
  your OK.
- **Banner flags:** the banner shows the engine's flags as they are: 3 reps in a row, once per error key per session.
  The 2-in-a-row history threshold applies in the body check and the Coach, not live.
- **Weekly review timing:** the weekly review is still computed once a week. A pain check-in after it is saved shows up
  at once on Workout Setup (pause), the Coach and the body check, and in the next week's review.
- **Region `other`:** a check-in with region "other" raises the overall level and gives advice, but pauses no exercise
  (no exercise maps to it).
- **Error time between reps:** not captured (I-A decision).
- **Plan screens:** My Plan doesn't show a "paused" chip yet. The pause is shown on Workout Setup, the body check, the
  Coach and the weekly review.

## 7. Changed files

| Type | Files |
|---|---|
| New | `app/injury/coaching.py`<br>`tests/test_injury_coach.py`<br>`src/components/injury/{BodyFigure,PainCheckinSheet,LiveFlagBanner,BodyCheckLine,AfterSessionCheckin}.jsx`<br>`src/hooks/useBodyCheck.js`, `src/hooks/useInjuryGate.jsx`<br>`src/services/injuryService.js`<br>`src/utils/injuryLibrary.js`<br>`tests/injuryPartB.test.mjs`<br>this report |
| Edited, backend | `app/coach/{router,rules,service,weekly,weekly_service}.py`<br>`app/injury/{catalog,service,tracker}.py`<br>`scripts/{seed_nutrition_demo,refresh_demo_dates}.py`<br>`tests/fixtures/injury_tracker_cases.json` |
| Edited, frontend | `src/App.jsx` (`/injury` → body check when the flag is on)<br>`src/components/layout/navConfig.js` ("Body check"; old item hidden when on)<br>`src/components/coach/WeeklyReviewCard.jsx` ("sets" label)<br>`src/components/workout/SessionSummaryContent.jsx` (summary line, "Form risk" label)<br>`src/pages/dashboard/DashboardPage.jsx`<br>`src/pages/injury/{InjuryAnalysisPage,RecommendationsPage}.jsx` (mock-ups replaced)<br>`src/pages/workout/LiveWorkoutPage.jsx` (placement only)<br>`src/pages/workout/SessionSummaryPage.jsx`<br>`src/pages/workout/WorkoutSetupPage.jsx`<br>`src/services/api.js`<br>`src/utils/constants.js` (additions only)<br>`src/utils/injuryTracker.js` |
| Edited, other | `.gitignore` (screenshots)<br>`docs/injury-module/checkpoint-IA.md` |

**With the flag off:**
- the old share-of-reps page still serves `/injury` (`injuryRisk` flag), so production doesn't change;
- the old static mock-up content is gone: those two routes now serve the new pages, behind `injury`.
