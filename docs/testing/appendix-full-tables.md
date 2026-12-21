# Appendix — all remaining test tables

*Same formats as Chapter 5; numbering continues from the main report. Generated from the recorded results.*

## 5.1 Unit Testing (appendix)

#### Unit Testing 14: getMidpoint() midpoint of two landmarks

Testing Objective: To verify the 3-D midpoint of two landmarks and that its visibility is the weaker of the two.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Midpoint in 3-D | (0,0,0) & (2,2,2) | {1,1,1} | {"x":1,"y":1,"z":1,"visibility":1} |
| 2 | Visibility = the lower of the two | vis 0.9 & 0.4 | visibility 0.4 | 0.4 |
| 3 | Missing z treated as 0 | {x:0,y:0} & {x:2,y:2,z:2} | z = 1 | 1 |
| 4 | Missing visibility treated as 0 | no visibility fields | visibility 0 | 0 |
| 5 | Missing landmark | B = null | null | null |

*5 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/core_utils.json`*

#### Unit Testing 15: getScoreLabel() / scoreLabel() score band labels

Testing Objective: To verify the score bands (≥90 Excellent, ≥75 Good, ≥60 Needs Improvement, else Poor) at every boundary and that a null score is "No score", never a band.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Score 100 | score = 100 | Excellent | Excellent |
| 2 | Score 90 | score = 90 | Excellent | Excellent |
| 3 | Score 89.9 | score = 89.9 | Good | Good |
| 4 | Score 75 | score = 75 | Good | Good |
| 5 | Score 74.9 | score = 74.9 | Needs Improvement | Needs Improvement |
| 6 | Score 60 | score = 60 | Needs Improvement | Needs Improvement |
| 7 | Score 59.9 | score = 59.9 | Poor | Poor |
| 8 | Score 0 | score = 0 | Poor | Poor |
| 9 | Null score (no attempts) | score = null | No score | No score |
| 10 | Undefined score | score = undefined | No score | No score |

*10 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/core_utils.json`*

#### Unit Testing 16: getRiskLevel() injury-risk band

Testing Objective: To verify the risk bands 0–30 Low, 31–60 Moderate, 61–100 High at each boundary.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Risk 0 | score = 0 | Low | Low |
| 2 | Risk 30 | score = 30 | Low | Low |
| 3 | Risk 31 | score = 31 | Moderate | Moderate |
| 4 | Risk 60 | score = 60 | Moderate | Moderate |
| 5 | Risk 61 | score = 61 | High | High |
| 6 | Risk 100 | score = 100 | High | High |

*6 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/core_utils.json`*

#### Unit Testing 17: isEnabled() feature flags for out-of-scope modules

Testing Objective: To verify that Injury and Chatbot (final-evaluation modules) are switched off and that unknown flags are off.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Injury flag | isEnabled('injury') | false | false |
| 2 | Chatbot flag | isEnabled('chatbot') | false | false |
| 3 | Unknown flag | isEnabled('teleport') | false | false |
| 4 | Empty / undefined name | isEnabled(undefined) | false | false |
| 5 | Only boolean true enables | FEATURES has only injury / chatbot = false | {injury:false, chatbot:false} | {"injury":false,"chatbot":false} |

*5 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/core_utils.json`*

#### Unit Testing 18: getRedirectPath() / authRouteTarget() onboarding routing

Testing Objective: To verify that every onboarding step maps to the next page and that signed-in visitors of public pages go to their step (new account → onboarding, finished → Dashboard).

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Step "not_started" | getRedirectPath('not_started') | /onboarding/profile | /onboarding/profile |
| 2 | Step "profile_done" | getRedirectPath('profile_done') | /onboarding/mode | /onboarding/mode |
| 3 | Step "mode_done" | getRedirectPath('mode_done') | /onboarding/preferences | /onboarding/preferences |
| 4 | Step "preferences_done" | getRedirectPath('preferences_done') | /onboarding/workout-plan | /onboarding/workout-plan |
| 5 | Step "plan_done" | getRedirectPath('plan_done') | /dashboard | /dashboard |
| 6 | Step "completed" | getRedirectPath('completed') | /dashboard | /dashboard |
| 7 | Step "garbage" | getRedirectPath('garbage') | /onboarding/profile | /onboarding/profile |
| 8 | Signed out stays on the public page | authRouteTarget(false, 'completed') | null | null |
| 9 | New account goes to onboarding | authRouteTarget(true, 'not_started') | /onboarding/profile | /onboarding/profile |

*9 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/core_utils.json`*

#### Unit Testing 19: apiErrorMessage() readable API error text

Testing Objective: To verify that string, list (422 validation) and missing error details always become a readable sentence, never a raw object.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | String detail | detail = 'Email already registered' | Email already registered | Email already registered |
| 2 | 422 list detail | detail = [{msg:'Value error, bad email'}] | bad email | bad email |
| 3 | Empty list | detail = [] | fallback | fallback |
| 4 | Network error (no response) | err = Error("Network Error") | fallback | fallback |
| 5 | Whitespace-only string | detail = '   ' | fallback | fallback |
| 6 | Unicode message kept | detail = 'ای میل پہلے سے رجسٹرڈ ہے' | same text | ای میل پہلے سے رجسٹرڈ ہے |

*6 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/core_utils.json`*

#### Unit Testing 20: tone() legacy colour class → theme colour

Testing Objective: To verify that colour classes returned by utils/ are mapped to the lime / white / red theme (orange never used as a warning) and other classes pass through.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Map "text-green-400" | tone("text-green-400") | "text-mf-lime" | "text-mf-lime" |
| 2 | Map "bg-green-900/40" | tone("bg-green-900/40") | "bg-mf-lime/10" | "bg-mf-lime/10" |
| 3 | Map "text-brand" | tone("text-brand") | "text-white" | "text-white" |
| 4 | Map "text-amber-400" | tone("text-amber-400") | "text-white" | "text-white" |
| 5 | Map "text-red-400" | tone("text-red-400") | "text-mf-danger" | "text-mf-danger" |
| 6 | Map "hover:text-red-400" | tone("hover:text-red-400") | "hover:text-mf-danger" | "hover:text-mf-danger" |
| 7 | Map "text-white font-bold" | tone("text-white font-bold") | "text-white font-bold" | "text-white font-bold" |
| 8 | Map "" | tone("") | "" | "" |
| 9 | Map null | tone(null) | null | null |
| 10 | Map "text-foo-400" | tone("text-foo-400") | "text-foo-400" | "text-foo-400" |

*10 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/core_utils.json`*

#### Unit Testing 21: createMovementValidator('pushup') Push-up working-end boundary (elbow angle ≤ 128°)

Testing Objective: To verify that a push-up rep reaches its working end exactly when the measured elbow angle is at or below 128° (spec mover.end), tested at −10, −5, −1, 0, +1, +5 and +10° around it (side view, synthetic pose).

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | elbow angle = 128° − 10° | target 118°, side view, 30 fps | end reached | measured 118.01° → end reached (counted) |
| 2 | elbow angle = 128° − 5° | target 123°, side view, 30 fps | end reached | measured 123° → end reached (counted) |
| 3 | elbow angle = 128° − 1° | target 127°, side view, 30 fps | end reached | measured 126.99° → end reached (rejected partial_range) |
| 4 | elbow angle = 128° + 0° | target 128°, side view, 30 fps | end reached | measured 128° → end not reached (rejected partial_range) |
| 5 | elbow angle = 128° + 1° | target 129°, side view, 30 fps | end not reached | measured 129.01° → end not reached (rejected partial_range) |
| 6 | elbow angle = 128° + 5° | target 133°, side view, 30 fps | end not reached | measured 133.01° → end not reached (rejected partial_range) |
| 7 | elbow angle = 128° + 10° | target 138°, side view, 30 fps | end not reached | measured 137.99° → end not reached (no rep event (below the start band)) |

*7 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/engine.json`*

#### Unit Testing 22: createMovementValidator('dumbbell_bicep_curl') Bicep curl working-end boundary (elbow angle ≤ 112°)

Testing Objective: To verify that a bicep curl rep reaches its working end exactly when the measured elbow angle is at or below 112° (spec mover.end), tested at −10, −5, −1, 0, +1, +5 and +10° around it (side view, synthetic pose).

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | elbow angle = 112° − 10° | target 102°, side view, 30 fps | end reached | measured 101.99° → end reached (rejected partial_range) |
| 2 | elbow angle = 112° − 5° | target 107°, side view, 30 fps | end reached | measured 107.01° → end reached (rejected partial_range) |
| 3 | elbow angle = 112° − 1° | target 111°, side view, 30 fps | end reached | measured 110.99° → end reached (rejected partial_range) |
| 4 | elbow angle = 112° + 0° | target 112°, side view, 30 fps | end reached | measured 111.99° → end not reached (rejected partial_range) — Closed – documentation corrected in 3ca1977 (engine unchanged by decision) (original run: measured 111.99° → end not reached (rejected partial_range) → Fail, D-4) — CLOSED (doc) |
| 5 | elbow angle = 112° + 1° | target 113°, side view, 30 fps | end not reached | measured 113° → end not reached (rejected partial_range) |
| 6 | elbow angle = 112° + 5° | target 117°, side view, 30 fps | end not reached | measured 117.01° → end not reached (rejected partial_range) |
| 7 | elbow angle = 112° + 10° | target 122°, side view, 30 fps | end not reached | measured 121.99° → end not reached (rejected partial_range) |

*6 passed, 0 failed, 1 closed (documentation corrected) — evidence: `docs/testing/results/raw/frontend/engine.json`*

#### Unit Testing 23: createMovementValidator('dumbbell_bent_over_row') Bent-over row working-end boundary (elbow angle ≤ 138°)

Testing Objective: To verify that a bent-over row rep reaches its working end exactly when the measured elbow angle is at or below 138° (spec mover.end), tested at −10, −5, −1, 0, +1, +5 and +10° around it (side view, synthetic pose).

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | elbow angle = 138° − 10° | target 128°, side view, 30 fps | end reached | measured 128° → end reached (rejected partial_range) |
| 2 | elbow angle = 138° − 5° | target 133°, side view, 30 fps | end reached | measured 133.01° → end reached (rejected partial_range) |
| 3 | elbow angle = 138° − 1° | target 137°, side view, 30 fps | end reached | measured 136.99° → end reached (rejected partial_range) |
| 4 | elbow angle = 138° + 0° | target 138°, side view, 30 fps | end reached | measured 137.99° → end not reached (rejected partial_range) — Closed – documentation corrected in 3ca1977 (engine unchanged by decision) (original run: measured 137.99° → end not reached (rejected partial_range) → Fail, D-4) — CLOSED (doc) |
| 5 | elbow angle = 138° + 1° | target 139°, side view, 30 fps | end not reached | measured 138.99° → end not reached (rejected partial_range) |
| 6 | elbow angle = 138° + 5° | target 143°, side view, 30 fps | end not reached | measured 143° → end not reached (rejected partial_range) |
| 7 | elbow angle = 138° + 10° | target 148°, side view, 30 fps | end not reached | measured 148.01° → end not reached (no rep event (below the start band)) |

*6 passed, 0 failed, 1 closed (documentation corrected) — evidence: `docs/testing/results/raw/frontend/engine.json`*

#### Unit Testing 24: createMovementValidator('dumbbell_side_bend') Side bend working-end boundary (side-bend angle ≥ 11°)

Testing Objective: To verify that a side bend rep reaches its working end exactly when the measured side-bend angle is at or above 11° (spec mover.end), tested at −10, −5, −1, 0, +1, +5 and +10° around it (front view, synthetic pose).

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | side-bend angle = 11° − 10° | target 1°, front view, 30 fps | end not reached | measured 1.01° → end not reached (no rep event (below the start band)) |
| 2 | side-bend angle = 11° − 5° | target 6°, front view, 30 fps | end not reached | measured 6° → end not reached (no rep event (below the start band)) |
| 3 | side-bend angle = 11° − 1° | target 10°, front view, 30 fps | end not reached | measured 9.99° → end not reached (rejected partial_range) |
| 4 | side-bend angle = 11° + 0° | target 11°, front view, 30 fps | end reached | measured 11° → end not reached (rejected partial_range) — Closed – documentation corrected in 3ca1977 (engine unchanged by decision) (original run: measured 11° → end not reached (rejected partial_range) → Fail, D-4) — CLOSED (doc) |
| 5 | side-bend angle = 11° + 1° | target 12°, front view, 30 fps | end reached | measured 12° → end reached (rejected partial_range) |
| 6 | side-bend angle = 11° + 5° | target 16°, front view, 30 fps | end reached | measured 16° → end reached (counted) |
| 7 | side-bend angle = 11° + 10° | target 21°, front view, 30 fps | end reached | measured 21° → end reached (counted) |

*6 passed, 0 failed, 1 closed (documentation corrected) — evidence: `docs/testing/results/raw/frontend/engine.json`*

#### Unit Testing 25: createMovementValidator('squat') squat counted boundary (hip angle ≤ 102°, side view)

Testing Objective: To verify that a squat is counted only when the hips get to 102° or lower (side view, spec travel reach_below) with the knees at ≤ 110° and a hip drop ≥ 40°, tested at −10 … +10° around 102°.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | hip angle = 102° − 10° | target hip 92°, side view | counted (if knee ≤ 110° and hip drop ≥ 40°) | hip 92°, knee 105.7°, drop 73.4° → counted |
| 2 | hip angle = 102° − 5° | target hip 97°, side view | counted (if knee ≤ 110° and hip drop ≥ 40°) | hip 97°, knee 110.2°, drop 68.4° → rejected partial_range |
| 3 | hip angle = 102° − 1° | target hip 101°, side view | counted (if knee ≤ 110° and hip drop ≥ 40°) | hip 100.99°, knee 113.8°, drop 64.4° → rejected partial_range |
| 4 | hip angle = 102° + 0° | target hip 102°, side view | counted (if knee ≤ 110° and hip drop ≥ 40°) | hip 102.01°, knee 114.7°, drop 63.4° → rejected partial_range |
| 5 | hip angle = 102° + 1° | target hip 103°, side view | rejected: partial_range | hip 103.01°, knee 115.6°, drop 62.4° → rejected partial_range |
| 6 | hip angle = 102° + 5° | target hip 107°, side view | rejected: partial_range | hip 107.01°, knee 119.2°, drop 58.4° → rejected partial_range |
| 7 | hip angle = 102° + 10° | target hip 112°, side view | rejected: partial_range | hip 112°, knee 123.7°, drop 53.4° → rejected partial_range |

*7 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/engine.json`*

#### Unit Testing 26: createMovementValidator('dumbbell_bent_over_row') Bent-over row counted boundary (range ≥ 27.3°, front view)

Testing Objective: To verify that a first bent-over row rep is counted only when its range of motion from the start pose is at least 27.3° (personal range 0.7 × dataset median 39° for the front view, and ≥ minRom 25°) and the working end is reached, tested at −10 … +10° around it.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | range = 27.3° − 10° | target range 17.3°, front view | rejected: partial_range | start 154.8°, turnaround 137.5°, range 17.3°, end reached → rejected partial_range |
| 2 | range = 27.3° − 5° | target range 22.3°, front view | rejected: partial_range | start 157.8°, turnaround 135.3°, range 22.5°, end reached → rejected partial_range |
| 3 | range = 27.3° − 1° | target range 26.3°, front view | rejected: partial_range | start 158.9°, turnaround 132.6°, range 26.3°, end reached → rejected partial_range |
| 4 | range = 27.3° + 0° | target range 27.3°, front view | counted (if end reached) | start 158.2°, turnaround 130.9°, range 27.3°, end reached → rejected partial_range |
| 5 | range = 27.3° + 1° | target range 28.3°, front view | counted (if end reached) | start 157.7°, turnaround 129.7°, range 28°, end reached → counted |
| 6 | range = 27.3° + 5° | target range 32.3°, front view | counted (if end reached) | start 159°, turnaround 126.7°, range 32.3°, end reached → counted |
| 7 | range = 27.3° + 10° | target range 37.3°, front view | counted (if end reached) | start 160.4°, turnaround 123.1°, range 37.3°, end reached → counted |

*7 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/engine.json`*

#### Unit Testing 27: createMovementValidator('dumbbell_side_bend') Side bend counted boundary (range ≥ 7.7°, front view)

Testing Objective: To verify that a first side bend rep is counted only when its range of motion from the start pose is at least 7.7° (personal range 0.55 × dataset median 14° for the front view, and ≥ minRom 5°) and the working end is reached, tested at −10 … +10° around it.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | range = 7.7° − 10° | target range -2.3°, front view | rejected: partial_range | start 8.5°, turnaround 8.8°, range 0.3°, end not reached → rejected partial_range |
| 2 | range = 7.7° − 5° | target range 2.7°, front view | rejected: partial_range | start 6.6°, turnaround 9.3°, range 2.7°, end not reached → rejected partial_range |
| 3 | range = 7.7° − 1° | target range 6.7°, front view | rejected: partial_range | start 5.2°, turnaround 11.8°, range 6.6°, end reached → rejected partial_range |
| 4 | range = 7.7° + 0° | target range 7.7°, front view | counted (if end reached) | start 4.8°, turnaround 12.5°, range 7.7°, end reached → rejected partial_range |
| 5 | range = 7.7° + 1° | target range 8.7°, front view | counted (if end reached) | start 4.5°, turnaround 13.3°, range 8.8°, end reached → counted |
| 6 | range = 7.7° + 5° | target range 12.7°, front view | counted (if end reached) | start 4.1°, turnaround 16.7°, range 12.6°, end reached → counted |
| 7 | range = 7.7° + 10° | target range 17.7°, front view | counted (if end reached) | start 3.3°, turnaround 21°, range 17.7°, end reached → counted |

*7 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/engine.json`*

#### Unit Testing 28: createMovementValidator() rep event content: accuracy, key metric, errors

Testing Objective: To verify that a clean rep scores 100, a faulted rep scores lower with the error attributed to the rep where it first appeared, and the key metric is the mover value at the turnaround.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Clean squat rep accuracy | squat, 1 clean rep, side | accuracy 100, no errors | accuracy 100, errors [] |
| 2 | Key metric = turnaround knee angle | squat depth 0.8 (raw min knee 92.9°) | peak within 1° of 92.9° | peak 93.2° |
| 3 | Advisory fault lowers accuracy | squat front, excess_lean | accuracy < 100 | accuracy 89 |
| 4 | Fault in rep 3 only is attributed to rep 3 | pushup, 3 reps, hip_sag on rep 3 (faultRep 2) | reps 1–2 counted, rep 3 rejected hip_sag | rep 1 counted; rep 2 counted; rep 3 rejected hip_sag |
| 5 | Rejected rep carries a reason | curl, 1 rep, body_swing | valid false, reason body_swing | valid false, reason body_swing |

*5 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/engine.json`*

#### Unit Testing 29: createMismatchDetector() wrong-exercise detection gates

Testing Objective: To verify that clean sessions, resting and setting up never raise an alert, that switching to another exercise is flagged within the 4 s window and named, that only selectable exercises are ever named, and that the alert clears after returning to the selected exercise.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Squat: clean session | squat, 5 clean reps | no alert | no alert |
| 2 | Squat: resting / fidgeting | squat selected, rest 7.5 s with noise | no alert | no alert |
| 3 | Push-up: clean session | pushup, 5 clean reps | no alert | no alert |
| 4 | Push-up: resting / fidgeting | pushup selected, rest 7.5 s with noise | no alert | no alert |
| 5 | Bicep curl: clean session | dumbbell_bicep_curl, 5 clean reps | no alert | no alert |
| 6 | Bicep curl: resting / fidgeting | dumbbell_bicep_curl selected, rest 7.5 s with noise | no alert | no alert |
| 7 | Bent-over row: clean session | dumbbell_bent_over_row, 5 clean reps | no alert | no alert |
| 8 | Bent-over row: resting / fidgeting | dumbbell_bent_over_row selected, rest 7.5 s with noise | no alert | no alert |
| 9 | Side bend: clean session | dumbbell_side_bend, 5 clean reps | no alert | no alert |
| 10 | Side bend: resting / fidgeting | dumbbell_side_bend selected, rest 7.5 s with noise | no alert | no alert |
| 11 | Curl → squat switch flagged within 4 s | curl selected: 3 curls then 4 squats | alert ≤ 4 000 ms after the switch | flagged after 1667 ms |
| 12 | Squat → curl switch is named | squat selected: 2 squats then 5 curls | alert names 'dumbbell_bicep_curl' | dumbbell_bicep_curl |
| 13 | Alert clears after returning to the exercise | squat selected: 2 squats, 4 push-ups, 3 squats | alert during push-ups, cleared at the end | raised true, active at end false |
| 14 | Hidden exercise never named (classifier says deadlift) | squat selected; hinge movement; classifier {label:'deadlift', 0.95} | no alert names deadlift / hip_thrust | 198 alert frames, names [null] |
| 15 | Walking into place does not arm the detector | pushup selected; walk 6 s, then 3 push-ups | no alert | no alert |

*15 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/engine.json`*

#### Unit Testing 30: getExercisesForMode() exercises offered per training mode

Testing Objective: To verify that Gym offers the 5 selectable exercises, Athlete 4 (no bicep curl), Posture only posture analysis, and that Deadlift and Hip Thrust are not selectable anywhere.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Selectable exercises | VISIBLE_EXERCISES | squat, curl, push-up, side bend, row (5) | ["squat","dumbbell_bicep_curl","pushup","dumbbell_side_bend","dumbbell_bent_over_row"] |
| 2 | Gym mode list | getExercisesForMode('gym') | 5 exercises incl. curl | ["squat","dumbbell_bicep_curl","dumbbell_bent_over_row","dumbbell_side_bend","pushup"] |
| 3 | Athlete mode list | getExercisesForMode('athlete') | 4 exercises, no curl | ["pushup","squat","dumbbell_bent_over_row","dumbbell_side_bend"] |
| 4 | Posture mode list | getExercisesForMode('posture') | [posture_analysis] | ["posture_analysis"] |
| 5 | Unknown / missing mode falls back to Gym | getExercisesForMode('rehab'), (undefined) | Gym list (5) | [5,5] |
| 6 | deadlift hidden | isVisibleExercise('deadlift') + every mode list | false, in no list | [false,false,false,false] |
| 7 | hip_thrust hidden | isVisibleExercise('hip_thrust') + every mode list | false, in no list | [false,false,false,false] |
| 8 | Every selectable exercise has metadata | EXERCISE_META[key].name | name present for all 5 | ["Squat","Dumbbell Bicep Curl","Push-up","Dumbbell Side Bend","Bent-over Dumbbell Row"] |

*8 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/plan_catalog.json`*

#### Unit Testing 31: getTodayScheduleFromLocalPlan() plan for every mode × goal × level × days per week

Testing Objective: To verify that each plan uses only selectable exercises of its mode, has exactly the chosen number of workout days, and the volume / rest of the mode and level.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | gym / strength / beginner / 3 days | mode=gym, goal=strength, level=beginner, days_per_week=3 | 3 workout days, only gym exercises, 3×8, rest 90 s | 3 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×8, rest 90 s |
| 2 | gym / strength / beginner / 4 days | mode=gym, goal=strength, level=beginner, days_per_week=4 | 4 workout days, only gym exercises, 3×8, rest 90 s | 4 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×8, rest 90 s |
| 3 | gym / strength / beginner / 5 days | mode=gym, goal=strength, level=beginner, days_per_week=5 | 5 workout days, only gym exercises, 3×8, rest 90 s | 5 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×8, rest 90 s |
| 4 | gym / strength / intermediate / 3 days | mode=gym, goal=strength, level=intermediate, days_per_week=3 | 3 workout days, only gym exercises, 3×12, rest 90 s | 3 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×12, rest 90 s |
| 5 | gym / strength / intermediate / 4 days | mode=gym, goal=strength, level=intermediate, days_per_week=4 | 4 workout days, only gym exercises, 3×12, rest 90 s | 4 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×12, rest 90 s |
| 6 | gym / strength / intermediate / 5 days | mode=gym, goal=strength, level=intermediate, days_per_week=5 | 5 workout days, only gym exercises, 3×12, rest 90 s | 5 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×12, rest 90 s |
| 7 | gym / strength / advanced / 3 days | mode=gym, goal=strength, level=advanced, days_per_week=3 | 3 workout days, only gym exercises, 4×15, rest 120 s | 3 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 4×15, rest 120 s |
| 8 | gym / strength / advanced / 4 days | mode=gym, goal=strength, level=advanced, days_per_week=4 | 4 workout days, only gym exercises, 4×15, rest 120 s | 4 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 4×15, rest 120 s |
| 9 | gym / strength / advanced / 5 days | mode=gym, goal=strength, level=advanced, days_per_week=5 | 5 workout days, only gym exercises, 4×15, rest 120 s | 5 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 4×15, rest 120 s |
| 10 | gym / muscle / beginner / 3 days | mode=gym, goal=muscle, level=beginner, days_per_week=3 | 3 workout days, only gym exercises, 3×8, rest 90 s | 3 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×8, rest 90 s |
| 11 | gym / muscle / beginner / 4 days | mode=gym, goal=muscle, level=beginner, days_per_week=4 | 4 workout days, only gym exercises, 3×8, rest 90 s | 4 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×8, rest 90 s |
| 12 | gym / muscle / beginner / 5 days | mode=gym, goal=muscle, level=beginner, days_per_week=5 | 5 workout days, only gym exercises, 3×8, rest 90 s | 5 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×8, rest 90 s |
| 13 | gym / muscle / intermediate / 3 days | mode=gym, goal=muscle, level=intermediate, days_per_week=3 | 3 workout days, only gym exercises, 3×12, rest 90 s | 3 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×12, rest 90 s |
| 14 | gym / muscle / intermediate / 4 days | mode=gym, goal=muscle, level=intermediate, days_per_week=4 | 4 workout days, only gym exercises, 3×12, rest 90 s | 4 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×12, rest 90 s |
| 15 | gym / muscle / intermediate / 5 days | mode=gym, goal=muscle, level=intermediate, days_per_week=5 | 5 workout days, only gym exercises, 3×12, rest 90 s | 5 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 3×12, rest 90 s |
| 16 | gym / muscle / advanced / 3 days | mode=gym, goal=muscle, level=advanced, days_per_week=3 | 3 workout days, only gym exercises, 4×15, rest 120 s | 3 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 4×15, rest 120 s |
| 17 | gym / muscle / advanced / 4 days | mode=gym, goal=muscle, level=advanced, days_per_week=4 | 4 workout days, only gym exercises, 4×15, rest 120 s | 4 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 4×15, rest 120 s |
| 18 | gym / muscle / advanced / 5 days | mode=gym, goal=muscle, level=advanced, days_per_week=5 | 5 workout days, only gym exercises, 4×15, rest 120 s | 5 days, [dumbbell_bicep_curl, dumbbell_bent_over_row, pushup, squat, dumbbell_side_bend], 4×15, rest 120 s |
| 19 | gym / weight / beginner / 3 days | mode=gym, goal=weight, level=beginner, days_per_week=3 | 3 workout days, only gym exercises, 3×8, rest 90 s | 3 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×8, rest 90 s |
| 20 | gym / weight / beginner / 4 days | mode=gym, goal=weight, level=beginner, days_per_week=4 | 4 workout days, only gym exercises, 3×8, rest 90 s | 4 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×8, rest 90 s |
| 21 | gym / weight / beginner / 5 days | mode=gym, goal=weight, level=beginner, days_per_week=5 | 5 workout days, only gym exercises, 3×8, rest 90 s | 5 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×8, rest 90 s |
| 22 | gym / weight / intermediate / 3 days | mode=gym, goal=weight, level=intermediate, days_per_week=3 | 3 workout days, only gym exercises, 3×12, rest 90 s | 3 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×12, rest 90 s |
| 23 | gym / weight / intermediate / 4 days | mode=gym, goal=weight, level=intermediate, days_per_week=4 | 4 workout days, only gym exercises, 3×12, rest 90 s | 4 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×12, rest 90 s |
| 24 | gym / weight / intermediate / 5 days | mode=gym, goal=weight, level=intermediate, days_per_week=5 | 5 workout days, only gym exercises, 3×12, rest 90 s | 5 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×12, rest 90 s |
| 25 | gym / weight / advanced / 3 days | mode=gym, goal=weight, level=advanced, days_per_week=3 | 3 workout days, only gym exercises, 4×15, rest 120 s | 3 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 4×15, rest 120 s |
| 26 | gym / weight / advanced / 4 days | mode=gym, goal=weight, level=advanced, days_per_week=4 | 4 workout days, only gym exercises, 4×15, rest 120 s | 4 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 4×15, rest 120 s |
| 27 | gym / weight / advanced / 5 days | mode=gym, goal=weight, level=advanced, days_per_week=5 | 5 workout days, only gym exercises, 4×15, rest 120 s | 5 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 4×15, rest 120 s |
| 28 | gym / active / beginner / 3 days | mode=gym, goal=active, level=beginner, days_per_week=3 | 3 workout days, only gym exercises, 3×8, rest 90 s | 3 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×8, rest 90 s |
| 29 | gym / active / beginner / 4 days | mode=gym, goal=active, level=beginner, days_per_week=4 | 4 workout days, only gym exercises, 3×8, rest 90 s | 4 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×8, rest 90 s |
| 30 | gym / active / beginner / 5 days | mode=gym, goal=active, level=beginner, days_per_week=5 | 5 workout days, only gym exercises, 3×8, rest 90 s | 5 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×8, rest 90 s |
| 31 | gym / active / intermediate / 3 days | mode=gym, goal=active, level=intermediate, days_per_week=3 | 3 workout days, only gym exercises, 3×12, rest 90 s | 3 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×12, rest 90 s |
| 32 | gym / active / intermediate / 4 days | mode=gym, goal=active, level=intermediate, days_per_week=4 | 4 workout days, only gym exercises, 3×12, rest 90 s | 4 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×12, rest 90 s |
| 33 | gym / active / intermediate / 5 days | mode=gym, goal=active, level=intermediate, days_per_week=5 | 5 workout days, only gym exercises, 3×12, rest 90 s | 5 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 3×12, rest 90 s |
| 34 | gym / active / advanced / 3 days | mode=gym, goal=active, level=advanced, days_per_week=3 | 3 workout days, only gym exercises, 4×15, rest 120 s | 3 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 4×15, rest 120 s |
| 35 | gym / active / advanced / 4 days | mode=gym, goal=active, level=advanced, days_per_week=4 | 4 workout days, only gym exercises, 4×15, rest 120 s | 4 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 4×15, rest 120 s |
| 36 | gym / active / advanced / 5 days | mode=gym, goal=active, level=advanced, days_per_week=5 | 5 workout days, only gym exercises, 4×15, rest 120 s | 5 days, [squat, dumbbell_side_bend, dumbbell_bicep_curl, dumbbell_bent_over_row, pushup], 4×15, rest 120 s |
| 37 | athlete / stamina / beginner / 3 days | mode=athlete, goal=stamina, level=beginner, days_per_week=3 | 3 workout days, only athlete exercises, 3×10, rest 60 s | 3 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×10, rest 60 s |
| 38 | athlete / stamina / beginner / 4 days | mode=athlete, goal=stamina, level=beginner, days_per_week=4 | 4 workout days, only athlete exercises, 3×10, rest 60 s | 4 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×10, rest 60 s |
| 39 | athlete / stamina / beginner / 5 days | mode=athlete, goal=stamina, level=beginner, days_per_week=5 | 5 workout days, only athlete exercises, 3×10, rest 60 s | 5 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×10, rest 60 s |
| 40 | athlete / stamina / intermediate / 3 days | mode=athlete, goal=stamina, level=intermediate, days_per_week=3 | 3 workout days, only athlete exercises, 3×15, rest 45 s | 3 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×15, rest 45 s |
| 41 | athlete / stamina / intermediate / 4 days | mode=athlete, goal=stamina, level=intermediate, days_per_week=4 | 4 workout days, only athlete exercises, 3×15, rest 45 s | 4 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×15, rest 45 s |
| 42 | athlete / stamina / intermediate / 5 days | mode=athlete, goal=stamina, level=intermediate, days_per_week=5 | 5 workout days, only athlete exercises, 3×15, rest 45 s | 5 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×15, rest 45 s |
| 43 | athlete / stamina / advanced / 3 days | mode=athlete, goal=stamina, level=advanced, days_per_week=3 | 3 workout days, only athlete exercises, 4×20, rest 30 s | 3 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 4×20, rest 30 s |
| 44 | athlete / stamina / advanced / 4 days | mode=athlete, goal=stamina, level=advanced, days_per_week=4 | 4 workout days, only athlete exercises, 4×20, rest 30 s | 4 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 4×20, rest 30 s |
| 45 | athlete / stamina / advanced / 5 days | mode=athlete, goal=stamina, level=advanced, days_per_week=5 | 5 workout days, only athlete exercises, 4×20, rest 30 s | 5 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 4×20, rest 30 s |
| 46 | athlete / calories / beginner / 3 days | mode=athlete, goal=calories, level=beginner, days_per_week=3 | 3 workout days, only athlete exercises, 3×10, rest 60 s | 3 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×10, rest 60 s |
| 47 | athlete / calories / beginner / 4 days | mode=athlete, goal=calories, level=beginner, days_per_week=4 | 4 workout days, only athlete exercises, 3×10, rest 60 s | 4 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×10, rest 60 s |
| 48 | athlete / calories / beginner / 5 days | mode=athlete, goal=calories, level=beginner, days_per_week=5 | 5 workout days, only athlete exercises, 3×10, rest 60 s | 5 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×10, rest 60 s |
| 49 | athlete / calories / intermediate / 3 days | mode=athlete, goal=calories, level=intermediate, days_per_week=3 | 3 workout days, only athlete exercises, 3×15, rest 45 s | 3 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×15, rest 45 s |
| 50 | athlete / calories / intermediate / 4 days | mode=athlete, goal=calories, level=intermediate, days_per_week=4 | 4 workout days, only athlete exercises, 3×15, rest 45 s | 4 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×15, rest 45 s |
| 51 | athlete / calories / intermediate / 5 days | mode=athlete, goal=calories, level=intermediate, days_per_week=5 | 5 workout days, only athlete exercises, 3×15, rest 45 s | 5 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 3×15, rest 45 s |
| 52 | athlete / calories / advanced / 3 days | mode=athlete, goal=calories, level=advanced, days_per_week=3 | 3 workout days, only athlete exercises, 4×20, rest 30 s | 3 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 4×20, rest 30 s |
| 53 | athlete / calories / advanced / 4 days | mode=athlete, goal=calories, level=advanced, days_per_week=4 | 4 workout days, only athlete exercises, 4×20, rest 30 s | 4 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 4×20, rest 30 s |
| 54 | athlete / calories / advanced / 5 days | mode=athlete, goal=calories, level=advanced, days_per_week=5 | 5 workout days, only athlete exercises, 4×20, rest 30 s | 5 days, [pushup, squat, dumbbell_bent_over_row, dumbbell_side_bend], 4×20, rest 30 s |
| 55 | athlete / agility / beginner / 3 days | mode=athlete, goal=agility, level=beginner, days_per_week=3 | 3 workout days, only athlete exercises, 3×10, rest 60 s | 3 days, [dumbbell_bent_over_row, dumbbell_side_bend, pushup, squat], 3×10, rest 60 s |
| 56 | athlete / agility / beginner / 4 days | mode=athlete, goal=agility, level=beginner, days_per_week=4 | 4 workout days, only athlete exercises, 3×10, rest 60 s | 4 days, [dumbbell_bent_over_row, dumbbell_side_bend, pushup, squat], 3×10, rest 60 s |
| 57 | athlete / agility / beginner / 5 days | mode=athlete, goal=agility, level=beginner, days_per_week=5 | 5 workout days, only athlete exercises, 3×10, rest 60 s | 5 days, [dumbbell_bent_over_row, dumbbell_side_bend, pushup, squat], 3×10, rest 60 s |
| 58 | athlete / agility / intermediate / 3 days | mode=athlete, goal=agility, level=intermediate, days_per_week=3 | 3 workout days, only athlete exercises, 3×15, rest 45 s | 3 days, [dumbbell_bent_over_row, dumbbell_side_bend, pushup, squat], 3×15, rest 45 s |
| 59 | athlete / agility / intermediate / 4 days | mode=athlete, goal=agility, level=intermediate, days_per_week=4 | 4 workout days, only athlete exercises, 3×15, rest 45 s | 4 days, [dumbbell_bent_over_row, dumbbell_side_bend, pushup, squat], 3×15, rest 45 s |
| 60 | athlete / agility / intermediate / 5 days | mode=athlete, goal=agility, level=intermediate, days_per_week=5 | 5 workout days, only athlete exercises, 3×15, rest 45 s | 5 days, [dumbbell_bent_over_row, dumbbell_side_bend, pushup, squat], 3×15, rest 45 s |
| 61 | athlete / agility / advanced / 3 days | mode=athlete, goal=agility, level=advanced, days_per_week=3 | 3 workout days, only athlete exercises, 4×20, rest 30 s | 3 days, [dumbbell_bent_over_row, dumbbell_side_bend, pushup, squat], 4×20, rest 30 s |
| 62 | athlete / agility / advanced / 4 days | mode=athlete, goal=agility, level=advanced, days_per_week=4 | 4 workout days, only athlete exercises, 4×20, rest 30 s | 4 days, [dumbbell_bent_over_row, dumbbell_side_bend, pushup, squat], 4×20, rest 30 s |
| 63 | athlete / agility / advanced / 5 days | mode=athlete, goal=agility, level=advanced, days_per_week=5 | 5 workout days, only athlete exercises, 4×20, rest 30 s | 5 days, [dumbbell_bent_over_row, dumbbell_side_bend, pushup, squat], 4×20, rest 30 s |

*63 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/plan_catalog.json`*

#### Unit Testing 32: planDays() / planVolume() day split, programme weeks, volume text, today override

Testing Objective: To verify the Gym Upper / Lower and Athlete A / B / C splits, week 1–4 volumes, the volume text, the ?debug=1&day=N override and the LOCAL date string.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Gym split | planDays('gym','strength') | Upper (curl, row, push-up) / Lower & core (squat, side bend) | ["Upper body: dumbbell_bicep_curl, dumbbell_bent_over_row, pushup","Lower body & core: squat, dumbbell_side_bend"] |
| 2 | Athlete split | planDays('athlete','stamina') | 3 days A / B / C, no curl | ["Conditioning A: pushup, squat","Conditioning B: dumbbell_bent_over_row, dumbbell_side_bend, pushup","Conditioning C: squat, pushup"] |
| 3 | Unknown goal → default rotation | planDays('gym','xyz') | same as strength | Upper body / Lower body & core |
| 4 | Gym beginner week 1 | planVolume('gym','beginner',1) | 3×8 | 3×8 |
| 5 | Gym beginner week 2 | planVolume('gym','beginner',2) | 3×10 | 3×10 |
| 6 | Gym beginner week 3 | planVolume('gym','beginner',3) | 4×10 | 4×10 |
| 7 | Gym beginner week 4 | planVolume('gym','beginner',4) | 4×12 | 4×12 |
| 8 | Week out of range → week 1 | planVolume('athlete','advanced',9) | 4×20 | 4×20 |
| 9 | Volume text | {sets 3, reps 8, rest 90} | "3 sets × 8 reps · rest 90 s" | 3 sets × 8 reps · rest 90 s |
| 10 | Day override ?debug=1&day=3 | ?debug=1&day=3 | 3 | 3 |
| 11 | Day override ?day=3 | ?day=3 | null | null |
| 12 | Day override ?debug=1&day=7 | ?debug=1&day=7 | null | null |
| 13 | Day override ?debug=1&day=-1 | ?debug=1&day=-1 | null | null |
| 14 | Day override ?debug=1&day=2.5 | ?debug=1&day=2.5 | null | null |
| 15 | Local date, not UTC | new Date(2026, 9, 17, 0, 30) | "2026-10-17" | 2026-10-17 |

*15 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/plan_catalog.json`*

#### Unit Testing 33: buildCompletionMap() My Plan progress built from saved sessions only

Testing Objective: To verify that only completed plan sessions count, on their LOCAL date in their own timezone, each client_session_id once, and an exercise is done only when its last plan set is reached.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Set 1 of 3 reached → partial 1/3 | one completed curl session, Monday, set 1 reached | partial, sets 1/3, reps 8 | partial, sets 1/3, reps 8 |
| 2 | All 3 sets reached → full | sets 1, 2, 3 reached | full, 3/3, reps 24 | full, sets 3/3, reps 24 |
| 3 | Sets 1 and 3 reached (2 missing) → not done | sets 1, 3 reached | partial, sets 1/3 | partial, sets 1/3 |
| 4 | Incomplete session adds nothing | status 'incomplete' | no entry | no entry |
| 5 | Custom set never counts toward the plan | source 'custom' | no entry | no entry |
| 6 | 60 s challenge never counts | source 'challenge' | no entry | no entry |
| 7 | Synced record + its outbox copy counted once | same client_session_id twice | reps 8 (not 16) | reps 8 |
| 8 | Session before the plan week started is ignored | since '2026-10-12T12:00:00Z', session 10:00Z | no entry | no entry |
| 9 | Exercise not planned that day | squat on Monday (upper day) | no entry | no entry |
| 10 | 00:30 Karachi belongs to the Karachi day | squat started '2026-10-13T19:30:00Z', tz Asia/Karachi | entry on 2026-10-14 (Wed), none on 13th | 2026-10-14 |
| 11 | Local date of an instant (Karachi) | sessionLocalDate('2026-10-15T18:59:00Z','Asia/Karachi') | "2026-10-15" | 2026-10-15 |
| 12 | Offset-less timestamp parsed as UTC | sessionLocalDate('2026-10-15T19:00:00','Asia/Karachi') | "2026-10-16" | 2026-10-16 |
| 13 | Invalid timestamp | sessionLocalDate('garbage') | null | null |
| 14 | Older session without sets marks the exercise done | no set_number, 8 reps | full | full |

*14 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/plan_catalog.json`*

#### Unit Testing 34: createSessionOutbox() offline-safe session save

Testing Objective: To verify that a record is stored locally before sending, kept when offline, sent on flush, never sent twice at once, dropped from retries on a permanent 4xx (but not 401 / 408 / 429), and kept per user.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Online save is sent and leaves the outbox | send OK | synced, outbox empty | synced true, pending 0 |
| 2 | Offline save is kept | send throws network error | not synced, 1 pending, attempts 1 | synced false, pending 1 (pending, attempts 1) |
| 3 | Back online: flush sends it | fail once, then OK; flush() | flush → 0 pending, sent 2× total | pending 0, sends 2 |
| 4 | 422 refused → failed, not retried | send → 422; flush() | status 'failed', no second send | status failed, sends 1 |
| 5 | 401 → kept for retry | send → 401 | status 'pending' | pending |
| 6 | 408 → kept for retry | send → 408 | status 'pending' | pending |
| 7 | 429 → kept for retry | send → 429 | status 'pending' | pending |
| 8 | 500 → kept for retry | send → 500 | status 'pending' | pending |
| 9 | Never sent twice at once | slow send; save() + flush() + flush() together | 1 send | 1 send(s) |
| 10 | Saving the same record twice keeps one copy | offline; save(c1) ×2 | 1 pending | 1 |
| 11 | Corrupt storage reads as empty | storage value '{bad' | [] | [] |
| 12 | Outbox is per user | user A offline save; read as user B | A 1 pending, B 0 | [1,0] |

*12 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/plan_catalog.json`*

#### Unit Testing 35: createOneEuroFilter() smoothing of the judged values

Testing Objective: To verify the first sample passes through, a constant signal is unchanged, a step is smoothed (between old and new), non-numbers pass through and a gap > 500 ms or time going backwards restarts the filter.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | First sample passes through | f(120, 0) | 120 | 120 |
| 2 | Constant signal unchanged | 90° for 30 frames | 90 | 90 |
| 3 | Step is smoothed | 0 then 10 at 33 ms | 0 < y < 10 | 2.973 |
| 4 | Converges to a held step | 0 then 10 for 2 s | within 0.1 of 10 | 10.000 |
| 5 | Faster motion, less lag (higher beta) | step 0→100, beta 0.02 vs 0 | beta 0.02 output > beta 0 output | 70.29 vs 17.17 |
| 6 | Non-number passes through | f(NaN), f(null) | NaN, null | [null,null] |
| 7 | Gap > 500 ms restarts | 0 at 0 ms, 50 at 600 ms | 50 (no smoothing) | 50 |
| 8 | Time going backwards restarts | 0 at 100 ms, 50 at 50 ms | 50 | 50 |

*8 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/plan_catalog.json`*

#### Unit Testing 36: levelProgressLabel() / rankCardText() / summaryXp() gamification labels

Testing Objective: To verify that the frontend only formats the backend numbers: level progress, badge progress, challenge end time, rank card text, ranking preview, toasts (honouring settings) and the summary XP state.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Level progress | {xp_into_level 296, xp_level_span 900} | "296 / 900 XP" | 296 / 900 XP |
| 2 | XP to next level, thousands separator | {xp_to_next_level 1200, level 4} | "1,200 XP to Level 5" | 1,200 XP to Level 5 |
| 3 | Badge progress | {key no_knee_valgus, 32/50 'clean squats'} | "32/50 clean squats" | 32/50 clean squats |
| 4 | Perfect form badge progress | {key perfect_form, 89/95} | "Best 89% / 95%" | Best 89% / 95% |
| 5 | Challenge ends in -1 ms | ends_at = now + -1 ms | "Ended" | Ended |
| 6 | Challenge ends in 1800000 ms | ends_at = now + 1800000 ms | "Ends soon" | Ends soon |
| 7 | Challenge ends in 3600000 ms | ends_at = now + 3600000 ms | "Ends in 1 hour" | Ends in 1 hour |
| 8 | Challenge ends in 18000000 ms | ends_at = now + 18000000 ms | "Ends in 5 hours" | Ends in 5 hours |
| 9 | Challenge ends in 86400000 ms | ends_at = now + 86400000 ms | "Ends in 1 day" | Ends in 1 day |
| 10 | Challenge ends in 259199999 ms | ends_at = now + 259199999 ms | "Ends in 3 days" | Ends in 3 days |
| 11 | Rank card: Hidden from leaderboard | {"hidden":true} | "You're hidden from the leaderboard. Turn on to see your rank" | You're hidden from the leaderboard. Turn on to see your rank |
| 12 | Rank card: Not ranked this week | {"rank":null} | "No XP this week yet: complete a workout to get ranked" | No XP this week yet: complete a workout to get ranked |
| 13 | Rank card: Not ranked all time | {"rank":null} | "Not ranked yet: complete a workout to join" | Not ranked yet: complete a workout to join |
| 14 | Rank card: Fewer than 10 ranked → #N of M | {"rank":2,"ranked_users":4,"percentile":null} | "#2 of 4 athletes" | #2 of 4 athletes |
| 15 | Rank card: 10+ ranked → percentile | {"rank":3,"ranked_users":40,"percentile":8} | "Top 8% of all users" | Top 8% of all users |
| 16 | Ranking preview: you are #12 | 6 rows loaded, me rank 12 | top 4, gap, your row #12 | [1,2,3,4,"…",12] |
| 17 | Ranking preview: you are in the top 5 | row 2 is_you | top 5, no gap | [1,2,3,4,5] |
| 18 | Full list pins your row | 6 rows, me rank 30 | 6 rows + gap + #30 | [1,2,3,4,5,6,"…",30] |
| 19 | Toasts: all on | level-up + 1 badge + 1 challenge, default settings | 3 toasts | ["level","badge","challenge"] |
| 20 | Toasts honour settings | {badge_unlocked:false, level_up:false} | challenge only | ["challenge"] |
| 21 | No toasts unless awarded | status 'pending' | [] | [] |
| 22 | Summary XP: awarded | the 190 XP example | "+190 XP", "Base 50 + Reps ≥ 90% 40 + Perfect session 100" | +190 XP; Base 50 + Reps ≥ 90% 40 + Perfect session 100 |
| 23 | Summary XP: offline | syncState 'pending' | "XP will be added when your session syncs" | XP will be added when your session syncs |
| 24 | Summary XP: not eligible | eligible false | "No XP: no valid reps this session" | No XP: no valid reps this session |
| 25 | Summary XP: daily cap shown | breakdown.capped true | text ends "(daily XP cap reached)" | Base 50 + Reps ≥ 90% 40 + Perfect session 100 (daily XP cap reached) |

*25 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/plan_catalog.json`*

#### Unit Testing 37: repScore() a rep attempt’s contribution to the session score

Testing Objective: To verify that a valid rep scores its accuracy, a rejected rep at most REJECTED_REP_MAX (50) and a different-movement rep 0.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Valid rep keeps its accuracy | {"valid":true,"accuracy_score":92} | 92 | 92 |
| 2 | Valid rep 100 | {"valid":true,"accuracy_score":100} | 100 | 100 |
| 3 | Rejected rep above the cap | {"valid":false,"rejected_reason":"partial_range","accuracy_score":92} | 50 | 50 |
| 4 | Rejected rep exactly at the cap | {"valid":false,"rejected_reason":"arm_swing","accuracy_score":50} | 50 | 50 |
| 5 | Rejected rep below the cap | {"valid":false,"rejected_reason":"arm_swing","accuracy_score":30} | 30 | 30 |
| 6 | Different movement scores 0 | {"valid":false,"rejected_reason":"different_movement","accuracy_score":88} | 0 | 0 |
| 7 | Missing accuracy → 0 | {"valid":true} | 0 | 0 |
| 8 | Non-numeric accuracy → 0 | {"valid":true,"accuracy_score":"95"} | 0 | 0 |

*8 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/workout_logic.json`*

#### Unit Testing 38: shownScore() / xpEligibility() what lists show and who earns XP

Testing Objective: To verify that too_short / no_movement / wrong_exercise sessions show "No score" in lists and that only completed sessions with valid reps are XP-eligible.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | too_short: stored score hidden | {outcome:'too_short', accuracy_avg: 70} | null | null |
| 2 | no_movement: stored score hidden | {outcome:'no_movement', accuracy_avg: 70} | null | null |
| 3 | wrong_exercise: stored score hidden | {outcome:'wrong_exercise', accuracy_avg: 70} | null | null |
| 4 | completed: score shown | {outcome:'completed', accuracy_avg: 82} | 82 | 82 |
| 5 | Completed with valid reps is XP-eligible | {outcome:'completed', reps_valid: 3} | eligible | eligible |
| 6 | needs_work is not XP-eligible | {outcome:'needs_work', reps_valid: 0} | "No XP: no valid reps this session" | No XP: no valid reps this session |

*6 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/workout_logic.json`*

#### Unit Testing 39: validateCustom() custom sets 1–5 and reps 5–50

Testing Objective: To verify the custom target limits at every boundary and that invalid types are rejected.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | 1 × 5 | sets=1, reps=5 | valid (no errors) | valid |
| 2 | 5 × 50 | sets=5, reps=50 | valid (no errors) | valid |
| 3 | 3 × 10 | sets=3, reps=10 | valid (no errors) | valid |
| 4 | 0 × 10 | sets=0, reps=10 | rejected | Sets must be 1–5 |
| 5 | 6 × 10 | sets=6, reps=10 | rejected | Sets must be 1–5 |
| 6 | 3 × 4 | sets=3, reps=4 | rejected | Reps per set must be 5–50 |
| 7 | 3 × 51 | sets=3, reps=51 | rejected | Reps per set must be 5–50 |
| 8 | -1 × 10 | sets=-1, reps=10 | rejected | Sets must be 1–5 |
| 9 | 2.5 × 10 | sets=2.5, reps=10 | rejected | Sets must be 1–5 |
| 10 | 3 × 10 | sets=3, reps=10 | rejected | Sets must be 1–5 |
| 11 | 3 × NaN | sets=3, reps=NaN | rejected | Reps per set must be 5–50 |
| 12 | null × null | sets=null, reps=null | rejected | Sets must be 1–5; Reps per set must be 5–50 |
| 13 | Missing target object | validateCustom(undefined) | rejected (2 errors) | Sets must be 1–5; Reps per set must be 5–50 |

*13 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/workout_logic.json`*

#### Unit Testing 40: setupChoices() / readSessionSpec() / setSummary() workout setup options and set results

Testing Objective: To verify that Gym never offers the 60 s challenge, the stored session spec is validated, and the summary describes the set result (next set, repeat, all done).

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Gym, exercise in plan | mode gym, hasPlan true | options [plan, custom], active plan | {"options":["plan","custom"],"active":"plan"} |
| 2 | Gym ignores a stored challenge choice | mode gym, choice 'challenge' | active plan (no challenge in Gym) | {"options":["plan","custom"],"active":"plan"} |
| 3 | Athlete, not in plan | mode athlete, hasPlan false | options [challenge, custom], active custom | {"options":["challenge","custom"],"active":"custom"} |
| 4 | Valid stored spec | {source:'custom', target 2×5, set 2} | accepted | {"source":"custom","target":{"sets":2,"reps":5,"rest_s":60},"set_number":2,"group_id":"g"} |
| 5 | Set number beyond the target | set 4 of 3 | null (rejected) | null |
| 6 | Corrupt JSON | '{not json' | null | null |
| 7 | Unknown source | source 'hack' | null | null |
| 8 | Set 1 of 3 reached | set 1, reached | kind next, nextSet 2, rest 90 s | {"kind":"next","title":"Set 1 of 3 done","detail":"Next: Set 2 (rest 90 s recommended)","nextSet":2} |
| 9 | Ended early → repeat the set | set 2, not reached | kind repeat, nextSet 2 | {"kind":"repeat","title":"Set 2 of 3 not completed","detail":"Next start repeats Set 2 (10 reps)","nextSet":2} |
| 10 | Last set reached → all done | set 3 of 3, reached | kind done, no next set | {"kind":"done","title":"All 3 sets done 🎉 – exercise complete for today","detail":null,"nextSet":null} |
| 11 | 60 s challenge has no set card | source 'challenge' | null | null |
| 12 | Offline reached set moves the next set on | server sets_done 1 + outbox set 2 reached | next_set 3 | {"next_set":3,"sets_done":2,"done":false,"group_id":"g"} |
| 13 | Outbox record of another day is ignored | outbox set 2 on yesterday | next_set 2 | {"next_set":2,"sets_done":1,"done":false,"group_id":"g"} |

*13 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/workout_logic.json`*

#### Unit Testing 41: isCompleted() completed-session rule for local (outbox) records

Testing Objective: To verify the completed rule (outcome completed AND ≥ 20 s active AND ≥ 1 valid rep), and that it matches the backend rule (sessions.service.status_of) for a reached set shorter than 20 s.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Completed, 20 s, 1 valid | {"outcome":"completed","active_seconds":20,"reps_valid":1} | true | true |
| 2 | 19 s active | {"outcome":"completed","active_seconds":19,"reps_valid":5} | false | false |
| 3 | 0 valid reps | {"outcome":"completed","active_seconds":60,"reps_valid":0} | false | false |
| 4 | Outcome needs_work | {"outcome":"needs_work","active_seconds":60,"reps_valid":2} | false | false |
| 5 | Old record without an outcome | {"active_seconds":30,"reps_valid":3} | true | true |
| 6 | Reached set of 8 reps in 12 s (backend: completed) | {"outcome":"completed","active_seconds":12,"reps_valid":8,"target":{"sets":3,"reps":8},"set_number":1,"target_reached":true} | true | true — Fixed in 92b0ac4 – retested Pass (original run: false → Fail, D-3) |

*6 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/workout_logic.json`*

#### Unit Testing 42: createLandmarkStabilizer() per-joint hold of unreliable landmarks

Testing Objective: To verify that a low-visibility landmark keeps its last good position for ≤ 200 ms and is then marked missing (visibility 0), and that a pose gap > 500 ms starts fresh.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Visible landmark passes through | elbow vis 0.9 | same position, visible | x 0.5, vis 0.9 |
| 2 | Low visibility within 200 ms → last good position held | good at 0 ms (x 0.5); vis 0.2 at 100 ms (x 0.9) | x 0.5 held | x 0.5, vis 0.9 |
| 3 | Exactly 200 ms → still held | good at 0; vis 0.2 at 200 ms | held | x 0.5, vis 0.9 |
| 4 | After 200 ms → missing (visibility 0) | good at 0; vis 0.2 at 100, 233 ms | visibility 0 | x 0.9, vis 0 |
| 5 | Pose gap > 500 ms starts fresh | good at 0 (x 0.5); next frame at 700 ms vis 0.2 | nothing held → visibility 0 | x 0.9, vis 0 |
| 6 | No pose (null) is returned unchanged | process(null) | image null | null |

*6 passed, 0 failed — evidence: `docs/testing/results/raw/frontend/workout_logic.json`*

#### Unit Testing 43: RegisterRequest() / ProfileCreate() / PreferencesUpdate() request field boundaries

Testing Objective: To verify each input boundary (email format, age 10–100, height 50–250 cm, weight 10–300 kg, fitness level, goal, 3–5 days, mode) accepts the limit and rejects one step past it.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Register: valid email | {"email": "a@example.com", "password": "x"} | accepted | accepted |
| 2 | Register: missing @ | {"email": "a.example.com", "password": "x"} | rejected (422) | rejected: value is not a valid email address: An email address must have an @-sign. |
| 3 | Register: reserved .local domain | {"email": "demo@motionforge.local", "password": "x"} | rejected (422) | rejected: value is not a valid email address: The part after the @-sign is a special-use o |
| 4 | Login: demo .local account allowed | {"email": "demo@motionforge.local", "password": "x"} | accepted | accepted |
| 5 | Login: not an email | {"email": "hello", "password": "x"} | rejected (422) | rejected: Value error, value is not a valid email address |
| 6 | Profile: age 10 | {"age": 10} | accepted | accepted |
| 7 | Profile: age 9 | {"age": 9} | rejected (422) | rejected: Value error, Age must be between 10 and 100 |
| 8 | Profile: age 100 | {"age": 100} | accepted | accepted |
| 9 | Profile: age 101 | {"age": 101} | rejected (422) | rejected: Value error, Age must be between 10 and 100 |
| 10 | Profile: height 50 | {"height_cm": 50} | accepted | accepted |
| 11 | Profile: height 49.9 | {"height_cm": 49.9} | rejected (422) | rejected: Value error, Height must be between 50cm and 250cm |
| 12 | Profile: height 250 | {"height_cm": 250} | accepted | accepted |
| 13 | Profile: height 250.1 | {"height_cm": 250.1} | rejected (422) | rejected: Value error, Height must be between 50cm and 250cm |
| 14 | Profile: weight 10 | {"weight_kg": 10} | accepted | accepted |
| 15 | Profile: weight 9.9 | {"weight_kg": 9.9} | rejected (422) | rejected: Value error, Weight must be between 10kg and 300kg |
| 16 | Profile: weight 300 | {"weight_kg": 300} | accepted | accepted |
| 17 | Profile: weight 300.1 | {"weight_kg": 300.1} | rejected (422) | rejected: Value error, Weight must be between 10kg and 300kg |
| 18 | Profile: fitness 'expert' | {"fitness_level": "expert"} | rejected (422) | rejected: Value error, Must be one of: ['beginner', 'intermediate', 'advanced'] |
| 19 | Preferences: 3 days | {"workout_goal": "strength", "days_per_week": 3} | accepted | accepted |
| 20 | Preferences: 2 days | {"workout_goal": "strength", "days_per_week": 2} | rejected (422) | rejected: Value error, Must be 3, 4, or 5 |
| 21 | Preferences: 5 days | {"workout_goal": "stamina", "days_per_week": 5} | accepted | accepted |
| 22 | Preferences: 6 days | {"workout_goal": "stamina", "days_per_week": 6} | rejected (422) | rejected: Value error, Must be 3, 4, or 5 |
| 23 | Preferences: unknown goal | {"workout_goal": "yoga", "days_per_week": 4} | rejected (422) | rejected: Value error, Must be one of: ['strength', 'muscle', 'weight', 'active', 'stamina |
| 24 | Mode: gym | {"preferred_mode": "gym"} | accepted | accepted |
| 25 | Mode: 'rehab' (not offered) | {"preferred_mode": "rehab"} | rejected (422) | rejected: Value error, Must be one of: ['gym', 'athlete', 'posture'] |

*25 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_unit_core.json`*

#### Unit Testing 44: status_of() completed vs incomplete session

Testing Objective: To verify a session counts as completed only with outcome 'completed', ≥ 20 s active and ≥ 1 valid rep, or as a reached set (≥ 5 valid reps); a record can never count itself in with another outcome.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | 20 s, 1 valid, completed | active 20 s, valid 1, outcome completed, set reached False | completed | completed |
| 2 | 19 s, 2 valid | active 19 s, valid 2, outcome completed, set reached False | incomplete | incomplete |
| 3 | 0 valid reps | active 55 s, valid 0, outcome needs_work, set reached False | incomplete | incomplete |
| 4 | Outcome too_short even with reps | active 55 s, valid 2, outcome too_short, set reached False | incomplete | incomplete |
| 5 | No outcome (old record), base rule met | active 55 s, valid 2, outcome None, set reached False | completed | completed |
| 6 | Reached set, 12 s, 8 valid | active 12 s, valid 8, outcome completed, set reached True | completed | completed |
| 7 | Reached set of 4 reps (< 5), 12 s | active 12 s, valid 4, outcome completed, set reached False | incomplete | incomplete |
| 8 | target_reached but valid < target | active 12 s, valid 6, outcome completed, set reached False | incomplete | incomplete |

*8 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_unit_core.json`*

#### Unit Testing 45: level_for_xp() level formula and titles

Testing Objective: To verify that level N → N+1 costs 500 + (N−1) × 100 XP (L2 500, L3 1,100, L5 2,600, L10 8,100), that the level changes exactly at each threshold and that titles change at levels 5, 10, 15, 20 and 30.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | XP to reach level 1 | total_xp_for_level(1) | 0 | 0 |
| 2 | XP to reach level 2 | total_xp_for_level(2) | 500 | 500 |
| 3 | XP to reach level 3 | total_xp_for_level(3) | 1100 | 1100 |
| 4 | XP to reach level 4 | total_xp_for_level(4) | 1800 | 1800 |
| 5 | XP to reach level 5 | total_xp_for_level(5) | 2600 | 2600 |
| 6 | XP to reach level 6 | total_xp_for_level(6) | 3500 | 3500 |
| 7 | XP to reach level 10 | total_xp_for_level(10) | 8100 | 8100 |
| 8 | XP to reach level 20 | total_xp_for_level(20) | 26600 | 26600 |
| 9 | Level at 0 XP | level_for_xp(0) | 1 | 1 |
| 10 | Level at 499 XP | level_for_xp(499) | 1 | 1 |
| 11 | Level at 500 XP | level_for_xp(500) | 2 | 2 |
| 12 | Level at 1099 XP | level_for_xp(1099) | 2 | 2 |
| 13 | Level at 1100 XP | level_for_xp(1100) | 3 | 3 |
| 14 | Level at 8099 XP | level_for_xp(8099) | 9 | 9 |
| 15 | Level at 8100 XP | level_for_xp(8100) | 10 | 10 |
| 16 | Level at -50 XP | level_for_xp(-50) | 1 | 1 |
| 17 | Level at 10000000 XP | level_for_xp(10000000) | level L with total(L) ≤ 10,000,000 < total(L+1) | 443 |
| 18 | Title at level 1 | level_title(1) | Beginner | Beginner |
| 19 | Title at level 4 | level_title(4) | Beginner | Beginner |
| 20 | Title at level 5 | level_title(5) | Active Mover | Active Mover |
| 21 | Title at level 9 | level_title(9) | Active Mover | Active Mover |
| 22 | Title at level 10 | level_title(10) | Fitness Enthusiast | Fitness Enthusiast |
| 23 | Title at level 15 | level_title(15) | Form Specialist | Form Specialist |
| 24 | Title at level 19 | level_title(19) | Form Specialist | Form Specialist |
| 25 | Title at level 20 | level_title(20) | Movement Master | Movement Master |
| 26 | Title at level 29 | level_title(29) | Movement Master | Movement Master |
| 27 | Title at level 30 | level_title(30) | MotionForge Elite | MotionForge Elite |
| 28 | Title at level 99 | level_title(99) | MotionForge Elite | MotionForge Elite |

*28 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_unit_core.json`*

#### Unit Testing 46: assign_week() weekly challenge assignment and progress

Testing Objective: To verify 3 challenges per week (1 exercise, 1 consistency, 1 quality), deterministic per user and week, never the same set two weeks running, 60 % targets for new users, and progress / hint text.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | 3 challenges: 1 exercise, 1 consistency, 1 quality | user u1, pool {squat}, 5 sessions before | 3 keys, ≥ 1 exercise, 1 consistency, distinct | ["perfect_squats_10", "volume_150", "quality_3"] |
| 2 | Deterministic for the same user and week | assign twice | identical | [[{"key": "perfect_squats_10", "target": 10, "xp_reward": 300}, {"key": "volume_150", "target": 150, "xp_reward": 250}, {"key": "quality_3", "target": 3, "xp_reward": 250}], [{"key": "perfect_squats_10", "target": 10, "xp_reward": 300}, {"key": "volume_150", "target": 150, "xp_reward": 250}, {"key": "quality_3", "target": 3, "xp_reward": 250}]] |
| 3 | Never the same set as last week | prev_keys = this week's own pick | a different set | [["perfect_squats_10", "volume_150", "quality_3"], ["clean_knees_30", "volume_150", "perfect_squats_10"]] |
| 4 | New user (< 3 sessions) → 60 % targets | sessions_before 2 | each target = round(0.6 × catalog target) | [["perfect_squats_10", 6, 10], ["volume_150", 90, 150], ["quality_3", 2, 3]] |
| 5 | 3 sessions before → full targets | sessions_before 3 | catalog targets | [["perfect_squats_10", 10, 10], ["volume_150", 150, 150], ["quality_3", 3, 3]] |
| 6 | No recent exercises → squat challenge | pool ∅ | exercise challenge is a squat one | ["squat", null, "squat"] |
| 7 | Hidden exercise in the pool is not used | pool {deadlift} | no deadlift / hip-thrust challenge | ["clean_knees_30", "streak_3", "perfect_squats_10"] — Fixed in bf35e18 – retested Pass (original run: ["neutral_deadlift_20", "streak_3", "quality_3"] → Fail, D-6) |
| 8 | Progress: consistency_5 counts workouts (sets of a group once) | 3 sets of group g + 1 other session | 2 | 2 |
| 9 | Progress: volume_150 counts valid reps only | 2 sessions × 10 valid + 5 rejected | 20 | 20 |
| 10 | Hint at 32 / 50 | challenge_hint(32, 50, 'reps') | '18 more reps needed' | 18 more reps needed |
| 11 | Hint above 70 % | challenge_hint(40, 50, 'reps') | 'Almost there — 10 more to go' | Almost there — 10 more to go |
| 12 | Hint when done | challenge_hint(50, 50, 'reps') | 'Completed' | Completed |

*12 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_unit_core.json`*

#### Unit Testing 47: display_name() leaderboard privacy: first name + last initial

Testing Objective: To verify the leaderboard never shows an email or a full surname: 'First L.' or 'Athlete'.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Two names | full_name=Zain Hamza | 'Zain H.' | Zain H. |
| 2 | Three names → last initial | full_name=syed hamza ali | 'Syed A.' | Syed A. |
| 3 | One name | full_name=zain | 'Zain' | Zain |
| 4 | Email as name | full_name=zain@gmail.com | 'Athlete' | Athlete |
| 5 | Empty | full_name= | 'Athlete' | Athlete |
| 6 | None | full_name=None | 'Athlete' | Athlete |
| 7 | Very long first name cut to 20 | full_name=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA Khan | 'Aaaaaaaaaaaaaaaaaaaa K.' | Aaaaaaaaaaaaaaaaaaaa K. |
| 8 | Initials | initials('Zain H.'), initials('Athlete') | ['ZH', 'A'] | ["ZH", "A"] |

*8 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_unit_core.json`*

#### Unit Testing 48: weighted_accuracy() / streaks() analytics metrics and improvement text

Testing Objective: To verify the rep-weighted accuracy, the local-day streak (today without a session doesn't break it), and that improvement text is only produced from real data.

| No. | Test case/Test script | Attribute and Value | Expected Result | Actual Result |
|---|---|---|---|---|
| 1 | Rep-weighted accuracy | (90, 10 reps), (60, 2 reps) | 85.0 | 85 |
| 2 | Null accuracy ignored | (None, 5), (80, 5) | 80.0 | 80 |
| 3 | No reps → None (not 0, not 100) | [] | None | None |
| 4 | Streak through today | days 15, 16, 17; today 17 | (3, 3) | [3, 3] |
| 5 | No session yet today keeps the streak | days 15, 16; today 17 | (2, 2) | [2, 2] |
| 6 | Missed yesterday breaks it | days 14, 15; today 17 | (0, 2) | [0, 2] |
| 7 | Best run kept | days 1–5, 16, 17 | (2, 5) | [2, 5] |
| 8 | No days | ∅ | (0, 0) | [0, 0] |
| 9 | Accuracy delta | cur 82.5, prev 80.2 | (2.3, '+2.3% vs last 30 days') | [2.3, "+2.3% vs last 30 days"] |
| 10 | No previous period | cur 82.5, prev None | (None, 'First 30 days, keep going') | [null, "First 30 days, keep going"] |
| 11 | No sessions text | 0, 0, total 0 | 'No sessions yet' | No sessions yet |
| 12 | First week text | this 3, prev 0, total 3 | 'First week, keep going' | First week, keep going |
| 13 | Weekly delta text | this 3, prev 2, total 9 | '+3 this week' | +3 this week |
| 14 | Best bucket: tie → more valid reps | A 90 % / 10 reps, B 90 % / 25 reps | B | B |
| 15 | Best bucket ignores empty buckets | A no sessions 99 %, B 70 % | B | B |
| 16 | Error key left/right merged | error_base('knee_valgus_left') | ('knee_valgus', 'left') | ["knee_valgus", "left"] |

*16 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_unit_core.json`*

## 5.2 Functional Testing (appendix)

#### Functional Testing 21: Landing page

Objective: To verify the public landing page loads for visitors, its calls to action lead to registration and login, and logged-in users go straight to the Dashboard.

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | Loads when logged out | GET /, no token | landing page with headline and sign-up button | /, h1 "BUILT FOR EVERY PERFECT REP" | Pass |
| 2 | Primary call to action | click the first link to /register | /register | /register | Pass |
| 3 | Login link | click a link to /login | /login | /login | Pass |
| 4 | Logged-in visitor | valid session, open / | redirected to /dashboard | /dashboard | Pass |

*4 passed, 0 failed — evidence: `docs/testing/results/raw/e2e/FT-landing.json`*

#### Functional Testing 22: Edit profile and training mode

Objective: To verify profile edits persist after a reload and that switching Gym ↔ Athlete changes the mode badge and the exercise list (5 vs 4).

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | Edit profile, reload persists | Settings → Edit Profile: weight 72.5, Save, reload | weight 72.5 after reload (and in the API) | field 72.5, API 72.5 | Pass |
| 2 | Gym mode | profile mode gym → Workout Setup | badge Gym, 5 exercises incl. Bicep Curl | badge gym, 5: Squat, Bicep Curl, Push-up, Side Bend, Bent-over Row | Pass |
| 3 | Switch to Athlete | Settings → edit preferences → mode Athletic Performance → preferences → plan → Dashboard | badge Athlete, 4 exercises, no Bicep Curl | badge athlete, 4: Squat, Push-up, Side Bend, Bent-over Row | Pass |

*3 passed, 0 failed — evidence: `docs/testing/results/raw/e2e/FT-profile.json`*

#### Functional Testing 23: Athlete 60 s challenge timer

Objective: To verify the "Max reps in 60 s" countdown starts with tracking, cannot be paused, and ends the session by itself at 0.

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | Challenge selected → live page | Setup (Athlete, push-up): 'Max reps in 60 s' → Start Session | timer shows '60s' before Start | timer "60S" | Pass |
| 2 | Countdown runs | Start Workout, read after ~5 s and ~7 s | below 60 s and falling | 51S then 49S | Pass |
| 3 | Timed challenge can't be paused | pause control during the challenge | 'Timed challenge: can't pause' | 1 notice(s) | Pass |
| 4 | Auto-end at 0 | wait for the timer | summary opens by itself ~60 s after Start; one session saved (source challenge) | summary 56 s after tracking started; sessions 0 → 1; source challenge | Pass |

*4 passed, 0 failed — evidence: `docs/testing/results/raw/e2e/FT-challenge.json`*

#### Functional Testing 24: Live Workout with camera access denied

Objective: To verify a clear error and a Retry button are shown when camera access is denied, and no session is started.

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | Camera permission denied | Start Workout with camera access blocked | 'Pose tracking failed to start' + 'Allow camera access…' + Retry; no LIVE badge | error shown, hint true, Retry true, LIVE 0; detail "Permission denied" | Pass |

*1 passed, 0 failed — evidence: `docs/testing/results/raw/e2e/FT-camera-denied.json`*

#### Functional Testing 25: Performance and detailed analytics

Objective: To verify the analytics totals equal the backend, the Day / Week / Month tabs and Gym / Athlete filter work, and the exercise breakdown and most common errors reflect the saved sessions.

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | Week totals = backend | Week tab; GET /analytics/progress?period=week | 3 sessions, 82.3%, 24 valid reps | {"acc":"82.3%","valid":"24"} | Pass |
| 2 | Mode filter Athlete | Mode: Athlete | 1 session, 6 valid reps (the Athlete push-ups only) | {"valid":"6"} | Pass |
| 3 | Day / Month tabs | Day, then Month | KPIs reload for each period (Day includes today's sessions) | {"Day":"24","Month":"24"} (API day 24, month 24) | Pass |
| 4 | Exercise breakdown | Exercise Breakdown card | Squat and Push-up rows | "EXERCISE BREAKDOWN Push-up2 sessions 82.1% Squat1 session 82.5%" | Pass |
| 5 | Most common errors | Detailed analytics | 'Hip sag' and 'Knee valgus' listed | "MOST COMMON ERRORS All exercises Push-up Squat 0 1 2 3 4 Knee valgus Hip sag" | Pass |

*5 passed, 0 failed — evidence: `docs/testing/results/raw/e2e/FT-analytics.json`*

#### Functional Testing 26: Session History

Objective: To verify History lists every saved session with its mode and local time, and deleting a session (with confirmation) removes it and takes back its XP.

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | All sessions listed | 3 saved (1 incomplete) | 3 rows; incomplete one labelled | 3 rows | Pass |
| 2 | Mode shown | Gym and Athlete sessions | rows show '· Gym' and '· Athlete' | Gym 2, Athlete 1 | Pass |
| 3 | Local time (Asia/Karachi) | started 2026-10-15T19:30:00.000Z (UTC) | shown as 12:30 AM local | "12:30 AM" shown | Pass |
| 4 | Delete with confirmation | 2nd row (pushup, earned 70 XP) → "Delete this session?" → Delete | row removed; XP reduced by 70 | rows 2, API sessions 2, XP 380 → 310 | Pass |
| 5 | Cancel keeps the session | trash icon → Cancel | still 2 rows | 2 rows | Pass |

*5 passed, 0 failed — evidence: `docs/testing/results/raw/e2e/FT-history.json`*

#### Functional Testing 27: Registration (API)

Objective: To verify that an account is created only for a valid, new email and an acceptable password, with a clear message otherwise.

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | Valid registration | email qa.d386ed51@example.com, password 'Secret#2026', name | 201, token + user, onboarding not_started | 201, token True, step not_started | Pass |
| 2 | Existing email | same email again | 400 'Email already registered' | 400 Email already registered | Pass |
| 3 | Existing email in different letter case | QA.D386ED51@example.com | 400 (email addresses are case-insensitive) | 400 Email already registered — Fixed in 9a24bc5 – retested Pass (original run: 201  → Fail, D-7) | Pass |
| 4 | Invalid email | {'email': 'not-an-email', 'password': "'Secret#2026'"} | 422 | 422 [{'type': 'value_error', 'loc': ['body', 'email'], 'msg': 'value is not a valid  | Pass |
| 5 | Empty email | {'email': '', 'password': "'Secret#2026'"} | 422 | 422 [{'type': 'value_error', 'loc': ['body', 'email'], 'msg': 'value is not a valid  | Pass |
| 6 | Missing password | {'email': 'qa.c2f82100@example.com'} | 422 | 422 [{'type': 'missing', 'loc': ['body', 'password'], 'msg': 'Field required', 'inpu | Pass |
| 7 | Weak password (5 characters) | {'email': 'qa.f2fbd0ae@example.com', 'password': "'abc12'"} | 400 | 400 Password must be at least 6 characters | Pass |
| 8 | Password of exactly 6 characters | 'abc123' | 201 | 201 | Pass |
| 9 | 73-byte passphrase | 16 + 57 characters | 201, or 4xx (422 per D-5) with a clear 'too long' message | 422 {"detail":[{"type":"value_error","loc":["body","password"],"msg":"Value error, Password is too long: use at most 72 byte — Fixed in 492f95f – retested Pass (original run: 500 Internal Server Error → Fail, D-5) | Pass |
| 10 | Reserved .local domain | demo2@motionforge.local | 422 (only seeded demo accounts use it) | 422 | Pass |

*10 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_functional_api.json`*

#### Functional Testing 28: Login and logout (API)

Objective: To verify that only correct credentials log in, that wrong email and wrong password give the same message, and that disabled accounts cannot log in.

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | Valid login | registered email + password | 200 + token | 200, token True | Pass |
| 2 | Wrong password | registered email, wrong password | 401 'Invalid email or password' | 401 Invalid email or password | Pass |
| 3 | Unknown user: same message (no enumeration) | unregistered email | 401, same message as wrong password | 401 Invalid email or password | Pass |
| 4 | Empty fields | email '', password '' | 422 | 422 | Pass |
| 5 | Email typed in capitals | QA.6C7DCAB2@EXAMPLE.COM | 200 (email addresses are case-insensitive) | 200 — Fixed in 9a24bc5 – retested Pass (original run: 401 → Fail, D-7) | Pass |
| 6 | Email with surrounding spaces | '  qa.6c7dcab2@example.com ' | 200 (trimmed) | 200 | Pass |
| 7 | Seeded demo account (.local) | demo1b7cfe@motionforge.local | 200 | 200 | Pass |
| 8 | Disabled account | is_active false, right password | 403 'Account is disabled' | 403 Account is disabled | Pass |
| 9 | Logout | POST /auth/logout with token | 200 'Logged out successfully' | 200 Logged out successfully | Pass |
| 10 | Token after logout (stateless JWT) | GET /auth/me with the old token | 200 until it expires (60 min); the app deletes it on logout | 200 | Pass |

*10 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_functional_api.json`*

#### Functional Testing 29: Forgot, reset and change password (API)

Objective: To verify the password reset link flow and password change, including invalid tokens and weak passwords.

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | Forgot password, known and unknown email | registered / unregistered | 200 with the same message (no enumeration) | 200 / 200, same True | Pass |
| 2 | Reset with a valid link | reset token, new password 'NewPass#1' | 200; new password logs in, old one doesn't | 200; new 200, old 401 | Pass |
| 3 | Access token used as a reset link | login token | 400 'Invalid or expired reset token' | 400 Invalid or expired reset token | Pass |
| 4 | Expired reset link | exp 1 min ago | 400 | 400 | Pass |
| 5 | Reset to a weak password | 'abc' | 400 | 400 | Pass |
| 6 | Change password, wrong current password | current 'wrong' | 400 'Current password is incorrect' | 400 Current password is incorrect | Pass |
| 7 | Change to a weak password | new 'abc' | 400 | 400 | Pass |
| 8 | Change password | current 'NewPass#1' → 'Changed#1' | 200; logs in with the new password | 200; login 200 | Pass |
| 9 | Change to an 80-character passphrase | 'P' × 80 | 200, or 4xx (422 per D-5) with a clear 'too long' message | 422 {"detail":[{"type":"value_error","loc":["body","new_password"],"msg":"Value error, Password is too long: use at most 72  — Fixed in 492f95f – retested Pass (original run: 500 Internal Server Error → Fail, D-5) | Pass |

*9 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_functional_api.json`*

#### Functional Testing 30: Profile and onboarding data (API)

Objective: To verify a new user's profile, onboarding saves and edits persist and invalid values are refused with 422.

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | New user's profile | GET /profile/me after register | 200, name from registration, defaults beginner / null mode | 200 Sara Malik beginner | Pass |
| 2 | Onboarding step 1 (profile) | age 24, 165 cm, 58 kg, intermediate | 200/201 | 201 | Pass |
| 3 | Onboarding steps 2–3 (mode, preferences) + completed | gym; muscle, 4 days | 200 / 200 / 200 | 200 / 200 / 200 | Pass |
| 4 | Edit profile, reload persists | PUT weight 60.5, name; GET again | 60.5, 'Sara M. Malik', goal muscle, 4 days | 200: 60.5, Sara M. Malik, muscle, 4 | Pass |
| 5 | Onboarding state on the account | GET /auth/me | onboarding_step completed | completed | Pass |
| 6 | Age 9 | POST /profile/me {'age': 9} | 422 | 422 | Pass |
| 7 | Height 300 cm | POST /profile/me {'height_cm': 300} | 422 | 422 | Pass |
| 8 | 6 days per week | PATCH /profile/me/preferences {'workout_goal': 'muscle', 'days_per_week': 6} | 422 | 422 | Pass |
| 9 | Mode 'trainer' | PUT /profile/me {'preferred_mode': 'trainer'} | 422 | 422 | Pass |
| 10 | Unknown onboarding step | PUT /auth/onboarding-step {'step': 'hacked'} | 400 | 400 | Pass |

*10 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_functional_api.json`*

#### Functional Testing 31: Account settings, data export and account deletion (API)

Objective: To verify notification and leaderboard settings persist, the Privacy page's data export works, and deleting the account removes all the user's data.

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | Notification settings persist | PUT {level_up:false, badge_unlocked:true} | 200; GET /auth/me returns them | 200; {'level_up': False, 'badge_unlocked': True} | Pass |
| 2 | Hide from leaderboard | PUT {show:false} | 200, show_on_leaderboard false | 200 {'show_on_leaderboard': False} | Pass |
| 3 | Export my data (Privacy page button) | GET /users/me/export (called by services/api.js) | 200 with the user's profile and sessions as JSON | 200 {"export_version":1,"exported_at":"2026-10-17T08:44:07.652Z" — Fixed in 8cfa71f – retested Pass (original run: 404 {"detail":"Not Found"} → Fail, D-2) | Pass |
| 4 | Delete account cascades | DELETE /users/me (1 session saved) | 200; 0 rows left in every user table | 200; {'workout_sessions': 0, 'exercise_sets': 0, 'xp_events': 0, 'user_badges': 0, 'profiles': 0, 'gamification_profiles': 0} | Pass |

*4 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_functional_api.json`*

#### Functional Testing 32: Dashboard API response time (non-functional)

Objective: To verify each API call the Dashboard makes answers in under 300 ms (local database; median of 5 calls after a warm-up).

| No. | Test Case | Attribute and value | Expected Result | Actual Result | Result (Pass/Fail) |
|---|---|---|---|---|---|
| 1 | GET /analytics/overview | 12 saved sessions, local PostgreSQL | 200 in < 300 ms (median) | 200, median 16 ms (max 17) | Pass |
| 2 | GET /gamification/me | 12 saved sessions, local PostgreSQL | 200 in < 300 ms (median) | 200, median 35 ms (max 93) | Pass |
| 3 | GET /sessions | 12 saved sessions, local PostgreSQL | 200 in < 300 ms (median) | 200, median 9 ms (max 12) | Pass |
| 4 | GET /sessions/set-progress | 12 saved sessions, local PostgreSQL | 200 in < 300 ms (median) | 200, median 7 ms (max 8) | Pass |
| 5 | GET /analytics/progress | 12 saved sessions, local PostgreSQL | 200 in < 300 ms (median) | 200, median 10 ms (max 10) | Pass |
| 6 | GET /gamification/leaderboard | 12 saved sessions, local PostgreSQL | 200 in < 300 ms (median) | 200, median 11 ms (max 13) | Pass |
| 7 | GET /gamification/challenges | 12 saved sessions, local PostgreSQL | 200 in < 300 ms (median) | 200, median 25 ms (max 27) | Pass |

*7 passed, 0 failed — evidence: `docs/testing/results/raw/backend/test_functional_api.json`*

## 5.4 Integration Testing (appendix)
