# Engine: READ-ONLY summary (ENGINE FREEZE: never edit any file named here)

Rule (Zain, word for word): "Engine freeze: never change the workout engine or the exercises; they work correctly."
New code may only READ engine outputs (the saved session record, `movementSession` per-frame output). If a task
seems to need an engine change: STOP and ask. Regression: `scripts/simulate-movements.mjs` must stay 249 / 249 and
byte-identical (docs/HANDOVER.md §7; docs/testing/test-report.md "Retest after fixes").

## 1. The frozen files (FE = `motionforge-frontend/src`)
| File | Lines | Role |
|---|---|---|
| `hooks/usePoseDetection.js` | 272 | MediaPipe Pose, camera / video-file driver, fps watch, full → lite drop (`:82-87`) |
| `hooks/poseInit.js` | 138 | Staged load: loading → warming → ready, each ≤ 30 s (`constants.js` PERFORMANCE `POSE_INIT_TIMEOUT_MS`) |
| `utils/landmarkStabilizer.js` | 94 | Low-visibility / jumping joints hold ≤ 200 ms, then count as missing |
| `utils/oneEuroFilter.js` | 33 | One Euro filter (1.0 / 0.02 / 1.0) |
| `utils/angleCalculator3D.js` | 370 | 3D angles + derived features (`calculateAllAngles`) |
| `utils/bodyKinematics.js` | 197 | Torso body-frame features |
| `utils/movementSpecs.js` | 465 | Per-exercise specs (`MOVEMENT_SPECS` `:80`; squat `:81`, deadlift `:159`, curl `:198`, hip thrust `:251`, push-up `:277`, side bend `:329`, row `:379`) |
| `utils/movementValidator.js` | 801 | Per-frame rep state machine + checks (`createMovementValidator` `:80`, `finishRep` `:295`) |
| `utils/movementMismatch.js` | 366 | Wrong-exercise detector |
| `utils/movementSession.js` | 234 | Glues validator + mismatch + classifier; logs / revokes reps |
| `utils/exerciseClassifier.js` + `exerciseClassifierModel.json` | 102 + 2.3 MB | 7-class Random Forest, JSON tree walk |
| `utils/setTracker.js` | 130 | One set per session, auto-end at the target |
| `utils/sessionScoring.js` | 244 | Session score + outcome |
| `utils/constants.js` engine groups | – | THRESHOLDS `:25`, MOVEMENT `:304`, MISMATCH `:440`, SCORING `:502`, PERFORMANCE `:582`, LANDMARK_STABILITY `:608`, SESSION_SCORING `:858` |
| `utils/exerciseCatalog.js` | 180 | Exercise lists (`VISIBLE_EXERCISES` `:45`; deadlift / hip thrust commented out `:47,49`) |
| `pages/workout/LiveWorkoutPage.jsx` | 1275 | Engine wiring. Only allowed non-engine edits so far: the LiveFlagBanner import / placement (`:28`, `:1161`) and the "High form risk" text (`:1167`) |
| `ml-pipeline/fitness7/form_rules.json` | – | Form-check thresholds (copied into `constants.js`, `:253-256`; the app doesn't load the JSON) |

## 2. How a rep is judged (summary only)
- Squat mover: `avgKneeAngle`, start ≥ 145°, end < 110°, minRom 40 (`movementSpecs.js:106`).
- States: idle → ready → moving → bottom → back to ready = one rep (`movementValidator.js:523, 553, 564`). Curls /
  rows are judged per arm; arm completions within `MERGE_WINDOW_MS` (700 ms) merge into one rep (`:414-424`).
- A rep is VALID only if it reaches the end band, travel is met, the stabilizers hold, no forbidden pattern fires
  and the tempo is OK. Otherwise it is REJECTED with a reason (`claude.md` "Movement Validation").
- Feedback has two layers: joint colours on the raw value (~33 ms) and text cues on the One-Euro value (~250 ms)
  (`claude.md` "Feedback System"; docs/validation-results.md latency table).
- Wrong exercise: a 4 s window plus classifier naming. No reps count while a mismatch is active, and reps since
  its evidence began are revoked (`claude.md`).
- Model: webcam = full model (complexity 1), dropping to lite after 2 windows < 20 fps
  (`constants.js` PERFORMANCE `CAMERA_MODEL_ORDER [1,0]`, `LOW_FPS_WINDOWS 2`, `MIN_FPS 20`). Video file:
  heavy → full → lite (`FILE_MODEL_ORDER [2,1,0]`).
- Score: the mean rep score over all attempts. A rejected rep scores ≤ 50, a different movement 0, and there is
  no default 100 / 0 (`constants.js` SESSION_SCORING `:858-867`).

## 3. Outputs other modules may READ
- The session record (`utils/sessionRecord.js`): `reps[].errors[{key, first_ms, peak_severity, duration_ms}]`,
  `active_seconds`, `camera_view`, `error_counts`, `injury`, and others. The injury tracker reads these
  (injury.md).
- The live `injury.flags` from `utils/injuryRisk.js` `sessionInjury`. The live banner reads them
  (`components/injury/LiveFlagBanner.jsx:4-17`).

## 4. Known engine limits (documented; all frozen)
- D-4: a rep held at exactly the end value isn't counted. This causes the 4 QA failures.
- D-11…D-14, D-16…D-18: accuracy on real footage, e.g. side-bend and push-up counting, bad-form recall, the
  ~0.8 s counter delay on curl / row, and switch detection (docs/testing/test-report.md defect log, lines
  1026-1033).
- PARKED: bicep curl counting a rep twice / arm joint sync.
