# MotionForge 3D — Code Defence Map

Repo state: `main` @ `da7efd6`. Every path / function / line / number below was read from the code or a saved
output file on 2026-10-19. Paths are relative to the repo root. Shorthand: **FE** = `motionforge-frontend/src`,
**BE** = `motionforge-backend/app`, **ML** = `ml-pipeline/fitness7`. "NOT IMPLEMENTED" / "NOT FOUND" /
"NOT SAVED" mark things that do not exist. No secret values are shown.

---

## 1. FOLDER MAP

```
motionforge-frontend/
  index.html, vite.config / tailwind.config.js / postcss.config.js / eslint.config.js
  package.json                      dependencies + scripts (dev, build, test, test:qa, test:e2e)
  scripts/copy-mediapipe.mjs        copies @mediapipe/pose + camera_utils into public/mediapipe/ (self-hosted model files)
  scripts/simulate-movements.mjs    249-scenario engine regression harness (synthetic poses → real engine)
  scripts/latency-harness.mjs       timed-fault feedback-latency harness
  scripts/esm-loader.mjs            lets Node tests import the app's ESM/JSON modules
  src/
    main.jsx, App.jsx               React entry; all routes (ProtectedRoute / AuthRoute / feature flags)
    components/layout/              AppShell (sidebar + header), AuthShell, ProtectedRoute, AuthRoute, navConfig
    components/ui/                  Button, Card, Input, Badge, Kit (SectionLabel, StatCard, Tabs…), DataStates, Toaster
    components/workout/             SessionSummaryContent, SetResultCard, AthleteStatsCard
    components/gamification/        GamificationParts (PeriodTabs, RankingList…)
    pages/auth/                     Landing, Login, Register, ForgotPassword, ResetPassword
    pages/onboarding/               ProfileSetup, ModeSelection, Preferences, WorkoutPlanPage (My Plan)
    pages/dashboard/DashboardPage   KPIs, Next goal, Today's workout, Recent sessions
    pages/workout/                  WorkoutSetupPage, LiveWorkoutPage (camera + AI loop), SessionSummaryPage
    pages/analytics/                PerformanceDashboard, DetailedAnalytics, ProgressHistory
    pages/gamification/             GamificationDashboard, Badges, Leaderboard, Challenges
    pages/injury/                   InjuryRiskPage (/injury, real data); InjuryAnalysis + Recommendations (old mock-ups, flag off)
    pages/coach/CoachPage           local AI Coach (/coach)
    pages/chatbot/ChatbotPage       old mock-up (flag off)
    pages/settings/, pages/system/  profile / settings / privacy / notifications / subscription; help / about / error
    hooks/
      usePoseDetection.js           MediaPipe Pose instance, camera / video-file driver, fps + model fallback
      poseInit.js                   staged model loading with timeouts and heavy→full→lite fallback
      usePlanCompletion.js          plan completion from real saved sessions
      useAnalytics.js, useGamification.js, useSession.js
    services/
      api.js                        the ONLY axios instance + every API call
      sessionOutbox.js              localStorage queue factory (offline-safe save)
      sessionService.js             outbox wiring, saveSession, retry/backoff, set-progress
      analyticsService.js, gamificationService.js, settingsService.js, insightsService.js
    store/                          Zustand: authStore, profileStore, analyticsStore, gamificationStore, sessionStore, athleteResultStore, toastStore
    utils/                          the AI engine + pure logic:
      landmarkStabilizer.js         visibility/jump guard before angles
      oneEuroFilter.js              One Euro smoothing filter
      angleCalculator3D.js          3D joint angles + all derived features (calculateAllAngles)
      bodyKinematics.js             torso body-frame features (flexion, elbow-to-torso, valgus ratio…)
      movementSpecs.js              per-exercise data-derived rules (movers, stabilizers, forbidden, views)
      movementValidator.js          per-frame rep state machine + form checks + accept/reject
      movementMismatch.js           wrong-exercise detector
      movementSession.js            glues validator + mismatch + classifier; logs/revokes reps
      exerciseClassifier.js         Random-Forest tree walker; exerciseClassifierModel.json = the model
      setTracker.js                 set target / auto-end / next set
      sessionScoring.js             session score + outcome
      sessionRecord.js              builds the ~2 KB session record
      athleteMetrics.js             Athlete-mode post-processing
      workoutPlanGenerator.js       plans, week volumes, rest, week unlock
      planCompletion.js             saved sessions → plan completion map
      injuryRisk.js                 live per-session injury score (saved with the record)
      injuryRiskReport.js           Injury Risk page (14-day summary) ; injuryRecommendations.js
      coachKnowledge.js             AI Coach intents/answers
      skeletonRenderer.js           2D canvas AR overlay ; skeleton3D.js Three.js 3D skeleton
      constants.js                  every threshold / timing constant
      features.js                   feature flags
      (legacy, not imported by the app: poseEngine.js, exerciseRecognition.js, exerciseDefinitions.js, preferenceThresholds.js)
  tests/                            node:test unit tests (*.test.mjs), tests/qa (QA suite), tests/part-d (engine harness)
  e2e/                              Playwright specs (specs/), part-d live-clip runner, screens/ screenshot script

motionforge-backend/
  app/main.py                       FastAPI app, CORS, router mounting, /health
  app/config.py                     pydantic-settings Settings (env vars)
  app/database.py                   SQLAlchemy engine, SessionLocal, get_db
  app/timeutil.py                   UTC / ISO helpers
  app/auth/                         router (register/login/…), service (bcrypt, JWT, reset email), dependencies (current user), schemas
  app/users/                        User model, /users/me, export, delete, notifications, leaderboard visibility
  app/profiles/                     Profile model + /profile/me endpoints (logic inline in router)
  app/sessions/                     WorkoutSession/ExerciseSet/RepData/InjuryFlag models, schemas (SessionRecordIn), service (save_record…), router
  app/analytics/                    metrics.py (pure: weighted_accuracy, streaks…), service.py (SQL), router
  app/gamification/                 catalog.py (all numbers), engine.py (pure rules), service.py (ledger/sync/leaderboard), models, router
  app/injury/, app/chatbot/         empty routers (future scope)
  migrations/001…015 *.sql          PostgreSQL schema (run in Supabase SQL editor)
  scripts/                          backfill_gamification.py, seed_demo_user.py
  tests/                            pytest (conftest uses embedded PostgreSQL via pgserver), tests/qa (QA suite + e2e_server.py)

ml-pipeline/
  pose_landmarker_full.task, pose_landmarker_heavy.task   MediaPipe Tasks models used offline
  extract_classes.py, data/                                Kaggle frame sequences (deadlift / hip thrust source)
  archive/                                                 retired models + their scripts (train_classifier.py, export_classifier.py…)
  fitness7/                                                the current pipeline:
    extract_landmarks.py   MediaPipe on dataset videos → landmarks/*.npz
    extract_kaggle.py      MediaPipe on Kaggle frame folders → landmarks/kaggle/*.npz
    export_bin.py          .npz → bin/*.bin (float32) + bin/index.json
    replay_angles.mjs      runs the APP'S calculateAllAngles() on every frame → angles.csv
    reps.py                rep segmentation + independent reference rep count
    derive_specs.py        percentile bands for movementSpecs → spec_bands.json
    train_form_rules.py    form-check thresholds + AUC → form_rules.json, form_rules_report.txt
    dump_movers.mjs        movementSpecs movers → spec_movers.json (in-rep frame filter)
    train_classifier_unified.py   the 7-class Random Forest → FE/utils/exerciseClassifierModel.json (+ cv_models/)
    classifier_unified_report.md  saved CV results ; cv_models/fold0-4.json + folds.json
    validate_movement.mjs, validate_switch.mjs, evaluate_movement.py, cue_probe.mjs …  evaluation probes
    part_d/                Part D (QA) evaluation scripts
```

---

## 2. FEATURE → FILE TABLE

| Feature | File(s) : line | Inputs → outputs | Called by → calls next |
|---|---|---|---|
| **Register** | FE `pages/auth/RegisterPage.jsx:49` handleSubmit → `services/api.js` registerUser; BE `auth/router.py:13` register | email, password, full_name → 201 `TokenResponse` (JWT + user) ; 400 duplicate email / short password | Register form → `hash_password` (BE `auth/service.py:10`), `create_access_token` (`:21`) → store `login()` → `/onboarding/profile` |
| **Login** | FE `pages/auth/LoginPage.jsx:22` handleLogin (`:41` loginUser); BE `auth/router.py:36` | email, password → `TokenResponse`; 401 invalid, 403 disabled | Login page → `verify_password` (`auth/service.py:14`) → `create_access_token` → `authStore.login` (`store/authStore.js:21`) saves `motionforge_token` |
| **Logout** | FE `components/layout/AppShell.jsx:94` handleLogout → `authStore.logout` (`authStore.js:30`); BE `auth/router.py:49` | clears localStorage token/user/profile | Client-side only: `api.logoutUser` (api.js:41) exists but **is not called anywhere**; JWTs are stateless |
| **JWT create / verify** | BE `auth/service.py:21` create_access_token, `:36` verify_token; `auth/dependencies.py:12` get_current_user, `:30` get_current_active_user | HS256 (`config.py:26`), expiry 60 min (`config.py:27`) | Every protected route `Depends(get_current_active_user)`; 401 bad token, 400 inactive |
| **Protected routes** | FE `components/layout/ProtectedRoute.jsx`, `AuthRoute.jsx`; `App.jsx` routes | `isAuthenticated` + onboarding step → children / redirect | Wraps every signed-in route |
| **Password reset email** | BE `auth/router.py:55` forgot, `:65` reset; `auth/service.py:27` create_reset_token, `:43` verify_reset_token, `:50` send_reset_email; FE `ForgotPasswordPage.jsx:26`, `ResetPasswordPage.jsx:52` | email → JWT with `type:"reset"`, 30 min (`config.py:29`) emailed via SMTP (link `FRONTEND_URL/reset-password?token=`) ; token + new password → 200 / 400 | Not stored in DB (stateless JWT) |
| **Axios client & interceptors** | FE `services/api.js:7` instance, `:13` request, `:21` response | baseURL `VITE_API_URL` (default `http://localhost:8000/api/v1`), timeout 10 000 ms; adds `Authorization: Bearer <motionforge_token>`; on 401 (non-`/auth/` URL) clears token+user and redirects to `/login` | Every service function |
| **Camera start / MediaPipe load** | FE `hooks/usePoseDetection.js:21` hook, `:134` initPose, `:98` createPose, `:210` `new Camera(video,{onFrame})` 640×480; `hooks/poseInit.js:78` initPoseModel | stages loading → warming → ready, each ≤ `POSE_INIT_TIMEOUT_MS` 30 000 (`constants.js:537`); camera order full→lite `[1,0]` (`:541`), file order `[2,1,0]` (`:540`); confidence 0.38 (`:527`) | LiveWorkoutPage `:205` `usePoseDetection(poseFrameBridge)` |
| **Per-frame loop** | camera `onFrame` (`usePoseDetection.js:211`) → `pose.send` → `pose.onResults` (`:113`) → `handleResults` (`:65`, fps + lite fallback after `LOW_FPS_WINDOWS`=2 windows < `MIN_FPS`=20, `:85`) → `poseFrameBridge` (LiveWorkoutPage `:191`) → **`onResults` (LiveWorkoutPage `:310`)**; video files: `requestAnimationFrame(runFrame)` (`usePoseDetection.js:176`) | one MediaPipe result per frame | `onResults` calls stabiliser `:313`, angles `:341`, 2D overlay `:353`, 3D `:356`, session `:375`, state `:401` |
| **Landmark stabiliser** | FE `utils/landmarkStabilizer.js:23` createLandmarkStabilizer, `:34` process; constants `LANDMARK_STABILITY` (`constants.js:548`) | VIS_MIN 0.5; HOLD_MS 200; RESET_GAP_MS 500; jump > max(0.25 torso, 6 torso/s × dt); LOW_FPS 20 → extra smoothing `LOW_FPS_FILTER` {0.8, 3, 1}; KEY_UNRELIABLE_MS 1000 | LiveWorkoutPage `:313` → returns {image, world} landmarks to `calculateAllAngles` |
| **One Euro filter** | FE `utils/oneEuroFilter.js:18` createOneEuroFilter | value, tMs → smoothed value; defaults minCutoff 1.0, beta 0.02, dCutoff 1.0, resetAfterMs 500 | Validator per judged field (`movementValidator.js:129`, `MOVEMENT.ONE_EURO` `constants.js:347`); stabiliser at low fps |
| **Joint angle (3D)** | FE `utils/angleCalculator3D.js:14` calculateAngle3D; `:89` calculateAllAngles | A,B,C (x,y,z) → acos(BA·BC / (‖BA‖‖BC‖)) in degrees; null if a point is missing / zero-length | `onResults` `:341` → angles object to validator / classifier |
| **Exercise rules** | FE `utils/movementSpecs.js:80` MOVEMENT_SPECS (squat `:81`, deadlift `:159`, curl `:198`, hip thrust `:251`, push-up `:277`, side bend `:329`, row `:379`); squat mover `:106` start 145 / end 110 / minRom 40; visible list `utils/exerciseCatalog.js:45` | data-derived bands | read by validator, mismatch detector, coach |
| **Validator stages + rep counting** | FE `utils/movementValidator.js:80` createMovementValidator; `:442` onFrame; transitions idle→ready `:523`, ready→moving `:553`, moving→bottom `:564`, back to start → `finishRep` + ready `:590`; missing `:512`/`:783`; `:295` finishRep; `:319` partial_range; `:414` two-arm merge (MERGE_WINDOW_MS 700) | angles, visibility, t → {repEvents, errors, jointStates, status} | `movementSession.js:132` |
| **Form-error detection + feedback** | validator stabilizer checks + leaky evidence `applyEvidence` `movementValidator.js:193` (SHOW_MS high 120 / medium 180); cue selection `movementSession.js:117` pickCue; tips panel throttle `LiveWorkoutPage.jsx:299`, `:381` pushTips | per-frame text cue + joint colours | **Voice feedback: NOT IMPLEMENTED** (no speechSynthesis in code; Settings "Voice Feedback" toggle is local state only) |
| **Wrong-exercise detector** | FE `utils/movementMismatch.js:61` createMismatchDetector; background validators `:72`; `:161` onFrame; `:125` pickName; message `:337`; constants `MISMATCH` (WINDOW_MS 4000, CLASSIFIER_EVIDENCE_MIN 0.8, CLASSIFIER_MS 1500, CLASSIFIER_NAME_MIN 0.7, ARM_STILL_MS 1000, ENGAGE_MS 5000, CLASSIFIER_TRIGGER [squat, curl]) | angles + selected validator output + classifier → {active, name, message, evidenceStartT} | `movementSession.js:134`; on activation reps revoked (`movementSession.js:136` revoke) |
| **Set tracker / auto-end** | FE `utils/setTracker.js:42` createSetTracker, `:51` update; LiveWorkoutPage `:727` | valid count → `set_complete` at target, `finish` after COMPLETE_MS 2000 → `handleEnd` (`:660`) | `setupChoices` `:25`, `mergePendingProgress` `:101`, `setSummary` `:124` |
| **Session scoring** | FE `utils/sessionScoring.js:46` scoreSession, `:66` sessionOutcome; constants `SESSION_SCORING` | mean rep score over all attempts; rejected ≤ 50, different_movement = 0; mismatch > 25 % caps at 100×(1−share) | live page + `buildSessionRecord` |
| **3D avatar** | FE `utils/skeleton3D.js:26` class Skeleton3DRenderer (Three.js Scene / PerspectiveCamera / WebGLRenderer), `:84` update; 2D overlay `utils/skeletonRenderer.js:78` drawSkeleton | world landmarks + joint states → rendered only when update() gets a frame | LiveWorkoutPage `:356` / `:353` |
| **Session outbox + retry** | FE `services/sessionOutbox.js:15` createSessionOutbox; `services/sessionService.js:24` outbox, `:50` saveSession, scheduleRetry (5 s × 2^n, max 5 min), `initSessionSync` (flush on `online`) | record → localStorage `mf_session_outbox:<user>` first, then `POST /sessions/complete`; 4xx (not 401/408/429) → status failed | LiveWorkoutPage `:703` `saveSession(record)` |
| **POST /sessions/complete** | BE `sessions/router.py:29` complete_session; schema `sessions/schemas.py:120` SessionRecordIn; `sessions/service.py:28` assert_no_raw_pose, `:86` save_record, `:45` status_of | **201** new session · **200** same client_session_id again (idempotent) · **413** body > 200 KB · **422** not JSON / not an object / raw-pose key / schema invalid · **409** client_session_id belongs to another user (`service.py` `_by_client_id`) · **401** missing/invalid token · **400** inactive user | save_record → `after_session_saved` → gamification `award_for_session` (savepoint) → response `gamification_events` |
| **XP ledger, cap, level, streak, badges** | BE `gamification/engine.py:89` compute_session_xp, `:122` badge_states, `:252` assign_week; `catalog.py:19` total_xp_for_level, `:25` level_for_xp, XP constants `:46–54`, BADGES `:78`, CHALLENGES `:104`; `service.py:162` sync, `:312` award_for_session, `:545` leaderboard; `analytics/metrics.py:32` streaks | base 50 (set 1 only), +5/rep ≥ 90 (max 50 reps), +20 perfect set, +100 score > 90 with ≥ 5 valid, cap 1 500/local day | GET /gamification/me → sync; POST /sessions/complete → award |
| **Workout plans** | FE `utils/workoutPlanGenerator.js:491` generateWorkoutPlan, `:81` planRotation, `:95` planVolume, `:36` REST_SECONDS, `:279` GYM_WEEK_VOLUMES, `:300` ATHLETE_WEEK_VOLUMES, `:349` checkAndAdvancePlanWeek; `utils/planCompletion.js:37` buildCompletionMap; `hooks/usePlanCompletion.js:19` | profile → plan; saved sessions → completion; all plan days full → next week | My Plan page, Dashboard, Workout Setup |
| **Athlete mode** | FE `utils/athleteMetrics.js:57` computeAthleteMetrics (`:32` repsPerMinute, `:37` consistencyPct ≥ 3 reps, `:45` fatigueCheck ≥ 6 reps, drop ≥ 10) | Athlete records → `athlete_metrics` | buildSessionRecord |
| **Injury module** | Live score `utils/injuryRisk.js:45` sessionInjury (saved in record); page `pages/injury/InjuryRiskPage.jsx:93` + `utils/injuryRiskReport.js:83` buildInjuryReport, `:42` riskLevelFor; flag `injuryRisk` | last 14 days of saved sessions → region levels | BE `injury/router.py` empty; injury_flags written by save_record |
| **AI coach / chatbot** | `pages/coach/CoachPage.jsx:16`; `utils/coachKnowledge.js:73` matchIntent, `:126` buildAnswer | question → local keyword intent → answer (no external API) | BE `chatbot/router.py` + `service.py`: empty stubs; old `ChatbotPage` behind flag `chatbot=false` |
| **Analytics dashboard** | BE `analytics/router.py:26` overview, `:31` progress, `:37` exercises, `:43` errors, `:49` key-metrics; `analytics/service.py:85` overview (raw SQL over `workout_sessions`, local-day buckets); `metrics.py:21` weighted_accuracy | tz, period, mode → JSON | FE `services/analyticsService.js` + `store/analyticsStore.js` (60 s cache) |
| **Database** | models: `users/models.py:8` User, `profiles/models.py:8` Profile, `sessions/models.py:17/65/84/105`, `gamification/models.py:15/28/39/56`; `database.py:14` engine (pool_pre_ping, pool_recycle 1800), `:30` SessionLocal, `:34` get_db; `migrations/001…015` | — | — |

---

## 3. DATA SCIENCE / ML PIPELINE

### a) Datasets
| Item | Fact | Source |
|---|---|---|
| Main dataset | *Multi-View Raw Video Dataset of Seven Fitness Exercises with Good/Bad Form Labels*, Mendeley Data, doi:10.17632/kgbb3yn47p.2, CC BY 4.0 | ML `README.md:3–6` |
| Description | 26 subjects, front / side / diagonal views, good and bad form, 15 fps smartphone video | ML `README.md:5–6` |
| Location / loader | `<repo>/A Multi-View Raw Video Dataset of Seven Fitness Ex/Dataset Exercise Quality-wise/<exercise>/<good|bad>/*.mp4` (not in git); `extract_landmarks.py:28` DATASET, `:84` main | code |
| Folder → class | squat→squat, bicep_curl→dumbbell_bicep_curl, push_up→pushup, abs→dumbbell_side_bend, back→dumbbell_bent_over_row | `train_classifier_unified.py:47` VIDEO |
| Second source | Kaggle frame sequences (deadlift incl. "romanian deadlift", hip thrust), `ml-pipeline/data/extracted`, read by `extract_kaggle.py:20–24`, 10 fps assumed (`KAGGLE_FPS`) | code |
| Clips in `bin/index.json` | 1 239 total: abs 150, back 144, bicep_curl 154, squat 152, push_up 144, shoulder 150, tricep 154, deadlift 130, hip_thrust 60, bicep 1; includes 9 team clips (subject `U…`, excluded from training `train_classifier_unified.py:122`) | read of `bin/index.json` |
| Good/bad per class (video) | abs 75/75, back 72/72, bicep_curl 79/75, squat 77/75, push_up 72/72 | `bin/index.json` |
| Label meaning | per **video**: `good` or `bad` form (folder name); exercise from folder; no per-rep or per-fault labels, no rep counts | README `:64–67`, folder layout |
| Subjects used per class (training, in-rep frames) | row 24, curl 25, side bend 25, push-up 24, squat 25; deadlift 129 / hip thrust 55 **clips** (Kaggle clip = group) | `classifier_unified_report.md:2` |

### b) Landmark extraction
- `ML/extract_landmarks.py:36` `extract(video_path)`: MediaPipe Tasks **PoseLandmarker** with `pose_landmarker_full.task` (`:29`), `RunningMode.VIDEO`, `num_poses=1`, detection/tracking confidence 0.5 (`:47–53`); OpenCV reads frames, timestamp `i*1000/fps` (`:66`).
- Output `landmarks/<exercise>/<quality>/<stem>.npz` with `image (N,33,4)`, `world (N,33,4)` (x,y,z,visibility), `found (N,)`, `fps, width, height` (`:79`); missing pose → NaN rows.
- Multiprocessing `Pool(--workers)` (`:84–106`). Kaggle: `extract_kaggle.py:27` same model on JPEG frame folders.
- `export_bin.py:17` flattens to `bin/<id>.bin` (float32, 33×8 per frame: image xyzv + world xyzv) and writes `bin/index.json` (id, exercise, quality, view, subject, frames, fps, width, height).

### c) Feature engineering (training = live)
- `ML/replay_angles.mjs` imports **the app's own** `calculateAllAngles` (FE `utils/angleCalculator3D.js:89`) and writes every numeric field per frame to `angles.csv` (`replay_angles.mjs:44`). No Python re-implementation; README `:50–52`.
- Features used by the model (39, order = JSON `features`), feature sets in `train_classifier_unified.py:58` BASE (19) + `:68` BODY (20):

| # | Feature | How computed (FE file:line) |
|---|---|---|
| 1–3 | left/right/avgKneeAngle | 3D angle hip–knee–ankle (`angleCalculator3D.js:155–156`, avg `:163`) |
| 4–6 | left/right/avgHipAngle | shoulder–hip–knee (`:157–158`, `:164`) |
| 7–9 | left/right/avgElbowAngle | shoulder–elbow–wrist (`:159–160`, `:165`) |
| 10–12 | left/right/avgShoulderAbductionAngle | hip–shoulder–elbow (`:181–190`) |
| 13–15 | left/right/avgShoulderElevationAngle | elbow–shoulder–hip (`:177–179`) |
| 16 | spineAngle | shoulder-mid–hip-mid–knee-mid (`:161`) |
| 17 | shoulderTilt | left shoulder–shoulder-mid–right shoulder (`:162`) |
| 18 | trunkForwardLeanDeg | atan2(horizontal, vertical) of hip-mid→shoulder-mid incl. z (`:255`) |
| 19 | hipShoulderLateralDeg | atan2(|dx|, dy) of hip-mid→shoulder-mid (`:247`) |
| 20 | trunkInclineDeg | acos(up-component of trunk axis) — 0 upright, 90 horizontal (`getTrunkTilt` `:55`, `:318`) |
| 21 | trunkSagittalDeg | forward/back trunk component vs gravity (`:332`) |
| 22 | trunkSideBendDeg | |sideways trunk component vs gravity| (`:329`) |
| 23 | shoulderFacingRatio | |Δx| / horizontal shoulder-line length (`:335`) |
| 24 | chestUpDeg | acos(−f.y), chest direction vs gravity (`bodyKinematics.js:183`) |
| 25 | kneeAnkleWidthRatio | knee separation / ankle separation along hip line (`bodyKinematics.js:177`) |
| 26 | bodyLineHipOffset | signed hip distance from shoulder→ankle line / line length (`angleCalculator3D.js:343`) |
| 27 | minElbowAngle | min(left, right elbow) (`:172`) |
| 28–29 | left/rightShoulderFlexionDeg | atan2(forward, down) of upper arm in body frame (`bodyKinematics.js:73`) |
| 30–31 | left/rightElbowTorsoDist | elbow distance to trunk line / torso length (`:75`) |
| 32–33 | left/rightElbowBehindTorso | −(upper arm · forward) / torso length (`:76`) |
| 34–35 | left/rightWristUp | −wrist height vs shoulder / torso length (`:95`) |
| 36–37 | left/rightForearmFromDownDeg | forearm angle from straight down (`:89`) |
| 38–39 | left/rightUpperArmWorldFlexDeg | upper arm vs world vertical (`:84`) |

- Angles use **world landmarks** (metric, hip-centred) when available (`angleCalculator3D.js:96`); body-frame distances are divided by torso length (`bodyKinematics.js` header) — that is the only normalisation. Missing values are imputed with the **training median** (`SimpleImputer(strategy="median")`, `train_classifier_unified.py:145`; medians shipped in the JSON).
- Frames kept: **in-rep only** — `in_rep_mask` (`train_classifier_unified.py:88`): mover at least `IN_REP_FRACTION = 0.3` (`:53`) of the way from its start band to its working end (movers from `spec_movers.json` ← `dump_movers.mjs`). Side bend: front view only (`:128`).

### d) Rep segmentation & threshold derivation
- `ML/reps.py:35` `segment` — prominent extremum of the median-smoothed primary signal (PRIMARY `:16`, e.g. push-up/row avgElbowAngle min, prominence 25°; squat avgKneeAngle min 25°; side bend |signed bend − median| 8°); `:67` `reference_count` = independent reference rep count.
- `ML/derive_specs.py` (`:61` segment, `:81` rep_rows, `:113` main): good-form reps → percentiles `[.02, .05, .5, .95, .97, .98]` (`:127`): movers = 5th/50th/95th pct of start, working-end value and range; stabilizers = 97th pct of drift from rep start, or 2nd/98th pct of the absolute value (`derive_specs.py:1–13`). Output **`spec_bands.json`**.
- How the app gets them: **the app does not load `spec_bands.json`**; the bands are written into `FE/utils/movementSpecs.js` (header `:6–12`), then checked/widened per rep by `calibrate_stabilizers.mjs` (keeps ≥ 99 % of good reps, widened where > ~2 % of good reps fail).
- Form rules: `ML/train_form_rules.py:97` `thresholds` = quantile of GOOD reps at a target false-alarm rate (2 % push-up / row, 3 % side bend / squat / curl, `RULES` `:25–64`); `ADVISORY_AUC = 0.6` (`:67`) — a check whose AUC < 0.6 is `advisory`. Output `form_rules.json`, `form_rules_report.txt`.

### e) Training
| Item | Value | Source |
|---|---|---|
| Script | `ML/train_classifier_unified.py` | — |
| Library | scikit-learn **1.9.1** (numpy 2.5.3, pandas 3.0.6, scipy 1.18.1, mediapipe 0.10.35, Python 3.12.4) | installed in `ml-pipeline/venv` |
| Model | `RandomForestClassifier` | `:146` |
| Hyperparameters | `n_estimators=50`, `max_depth=depth` (chosen **12**), `class_weight="balanced"`, `random_state=42` (seed), `n_jobs=-1`; other sklearn defaults | `:143–149`; config in JSON `meta.config` |
| Search space | feature set `base19` vs `base+body` × depth 8 / 10 / 12; pick = best worst-class accuracy, then best mean, then smaller depth | `:75–76`, `:225` |
| Balancing | each class randomly sampled to ≤ `PER_CLASS_TRAIN = 4000` frames per fit (`:54`, `:144`) + `class_weight="balanced"` | — |
| Frames per class (final fit) | deadlift 3 194, hip_thrust 1 338, the five video classes 4 000 each (of 34 927 row / 33 331 curl / 10 095 side bend / 23 996 push-up / 32 819 squat in-rep frames) | report `:1` + cap |
| Validation | `GroupKFold(5)` grouped by **subject** (Kaggle: clip) — `cross_val` `:157`, loop `:161` | — |
| Why grouped | frames of one person are near-duplicates; a frame split would leak the same subject into train and test and inflate accuracy (docstring `:17–19` "never by frame") | code comment |
| Final model | trained on ALL subjects with the chosen config after CV (`:262`) | — |

### f) Evaluation (saved results)
Saved in `ML/classifier_unified_report.md` and the model JSON `meta.cv_accuracy`:

| Config (5-fold subject CV) | min class | mean of classes |
|---|---|---|
| base19 depth 8 / 10 / 12 | 0.853 / 0.872 / 0.877 | 0.932 / 0.938 / 0.941 |
| base+body depth 8 / 10 / 12 | 0.920 / 0.923 / **0.927** | 0.956 / 0.962 / **0.963** |

Per-class held-out accuracy (= recall, pooled over the 5 folds; `meta.cv_accuracy`): deadlift 0.929 · row 0.927 · curl 0.993 · side bend 0.979 · hip thrust 0.983 · push-up 0.991 · squat 0.938.
Per class × view (report): row diagonal 91.7 / front 95.0 / side 92.1 %; curl 99.7 / 99.9 / 98.3 %; push-up 99.3 / 99.2 / 98.5 %; squat 92.1 / 95.9 / 93.4 %; side bend front 97.9 %; deadlift 92.9 %; hip thrust 98.3 %.

**Overall accuracy, confusion matrix and precision/recall/F1: NOT SAVED in any repo file.** They were reproduced on 2026-10-18 by a read-only re-run of `cross_val()` with the shipped config (its per-class recall matched `meta.cv_accuracy` exactly): overall 96.05 % (folds 95.17 / 95.95 / 96.21 / 96.30 / 96.63).

| true \ pred | deadlift | row | curl | side_bend | hip_thrust | pushup | squat |
|---|---|---|---|---|---|---|---|
| deadlift | 2967 | 172 | 0 | 4 | 3 | 15 | 33 |
| row | 1240 | 32368 | 424 | 127 | 6 | 59 | 703 |
| curl | 5 | 126 | 33102 | 8 | 1 | 1 | 88 |
| side_bend | 76 | 91 | 34 | 9887 | 3 | 1 | 3 |
| hip_thrust | 0 | 4 | 0 | 1 | 1315 | 16 | 2 |
| pushup | 94 | 34 | 5 | 1 | 65 | 23769 | 28 |
| squat | 1497 | 498 | 11 | 36 | 0 | 1 | 30776 |

Precision / recall / F1: deadlift 0.505/0.929/0.654 · row 0.972/0.927/0.949 · curl 0.986/0.993/0.990 · side bend 0.982/0.979/0.981 · hip thrust 0.944/0.983/0.963 · push-up 0.996/0.991/0.993 · squat 0.973/0.938/0.955 · macro 0.908/0.963/0.926.
To reproduce (read-only, writes nothing): import `train_classifier_unified` as T, `d = T.load()`, `pred = T.cross_val(d, T.FEATURE_SETS["base+body"], 12)`, `pd.crosstab(d.label, pred)`.

### g) Why this model
- Code / notes: `ml-pipeline/archive/train_classifier.py:3` "Compares a Random Forest (accuracy benchmark) against Logistic Regression" (`:101` LogisticRegression, `:109` summary); `archive/export_classifier.py:2` "Train a compact, JS-exportable Random Forest"; `FE/utils/exerciseClassifier.js:8` "No ML runtime needed in the browser — a plain tree-walk over the exported JSON".
- Other models in code: Logistic Regression (archive). Within the current script only Random Forest with different feature sets / depths. An "other" rejection class experiment exists (`--other`, `:175`), not shipped. Gradient boosting / neural networks: **not in code**.

### h) Export & deployment
- `serialize_tree` (`:79`) → node `{leaf:false, f:<feature idx>, t:<threshold>, l, r}` or `{leaf:true, votes:[…]}`; `export` (`:151`) → `{features, classes, medians, trees}` + `meta` {trained_by, sources, cv_accuracy, config} (`:266–271`).
- File: `FE/utils/exerciseClassifierModel.json`, 2 295 KB (report last line); 50 trees, depth 12, 39 features, 7 classes `[deadlift, dumbbell_bent_over_row, dumbbell_bicep_curl, dumbbell_side_bend, hip_thrust, pushup, squat]`.
- Loaded with `fetch(new URL('./exerciseClassifierModel.json', import.meta.url))` (`exerciseClassifier.js:29–34`); `walk` (`:64`) descends each tree (missing value → average of both branches); `classifyExercise` (`:79`) averages normalised leaf votes → `{label, confidence}`.
- Runs **every pose frame** (`movementSession.js:133`); used by the mismatch detector to name the exercise (confidence ≥ 0.7) and, in squat / curl sessions only, as evidence (≥ 0.8 for 1.5 s of the 4 s window). UI: "This looks like <name>, not <selected>" (`movementMismatch.js:337–339`).

### i) Re-run the pipeline (from `ML/README.md:446–468`, plus derive_specs)
```bash
cd ml-pipeline/fitness7
../venv/Scripts/python.exe extract_landmarks.py --workers 9
../venv/Scripts/python.exe extract_landmarks.py --workers 9 --exercises squat bicep_curl --quality good bad
../venv/Scripts/python.exe extract_kaggle.py                          # deadlift / hip thrust
../venv/Scripts/python.exe export_bin.py
node --import ./esm-loader.mjs replay_angles.mjs                      # angles.csv (app code)
../venv/Scripts/python.exe derive_specs.py                            # spec_bands.json
../venv/Scripts/python.exe train_form_rules.py                        # form_rules.json (+ AUC)
node --import ./esm-loader.mjs dump_movers.mjs                        # spec_movers.json
../venv/Scripts/python.exe train_classifier_unified.py --report       # CV only, writes nothing
../venv/Scripts/python.exe train_classifier_unified.py --folds        # model JSON + cv_models/
CLASSIFIER=cv node --import ./esm-loader.mjs validate_movement.mjs && ../venv/Scripts/python.exe evaluate_movement.py
CLASSIFIER=cv node --import ./esm-loader.mjs validate_switch.mjs
```

### j) Known limitations (from code / saved results)
- Weakest classes: row 92.7 % and deadlift 92.9 % recall; deadlift precision 0.505 (squat and row frames predicted as deadlift).
- Deadlift / hip thrust come from Kaggle frame sequences, not the video dataset (README `:441`).
- Labels are per video (good/bad), so per-fault recall cannot be measured; most squat / curl form checks are advisory (AUC < 0.6) (README `:439`).
- Dataset is 15 fps while live is 30 fps (README `:437`); side bends need a front view (`:432`); front-view push-ups / rows count less reliably (`:435`).
- The classifier is trained on in-rep frames only, so it is not used as evidence on all moving frames (false alerts rose to 12.7 % squat / 32.6 % row when tried — README `:205–207`).
- No dataset subject is held out from the shipped model (final fit uses all subjects; held-out numbers come from CV).

---

## 4. END-TO-END FLOWS

**a) Login → dashboard**
1. `FE/pages/auth/LoginPage.jsx:22` handleLogin → `services/api.js` loginUser → `POST /api/v1/auth/login`.
2. `BE/auth/router.py:36` login → `auth/service.py:14` verify_password → `:21` create_access_token → TokenResponse.
3. `FE/store/authStore.js:21` login() saves `motionforge_token`, user, onboarding step → returns redirect path → `navigate`.
4. `App.jsx` `/dashboard` inside `ProtectedRoute` → `pages/dashboard/DashboardPage.jsx:263` → `analyticsService` / `gamificationService` → `api.js` (request interceptor adds Bearer) → `/analytics/overview`, `/gamification/me`.

**b) One squat rep**
1. `usePoseDetection.js:211` camera onFrame → `pose.send` → `:113` onResults → `:65` handleResults → `LiveWorkoutPage.jsx:191` poseFrameBridge → `:310` onResults.
2. `:313` `landmarkStabilizer.process` (`landmarkStabilizer.js:34`) → `:341` `calculateAllAngles` (`angleCalculator3D.js:89`, knee via `calculateAngle3D` `:14`).
3. `:375` `session.onFrame` (`movementSession.js:130`) → `movementValidator.js:442` onFrame: One Euro on judged values (`:129`); avgKneeAngle ≥ 145° → ready (`:523`); leaves start band → moving (`:553`); ≤ 110° → bottom (`:564`); back to ≥ 145° → `finishRep` (`:295`) → valid / rejected (`:319` partial_range etc.).
4. `movementSession.js` logReps → repCount; `classifyExercise` + mismatch run on the same frame.
5. `LiveWorkoutPage.jsx:353` 2D overlay, `:356` 3D skeleton, `:381` cue to tips panel, `:401` setRepCount → on screen.

**c) Wrong exercise**
1. Same frame loop → `movementSession.js:133` `classifyExercise(angles)` → `:134` `mismatch.onFrame(…, cls)`.
2. `movementMismatch.js:161` collects evidence (misfit / forbidden / background validators `:72` completing valid reps / classifier ≥ 0.8 in squat/curl) over 4 s; armed only after an attempt or still start pose 1 s; `:297` activates, `:125` pickName.
3. `movementSession.js:136` revokes reps since `evidenceStartT`; `:138` error `exercise_mismatch` with `:337` message "This looks like X, not Y" → tips panel + red joints.

**d) Set ends → saved → XP → dashboard**
1. `LiveWorkoutPage.jsx:727` setTracker.update → `set_complete` → after 2 s `finish` → `:660` handleEnd.
2. `:680` `buildSessionRecord` (`sessionRecord.js:70`; score `sessionScoring.js:46`, outcome `:66`) → `:703` `saveSession` (`sessionService.js:50`).
3. `sessionOutbox.js` save: write to localStorage first → `api.completeSession` → `POST /sessions/complete`; offline/failure → stays pending, `scheduleRetry` / flush on `online`.
4. `BE/sessions/router.py:29` → `service.py:28` assert_no_raw_pose → `SessionRecordIn` → `:86` save_record (`:45` status_of) → `after_session_saved` → `gamification/service.py:312` award_for_session → `:162` sync (`engine.py:89` compute_session_xp, badges, challenges) in a savepoint → commit → 201 + `gamification_events`.
5. `sessionService.js` onSynced → analytics cache invalidated, `gamificationService.onSessionSynced` → summary shows XP; dashboard refetches.

**e) Offline training → browser prediction**
1. `extract_landmarks.py` → `export_bin.py` → `replay_angles.mjs` (app's `calculateAllAngles`) → `angles.csv`.
2. `dump_movers.mjs` → `spec_movers.json`; `train_classifier_unified.py` load (`:120`) → in-rep filter (`:88`) → CV (`:157`) → final `fit` (`:143`) → `export`/`serialize_tree` → writes `FE/utils/exerciseClassifierModel.json` (`:272`).
3. Browser: `exerciseClassifier.js:29` fetches JSON → `classifyExercise` (`:79`) per frame → `movementMismatch.js` naming / evidence → UI message.

---

## 5. KEY LOGIC EXPLAINED

**1. calculateAngle3D — `FE/utils/angleCalculator3D.js:14`**
```js
export const calculateAngle3D = (A, B, C) => {
  if (!A || !B || !C) return null
  const BA = { x: A.x - B.x, y: A.y - B.y, z: (A.z || 0) - (B.z || 0) }
  const BC = { x: C.x - B.x, y: C.y - B.y, z: (C.z || 0) - (B.z || 0) }
  if (![BA.x, BA.y, BA.z, BC.x, BC.y, BC.z].every(Number.isFinite)) return null
  const dot = BA.x * BC.x + BA.y * BC.y + BA.z * BC.z
  const magBA = Math.sqrt(BA.x ** 2 + BA.y ** 2 + BA.z ** 2)
  const magBC = Math.sqrt(BC.x ** 2 + BC.y ** 2 + BC.z ** 2)
  if (magBA === 0 || magBC === 0) return null
  const cosAngle = Math.max(-1, Math.min(1, dot / (magBA * magBC)))
  return Math.acos(cosAngle) * (180 / Math.PI)
}
```
Missing point → null. Build the two vectors from the joint B to A and to C, including depth z. Any non-number → null. Dot product and the two lengths; a zero-length vector → null (no fake 0°). Clamp the cosine to [−1, 1] against rounding, take acos and convert to degrees.

**2. Stabiliser `process` — `FE/utils/landmarkStabilizer.js:34`** (excerpt)
```js
if (lastT != null && t - lastT > L.RESET_GAP_MS) reset()
const maxStep = Math.max(L.MIN_JUMP_TORSO, (L.MAX_SPEED_TORSO_PER_S * dt) / 1000) * (torso ?? 0.25)
for (let i = 0; i < image.length; i++) {
  const cur = image[i]
  const visible = (cur?.visibility ?? 1) >= L.VIS_MIN
  const jumped = visible && last[i] && dist2(cur, last[i]) > maxStep
  if (visible && !jumped) { last[i] = cur; goodT[i] = t; outI[i] = lowFps ? smooth(i, cur, t, false) : cur; continue }
  if (last[i] && t - goodT[i] <= L.HOLD_MS) { outI[i] = last[i]; continue }
  if (jumped) { last[i] = cur; goodT[i] = t; outI[i] = cur; continue }
  outI[i] = { ...cur, visibility: 0 }
}
```
A gap longer than 500 ms restarts everything. The biggest believable step per frame scales with torso size and time. A joint that is visible (≥ 0.5) and didn't jump is accepted (smoothed below 20 fps). Otherwise the last good position is held for up to 200 ms. A jump that persists past the hold is a real move: re-anchor. Anything else is marked visibility 0, so the validator treats it as missing.

**3. One Euro filter — `FE/utils/oneEuroFilter.js:18`**
```js
if (x == null || tPrev == null || tMs <= tPrev || tMs - tPrev > resetAfterMs) { x = value; dx = 0; tPrev = tMs; return value }
const dt = (tMs - tPrev) / 1000
tPrev = tMs
const rawDx = (value - x) / dt
dx += alpha(dCutoff, dt) * (rawDx - dx)
const cutoff = minCutoff + beta * Math.abs(dx * scale)
x += alpha(cutoff, dt) * (value - x)
return x
```
First sample or a gap: start from the raw value. Estimate the speed and low-pass it. The cutoff frequency rises with speed (beta), so the filter smooths strongly when still and lags little when moving fast. Blend the new value in with that cutoff.

**4. Validator rep state machine — `FE/utils/movementValidator.js:523–590`** (excerpt)
```js
if (u.stage === 'idle' && p <= startT) { u.stage = 'ready'; u.readySince = t }
if (u.stage === 'ready') {
  u.buf.push({ t, s: snapshot(a, u.side) })            // start-pose baseline window
  if (p > startT + hyst) { /* baseline = median of buffer */ u.stage = 'moving'; u.repStartT = t; u.extreme = p }
} else if (u.stage === 'moving' || u.stage === 'bottom') {
  if (p > u.extreme + 0.5) u.extreme = p
  if (!u.reachedEnd && p >= endT) { u.reachedEnd = true; u.stage = 'bottom' }
  if (p <= startT) { const rep = finishRep(u, t, false); if (rep) pending.push(rep); u.stage = 'ready' }
}
```
`p` is the mover on a "progress" axis (`P = dir * value`, `:87`; squat angle is negated so larger = deeper). In the start band → ready, and the start pose is buffered as the baseline. Leaving the band (with hysteresis) → moving. Track the deepest point. Passing the working end (squat 110°) → bottom. Coming back to the start band ends the rep: `finishRep` judges it.

**5. finishRep partial-range branch — `FE/utils/movementValidator.js:295–322`** (excerpt)
```js
const rom = u.startP != null && u.extreme != null ? u.extreme - u.startP : 0
const typical = typicalRom(myRoms, u.lastView)
const personalShort = typical != null && rom < personalFraction * typical
if (!u.reachedEnd || rom < spec.mover.minRom - moverWiden || personalShort) {
  const travelled = u.extreme - (u.startTop ?? u.startP)
  const wobble = travelled < M.WOBBLE_ROM_FRACTION * spec.mover.minRom ||
    (durationMs < Math.max(spec.tempo?.minRepMs ?? 0, M.PARTIAL_MIN_MS) && !u.reachedEnd)
  if (wobble && !aborted) return null
  reasons.push('partial_range')
  accuracy -= M.RANGE_PENALTY * Math.max(0, Math.min(1, 1 - frac))
}
```
Range of motion = deepest point − start pose. A rep is short if it never reached the end band, moved less than minRom, or covered less than the personal share of the user's usual range. A tiny movement (< 0.75 × minRom) or a twitch (< 500 ms without reaching the end) is ignored entirely. Otherwise it is rejected as `partial_range` and loses up to 30 accuracy points.

**6. movementSession.onFrame — `FE/utils/movementSession.js:130`** (excerpt)
```js
const o = validator.onFrame(angles, visibility, t)
const cls = classify && angles ? classify(angles) : null
const mm = mismatch.onFrame(angles, visibility, t, o, cls)
const newReps = logReps(o.repEvents, mm, t)
const revokedReps = mm.activatedNow ? revoke(mm.evidenceStartT, t) : []
const errors = mm.active
  ? [{ key: 'exercise_mismatch', message: mm.message, severity: 'high', kind: 'forbidden', joints: mm.deviatingJoints }]
  : o.errors
```
Run the validator, then the classifier, then the wrong-exercise detector on the same frame. Rep events become stored reps (anything during a mismatch is rejected). When a mismatch starts, reps since its evidence began are revoked. While active, the only error shown is the mismatch message.

**7. scoreSession — `FE/utils/sessionScoring.js:46`**
```js
const attempts = reps.length
const valid = reps.filter((r) => r.valid).length
const mismatchShare = activeSeconds > 0 ? Math.min(1, Math.max(0, mismatchSeconds / activeSeconds)) : 0
if (attempts === 0) return { score: null, rawScore: null, attempts, valid, mismatchShare, capped: false, reason: 'no_attempts' }
const rawScore = r1(reps.reduce((a, r) => a + repScore(r), 0) / attempts)
let score = rawScore
if (mismatchShare > S.MISMATCH_CAP_SHARE) { const cap = r1(100 * (1 - mismatchShare)); if (cap < score) { score = cap; capped = true } }
```
No attempts → null ("No score", never a default). Score = mean of every attempt's score (rejected ≤ 50, different movement 0 — `repScore` `:35`). If wrong-exercise time is over 25 % of active time, cap the score at 100 × (1 − share).

**8. createSessionOutbox.save — `FE/services/sessionOutbox.js:70`**
```js
async save(record) {
  const items = read().filter((x) => x.client_session_id !== record.client_session_id)
  items.push({ client_session_id: record.client_session_id, record, status: 'pending', attempts: 0, last_error: null, queued_at: now() })
  write(items)
  if (flushing) await flushing.catch(() => {})
  const item = read().find((x) => x.client_session_id === record.client_session_id)
  return item ? sendOne(item) : { synced: true }
}
```
The record is written to localStorage first (so it survives a crash or offline). Wait for any flush in progress, then send once. `sendOne` never sends the same id twice at the same time; success removes it, failure records attempts / error and keeps it pending (or failed for a permanent 4xx).

**9. complete_session — `BE/sessions/router.py:29`**
```python
body = await request.body()
if len(body) > MAX_PAYLOAD_BYTES:
    raise HTTPException(status_code=413, detail=...)
payload = json.loads(body or b"null")          # 422 if not JSON / not a dict
service.assert_no_raw_pose(payload)            # 422 for landmark / frame / video keys
rec = SessionRecordIn.model_validate(payload)  # 422 on schema errors
s, created = service.save_record(db, current_user, rec)
if not created:
    response.status_code = status.HTTP_200_OK
return _detail_with_xp(db, current_user, s)
```
Size check (200 KB), parse, privacy guard before validation, strict Pydantic validation, save. A repeat of the same `client_session_id` returns the existing session with 200 instead of 201, so retries are safe. The response includes what the session earned.

**10. compute_session_xp — `BE/gamification/engine.py:89`** (excerpt)
```python
hi = sum(1 for r in valid if r.accuracy is not None and r.accuracy >= C.XP_REP_ACCURACY)
rep_xp = C.XP_PER_REP_ABOVE_90 * min(hi, C.XP_REP_CAP)
enough = len(valid) >= C.PERFECT_MIN_VALID
clean = not any(form_errors(r.errors) for r in valid) and not sess_errors
perfect_set = C.XP_PERFECT_SET if enough and clean else 0
perfect_session = C.XP_PERFECT_SESSION if enough and score is not None and score > C.PERFECT_SESSION_SCORE else 0
base = base_xp(set_number)
total = base + rep_xp + perfect_set + perfect_session
allowed = max(0, C.DAILY_SESSION_XP_CAP - max(0, day_used))
if total > allowed: breakdown.update(capped=True, uncapped=total); total = allowed
```
5 XP per valid rep at ≥ 90 % (max 50 reps). +20 if ≥ 5 valid reps and no form errors anywhere. +100 if the score is above 90 with ≥ 5 valid reps. Base 50 only for set 1. Cap at what is left of the 1 500 daily session XP.

**11. in_rep_mask (ML) — `ML/train_classifier_unified.py:88`**
```python
for label, m in movers.items():
    rows = (d.label == label).to_numpy()
    sign = -1 if m["direction"] == "decrease" else 1
    cut = sign * m["start"] + IN_REP_FRACTION * (sign * m["end"] - sign * m["start"])
    fields = [m["field"].replace("{s}", s) for s in ("left", "right")] if "{s}" in m["field"] else [m["field"]]
    past = np.zeros(len(d), bool)
    for f in fields:
        past |= (sign * d[f].to_numpy()) >= cut
    mask |= rows & past
```
For each exercise, take its mover from the app's spec. Compute the cut-off 30 % of the way from the start band to the working end (sign handles decreasing angles). A frame is kept only if its mover (either arm for per-arm exercises) is past that cut — so standing / resting frames are never labelled as an exercise.

**12. fit + cross_val (ML) — `ML/train_classifier_unified.py:143–166`**
```python
def fit(tr, feats, depth, seed=42):
    tr = pd.concat([g.sample(min(len(g), PER_CLASS_TRAIN), random_state=seed) for _, g in tr.groupby("label")])
    imp = SimpleImputer(strategy="median").fit(tr[feats])
    clf = RandomForestClassifier(n_estimators=50, max_depth=depth, class_weight="balanced",
                                 random_state=seed, n_jobs=-1).fit(imp.transform(tr[feats]), tr.label)
    return imp, clf

def cross_val(d, feats, depth):
    pred = pd.Series(index=d.index, dtype=object)
    subj = d.subject.astype(str)
    for tr_i, te_i in GroupKFold(FOLDS).split(d, groups=subj):
        imp, clf = fit(d.iloc[tr_i], feats, depth)
        te = d.iloc[te_i]
        pred.loc[te.index] = clf.predict(imp.transform(te[feats]))
    return pred
```
Cap every class at 4 000 frames, fill missing features with training medians, train 50 balanced trees. Cross-validation splits by subject so no person is in both train and test; every frame gets a prediction from a model that never saw that person.

**13. classifyExercise — `FE/utils/exerciseClassifier.js:79`**
```js
const featureVector = model.features.map((name) => {
  const v = angles[name]
  return typeof v === 'number' && !Number.isNaN(v) ? v : model.medians[name]
})
const totals = new Array(model.classes.length).fill(0)
for (const tree of model.trees) {
  const votes = walk(tree, featureVector)
  const sum = votes.reduce((a, b) => a + b, 0) || 1
  votes.forEach((v, i) => { totals[i] += v / sum })
}
```
Build the 39-feature vector in the training order, filling gaps with the same medians. Walk each tree to a leaf, normalise its class votes and add them up. The class with the highest averaged probability is the label; that probability is the confidence.

---

## 6. API ENDPOINTS (prefix `/api/v1`; auth = Bearer JWT via `get_current_active_user`)

| Method | Path | Router file:line | Auth | Request | Response |
|---|---|---|---|---|---|
| POST | /auth/register | auth/router.py:13 | no | RegisterRequest | 201 TokenResponse |
| POST | /auth/login | auth/router.py:36 | no | LoginRequest | TokenResponse |
| POST | /auth/logout | auth/router.py:49 | yes | — | MessageResponse |
| POST | /auth/forgot-password | auth/router.py:55 | no | ForgotPasswordRequest | MessageResponse |
| POST | /auth/reset-password | auth/router.py:65 | no | ResetPasswordRequest | MessageResponse |
| PUT | /auth/change-password | auth/router.py:80 | yes | ChangePasswordRequest | MessageResponse |
| PUT | /auth/onboarding-step | auth/router.py:95 | yes | UpdateOnboardingRequest | MessageResponse |
| GET | /auth/me | auth/router.py:109 | yes | — | UserResponse |
| GET | /users/me | users/router.py:15 | yes | — | UserResponse |
| GET | /users/me/export | users/router.py:20 | yes | — | JSON file (export_user_data) |
| DELETE | /users/me | users/router.py:29 | yes | — | MessageResponse |
| PUT | /users/me/notifications | users/router.py:39 | yes | dict | MessageResponse |
| PUT | /users/me/leaderboard | users/router.py:50 | yes | {show} | dict |
| GET/POST/PUT | /profile/me | profiles/router.py:25/33/54 | yes | ProfileCreate / ProfileUpdate | ProfileResponse |
| PATCH | /profile/me/mode | profiles/router.py:68 | yes | ModeUpdate | ProfileResponse |
| PATCH | /profile/me/preferences | profiles/router.py:81 | yes | PreferencesUpdate | ProfileResponse |
| PATCH | /profile/me/workout-plan | profiles/router.py:97 | yes | WorkoutPlanUpdate | ProfileResponse |
| POST | /sessions/complete | sessions/router.py:29 | yes | SessionRecordIn (raw body) | 201/200 SessionDetailOut |
| GET | /sessions/set-progress | sessions/router.py:64 | yes | exercise, source, sets, reps, tz | dict |
| GET | /sessions/personal-best | sessions/router.py:85 | yes | exercise | dict |
| GET | /sessions | sessions/router.py:97 | yes | page, limit ≤ 100, exercise, from, to, status | SessionListOut |
| GET | /sessions/{id} | sessions/router.py:114 | yes | — | SessionDetailOut |
| DELETE | /sessions/{id} | sessions/router.py:119 | yes | — | 204 |
| POST | /sessions/start | sessions/router.py:126 | yes | SessionStartIn | 201 dict |
| PUT | /sessions/{id}/end | sessions/router.py:139 | yes | SessionEndIn | summary |
| POST/GET | /sessions/{id}/sets | sessions/router.py:153/162 | yes | SetIn | dict / list |
| POST/GET | /sets/{id}/reps(/batch) | sessions/router.py:176/190 | yes | RepsBatchIn | dict / list |
| POST/GET | /sessions/{id}/injury-flags | sessions/router.py:195/209 | yes | InjuryFlagsIn | dict / list |
| GET | /users/me/injury-flags | sessions/router.py:214 | yes | — | list |
| GET | /analytics/overview, /progress, /exercises, /errors, /key-metrics | analytics/router.py:26/31/37/43/49 | yes | tz, period, mode, exercise, weeks | dict (no response_model) |
| GET | /gamification/me | gamification/router.py:17 | yes | tz | dict |
| GET | /gamification/challenges | gamification/router.py:24 | yes | tz | dict |
| GET | /gamification/leaderboard | gamification/router.py:30 | yes | period week/month/all, limit, offset | dict |
| POST | /gamification/rebuild/{user_id} | gamification/router.py:39 | admin (`get_admin_user`) | recompute | dict |
| GET | /health, / | main.py:54, :50 | no | — | status |
| — | /chatbot/*, injury router | chatbot/router.py, injury/router.py | — | NOT IMPLEMENTED (empty routers) | — |

---

## 7. DATABASE TABLES

| Table | Model (file:line) | PK | FKs | Unique | Used by |
|---|---|---|---|---|---|
| users | User `users/models.py:8` | id | — | email; lower(email) index (015) | auth, all features |
| profiles | Profile `profiles/models.py:8` | id | user_id → users (CASCADE) | user_id | onboarding, modes, plans |
| workout_sessions | WorkoutSession `sessions/models.py:17` | id | user_id → users (CASCADE) | client_session_id | save, history, analytics, XP |
| exercise_sets | ExerciseSet `sessions/models.py:65` | id | session_id → workout_sessions, user_id → users (CASCADE) | — | one set per saved session |
| rep_data | RepData `sessions/models.py:84` | id | set_id → exercise_sets (CASCADE) | — | per-rep detail, injury page, coach |
| injury_flags | InjuryFlag `sessions/models.py:105` | id | session_id, user_id (CASCADE), set_id (SET NULL) | — | written on save |
| xp_events | XpEvent `gamification/models.py:15` | id | user_id (CASCADE) | (user_id, source, source_id) | XP ledger, leaderboard |
| user_badges | UserBadge `gamification/models.py:28` | id | user_id (CASCADE), session_id (SET NULL) | (user_id, badge_key) | badges |
| user_challenges | UserChallenge `gamification/models.py:39` | id | user_id (CASCADE), completed_session_id (SET NULL) | (user_id, challenge_key, week_start) | weekly challenges |
| gamification_profiles | GamificationProfile `gamification/models.py:56` | id | user_id (CASCADE) | user_id | cache of XP / level / streak |
| chat_history | NOT IN MODELS (migration 005 only) | id | user_id (CASCADE) | — | NOT USED |

Checks (migrations): status ∈ {completed, incomplete} (007), outcome ∈ {completed, needs_work, wrong_exercise, no_movement, too_short} (008), xp source ∈ {session, badge, challenge, backfill, revoke} and challenge status ∈ {active, completed, expired} (009), profile preferred_mode ∈ {gym, athlete, posture} (002).

---

## 8. LIKELY EVALUATOR QUESTIONS (40)

**App code / logic (25)**
1. *Where is the camera frame processed?* `LiveWorkoutPage.jsx:310` onResults, fed by `usePoseDetection.js:211` → `:113`.
2. *Is video sent to the server?* No; only the session record. Guard: `BE/sessions/service.py:28` assert_no_raw_pose (422).
3. *How is the angle computed?* acos of the normalised dot product in 3D — `angleCalculator3D.js:14`.
4. *Why world landmarks?* Metric, hip-centred, view-independent — `angleCalculator3D.js:96`.
5. *How is jitter handled?* Stabiliser (`landmarkStabilizer.js:34`) + One Euro on judged values (`movementValidator.js:129`).
6. *What are the One Euro parameters?* 1.0 / 0.02 / 1.0 — `constants.js:347`.
7. *How is a rep counted?* idle→ready→moving→bottom→ready, `movementValidator.js:523–590`.
8. *Where is the squat depth threshold?* `movementSpecs.js:106` (end 110°).
9. *Why was a rep rejected?* `finishRep` `movementValidator.js:295`; partial_range `:319`.
10. *What stops a twitch from counting?* wobble rule `movementValidator.js:316` (0.75 × minRom or < 500 ms).
11. *How fast is feedback?* Evidence builds to SHOW_MS 120/180 ms (`constants.js` MOVEMENT), `applyEvidence` `movementValidator.js:193`.
12. *How is the wrong exercise detected?* `movementMismatch.js:161`; window 4 s (`constants.js` MISMATCH.WINDOW_MS).
13. *What happens to reps during a mismatch?* Revoked / not counted — `movementSession.js:136` (revoke `:102`), `logReps` `:64`.
14. *How does the set end automatically?* `setTracker.js:51` → `LiveWorkoutPage.jsx:727–730`.
15. *How is the session score calculated?* `sessionScoring.js:46`.
16. *When is a session "completed"?* `sessionScoring.js:66` (client) and `BE/sessions/service.py:45` status_of (server).
17. *What if the user is offline at the end?* Outbox `sessionOutbox.js:70`, retry `sessionService.js` scheduleRetry, flush on `online`.
18. *How do you prevent duplicate sessions?* `client_session_id` unique + `save_record` returns existing (200) — `service.py:86`, router `:29`.
19. *What status codes can save return?* 201, 200, 413, 422, 409, 401, 400 — router `:29–55`, `_by_client_id`.
20. *How is the JWT attached?* axios request interceptor `api.js:13`; 401 handling `:21`.
21. *How are passwords stored?* bcrypt — `BE/auth/service.py:10`.
22. *How is XP computed?* `engine.py:89`; constants `catalog.py:46–54`.
23. *Level formula?* `catalog.py:19` total_xp_for_level, `:25` level_for_xp.
24. *How is the streak computed?* `analytics/metrics.py:32` (local days).
25. *How is the 3D skeleton drawn?* Three.js `skeleton3D.js:26`, update per frame `:84`.

**Data science / ML (15)**
26. *Which dataset?* Mendeley multi-view fitness dataset, doi:10.17632/kgbb3yn47p.2 — `ML/README.md:3`.
27. *How were landmarks extracted?* MediaPipe PoseLandmarker full, VIDEO mode — `extract_landmarks.py:47–53`.
28. *Why replay angles in JavaScript?* So training features equal live features — `replay_angles.mjs:1–4`, README `:50`.
29. *Which features?* 39 — `train_classifier_unified.py:58` BASE + `:68` BODY; formulas in `angleCalculator3D.js` / `bodyKinematics.js`.
30. *Which frames were used?* In-rep only, 30 % into the rep — `train_classifier_unified.py:88`, `:53`.
31. *Model and hyperparameters?* RandomForest 50 trees, depth 12, balanced, seed 42 — `:146`.
32. *How were classes balanced?* ≤ 4 000 frames per class + class_weight balanced — `:54`, `:144`.
33. *Why GroupKFold?* No subject in both train and test — `:161`, docstring `:17–19`.
34. *How was depth 12 chosen?* CV over feature sets × depths 8/10/12, best worst-class — `:76`, `:225`; results `classifier_unified_report.md`.
35. *Accuracy?* Per class 92.7–99.3 % (meta `cv_accuracy`); overall 96.05 % (re-run, not saved).
36. *Weakest class?* Row 92.7 % recall; deadlift precision 0.505 (re-run) — report per view.
37. *How does the browser run it?* JSON tree walk — `exerciseClassifier.js:64` walk, `:79` classifyExercise.
38. *How often does it run and what does it decide?* Every frame (`movementSession.js:133`); names the exercise; evidence only in squat/curl (`constants.js` MISMATCH.CLASSIFIER_TRIGGER).
39. *Where do rep thresholds come from?* Good-form percentiles — `derive_specs.py:127` → `spec_bands.json` → written into `movementSpecs.js`.
40. *How are form-check limits set and when are they advisory?* Good-rep quantile at 2–3 % false alarms, AUC < 0.6 → advisory — `train_form_rules.py:97`, `:67`.

---

## 9. CONFIG & TECH

**Frontend (`package.json`, installed versions in brackets)**: react ^19.2.5 [19.2.5], react-dom ^19.2.5, react-router-dom ^7.14.2 [7.14.2], axios ^1.15.2 [1.15.2], zustand ^5.0.12 [5.0.12], three ^0.184.0 [0.184.0], recharts ^3.8.1, framer-motion ^11.18.2, lucide-react ^1.11.0, @mediapipe/pose 0.5.1675469404, @mediapipe/camera_utils 0.3.1675466862, @mediapipe/drawing_utils 0.3.1675466124; dev: vite ^8.0.10 [8.0.10], @vitejs/plugin-react ^6.0.1, tailwindcss ^3.4.19, vite-plugin-pwa ^2.0.0, @playwright/test ^1.48.2, eslint ^10.2.1.

**Backend (`requirements.txt` has no pins; installed in venv)**: Python 3.12.4, fastapi 0.136.1, sqlalchemy 2.0.49, pydantic 2.13.3, uvicorn 0.46.0, passlib 1.7.4, bcrypt 5.0.0, python-jose 3.5.0; also psycopg2-binary, psycopg[binary], python-dotenv, pydantic-settings, alembic, httpx, openai, tzdata. Dev: pytest, pgserver, pytest-cov==5.0.0.

**ML (`ml-pipeline/venv`)**: Python 3.12.4, scikit-learn 1.9.1, numpy 2.5.3, pandas 3.0.6, scipy 1.18.1, mediapipe 0.10.35, opencv (cv2) 5.0.0.

**Env variable names** — backend (`.env.example`): DATABASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_JWT_SECRET, SECRET_KEY, APP_ENV, CORS_ORIGINS, OPENAI_API_KEY, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, FROM_EMAIL, FRONTEND_URL. Frontend: VITE_API_URL.

**Run**
```bash
# backend
cd motionforge-backend
python -m venv venv && venv/Scripts/python -m pip install -r requirements.txt
venv/Scripts/uvicorn app.main:app --reload            # http://localhost:8000/docs
venv/Scripts/python -m pip install -r requirements-dev.txt && venv/Scripts/python -m pytest tests

# frontend
cd motionforge-frontend
npm install            # postinstall copies MediaPipe files to public/mediapipe
npm run dev            # Vite dev server
npm test               # unit tests (tests/*.test.mjs)
npm run test:qa        # QA unit suite
npm run test:e2e       # Playwright (starts its own throwaway backend + DB)
node --import ./scripts/esm-loader.mjs scripts/simulate-movements.mjs   # 249-scenario engine regression

# ML: see section 3 i)
```
