# Injury module: fixes, post-session check-in, today-only load rules (PLAN → BUILT)

Branch `feature/injury-load-rules` from main f500c8d. Not pushed, not merged.

## Status (built 2026-12-05)

Decisions taken: 1 rejected rep = 50 % of its time · 2 "different movement" stays out · 3 movementSession.js NOT
changed · 4 demo seed changed · 5 "Track it as" = exercises that don't load the paused region · 6 skipped High question
→ lighter session.

| Commit | Item | Checks after the commit (measured) |
|---|---|---|
| 0c1c66d | plan | frontend 382/382 · engine 249/249 identical to main · build OK · backend 541 passed |
| 057906e | A1 rejected reps + side-view faults | frontend 386/386 · engine identical · build OK · backend 541 |
| b6db4a1 | A2 covering sessions only (+ A5 test) | frontend 389/389 · engine identical · build OK · backend 544 |
| 8d4d2d2 | A4 effective active time | frontend 391/391 · engine identical · build OK · backend 545 |
| aa28399 | demo seed (knee Medium) | frontend 391/391 · engine identical · build OK · backend 546 |
| eefe2d0 | B1 inline check-in | frontend 395/395 · engine identical · build OK · backend 546 |
| 9d865cb | B2 today-only load rules | frontend 408/408 · engine identical · build OK · backend 546 |

- **Demo on a LOCAL database** (tests/test_demo_injury_seed.py: the real seed script against the test Postgres on
  127.0.0.1): knee **46.2 Medium**; the weekly review says "Two weeks in a row with every session done at good form.
  Level up: Start → Build (4 sessions a week)? Squats stay at 2 × 8 while knee form risk is Medium."
  - With the old seed and the fixed tracker, the same test read knee 66.2 High (so the test can tell).
  - Supabase was not touched. The live demo needs the evaluation-day refresh (backup + OK) to get the new seed.
    Until then, with this branch deployed, it would read knee High.
- **Lint:** 23 problems vs 24 on main, none new (vendored public/mediapipe excluded on both).
- **Changed existing tests (intended behaviour changes):**
  - test_injury_regions `test_scores_and_levels_are_unchanged_only_the_display_choice`: a knee with only curl
    sessions now has no score (was 0), per A2.
  - srsGaps FE-3: the old High line gives way to the load-rule reason, and Start asks first at High.
- **Not run:** a browser walk-through of B1 / B2. Running sessions in the app would write to Supabase, and a
  local-database app server wasn't set up. B1 / B2 are covered by pure and source tests only.
- **Known limitation (decision 3):**
  - `error_counts` still count the session exercise's cues fired during a wrong-exercise episode
    (movementSession.js:148-150 counts `o.errors`). Example: squats inside a curl session add `body_swing` ×8.
  - Affected: the Summary's error list and "Form risk" card, Analytics → Errors, and the gamification
    "no form errors" rule.
  - Not affected: the body map / injury tracker.
- **Also changed by A2:** a region no session covers has no score (was "0 Low"). So the Coach's recovery rule (2 weeks
  at Low) can't be met by sessions that don't load that region; it waits for real data on that region.
Engine freeze respected: movementValidator, movementSession, movementSpecs, setTracker, sessionScoring, the
classifier, LiveWorkoutPage and form_rules.json are only READ. No migration and no Supabase write is proposed.

## How the findings were produced

- Code reading (file:line below).
- A probe: the parametric simulator (`scripts/lib/exerciseSim.mjs`, the same one the 249 engine scenarios use) was
  run through the real `createMovementSession` → `buildSessionRecord` → `injuryTracker`. Each case was 10 reps
  with one fault, at 30 fps with 3 mm noise. The probe is read-only and not committed.
- **The dataset has no knee-caving squats.** Its bad-form squats are mainly shallow
  (ml-pipeline/fitness7/README.md:229). So "a recorded session full of knee-caving squats" = the simulator's
  `knee_valgus` squat, front view, through the real engine. A webcam recording of real knee caving is
  **not run** (none exists on this PC).

Probe results (session score per region; the level is what a 2-session summary shows):

| Fault (view) | What the engine saved | Region score today |
|---|---|---|
| squat knee caving (front) | 10 rejected `knee_valgus`, error `knee_valgus` on every rep | knee 93.9 **High** ✓ |
| squat knee caving (diagonal / side) | nothing: 10 valid, no error | knee not checked: valgus is judged front-on only |
| squat forward lean (side) | 10 rejected `back_moved`, error `forward_lean` | spine 53.5 Medium ✓ |
| squat heel lift (side) | 10 rejected `heels_lifted`, errors `heel_lift_*` | session knee 73.6, but summary knee **null** ✗ (A1-b) |
| curl elbow drift / flare / shrug / body swing | rejected, errors recorded | shoulder 74–94 / spine 100 High ✓ |
| push-up hip sag / pike (side) | rejected, errors recorded | spine 92 High ✓ |
| push-up elbow flare (side) | 10 rejected `elbow_flare`, **no error on the reps** | shoulder **0** ✗ (A1-a) |
| row elbows wide / wrist forward (side) | 7 rejected `different_movement` + wrong-exercise episodes | shoulder **0** (A1-c) |
| side bend arm drift (front) | 6 rejected `different_movement` + episodes | shoulder **0** (A1-c) |
| side bend forward lean (front) | 10 rejected `forward_lean`, error recorded | spine 51.7 Medium ✓ |

---

## PART A: findings and proposed fixes

### A1. Wrong form must raise the joint score

**Every fault the engine records, and its region** (`INJURY_REGION_OF_KEY`, utils/constants.js:541-564; spec ids
from utils/movementSpecs.js):

| Exercise | Knee | Back (spine) | Shoulder / elbow | Form-only (no region) |
|---|---|---|---|---|
| Squat | knee_valgus\* (front view only), knee_asymmetry, heel_lift_left/right | forward_lean\* | – | travel/range, forbidden patterns |
| Bicep curl | – | body_swing\*, hips_moving | upper_arm_swing, elbow_flare, elbow_drift, shrug | knees_moving, forbidden |
| Push-up | – | hip_sag\*, hip_pike\*, head_drop | elbow_flare (bottom half only) | knees_down, forbidden |
| Side bend | – | forward_lean\*, forward_lean_abs\*, over_bend, twist | arm_drift | facing, knees_moving, forbidden |
| Bent-over row | – | too_upright\*, too_low\*, torso_swing\* | elbow_wide, forearm_path (front view: advisory) | knees_moving, forbidden |

\* = safety check (counts again in t_high). All of these count toward the injury score **when they reach the rep's
error list**, on valid AND rejected reps alike. The only reps skipped are those rejected as `different_movement`
(utils/injuryTracker.js:79; backend app/injury/tracker.py:76).

**What is dropped before the score**:

- **A1-a: faults that only show as the rejection reason.**
  - The validator writes a non-safety fault into the rep's errors only when two things hold
    (utils/movementValidator.js:387-394, frozen): it stayed past the limit for at least SHOW_MS (180 ms), and it
    peaked at least 15 % over the limit (`EVIDENCE_FULL_EXCESS`, constants.js:314).
  - A fault held just over the limit for the whole rep therefore **rejects the rep but leaves no error**. Example:
    push-up elbow flare at 1.09× for 94 % of each rep.
  - The tracker reads only the errors, so the region stays at 0.
  - Also dropped by this filter, on purpose: brief or just-over-the-limit blips on reps that were not rejected.
    This is the landmark-noise filter, so keep it.
- **A1-b: the view rule drops a whole region.**
  - `checked()` (injuryTracker.js:210-214) leaves a region out for a session when its safety checks aren't judged in
    that session's view. Squat knee is front-only because of knee valgus (`REGION_VIEWS`, :195-207).
  - So in a side or diagonal squat, **heel lift and knee asymmetry are recorded but never counted**. The summary
    region is built only from `checked` sessions (:263).
- **A1-c: a fault so large it reads as another movement.**
  - The forbidden patterns fire (row `reverse_fly` / `curl_in_hinge`, side bend `lateral_raise`). The rep becomes
    `different_movement` and the wrong-exercise detector opens an episode.
  - These reps are left out on purpose. That is the rule you asked for in A4: not judged with this exercise's
    rules. **No change proposed**, but it means an extreme elbow flare in a row reads as "different movement", not as
    shoulder risk.
- **Session error counts** (`error_counts`, shown cues, including cues between reps) are not used by the body map at
  all. **No change proposed**: they have no per-rep time and include mismatch time (see A4).

**Not detected by the engine at all (telling you, not changing the engine):**

- Knee caving in diagonal and side views: `knee_valgus` is judged front-on only (spec `views: ['front']`;
  validator :643).
- **Back rounding** (spinal flexion): no check exists for squat, row or push-up. `forward_lean` measures trunk angle,
  not rounding. Deadlift is hidden and also has none (catalog note "no spine check exists yet").
- Shoulder load in push-ups outside the bottom half (`elbow_flare` is `when: 'bottom'`).

**Fix (injuryTracker.js and its mirror tracker.py, plus shared fixtures):**

1. **A rejected rep counts its rejection reason.** A rep rejected for a joint fault (reason → region via
   `INJURY_REGION_OF_KEY`, e.g. `elbow_flare`, `arm_swing`, `heels_lifted`, `back_moved`, `hip_sag`) that has **no
   timed error in that region** gets an inferred error:
   - time = **50 % of the rep's duration** (DESIGN CHOICE: the engine rejects at > 10 % off-time for strict checks and
     ≥ 50 % for advisory ones; 50 % is the conservative midpoint);
   - safety weight when any check with that `reason` is a safety check (read from the specs);
   - it joins the 3-in-a-row streak flags under the reason's key.

   Worked out with the tracker's formula for the probe session (10 reps × 1.2 s, 25 s active): 10 × 600 ms /
   25 s × 100 = 24, plus 1 streak flag × 20 = **44 → Medium**. That is arithmetic, not a run; the test will measure it.
2. **View rule (A1-b).** A session counts for a region when the region is checked in its view (as now), **or** when
   it recorded a fault of that region from a check that **is** judged in that view (heel lift, asymmetry). A
   `knee_valgus` error saved with a side view (impossible from the engine, but possible in hand-made data) still
   doesn't count. So test_b3 stays true.

**Test (A1):**
- Front-view knee-caving squats through the real engine → knee ≥ Medium (today 93.9 High).
- Side-view heel-lift squats → knee scored.
- Flared push-ups → shoulder > 0.
- The same cases in the backend parity fixture (tests/fixtures/injury_tracker_cases.json).

### A2. A session only affects the regions it covered

**Cause (confirmed):**
- The region score is the weighted mean over every session in which the region is merely *checked*
  (injuryTracker.js:263-268; tracker.py:260).
- The curl has no knee view rule, so a curl session counts for the knee with score 0 and **pulls the knee average
  down**. The trend uses the same list.
- The `covers()` rule from the 2-Dec fix (:221-224) is used only for display (:279).

**Fix:** score and trend use only sessions that **cover** the region (`covers()`, with the A1-b view rule).
`not_checked` keeps its meaning.

**Test:** knee 6.2 from squat sessions → add a curl-only session → knee still 6.2 (frontend + backend).

### A3. Pain → level (explanation, no change)

`painLevel` (utils/injuryTracker.js:176-189; backend app/injury/tracker.py:168-187; numbers catalog.py:28-30 /
injuryTracker.js:27). Check-ins of the last 14 days for that region, newest first, first rule that matches:

| Rule | Level | Line (JS) |
|---|---|---|
| any red flag (sharp pain, swelling, numbness, pain at rest) in the last 7 days | High + "please see a medical professional" | 180-181 |
| a score ≥ 5 in the last 7 days | High | 182-183 |
| the two latest check-ins both ≥ 3 (latest within 7 days) | High + "consider seeing a professional" | 184-186 |
| latest check-in (within 7 days) 3–4 | **Medium** | 187 |
| 0–2, or nothing in the last 7 days | no change | 188 |

So **pain 4/10 → Medium**, unless the check-in before it was also ≥ 3 (then High). A check-in only raises a level,
never lowers it.

### A4. Another exercise inside a session

Current behaviour, from the probe (curl session with 8 knee-caving squats in the middle, front and side views):

| Requirement | Today | Where |
|---|---|---|
| squat reps not counted as curl reps | ✓ no curl attempt is logged for them; reps during an active mismatch are rejected `different_movement`, reps before it revoked | movementSession.js:64-71, 101-111 |
| not flagged as curl form errors **in the rep data** | ✓ `different_movement` reps are skipped by the tracker | injuryTracker.js:79, 127 |
| Summary shows "Different movement detected" | ✓ episode `{detected_as: 'squat', 18 s}` saved | sessionRecord.js (mismatch_episodes) |
| mismatch time doesn't change any region | ✗ the 18 s stay in `active_seconds`, the score's denominator, so the session's curl faults are **diluted** (score × 29/47) | injuryTracker.js:73, 110-112; tracker.py:72 |
| knee unchanged | ✓ today, and after A2 too (the curl doesn't cover the knee) | |
| no curl form errors for those reps **in the session counts** | ✗ `error_counts` gained `body_swing` ×8 and `hips_moving` ×8 during the squats | movementSession.js:148-150 (FROZEN) |

**Fix (outside the engine):** the tracker uses **effective active time** = `active_seconds` − the sum of
`mismatch_episodes[].duration_ms`, both for the score and for the 20-s eligibility. A session that was nothing but
the other movement drops out.

**Needs your decision (frozen file):**
- `error_counts` counts the validator's cues even while a mismatch is active (movementSession.js:148-150 counts
  `o.errors`, not the mismatch-replaced `errors`).
- Effect: the Summary's error list ("Body swing (8×)"), its "Form risk" card (`sessionInjury`), Analytics → Errors and
  the gamification "no form errors" rule all count curl cues fired during the squats.
- It does **not** reach the body map.
- The fix is a one-line change in a frozen engine file: don't count while `mm.active`. It would have to pass the
  249/249 byte-identical regression. **I won't touch it without your explicit OK.**

**Test:**
- A curl session with a squat episode: knee unchanged.
- The curl's shoulder score equals the same session without the episode.
- No errors added for `different_movement` reps.
- Episodes still on the record.

### A5. Level = the worse of form risk and pain (confirmed, no change)

- Frontend: injuryTracker.js:274-276 `level = maxLevel(levelOf(score), painLevel(...).level)`.
- Backend: tracker.py:275 `_max_level(tl, p["level"])`.
- Thresholds: Low ≤ 30, Medium ≤ 60, High > 60 (injuryTracker.js:51; catalog.py:12-13).
- Example: form 6 → Low, pain 4 → Medium, so **Medium** (`level_source: 'pain'`).
- A test will pin exactly this example.

---

## PART B: design

### B1. Check-in after the session (Summary)

Today there is `AfterSessionCheckin` (components/injury/AfterSessionCheckin.jsx). It opens the pain **sheet**
automatically within 10 min of the session end, once, with ONE score for all regions.

New:
- An **inline card** on the Session Summary (no pop-up): "How do your knee and back feel? 0–10".
- One row of 0–10 buttons **per region this session loaded** (`INJURY_EXERCISE_REGIONS`).
- One tap saves that region as a normal pain check-in (`saveCheckins`, the outbox, same consent: the first time shows
  the existing consent view).
- **Skip** hides the card for this session. Red-flag questions appear only after a score ≥ 5 (DESIGN CHOICE: keeps
  the one-tap path).
- After saving: the body-check cache is cleared, so Injury Prevention shows form risk + pain for that region at
  once.
- Offline: "Saved on this device, sends when online" (existing outbox).
- Same rules as now: flag `injury`, not posture analysis, offered only within 10 min, once per session.
- A second session the same day **replaces** that region's check-in for the day (the existing one-per-day
  constraint).

### B2. Automatic today-only load rules (DESIGN CHOICE)

For each exercise in today's plan, the **worst level** among the regions it loads decides. Exercises that don't load
that region are unchanged.

| Level | Today |
|---|---|
| Low | normal |
| Medium | same sets, **−2 reps** (min 5); no increases (as now, Coach R1) |
| High | before Start: "How does your <region> feel today? 0–10" (skipped if already checked in today) → **0–4**: lighter, −1 set and −2 reps (min 2 × 5) · **5+**: skip today, moved to tomorrow ONCE · **skipped question**: lighter (cautious default, DESIGN CHOICE) |
| paused (pain 5+ / red flag) | paused, as now |

Rules:
- **Moved to tomorrow, once.**
  - A note on this device `{exercise, from, to}`; tomorrow's Today's Workout lists it "Moved from yesterday".
  - If the pain 5+ pause is still on tomorrow, it is **not moved again**: the Safer version is offered instead.
  - Note: a pain 5+ check-in already creates the existing pause until a pain-free check-in. "Moved to tomorrow" is
    the message the pause shows for a planned exercise.
- **Safer version.**
  - "Track it as <exercise>" opens Workout Setup labelled **Safer version**, with the High-lighter numbers
    (−1 set, −2 reps, min 2 × 5) of the original's target.
  - Conflict you should know about: the fixed list's tracked links are same-region exercises (knee → partial
    squat = squat; shoulder → curl / push-up), and those are paused too.
  - Proposal: "Track it as" uses the **supported exercises that don't load the paused region**
    (`safeAlternatives`, injuryLibrary.js:91-93). The same-region items stay as text suggestions.
- **The reason on Setup**: "Knee risk is Medium: 3 × 8 today instead of 3 × 10". It replaces the current High line
  (`highRiskLine`, injuryAlternatives.js:47-57).
- **Today-only.**
  - The saved plan, the approved Coach deltas and the plan week are not touched.
  - The session saves as source `plan` with the reduced target. Plan completion reads each record's own
    `target.sets` (planCompletion.js:59), and the weekly review counts days with plan workouts
    (weekly_service.py:61-63), so it **still counts as the planned session**.
  - No XP cost: XP doesn't depend on the target size.
  - The weekly review and the 60 % gate keep working.
- **Locked for the day.**
  - The adjustment is fixed when the exercise's first set of the day is started (on this device).
  - Without the lock, a check-in after Set 1 would change the target, and set progress (keyed by target) would
    restart at Set 1.
  - A pain 5+ check-in still pauses.
- **No double cut.** An approved Coach "−1 set" for the same High region counts as the High rule's set cut (the
  larger cut wins, they never add up).
- **Safer version and My Plan (limitation).**
  - The live page and `readSessionSpec` are frozen and drop unknown fields, so a session can't carry "instead of
    squat" to the server.
  - Proposal: the swap is a note on this device keyed by `group_id`; My Plan ticks the original exercise from it.
    Another device won't show that tick, but the weekly review still counts the day.
  - A server-side swap field would need a new column (a migration), so it's not proposed.
- **Who:** workout-only and Workout + Nutrition users alike (wherever Setup has a Today's plan target). Custom and 60-s
  targets are not adjusted, and the line still explains the risk.

---

## Files that change

| Part | Files |
|---|---|
| A1, A2, A4 | src/utils/injuryTracker.js · app/injury/tracker.py · tests/fixtures/injury_tracker_cases.json (backend) · tests/injuryTracker*.test.mjs, injuryRegions.test.mjs · backend tests/test_injury_tracker*.py / test_injury_partc.py (new cases only) |
| A5 | tests only |
| Demo | scripts/seed_nutrition_demo.py (squat reps 1–3: drop `knee_asymmetry`; see below) + its docstring numbers |
| B1 | components/injury/AfterSessionCheckin.jsx (inline card) · SessionSummaryPage.jsx (placement only) · hooks/useBodyCheck.js (reload after save) · new test |
| B2 | new src/utils/injuryLoadRules.js (pure: level → today's target, move / safer rules) · hooks/useInjuryGate.jsx · pages/workout/WorkoutSetupPage.jsx (planTarget after the rule, reason line, Safer-version label) · utils/injuryAlternatives.js · Today's Workout + My Plan (moved / swap notes) · utils/planCompletion.js (swap note) · new tests |
| Docs | CLAUDE.md (injury section), docs/HANDOVER.md, this plan |

## Effect on existing users and the demo account

- **Scores go up** for users who mix exercises (A2: no more dilution), have rejected reps (A1-a), or train squats
  side-on with heel faults (A1-b).
  - Nothing is stored: the summary is computed on read, so the change shows on the next load. Levels can rise, for
    example from Medium to High.
  - That turns on the existing Coach "−1 set" suggestion, the recovery hold and, after B2, the today-only cuts.
  - Pain check-ins are unchanged.
- **Demo account (computed in-process from the seed's own rules, no database):**

  | Knee | Now | 7 days ago |
  |---|---|---|
  | current seed, current tracker | 35.5 Medium | n/a |
  | current seed, **A2-fixed tracker** | **66.2 High** ✗ | 65.7 High |
  | seed without `knee_asymmetry` on squat reps 1–3, fixed tracker | **46.2 Medium** ✓ | 45.7 Medium |

  - At High the weekly review would say "No increases yet: your knee form risk was High recently", not the required
    "Level up: Start → Build … Squats stay at 2 × 8 while knee form risk is Medium."
  - So the seed changes (2 knee keys instead of 3 on reps 1–3, the streak flags remain) and the docstring numbers are
    updated.
  - "Knee caved in on 21 of 48 squat reps this week" is unchanged.
  - Verified on a **LOCAL** database only: the test Postgres via `seed_nutrition_demo.py`. Check that the weekly review
    text and the knee level match.
  - **Supabase is not touched.** Until the eval-day refresh (backup + your OK, as planned) the live demo still has the
    old seed: with the fixed tracker it would read knee **High**. So after merging, the refresh must run before the
    demo is shown.
- B2 on the demo: knee Medium → Setup shows "Knee risk is Medium: 2 × 6 today instead of 2 × 8" for squats. The weekly
  review text is unchanged.

## Risks

- **Higher numbers everywhere at once (A1 + A2).** It is a real correction, but users will see jumps. The 50 %
  inferred time (A1-a) is a design choice and may over-count a rep that was off for only 11 % of its time.
- **The engine gaps stay** (valgus front-only, no back-rounding check). The body map will still say "not checked" or
  Low for those.
- **The `error_counts` leak (A4)** stays until you allow the frozen one-liner.
- **Device-local notes** (lock, moved to tomorrow, swap) don't follow the user to another device.
- **The live demo** reads High until refreshed (above).
- **B2 changes reps the user sees in Setup.** The plan page itself stays unchanged, which could confuse; the reason
  line is the mitigation.

## Tests (added; existing ones unchanged unless noted)

- A1: front knee-caving squats via the real engine → knee ≥ Medium · side heel-lift → knee scored · flared push-ups →
  shoulder > 0 · a different_movement rep adds nothing · parity fixture JS = Python.
- A2: knee 6.2 unchanged after a curl-only session (both sides).
- A4: a curl + squat-episode session: knee unchanged, curl shoulder score = the same session without the episode, no
  errors from those reps.
- A5: form 6 + pain 4 → Medium, source pain.
- Demo: a local seed → knee Medium, review text exact.
- B1: one tap = one check-in per region · Skip · consent first time · cache cleared.
- B2 (pure): every level row, min 5 reps / min 2 × 5, the High question paths, moved once then the safer version, no
  double cut, locked for the day, custom / 60-s untouched.
- After each commit: frontend `npm test` (real count), engine regression `simulate-movements.mjs` 249/249
  byte-identical to main, `npm run build`, backend `pytest --ignore tests/test_analytics.py` outside 00:00–03:40
  Karachi, docs/testing/results restored. Results reported as measured; anything not run says **not run**.

## Estimate

| Item | Time |
|---|---|
| A1 (rejection inference + view rule, JS + Python + fixtures) | 2.5–3 h |
| A2 | 0.5–1 h |
| A3 | done (this doc) |
| A4 (effective active time) | 1 h (+0.5 h if you OK the frozen one-liner) |
| A5 (test) | 0.25 h |
| Demo seed + local check | 1–1.5 h |
| B1 | 1.5–2 h |
| B2 | 5–7 h |
| Checks, docs | ~1.5 h |
| **Total** | **≈ 14–19 h** |

## Decisions needed before building

1. **A1-a inferred time** for a rejected rep with no recorded error: **50 % of the rep** (or another share)?
2. **A1-c** (extreme faults read as "different movement" stay out of the score): OK?
3. **A4 frozen one-liner** (movementSession.js:148-150, stop counting cues during a mismatch): allow, or leave it?
4. **Demo seed change** (drop `knee_asymmetry` on squat reps 1–3): OK? The Supabase refresh happens only on eval day,
   with a backup and your OK.
5. **B2 Safer version** = supported exercises that don't load the paused region; same-region items stay text only.
   OK?
6. **B2 skipped High question** → the lighter session (cautious) rather than normal: OK?
