# fitness7 — the video dataset pipeline (squat, bicep curl, push-up, side bend, row)

Training and validation for the three exercises added from the **Multi-View Raw Video
Dataset of Seven Fitness Exercises with Good/Bad Form Labels** (Mendeley Data,
doi:10.17632/kgbb3yn47p.2, CC BY 4.0): 26 subjects, front / side / diagonal views,
good and bad form, 15 fps smartphone video recorded in gyms.

**Attribution.** This pipeline uses the *Multi-View Raw Video Dataset of Seven Fitness
Exercises with Good/Bad Form Labels* (Mendeley Data, doi:10.17632/kgbb3yn47p.2), licensed
CC BY 4.0. The videos and everything extracted from them (landmarks, frame binaries, per-frame
angles, rep tables) stay out of git (`.gitignore`). Download the dataset separately.

Since 2026-10-12, **squat and bicep curl are built from this dataset too**: movement-spec
bands, form-check verdicts and classifier classes. No image-dataset squat / curl / push-up data
remains anywhere (see *Squat & bicep curl on the video dataset* below). Deadlift and hip
thrust aren't in the dataset. They stay on the Kaggle frame sequences (`extract_kaggle.py`),
the only remaining non-video source.

Sections below that refer to `exerciseDefinitions.js`, `validate_app.mjs` or the extended
classifier describe the first version (push-up / side bend / row added to the old two-pose
engine). The live app now runs the movement validator (`validate_movement.mjs`) and one
unified classifier.

## What ships in the app

| Where | What |
|---|---|
| `utils/exerciseDefinitions.js` | `pushup`, `dumbbell_side_bend`, `dumbbell_bent_over_row` phase bands, set from good-form rep distributions and tuned on rep-count accuracy |
| `utils/errorDetection3D.js` + `THRESHOLDS.PUSHUP_FORM / DUMBBELL_SIDE_BEND / DUMBBELL_BENT_OVER_ROW` | Data-derived form checks (thresholds from `form_rules.json`) |
| `utils/angleCalculator3D.js` | New fields: `trunkInclineDeg`, `trunkSideBendDeg` (+ signed), `bodyLineHipOffset`. Existing fields unchanged |
| `utils/exerciseClassifierModelExtended.json` | 9-class Random Forest, used **only** when a new exercise is selected |
| `LiveWorkoutPage.jsx` | Extended classifier at confidence 0.6 / 45-frame streak; rep-start incline baseline for the row swing check |

## Pipeline

```
extract_landmarks.py   MediaPipe Pose (full model, VIDEO mode) → landmarks/*.npz
export_bin.py          → bin/*.bin + index.json (raw float32 for Node)
replay_angles.mjs      landmarks → the APP'S OWN calculateAllAngles() → angles.csv
reps.py / features.py  rep segmentation, per-rep features, reference rep counts
train_form_rules.py    form-check thresholds + subject-grouped 5-fold CV → form_rules.json
train_classifier7.py   extended classifier → utils/exerciseClassifierModelExtended.json
validate_app.mjs       full LiveWorkoutPage loop (real app code) on every video
evaluate.py            rep counting, form flags, false mismatch alerts
score_mismatch.py      own-exercise false alerts vs wrong-exercise detection
sweep_counting.mjs + score_sweep.py   phase-band tuning
explore.py, rules.py, ruleset.py, ceiling.py, gt_plots.py   exploration used to pick rules
```

Features are always computed by the app's JavaScript (`replay_angles.mjs`), so training
data matches what the browser computes live. Prototype features in `features.py` were
ported to JS and checked to match to within 0.0005.

## Results

All numbers are on the dataset's real videos, through the real app code. Frames are fed
twice so frame-count debouncing sees 30 fps (live) timing.

### Rep counting (app vs reference count, good-form videos)

| Exercise | Count accuracy | Best views |
|---|---|---|
| Push-up | 87.4% | diagonal 90%, side 82%, front 79% |
| Side bend | 95.7% | **front view only** |
| Bent-over row | 89.0% | diagonal 89%, side 87%, front 75% |

The reference count is an amplitude-adaptive peak count on the most periodic signal
(`reps.reference_count`), independent of the app's thresholds. It was spot-checked
against hand counts. The dataset has no rep-count labels, so treat these numbers as
approximate.

### Form checks (share of counted reps flagged, end to end)

| Exercise | Good-form reps flagged | Bad-form reps flagged | Checks |
|---|---|---|---|
| Push-up | 4.4% | 11.1% | hip pike, knees bent, elbow flare |
| Side bend | 4.1% | 23.1% | forward lean, arm drift, over-bend |
| Row | 2.6% | 20.8% | too upright, torso too low, torso swing |

Thresholds are set so roughly 2–3% of good reps trip each check (subject-grouped CV in
`form_rules.json`). The app needs an error for ~0.27 s before showing it, which catches
fewer bad reps than the per-rep CV figures but avoids flicker.

**Push-up good/bad is only weakly separable in this data.** A gradient-boosted model on
all per-rep features reached video-level AUC 0.70 (63% accuracy). The checks are tuned
to avoid nagging good form, not to catch every bad rep. The previous CLAUDE.md-based
push-up checks flagged **92% of good-form reps**, so they were replaced.

### Exercise classifier (held-out subjects, all frames)

pushup 97.6%, dumbbell_side_bend 90.0%, dumbbell_bent_over_row 82.1%.

A single joint model was rejected because it dropped deadlift from 85% to 61–74% in every
configuration tried (a row and a deadlift are both hip hinges at the frame level). The
original 6-class model therefore still judges the original exercises, unchanged.

### False "wrong exercise" alerts

| Selected exercise | Videos with any false alert |
|---|---|
| Push-up / side bend / row (own videos) | 1.4% / 2.0% / 1.4% |
| Squat / bicep curl (dataset videos, good and bad form) | **every clip identical to before** the new exercises (good 36.0% / 68.9%, bad 46.7% / 64.0%) |

With the wrong exercise selected, the extended classifier catches it in 85–100% of
videos within about 1.5–3.5 s, compared with 5–86% after 8+ s without it. The weak spot
is a bicep curl done while side bend is selected: caught 55% of the time.

### Keeping the original exercises unaffected

The new definitions run as "other exercise" counters during squat/curl sessions, so they
were tightened until no squat or curl clip (good or bad form) changes its alerts:
the row needs a real hinge at its start (≥33° incline, hips ≤140°), soft knees and
elbows alongside the body at the pull; the side bend requires facing the camera
(`shoulderFacingRatio` ≥ 0.75) and visible sideways lean. Row counting cost: 90.0% → 89.0%.

### Wrong-exercise naming during push-up / side bend / row sessions

User testing showed a deadlift done with row selected wasn't called out, and curls were
sometimes labelled "side bend". The original deadlift / curl definitions rarely complete
a strict rep on real footage, and the classifier mixes deadlift/row and curl/side-bend
frames. For new-exercise sessions only, `MISMATCH_PROBE_DEFS` (deadlift: stand up
straight-armed, then hinge; curl: upright with one arm bending to ≤110°) replace those
two definitions in the "other exercise" counters, and a completed probe rep takes
priority over the classifier's label. Squat / curl sessions don't use them.

| With a new exercise selected | before | now |
|---|---|---|
| Curl clip named "Bicep Curl" | 14–21% | 93–97% |
| Squat clip named "Squat" | 59–63% | 68–74% |
| False alerts on genuine push-up / side bend / row | 0.7% / 2.0% / 2.1% | 0.0% / 2.0% / 2.1% |

`user_clips.py` replays a few local test clips with the heavy model used by file mode.

## Full-movement validation (all 7 exercises)

The live app no longer counts reps with the two-pose phase engine: every exercise has a
movement spec judged on every frame (`utils/movementSpecs.js` → `movementValidator.js`), and
wrong-exercise detection runs all session (`movementMismatch.js`). Results, before/after
numbers and limitations: **`docs/validation-results.md`**.

| Script | Purpose |
|---|---|
| `extract_kaggle.py` | landmarks for deadlift / hip thrust from the original Kaggle frame sequences |
| `user_clips.py` | local test clips with the heavy model (file-upload mode) |
| `derive_specs.py` | spec bands from good-form reps → `spec_bands.json` |
| `calibrate_stabilizers.mjs` | per-rep check of every stabilizer with the validator's own rules |
| `validate_movement.mjs` + `evaluate_movement.py` | new pipeline on all footage, before/after → `movement_eval.md` |
| `validate_switch.mjs` | real-footage switching (two videos of the same person joined) |
| `share_probe.mjs`, `partial_probe.mjs`, `episode_probe.mjs` | diagnostics used while tuning |

The older `validate_app.mjs` / `evaluate.py` measure the previous phase engine and are kept
for the before/after comparison.

## Squat & bicep curl on the video dataset (2026-10-12)

### Inventory

| Folder | Good / bad videos | Subjects | Views |
|---|---|---|---|
| squat | 75 / 75 | 25 | front, side, diagonal (25 each) |
| bicep_curl | 75 / 75 | 25 | front, side, diagonal (25 each) |
| push_up · abs · back | 72/72 · 75/75 · 72/72 | 24 · 25 · 24 | all three |
| shoulder · tricep | 75/75 · 77/77 | 25 · 26 | not used |

No deadlift or hip thrust. **Curls alternate arms:** front view, 45 of 50 videos have
anti-correlated left/right elbows. Side views look two-armed only because the far arm is hidden.
Curls are counted per arm (validator) and segmented on the working arm (`reps.py`,
`minElbowAngle`).

### One classifier, one source per class (`train_classifier_unified.py`)

7 classes, exactly the selectable exercises (no plank / leg raises). Squat, curl, push-up,
side bend (front view) and row come from this dataset, good and bad form. Deadlift and hip
thrust come from the Kaggle sequences, one group per clip. Only frames inside a rep are used:
the mover ≥ 30% of the way from its start band to its working end (`spec_movers.json` ←
`dump_movers.mjs`). 39 features from the app's own `calculateAllAngles()`: the 19 old ones plus
20 body-frame trunk / arm features. Assertions fail the run if image squat / curl / push-up rows
appear, if a class mixes sources, or if a non-selectable class appears. Train/test always split
by subject (clip for Kaggle). Config picked on subject-grouped 5-fold CV (features × depth):
base+body, depth 12.

| Class (held-out subjects, in-rep frames) | Before: old models | After: unified |
|---|---|---|
| squat front / side / diagonal | 69 / 73 / 67% | **96 / 93 / 92%** |
| bicep curl front / side / diagonal | 95 / 61 / 77% (37% of side frames → "leg raises") | **99.9 / 98.3 / 99.7%** |
| push-up front / side / diagonal | 97 / 98 / 99% (extended model) | 99 / 99 / 99% |
| side bend (front) | 90% | 98% |
| row front / side / diagonal | 81 / 94 / 90% | 95 / 92 / 92% |
| deadlift / hip thrust (Kaggle clips) | 93 / 98% (original model) | 93 / 98% |

Before = `classifier_baseline.mjs` (`classifier_baseline_before.md`). After =
`classifier_unified_report.md`.

**Domain check** (deadlift / hip thrust are still image-sourced). Video squat → deadlift 4.6%,
row → deadlift 3.6%, curl → 0%. Kaggle deadlift → any video class 7.0% (mostly row), hip thrust
1.7%. The model separates the movements, not "image vs video". Deadlift accuracy did not drop
(93%). Still, the classifier never flags a mismatch on its own in deadlift / hip-thrust
sessions (`MISMATCH.CLASSIFIER_TRIGGER`).

**How the app uses it** (`movementMismatch.js`):
- It names the exercise (tie-break between candidates).
- In squat and curl sessions only, it is also evidence: confidently (≥ 0.8) naming another
  exercise for 1.5 s of the 4 s window, on frames that don't fit the selected spec or that the
  validator counts as inside a rep, with no valid selected rep in the window.
- Push-up / side bend / row were validated without it and keep their behaviour.

Thresholds come from a sweep with held-out fold models (`--folds` → `cv_models/`,
`app_classifier.mjs CLASSIFIER=cv`). Stricter settings only lost detection. Classifier evidence
on all moving frames was tried and rejected: false alerts rose to 12.7% (squat) and 32.6% (row),
because between reps the in-rep-trained classifier isn't reliable.

### Form checks (`train_form_rules.py`, `form_rules.json`, `form_rules_report.txt`)

Per-rep summaries matching each live check, thresholds at the good-rep 97th percentile (3%
budget), subject-grouped 5-fold CV, AUC per check:

| Check | Video AUC | Good / bad reps flagged (CV) | In the app |
|---|---|---|---|
| squat hip depth (avgHipAngle at the bottom) | **0.65** (diagonal 0.71) | 3.4% / 21.6% | **rejects**: new `reach_below` travel, per view (good-rep p97): front 114° · side 102° · diagonal 95° |
| squat knee depth | 0.59 | 3.2% / 19.2% | mover end band (rep definition) |
| squat valgus · forward lean · heel lift · asymmetry | 0.47 · 0.47 · 0.53 · 0.48 | ≈ equal | advisory |
| curl partial range | **0.68** | 3.1% / 7.7% | **rejects** (mover band) |
| curl upper-arm swing · flare · drift · body swing · shrug · hips · knees | 0.49–0.57 | ≈ equal | advisory |

`advisory` means the live cue and joint colour are unchanged, and the check costs rep accuracy.
It rejects a rep only when off for ≥ 50% of it (`MOVEMENT.ADVISORY_REJECT_SHARE`). A whole-rep
violation means a different movement (a row with squat or curl selected), not a form slip.
Without that rule, rows with squat/curl selected were counted (85 / 71 reps after a switch).
These checks can't be validated on this dataset: its bad-form squats are mainly shallow, and
its bad curls aren't separable by any per-rep feature tried. That doesn't prove the checks
wrong, which is why they still cue.

### Results — before → after (current app, held-out classifier)

| Metric | Squat | Bicep curl | Target |
|---|---|---|---|
| Rep counting, good form | 92.5 → **91.3%** | 86.9 → **88.1%** | ≥ 88% |
| Good-form reps rejected | 2.8 → **4.0%** | 4.8 → **2.7%** | ≤ 5% |
| Bad-form reps rejected | 19.2 → **29.1%** | 12.9 → **7.6%** | aim ≥ 25% |
| Classifier, held-out subjects | 67–73% → **92–96%** | 61–95% → **98–100%** | ≥ 90% |
| Videos with a false "wrong exercise" alert | 2.7 → **3.3%** | 0.0 → **0.0%** | ≤ 3% |
| Switch caught ≤ 4 s, this one selected (supported views) | 71 → **75%** (front 62 · side 83 · diagonal 85) | 85 → **93%** | ≥ 85% |
| Team clips (U02–U08) | all count, no alerts | all count, no rejections, no alerts | — |

The squat false-alert increase is one video, `subject_021_squat_good_side`: a **dataset label
issue**. It's labelled a good-form squat, but no squat is visible in it (knees stay at ~170° the
whole clip, tracking fails side-on), and the person lowers and raises the arms. No threshold was
tuned to make it pass; false alerts are reported with and without it below. **Curl bad-form flagging (7.6%) is a dataset limitation, not a tuning choice.** No per-rep
curl feature tried separates the dataset's bad-form curls from good ones (video AUC ≤ 0.57 for
upper-arm swing, flare, drift, body swing, shrug, hips, knees; partial range 0.68 is the only
one), so the checks stay advisory. Good-form rejection was not loosened to raise the number.

**No regressions elsewhere:**
- Push-up / side bend / row: rep counting 87.1 / 83.2 / 79.3% and rejections are identical.
- False alerts: push-up 6.2% and side bend 6.0% (both unchanged), row 11.1 → 9.0%.
- Deadlift and hip thrust are unchanged.
- All real switches: flagged ≤ 4 s 79.0 → 79.5%, named correctly 77.9 → 80.0%.
- Live behaviour: movement-fault latency p95 joint 33 ms, cue 267 ms (30 fps); every fault is
  recorded in its own rep; scenario harness 229/235 (230 before: curl selected + arm waving now
  counts 2 reps while flagged).

(The first-version numbers further up — false alerts 36% squat / 69% curl — were from the old
two-pose engine and old classifier. The full-movement validator had already brought them to
2.7% / 0.0% before this change.)

### Deadlift & hip thrust: recording plan

Both still come from Kaggle frame sequences (~130 deadlift, ~60 hip-thrust short clips, unknown
frame rate, good form only). To move them onto the same footing:

1. Record **10+ people**, **front / side / diagonal**, **good and bad form** (deadlift: rounded
   back, bar drifting forward, squatting it up; hip thrust: partial lockout, knees caving, feet
   too far) on a **30 fps webcam**, ~10 reps per clip. Name clips
   `subject_<id>_<exercise>_<good|bad>_<view>.mp4`.
2. Run them through the `user_clips.py` workflow (landmarks → `export_bin.py` →
   `replay_angles.mjs`). Add them as a video source in `train_classifier_unified.py` (`VIDEO`
   map) and drop the Kaggle class. The one-source assertion enforces the switch.
3. Re-run `derive_specs.py`, `calibrate_stabilizers.mjs`, `rules.py` / `train_form_rules.py` and
   the validation below. No code changes are needed.

## Follow-up (2026-10-13): mismatch rep counting, squat safety tiers, squat switching

### 1. No rep counts during a wrong-exercise mismatch

Bug: with curl selected, arm waving was flagged but 2 reps still counted. The wave produced the
odd rep that passed as a curl, and **any** valid rep ended the mismatch, so it counted and the
cycle repeated. Fixed for all 7 exercises (`movementMismatch.js`, `movementSession.js`):

- On activation the detector reports `evidenceStartT` (first flagged frame in the window). The
  session **revokes** every rep that ended since then (`revokedReps`; the page re-renders).
- No rep counts while the mismatch is active, and the rep that ends it doesn't count either
  (`recoveredNow`).
- A valid rep ends a mismatch only if it mostly fit the selected spec (< 30% misfit,
  `RECOVER_MAX_MISFIT`). Fitting motion counts only after activation, and not while another
  exercise is still being confirmed. This also removed on/off flapping (one episode per switch).
- New scenario **23** (all 7 exercises × another exercise / arm waving, on the real
  `movementSession` with the classifier): flagged, 0 reps counted while active or since the
  evidence began. **Scenario harness: 249/249** (235 + 14 new).

Making all 235 original scenarios pass also took evidence that was checked on real footage
before it was kept:
- **Deadlift selected, squats performed:** an `evidenceOnly` squat-bottom pattern (knee < 80°
  with trunk < 40°: 37% of real squat reps, 3.8% of deadlift clips). It counts per rep, only when
  the classifier sees a squat in that rep. It never rejects a deadlift rep.
- **Push-up selected, rows performed:** a new `legInclineDeg` field (hip → ankle vs vertical).
  Push-up frames p0.5 27°, standing exercises ≤ 42° (p99.5). A `standing_legs` pattern fires
  inside a rep when the legs are within 25° of vertical.
- **Deadlift selected, side bends / row selected, deadlifts performed:** movement signatures
  (below).
- **Push-up elbow flare:** the synthetic fault read 95° shoulder abduction, inside real good-form
  push-ups (p95 91°; limit 100°). It now reads ~109°, which is the real bad-form p95 (108°).
  The check itself is unchanged.
- **The scenario harness now runs with the app's classifier**, as the live page does.

Rejected along the way, with measurements: letting another exercise's background validator
trigger with less corroboration caught the synthetic switches, but raised false alerts on real
footage to 14% (row 33%). Real rows pass the deadlift spec, real pike push-ups pass the row spec.

### 2. Squat safety checks: two tiers

| Check | Advisory tier (unchanged) | Severe tier (new) — rejects the rep |
|---|---|---|
| forward lean (max trunk incline) | > 71° any frame: red joint + cue + lower score | > per-rep good-squat p99 per view — front 78.5 → **79°**, side 60.1 → **71°** (never below the advisory limit), diagonal **109°** — for ≥ 30% of the rep |
| knee valgus (knee/ankle width drop, front view) | > 0.13 any frame | > **0.13** (good-rep p99 front 0.130) held for ≥ 30% of the rep |

Source: `reps_squat.csv` (video dataset, good-form reps, all subjects). Effect on real footage:
**none.** Counting stays 91.3%, good-form rejected 4.0%, bad-form rejected 29.1%, with or without
the tier. No dataset rep holds lean/valgus that far for 30% of the rep. It catches the synthetic
sustained faults (scenario 9: valgus 5/5 rejected, lean recorded on every rep and severe reps
rejected).

### 3. Squat counting 92.5% → 91.3%: cause

Squat-only ablation on the current code (held-out classifier):

| Variant | Counting | Good-form rejected |
|---|---|---|
| current | 91.3% | 4.0% |
| without the per-view hip-depth check | **94.4%** | 0.8% |
| without classifier evidence / severe tier / squat signature | 91.3% | 4.0% |

The whole drop (and more) is the hip-depth check. It stays, being the only squat check that
separates good from bad form. Nothing was lost to other causes, so there's nothing else to recover.

### 4. Squat-selected switch detection

| Step | Supported views | Front | Side | Diagonal | Squat false alerts |
|---|---|---|---|---|---|
| before | 75% | 62% | 83% | 85% | 3.3% |
| + squat signature (knee AND hip travel) as misfit evidence; classifier evidence only when the signature is missed (goblet squats aren't read as curls) | 80.2% | 69% | 88% | 88% | 2.7% |
| + missed signature triggers on its own (1.5 s), legs in the posture envelope (front-on push-ups hide the legs and pause the validator) | **85.6%** | **80%** | **90%** | **89%** | **3.3%** |
| + "other" class (shoulder + tricep) | 85.6% | 80% | 90% | 89% | 3.3% |

- **Signature** (`movementSpecs` `signature`, data: 2-s moving windows): squat knee ≥ 14° and
  hip ≥ 19° (good + bad squats p0.5; 0.4–0.9% of genuine windows below). Curls / side bends /
  push-ups / rows fall below in 99 / 74 / 73 / 21% of theirs. The p1 calibration (25°/25°)
  caught more switches (82%), but alerted on shallow bad-form goblet squats (squat false alerts
  4.0%).
- **Classifier weight on the front view:** instead of a lower threshold, the classifier's
  evidence counts only when the squat signature is missed. A flat front-view weight increase
  alerted on the same goblet squats.
- **"Other" class** (`train_classifier_unified.py --other`, `other_class_report.md`): held-out,
  no selectable class drops more than 2 points (largest: squat −1.6, curl −1.0). 0.6% of
  selectable frames are predicted "other". End to end it adds nothing:

  | | Without "other" | With "other" |
  |---|---|---|
  | squat-selected, supported views | 85.6% | 85.6% |
  | curl-selected, supported views | 92.9% | 92.5% |
  | squat / curl switches caught, named | 86.1% / 82.7% | 85.9% / 82.3% |

  **Not shipped.** The tooling keeps it reproducible (`CLASSIFIER=cv-other`).

### 5. False alerts with and without the mislabelled clip

| | Squat | Bicep curl |
|---|---|---|
| all dataset videos | 3.3% (5 / 150) | 0.0% (0 / 149) |
| without `subject_021_squat_good_side` | 2.7% (4 / 149) | — |

### Known regression vs old engine — push-up, side bend, row

The full-movement validator counts these three worse than the old two-pose engine on good-form
videos: **87.4 / 95.7 / 89.0% → 86.8 / 83.2 / 79.1%**. Per view (`regression_breakdown.py`):

| Exercise | View | Videos | Old engine | Now | Reference reps | Missed: never an attempt | Missed: rejected (top rules) | Extra counted |
|---|---|---|---|---|---|---|---|---|
| Push-up | diagonal | 24 | 92.2% | 91.2% | 319 | 22 (7%) | 6 (2%): hip_sag 5, different_movement 1 | 0 |
| Push-up | front | 24 | 78.9% | 79.8% | 331 | 47 (14%) | 20 (6%): elbow_flare 10, different_movement 3, head_drop 3, partial_range 2 | 0 |
| Push-up | side | 24 | 91.6% | 89.6% | 309 | 26 (8%) | 7 (2%): partial_range 2, knees_down 2, different_movement 1, elbow_flare 1 | 0 |
| Side bend | diagonal (unsupported) | 25 | 68.3% | 7.3% | 356 | 318 (89%) | 12 (3%): forward_lean 10, different_movement 2 | 0 |
| Side bend | front | 25 | 95.7% | 83.2% | 351 | 39 (11%) | 20 (6%): legs_moved 4, over_bend 4, arm_drift 3, rotated 3 | 0 |
| Side bend | side (unsupported) | 25 | 58.1% | 0.3% | 341 | 340 (100%) | 0 (0%): — | 0 |
| Row | diagonal | 24 | 89.9% | 88.1% | 345 | 9 (3%) | 34 (10%): partial_range 17, back_moved 8, arm_path 5, legs_moved 4 | 11 |
| Row | front | 24 | 85.6% | 55.4% | 354 | 81 (23%) | 89 (25%): arm_path 41, partial_range 33, back_moved 7, different_movement 6 | 1 |
| Row | side | 24 | 91.6% | 94.5% | 346 | 12 (3%) | 10 (3%): partial_range 5, arm_path 3, different_movement 2 | 0 |

| Exercise | View | Videos (good + bad) | Any false alert | Triggers (videos) |
|---|---|---|---|---|
| Push-up | diagonal | 48 | 1 (2.1%) | forbidden_pattern 1 |
| Push-up | front | 48 | 4 (8.3%) | motion_misfit 2, structural_reps 1, forbidden_pattern 1 |
| Push-up | side | 48 | 4 (8.3%) | motion_misfit 2, posture_envelope 1, other_exercise 1 |
| Side bend | diagonal | 50 | 1 (2.0%) | structural_reps 1 |
| Side bend | front | 50 | 3 (6.0%) | motion_misfit 1, forbidden_pattern 1, posture_envelope 1 |
| Side bend | side | 50 | 0 (0.0%) | — |
| Row | diagonal | 48 | 6 (12.5%) | motion_misfit 3, other_exercise 2, structural_reps 1 |
| Row | front | 48 | 3 (6.2%) | structural_reps 2, forbidden_pattern 1, motion_misfit 1 |
| Row | side | 48 | 5 (10.4%) | motion_misfit 4, structural_reps 1 |

**Where the reps go:**
- **Row, front view (85.6 → 55.4%) is most of the row gap.** 81 reps (23%) are never detected as
  an attempt: elbow flexion is foreshortened front-on, so the mover rarely leaves its 148° start
  band. 89 more (25%) are rejected, mainly by `arm_path` (41: forearm not vertical — depth
  guessing front-on) and `partial_range` (33). Side view is better than the old engine
  (94.5 vs 91.6%).
- **Side bend, front view (95.7 → 83.2%):** 39 reps (11%) never become an attempt (the 8°→11°
  mover band is tight for small bends); 20 (6%) are rejected, spread over `legs_moved`,
  `over_bend`, `arm_drift`, `rotated` (3–4 each). Side / diagonal views are unsupported by design
  (counted 0–7%; the old engine counted 58–68% there).
- **Push-up, front view:** 47 reps (14%) never an attempt (elbow foreshortened), 20 (6%)
  rejected, mostly `elbow_flare` (10). Diagonal and side are within 2 points of the old engine.

**False alerts** (good + bad videos): row 9.7% overall, spread over `motion_misfit` (diagonal,
side), `structural_reps` and `other_exercise`. Push-up 6.2% (`motion_misfit`, forbidden
patterns). Side bend 6.0%. The row signature (needed for the row → deadlift switch scenario)
adds one row video alert (9.0 → 9.7%).

**Not fixed here (next task).**

## Known limitations

- **Side bends need a front view.** Side-on, the bend runs along the camera depth axis,
  where MediaPipe is weakest. At 45°, one side's bends read too small to count (the app
  counted half the reps).
- **Front-view push-ups and rows count less reliably** (75–79%): elbow bend is
  foreshortened.
- **The dataset is 15 fps** while live is 30 fps. Validate on a few webcam recordings.
- **Squat-selected switch detection is 75%** (front view 62%). Front-on, a curl / row / side
  bend can look like knee "progress" to the squat validator. The classifier helps (+4 points)
  but doesn't close the gap.
- **Switching to a side bend seen from the side / diagonal** is caught ~50–60% of the time:
  side bends aren't supported from those views at all.
- **Most squat / curl form checks are advisory:** the dataset can't validate them (above).
- **Deadlift / hip thrust** still use Kaggle frame sequences (recording plan above).

## Reproduce

```bash
# dataset extracted at <repo>/A Multi-View Raw Video Dataset of Seven Fitness Ex/
cd ml-pipeline/fitness7
../venv/Scripts/python.exe extract_landmarks.py --workers 9
../venv/Scripts/python.exe extract_landmarks.py --workers 9 --exercises squat bicep_curl --quality good bad
../venv/Scripts/python.exe export_bin.py
node --import ./esm-loader.mjs replay_angles.mjs
for ex in push_up back squat bicep_curl; do ../venv/Scripts/python.exe rules.py $ex; done
../venv/Scripts/python.exe rules.py abs 0.05 front,diagonal          # reps_*.csv
../venv/Scripts/python.exe train_form_rules.py                        # form_rules.json (+ AUC)
node --import ./esm-loader.mjs dump_movers.mjs                        # spec_movers.json
../venv/Scripts/python.exe train_classifier_unified.py --folds        # exerciseClassifierModel.json + cv_models/
node --import ./esm-loader.mjs classifier_baseline.mjs                # classifier on video frames
CLASSIFIER=cv node --import ./esm-loader.mjs validate_movement.mjs && ../venv/Scripts/python.exe evaluate_movement.py
CLASSIFIER=cv node --import ./esm-loader.mjs validate_switch.mjs
node --import ./esm-loader.mjs cue_probe.mjs AFTER
../venv/Scripts/python.exe switch_views.py squat                      # switch detection per view (supported views)
../venv/Scripts/python.exe regression_breakdown.py                    # push-up / side bend / row vs the old engine, per view
../venv/Scripts/python.exe train_classifier_unified.py --other        # "other"-class experiment (not shipped); CLASSIFIER=cv-other
# CLASSIFIER=old: the retired two-model setup (ml-pipeline/archive/) · CLASSIFIER=0: none
```

Extraction takes about 45 min for the 438 training videos on a 12-core CPU.

## Dumbbell shoulder press (added 2026-12-05)

The dataset's `shoulder` folder (25 subjects × front / side / diagonal × good / bad, 150 videos) is a **dumbbell
shoulder (overhead) press**, measured with the app's own angles: the elbow goes from ~85° (dumbbells at the shoulders)
to ~160° (locked out), the wrists finish well above the shoulders (`wristUp` ~0.8) and shoulder flexion reaches ~180°.
A lateral raise would keep the elbow nearly straight all through. It doesn't clash with the side bend's
`lateral_raise` forbidden pattern: that only applies inside a side-bend session, where a press IS a different movement.

- **Bands** (`derive_specs.py --only shoulder`, merged into `spec_bands.json`; the other entries unchanged), front +
  diagonal good reps (1,198 reps, 50 videos): elbow start ≤ 110° (@min p97 108), lockout ≥ 148° (@max p3 149),
  minRom 35° (@dev p2 40). Arms press together or alternate in good clips, so each arm is judged on its own.
- **Views: front and 45° only.** Side-on the far arm is hidden: `train_form_rules.py` flags 41.5 % of good side reps
  vs 34.4 % of bad ones (partial 19 % / 14 %, uneven arms 17 % / 14 %), while front-on elbow flare is 3 % good / 30 % bad.
- **Form rules** (`train_form_rules.py`, `form_rules.json` → `shoulder`; reps from `rules.py shoulder`, 1,441 reps /
  134 videos): partial range AUC 0.61 and elbow flare 0.60 separate good from bad; back arch 0.48, shrug 0.45, uneven
  arms 0.53 and leg drive 0.50 don't → advisory. Uneven arms is not a live check at all (good alternating presses).
- **Stabilizer calibration** (`calibrate_stabilizers.mjs` / `validate_movement.mjs`, the app's validator on the clips):
  elbow flare in the pressing half 55° front / 65° at 45° (good-rep flare rejections 2.3 % at 45°, bad 18.0 %; at 55°
  it was 5.3 %); knees 27° (20° failed 2.0 % of good reps); back arch / shrug / hips at their derived limits.
- **Attempt gate:** the wrist rises ≥ 0.3 torso lengths above the shoulder in the top half (press reps p2 0.35;
  curl frames never above 0.11, p99.9).
- **Mover share** (`share_probe.mjs`): genuine press motion has the elbows' share at p10 0.12 (the shoulders, trunk
  and both elbows all move), so `moverShareMin` is 0.10 (p10 × 0.8, as for the other exercises). At 0.25 (the curl's
  value) real good press sessions showed ~78 s of false "wrong exercise" per 3 minutes.
- **`arm_down` forbidden pattern:** inside a rep the wrist is never below the shoulder in a press (good reps sit at
  wristUp ≥ ~0 even at the bottom). A curl in a press session moves the same elbow the same way and only failed the
  attempt gate, so it was never flagged; with `arm_down` it is (named "curl" in 2.4 s, simulate-shoulder.mjs).
- **Real sessions** (`session_mismatch_probe.mjs`, 50 good front / 45° clips wrapped in setup + exit movements, the
  8-class classifier): false wrong-exercise time 0.09 s per 3-min session (worst 4.7 s); the other exercises' rows
  are identical to the pre-press commit 07cead7. Rep counts (`validate_movement.mjs shoulder`): good front 289 counted /
  8 rejected, good 45° 290 / 14; bad front 221 / 77 (elbow flare 49, partial 24), bad 45° 221 / 85 (flare 55, partial 30);
  side view: not judged (camera hint).
- **Classifier:** one 8-class model (press = a normal class, side view left out); before / after for every class in
  `reports/shoulder_press/`.
- **Synthetic scenarios:** `motionforge-frontend/scripts/simulate-shoulder.mjs`, reported separately from the 249
  (`reports/shoulder_press/scenarios.md`).
