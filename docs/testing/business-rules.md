# MotionForge 3D — 5.3 Business Rules Testing

Decision tables over the app's business rules, tested on the pure rule functions directly (no server, no browser, no video). Boundary values just below / at / just above every limit. Expected results = the documented rules (SDS / CLAUDE.md); where a rule needs the database (idempotent save, leaderboard privacy, revocation), an existing passing pytest test is cited instead of a new one. No application file was changed.

Run: `cd motionforge-backend && pytest tests/test_business_rules.py` · `cd motionforge-frontend && node --import ./scripts/esm-loader.mjs --test tests/business-rules.test.mjs` · report: `python docs/testing/tools/business_rules.py`.

## BR-1 XP per session

Session XP: base only for Set 1, rep XP at ≥ 90 % (max 50 reps), perfect set, perfect session, daily cap, eligibility.

| Rule ID | Conditions (inputs) | Expected result | Actual result | Pass/Fail | Test (file::name) |
|---|---|---|---|---|---|
| BR-1.1 | set_number = None (single session / 60-s challenge) | 50 | 50 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.2 | set_number = 1 | 50 | 50 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.3 | set_number = 2 | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.4 | set_number = 3 | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.5 | 1 valid rep at accuracy 89 | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.6 | 1 valid rep at accuracy 90 | 5 | 5 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.7 | 49 valid reps ≥ 90 | 245 | 245 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.8 | 50 valid reps ≥ 90 | 250 | 250 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.9 | 51 valid reps ≥ 90 (cap 50) | 250 | 250 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.10 | 4 valid reps, no form errors | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.11 | 5 valid reps, no form errors | 20 | 20 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.12 | 5 valid reps, knee_valgus_left on the reps | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.13 | 5 valid reps, form error only in the session's error_counts (between reps) | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.14 | record: 5 valid reps, only range / partial_range / travel_ / exercise_mismatch keys (reps + error_counts) | 20 | 20 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.15 | score 90.0, 8 valid | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.16 | score 90.1, 8 valid | 100 | 100 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.17 | score 99, 4 valid | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.18 | SDS check: 8 valid ≥ 90, score 92, set had errors → 50+40+0+100 | 190 | 190 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.19 | 190-XP session, 1,310 already earned today (total 1,500) | (190, False) | (190, False) | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.20 | 190-XP session, 1,400 already earned today | (100, True) | (100, True) | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.21 | 190-XP session, 1,500 already earned today | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.22 | record status 'incomplete' (8 valid, score 92) | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.23 | record without status, outcome needs_work | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.24 | record status 'completed' | 210 | 210 | Pass | motionforge-backend/tests/test_business_rules.py::test_br1_session_xp |
| BR-1.R1 | 5 sessions of 420 XP on one local day (save path, real DB) | 420, 420, 420, 240 (capped), 0 (capped) | existing test passed (run 2026-10-17) | Pass | motionforge-backend/tests/test_gamification.py::test_daily_cap_through_the_save_path |
| BR-1.R2 | needs_work / too_short / wrong_exercise sessions saved | 0 XP, no award event | existing test passed (run 2026-10-17) | Pass | motionforge-backend/tests/test_gamification.py::test_non_completed_sessions_earn_nothing |
| BR-1.U1 | badge / challenge XP on a day already at the 1,500 session-XP cap | badge / challenge XP still awarded (not capped) | no existing test; needs the DB (service.sync) — not written, per the task's rule | Not tested | — |

## BR-2 Levels and titles

Level thresholds 500(L−1) + 50(L−1)(L−2) and the title bands.

| Rule ID | Conditions (inputs) | Expected result | Actual result | Pass/Fail | Test (file::name) |
|---|---|---|---|---|---|
| BR-2.1 | total XP 0 | 1 | 1 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.2 | total XP 499 | 1 | 1 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.3 | total XP 500 | 2 | 2 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.4 | total XP 1099 | 2 | 2 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.5 | total XP 1100 | 3 | 3 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.6 | total XP 1799 | 3 | 3 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.7 | total XP 1800 | 4 | 4 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.8 | total XP 2599 | 4 | 4 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.9 | total XP 2600 | 5 | 5 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.10 | total XP 8099 | 9 | 9 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.11 | total XP 8100 | 10 | 10 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.12 | total XP to reach level 1 = 500(L−1) + 50(L−1)(L−2) | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.13 | total XP to reach level 2 = 500(L−1) + 50(L−1)(L−2) | 500 | 500 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.14 | total XP to reach level 3 = 500(L−1) + 50(L−1)(L−2) | 1100 | 1100 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.15 | total XP to reach level 5 = 500(L−1) + 50(L−1)(L−2) | 2600 | 2600 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.16 | total XP to reach level 10 = 500(L−1) + 50(L−1)(L−2) | 8100 | 8100 | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.17 | title at level 1 | Beginner | Beginner | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.18 | title at level 4 | Beginner | Beginner | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.19 | title at level 5 | Active Mover | Active Mover | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.20 | title at level 9 | Active Mover | Active Mover | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.21 | title at level 10 | Fitness Enthusiast | Fitness Enthusiast | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.22 | title at level 14 | Fitness Enthusiast | Fitness Enthusiast | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.23 | title at level 15 | Form Specialist | Form Specialist | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.24 | title at level 19 | Form Specialist | Form Specialist | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.25 | title at level 20 | Movement Master | Movement Master | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.26 | title at level 29 | Movement Master | Movement Master | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |
| BR-2.27 | title at level 30 | MotionForge Elite | MotionForge Elite | Pass | motionforge-backend/tests/test_business_rules.py::test_br2_levels |

## BR-3 Session status (server, mirrored in the app)

Completed only with outcome completed AND (≥ 20 s active and ≥ 1 valid rep, OR a reached set with ≥ max(5, target) valid reps).

| Rule ID | Conditions (inputs) | Expected result | Actual result | Pass/Fail | Test (file::name) |
|---|---|---|---|---|---|
| BR-3.1 | outcome completed, active 20 s, 1 valid | completed | completed | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.2 | outcome completed, active 19 s, 1 valid, no set | incomplete | incomplete | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.3 | outcome completed, active 20 s, 0 valid | incomplete | incomplete | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.4 | outcome needs_work, active 60 s, 3 valid | incomplete | incomplete | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.5 | outcome too_short, set reached (5 / 5) | incomplete | incomplete | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.6 | no outcome (old record), active 20 s, 1 valid | completed | completed | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.7 | outcome completed, active 10 s, set reached, 5 valid, target 5 | completed | completed | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.8 | active 10 s, set reached flag, 4 valid, target 4 (needs max(5, 4) = 5) | incomplete | incomplete | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.9 | active 10 s, set reached flag, 9 valid, target 10 | incomplete | incomplete | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.10 | active 10 s, 10 valid, target 10, set_number missing | incomplete | incomplete | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.11 | set_reached(): 10 valid, target 10, reached, set 2 | True | True | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.12 | set_reached(): target_reached false | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br3_session_status |
| BR-3.13 | isCompleted: completed, 20 s, 1 valid | true | true | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-3 frontend isCompleted / setReached mirror the server rule |
| BR-3.14 | isCompleted: 19 s, 1 valid, no set | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-3 frontend isCompleted / setReached mirror the server rule |
| BR-3.15 | isCompleted: 20 s, 0 valid | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-3 frontend isCompleted / setReached mirror the server rule |
| BR-3.16 | isCompleted: outcome needs_work, 60 s, 3 valid | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-3 frontend isCompleted / setReached mirror the server rule |
| BR-3.17 | isCompleted: 10 s, set reached 5 / 5 | true | true | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-3 frontend isCompleted / setReached mirror the server rule |
| BR-3.18 | isCompleted: 10 s, set flag, 4 valid, target 4 (needs 5) | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-3 frontend isCompleted / setReached mirror the server rule |
| BR-3.19 | setReached: 9 valid, target 10 | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-3 frontend isCompleted / setReached mirror the server rule |
| BR-3.20 | setReached: 10 valid, target 10 | true | true | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-3 frontend isCompleted / setReached mirror the server rule |

## BR-4 Sets and targets

Custom limits, mode rest, setup choices per mode, set tracker, next set (server + outbox), summary text.

| Rule ID | Conditions (inputs) | Expected result | Actual result | Pass/Fail | Test (file::name) |
|---|---|---|---|---|---|
| BR-4.1 | custom 1 set × 5 reps | true | true | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.2 | custom 5 sets × 50 reps | true | true | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.3 | custom 0 sets | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.4 | custom 6 sets | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.5 | custom 4 reps | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.6 | custom 51 reps | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.7 | custom rest, Gym | 90 | 90 | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.8 | custom rest, Athlete | 60 | 60 | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.9 | choices: Gym, exercise in today's plan | {"options":["plan","custom"],"active":"plan"} | {"options":["plan","custom"],"active":"plan"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.10 | choices: Gym, not in plan | {"options":["custom"],"active":"custom"} | {"options":["custom"],"active":"custom"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.11 | choices: Gym with a stored "challenge" choice (never offered) | {"options":["custom"],"active":"custom"} | {"options":["custom"],"active":"custom"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.12 | choices: Athlete, in plan | {"options":["plan","challenge","custom"],"active":"plan"} | {"options":["plan","challenge","custom"],"active":"plan"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.13 | choices: Athlete, not in plan | {"options":["challenge","custom"],"active":"custom"} | {"options":["challenge","custom"],"active":"custom"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.14 | tracker 10 reps: 9th valid rep | [] | [] | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.15 | tracker 10 reps: 10th valid rep | ["set_complete"] | ["set_complete"] | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.16 | tracker: an 11th rep after the target — reps shown | 10 | 10 | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.17 | tracker: 2 s after set_complete | ["finish"] | ["finish"] | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.18 | tracker: later update (finish only once) | [] | [] | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.19 | next set: server 1 done + outbox Set 2 reached | {"next_set":3,"sets_done":2,"done":false} | {"next_set":3,"sets_done":2,"done":false} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.20 | next set: server 2 done + outbox Set 3 reached | {"next_set":null,"done":true} | {"next_set":null,"done":true} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.21 | next set: outbox Set 1 not reached | 1 | 1 | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.22 | next set: outbox Set 1 reached on another day | 1 | 1 | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.23 | next set: outbox Set 1 reached with other custom values (3 × 12) | 1 | 1 | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.24 | summary: Set 2 of 3 not reached | {"kind":"repeat","nextSet":2} | {"kind":"repeat","nextSet":2} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.25 | summary: Set 2 of 3 reached (rest 90 s) | {"kind":"next","nextSet":3,"detail":"Next: Set 3 (rest 90 s recommended)"} | {"kind":"next","nextSet":3,"detail":"Next: Set 3 (rest 90 s recommended)"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |
| BR-4.26 | summary: Set 3 of 3 reached | {"kind":"done","nextSet":null} | {"kind":"done","nextSet":null} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-4 sets, targets, setup choices, tracker, next set, summary |

## BR-5 Session outcomes

Every rule of sessionOutcome(), in the order the code applies them.

| Rule ID | Conditions (inputs) | Expected result | Actual result | Pass/Fail | Test (file::name) |
|---|---|---|---|---|---|
| BR-5.1 | 0 attempts, body out of frame 51 % of a 30 s session | {"outcome":"no_movement","reason":"out_of_frame"} | {"outcome":"no_movement","reason":"out_of_frame"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.2 | 0 attempts, out of frame exactly 50 %, 30 s still | {"outcome":"no_movement","reason":"still"} | {"outcome":"no_movement","reason":"still"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.3 | active 19 s, 3 valid | {"outcome":"too_short","reason":null} | {"outcome":"too_short","reason":null} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.4 | active 20 s, 3 valid | completed | completed | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.5 | posture analysis, score 70 | {"outcome":"completed","reason":null} | {"outcome":"completed","reason":null} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.6 | posture analysis, no score | {"outcome":"no_movement","reason":"out_of_frame"} | {"outcome":"no_movement","reason":"out_of_frame"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.7 | 1 valid rep, score 80 | {"outcome":"completed","reason":null} | {"outcome":"completed","reason":null} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.8 | 1 valid rep, score 59 | {"outcome":"completed","reason":"low_score"} | {"outcome":"completed","reason":"low_score"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.9 | 1 valid rep, score 60 | {"outcome":"completed","reason":null} | {"outcome":"completed","reason":null} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.10 | 0 valid, different movement 51 % of active time | {"outcome":"wrong_exercise","reason":null} | {"outcome":"wrong_exercise","reason":null} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.11 | 0 valid, 5 attempts, different movement 50 % | {"outcome":"needs_work","reason":"no_valid_reps"} | {"outcome":"needs_work","reason":"no_valid_reps"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.12 | 0 attempts, moving 24 % of frames | {"outcome":"no_movement","reason":"still"} | {"outcome":"no_movement","reason":"still"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.13 | 0 attempts, moving 25 % of frames | {"outcome":"wrong_exercise","reason":"no_attempts"} | {"outcome":"wrong_exercise","reason":"no_attempts"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |
| BR-5.14 | 5 attempts, 0 valid, no mismatch | {"outcome":"needs_work","reason":"no_valid_reps"} | {"outcome":"needs_work","reason":"no_valid_reps"} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-5 session outcomes |

## BR-6 Modes and plan

Week volumes and rest per mode and fitness level, Gym without the 60-s challenge, week unlock, Athlete metrics thresholds.

| Rule ID | Conditions (inputs) | Expected result | Actual result | Pass/Fail | Test (file::name) |
|---|---|---|---|---|---|
| BR-6.1 | gym beginner: week 1 / week 4 volume, rest; weekly volume never drops | {"week1":"3 × 8","week4":"4 × 12","rest_s":90,"grows":true} | {"week1":"3 × 8","week4":"4 × 12","rest_s":90,"grows":true} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.2 | gym intermediate: week 1 / week 4 volume, rest; weekly volume never drops | {"week1":"3 × 12","week4":"5 × 12","rest_s":90,"grows":true} | {"week1":"3 × 12","week4":"5 × 12","rest_s":90,"grows":true} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.3 | gym advanced: week 1 / week 4 volume, rest; weekly volume never drops | {"week1":"4 × 15","week4":"5 × 15","rest_s":120,"grows":true} | {"week1":"4 × 15","week4":"5 × 15","rest_s":120,"grows":true} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.4 | athlete beginner: week 1 / week 4 volume, rest; weekly volume never drops | {"week1":"3 × 10","week4":"4 × 15","rest_s":60,"grows":true} | {"week1":"3 × 10","week4":"4 × 15","rest_s":60,"grows":true} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.5 | athlete intermediate: week 1 / week 4 volume, rest; weekly volume never drops | {"week1":"3 × 15","week4":"5 × 20","rest_s":45,"grows":true} | {"week1":"3 × 15","week4":"5 × 20","rest_s":45,"grows":true} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.6 | athlete advanced: week 1 / week 4 volume, rest; weekly volume never drops | {"week1":"4 × 20","week4":"5 × 30","rest_s":30,"grows":true} | {"week1":"4 × 20","week4":"5 × 30","rest_s":30,"grows":true} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.7 | beginner: Athlete week-1 reps > Gym week-1 reps, Athlete rest < Gym rest | true | true | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.8 | intermediate: Athlete week-1 reps > Gym week-1 reps, Athlete rest < Gym rest | true | true | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.9 | advanced: Athlete week-1 reps > Gym week-1 reps, Athlete rest < Gym rest | true | true | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.10 | Gym plan rest within the documented 90–120 s (CLAUDE.md "Training Modes") | true | true | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.11 | Athlete plan rest within the documented 20–45 s (CLAUDE.md "Training Modes") | true | false | Fail (D-19) | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.12 | Gym never offers "Max reps in 60 s" (with or without a plan) | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.13 | 3-day plan, 2 days fully done | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.14 | 3-day plan, 2 full days + 1 day with one exercise partial | false | false | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.15 | 3-day plan, 3 days fully done → week 1 unlocks week 2 | {"advanced":true,"before":1,"after":2} | {"advanced":true,"before":1,"after":2} | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.16 | week 4 completed → cycles to week 1 | 1 | 1 | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 modes, plan volumes, rest, week unlock |
| BR-6.A1 | reps per minute: 30 valid in 60 s active | 30 | 30 | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 athlete metrics thresholds |
| BR-6.A2 | reps per minute: 0 s active | null | null | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 athlete metrics thresholds |
| BR-6.A3 | consistency: 2 reps (needs ≥ 3) | null | null | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 athlete metrics thresholds |
| BR-6.A4 | consistency: 100, 100, 111 (111 outside ±10 % of the median) | 67 | 67 | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 athlete metrics thresholds |
| BR-6.A5 | fatigue: 5 reps (needs ≥ 6) | null | null | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 athlete metrics thresholds |
| BR-6.A6 | fatigue: first third 90, last third 80.1 (drop 9.9) | null | null | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 athlete metrics thresholds |
| BR-6.A7 | fatigue: first third 90, last third 80 (drop 10) | Your form dropped in the last reps; rest longer between sets. | Your form dropped in the last reps; rest longer between sets. | Pass | motionforge-frontend/tests/business-rules.test.mjs::BR-6 athlete metrics thresholds |

## BR-7 Badges and weekly challenges

Each badge at target − 1 / at target / condition lost; 3 challenges per week, Monday weeks, 60 % targets for new users, no repeat, no hidden exercises.

| Rule ID | Conditions (inputs) | Expected result | Actual result | Pass/Fail | Test (file::name) |
|---|---|---|---|---|---|
| BR-7.1a | first_session: target − 1 | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.1b | first_session: at target | True | True | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.2a | perfect_form: target − 1 | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.2b | perfect_form: at target | True | True | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.3a | ten_sessions: target − 1 | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.3b | ten_sessions: at target | True | True | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.4a | no_knee_valgus: target − 1 | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.4b | no_knee_valgus: at target | True | True | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.5a | streak_master: target − 1 | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.5b | streak_master: at target | True | True | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.6a | form_master: target − 1 | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.6b | form_master: at target | True | True | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.7a | week_warrior: target − 1 | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.7b | week_warrior: at target | True | True | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.8a | century: target − 1 | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.8b | century: at target | True | True | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.9a | all_rounder: target − 1 | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.9b | all_rounder: at target | True | True | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.10 | perfect_form: score 99 but only 4 valid reps | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.11 | form_master: 6 above 85, one at 85.0, then 1 above (run resets) | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.12 | all_rounder: 4 selectable + deadlift + hip thrust (hidden don't count) | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.13 | condition lost: century recomputed after its qualifying session is gone (99 left) | False | False | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.14 | 9 badges in the catalog | 9 | 9 | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_badges |
| BR-7.15 | assign_week: number of challenges | 3 | 3 | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.16 | assign_week: 1 exercise, 1 consistency, 1 quality / form | (True, True, True) | (True, True, True) | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.17 | same user + week → same challenges (deterministic) | True | True | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.18 | week_start of Sunday 2026-10-18 | 2026-10-12 | 2026-10-12 | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.19 | week_start of Monday 2026-10-12 | 2026-10-12 | 2026-10-12 | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.20 | new user (2 completed sessions) → targets × 0.6 | [6, 3, 18] | [6, 3, 18] | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.21 | 3 completed sessions → full targets | [10, 5, 30] | [10, 5, 30] | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.22 | 240 user-weeks: exact same set as last week | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.23 | 240 user-weeks with deadlift / hip thrust in the pool: hidden-exercise challenge assigned | 0 | 0 | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.24 | pool only deadlift + hip thrust → falls back to squat | squat | squat | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.25 | deep_pushups_20: 19 valid push-ups | (19, False) | (19, False) | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.26 | deep_pushups_20: 20 valid push-ups | (20, True) | (20, True) | Pass | motionforge-backend/tests/test_business_rules.py::test_br7_challenges |
| BR-7.R1 | first badge earned over 3 sessions | one badge event (first_session, 100 XP) | existing test passed (run 2026-10-17) | Pass | motionforge-backend/tests/test_gamification.py::test_badge_awarded_once_with_its_xp |
| BR-7.R2 | qualifying session deleted | XP revoked, badge and challenge revoked | existing test passed (run 2026-10-17) | Pass | motionforge-backend/tests/test_gamification.py::test_delete_revokes_xp_badges_and_challenge |
| BR-7.R3 | session at 00:30 Monday Karachi time | counts in the new local week | existing test passed (run 2026-10-17) | Pass | motionforge-backend/tests/test_gamification.py::test_week_boundary_is_local_karachi |
| BR-7.R4 | challenge completed, week ends | XP once; unfinished → expired | existing test passed (run 2026-10-17) | Pass | motionforge-backend/tests/test_gamification.py::test_challenge_completion_awards_once_and_expires_after_the_week |

## BR-8 Privacy and integrity

Raw-pose keys rejected (422); idempotent save; hidden users off the leaderboard.

| Rule ID | Conditions (inputs) | Expected result | Actual result | Pass/Fail | Test (file::name) |
|---|---|---|---|---|---|
| BR-8.1 | record with key 'landmarks' | 422 | 422 | Pass | motionforge-backend/tests/test_business_rules.py::test_br8_raw_pose_guard |
| BR-8.2 | record with key 'keypoints' | 422 | 422 | Pass | motionforge-backend/tests/test_business_rules.py::test_br8_raw_pose_guard |
| BR-8.3 | record with key 'frames' | 422 | 422 | Pass | motionforge-backend/tests/test_business_rules.py::test_br8_raw_pose_guard |
| BR-8.4 | record with key 'video' | 422 | 422 | Pass | motionforge-backend/tests/test_business_rules.py::test_br8_raw_pose_guard |
| BR-8.5 | record with key 'image' | 422 | 422 | Pass | motionforge-backend/tests/test_business_rules.py::test_br8_raw_pose_guard |
| BR-8.6 | record with key 'pixel_data' | 422 | 422 | Pass | motionforge-backend/tests/test_business_rules.py::test_br8_raw_pose_guard |
| BR-8.7 | key nested in reps[0] ('world_landmark') | 422 | 422 | Pass | motionforge-backend/tests/test_business_rules.py::test_br8_raw_pose_guard |
| BR-8.8 | key in mixed case ('VideoBlob') | 422 | 422 | Pass | motionforge-backend/tests/test_business_rules.py::test_br8_raw_pose_guard |
| BR-8.9 | normal session record keys only | 200 | 200 | Pass | motionforge-backend/tests/test_business_rules.py::test_br8_raw_pose_guard |
| BR-8.R1 | same client_session_id posted twice | 200, still one session | existing test passed (run 2026-10-17) | Pass | motionforge-backend/tests/test_sessions.py::test_complete_is_idempotent_on_client_session_id |
| BR-8.R2 | same session twice + backfill twice | XP awarded once | existing test passed (run 2026-10-17) | Pass | motionforge-backend/tests/test_gamification.py::test_same_session_twice_and_backfill_twice_award_once |
| BR-8.R3 | POST /sessions/complete with landmark-like fields | 422 | existing test passed (run 2026-10-17) | Pass | motionforge-backend/tests/test_sessions.py::test_landmark_like_fields_are_rejected |
| BR-8.R4 | user hidden from the leaderboard | not ranked, not shown to others | existing test passed (run 2026-10-17) | Pass | motionforge-backend/tests/test_gamification.py::test_leaderboard_privacy_ties_and_opt_out |
| BR-8.R5 | hidden user, every period | no rank in week / month / all | existing test passed (run 2026-10-17) | Pass | motionforge-backend/tests/test_e2e_oct14.py::test_hidden_user_has_no_rank_in_any_period_and_is_excluded_for_others |

## Summary

| Group | Rules | Pass | Fail | Not tested |
|---|---|---|---|---|
| BR-1 XP per session | 27 | 26 | 0 | 1 |
| BR-2 Levels and titles | 27 | 27 | 0 | 0 |
| BR-3 Session status (server, mirrored in the app) | 20 | 20 | 0 | 0 |
| BR-4 Sets and targets | 26 | 26 | 0 | 0 |
| BR-5 Session outcomes | 14 | 14 | 0 | 0 |
| BR-6 Modes and plan | 23 | 22 | 1 | 0 |
| BR-7 Badges and weekly challenges | 39 | 39 | 0 | 0 |
| BR-8 Privacy and integrity | 14 | 14 | 0 | 0 |
| **All** | 190 | 188 | 1 | 1 |

## Defects

- **D-19 (Low, Open)** — BR-6.11: Athlete plan rest for beginners is 60 s (`REST_SECONDS.athlete.beginner`), outside the documented Athlete rest of 20–45 s (CLAUDE.md "Training Modes"). Code and documentation disagree; not fixed (testing only).
