# MotionForge 3D — Project Context for Claude Code

Team handover (rules, history, current state, demo / evaluation-day runbook): read docs/HANDOVER.md first.
Workout only / Workout + Nutrition (onboarding step 4, Profile switch, plan vs free workouts): docs/nutrition-modes.md

## 60% Evaluation Scope
60% scope: Dashboard, Workout, My Plan, Profile, Analytics, Gamification.
Injury and Chatbot planned for the final evaluation. Feature flags in
utils/features.js (FEATURES = { injury: true since the injury merge 2026-11-30,
chatbot: true since 2026-12-05 (AI Chatbot Assistant, see CHATBOT below) }): off →
nav item, Dashboard Quick Access card and links hidden, /injury/* and
/chatbot redirect to /dashboard, Session Summary "Injury Risk" card and the
live injury indicator hidden. The injury tracker still runs and saves its
data with every session; no injury / chatbot code is deleted. Set a flag
to true to restore everything.

## What This Project Is
MotionForge 3D is a real-time AI-powered web application
that uses 3D pose estimation and augmented reality to
correct exercise form during workouts using only a webcam
and a browser. No video ever leaves the browser.

## The Golden Rule
The camera feed NEVER leaves the browser. MediaPipe runs
entirely client-side. Only scores, errors, and rep counts
are sent to the backend. Never video. Never raw landmarks.

## Tech Stack

### Frontend
- React 18 + Vite
- Tailwind CSS
- React Router v6
- MediaPipe Pose JS (@mediapipe/pose)
- Three.js (3D skeleton panel)
- Canvas API (AR overlay)
- Axios (API calls)
- Zustand (state management)
- Recharts (analytics charts)
- vite-plugin-pwa (PWA support)
- lucide-react (icons)

### Backend
- Python 3.12
- FastAPI
- Supabase (Auth + PostgreSQL)
- SQLAlchemy 2.0
- Pydantic v2
- Uvicorn

## PWA Requirements

The app must be configured as a Progressive
Web App with the following:

Install:
  App installable from browser to home screen
  Manifest: name, icons, theme color
  theme_color: "#050505"
  background_color: "#050505"
  display: "standalone"
  orientation: "portrait-primary"

Service Worker:
  Cache MediaPipe model files on first load (same-origin /mediapipe/,
    CacheFirst, cache name carries the pinned version; not precached)
  Cache static assets (JS, CSS, images)
  Cache strategy:
    Cache First — static assets
    Network First — API calls
  Fallback page for complete offline state

What PWA does NOT do in current scope:
  No push notifications (future scope)
  No background sync (future scope)
  No full offline workout (backend needed)
  API calls always require internet

## Project Structure

### Frontend: motionforge-frontend/
src/
  pages/
    auth/
      LandingPage.jsx
      LoginPage.jsx
      RegisterPage.jsx
      ForgotPasswordPage.jsx
      ResetPasswordPage.jsx
    onboarding/
      ProfileSetupPage.jsx
      ModeSelectionPage.jsx
      PreferencesPage.jsx
    dashboard/
      DashboardPage.jsx
    workout/
      WorkoutSetupPage.jsx
      LiveWorkoutPage.jsx
      SessionSummaryPage.jsx
    analytics/
      PerformanceDashboardPage.jsx
      DetailedAnalyticsPage.jsx
      ProgressHistoryPage.jsx
    injury/
      InjuryAnalysisPage.jsx
      RecommendationsPage.jsx
    gamification/
      GamificationDashboardPage.jsx
      BadgesPage.jsx
      LeaderboardPage.jsx
      ChallengesPage.jsx
    chatbot/
      ChatbotPage.jsx
    settings/
      EditProfilePage.jsx
      SettingsPage.jsx
      PrivacyPage.jsx
      SubscriptionPage.jsx
      NotificationsPage.jsx
    system/
      ErrorPage.jsx
      HelpPage.jsx
      AboutPage.jsx
  components/
    layout/
      Navbar.jsx
      ProtectedRoute.jsx
      AuthRoute.jsx
    ui/
      Button.jsx
      Card.jsx
      Input.jsx
      Badge.jsx
      LoadingSpinner.jsx
      ProgressBar.jsx
      NextGoalCard.jsx
  hooks/
    usePoseDetection.js
    useSession.js
  services/
    api.js
  store/
    authStore.js
    sessionStore.js
  utils/
    angleCalculator3D.js
    exerciseRecognition.js
    errorDetection3D.js
    accuracyScorer.js
    skeletonRenderer.js
    skeleton3D.js
    constants.js

### Backend: motionforge-backend/
app/
  __init__.py
  main.py
  config.py
  database.py
  auth/
    __init__.py
    router.py
    schemas.py
    service.py
    dependencies.py
  users/
    __init__.py
    router.py
    schemas.py
    models.py
  profiles/
    __init__.py
    router.py
    schemas.py
    models.py
  sessions/
    __init__.py
    router.py
    schemas.py
    models.py
  analytics/
    __init__.py
    router.py
    schemas.py
    service.py
  gamification/
    __init__.py
    router.py
    schemas.py
    models.py
    service.py
  injury/
    __init__.py
    router.py
    schemas.py
    models.py
  chatbot/
    __init__.py
    router.py
    schemas.py
    service.py
.env
requirements.txt

## Design System (black + neon lime, glass — branch ui-redesign)
Tokens in ONE place: src/theme/theme.css (CSS variables) → Tailwind `mf-*` colours
(tailwind.config.js). No raw palette colours in pages; old classes that utils/ still
returns (exerciseCatalog, accuracyScorer, sessionDisplay) go through theme/tone.js.
  bg #050505 · surface #0E0E0E · lime #C8FF1A (hover #B4F000) · white text
  muted #9A9A9A · border rgba(255,255,255,0.08) · danger #FF4D4D
  Athlete orange #FF9F1C (Athlete badges / stats only) · Gym = lime
  good = lime · in-between = white · bad = red (orange is never a warning colour)
Fonts: Bebas Neue (headings, ALL CAPS, .mf-display) + Inter (body), Google Fonts.
Radius: cards 24px (rounded-3xl), buttons pill. Big sections: curved bottom 48px with a
  2px lime edge + glow (.edge-bottom / GlowEdge). Glass: .glass / .glass-lime / .glass-hover;
  NEVER backdrop-filter on the Live Workout page (.glass-solid = rgba(0,0,0,0.6)).
Background blobs (.mf-blobs) behind glass; giant faint watermark words (.mf-watermark).
Shared UI: Button (lime pill + arrow circle, glass secondary), Card (glass), Badge, Input
  (glass pill), components/ui/Kit (SectionLabel, StatCard, Tabs with sliding indicator,
  Modal, Accordion, Watermark, CountUp, Reveal, GlowEdge), Confetti (all-sets-done /
  level-up only), components/brand/Logo, theme/chartTheme.js (Recharts).
Layout: AppShell (glass sidebar, header with the profile's mode badge, mobile drawer) for
  the signed-in app; AuthShell (photo + glass form) for login / register / password;
  landing, onboarding and Live Workout have no shell. framer-motion for motion; every
  animation respects prefers-reduced-motion and animates transform / opacity only.
Emojis: Lucide icons everywhere; 🎉 only on celebration moments (all sets done, level up,
  week complete). Landing photos: public/landing/*.webp, credits in docs/credits.md.

## Exercises (In Scope)
Selectable: Squat, Dumbbell Bicep Curl, Push-up, Dumbbell Side Bend,
Dumbbell Shoulder Press (front / 45° only; added 5 Dec, docs/shoulder-press.md)
(+ Posture Analysis). The Bent-over Row is HIDDEN since 5 Dec (the press took
its plan slot; old row sessions stay everywhere). Deadlift and Hip Thrust are
HIDDEN (utils/exerciseCatalog.js VISIBLE_EXERCISES — uncomment 2 lines, plus
ALL_ROUNDER_EXERCISES in backend gamification/catalog.py, to bring them back):
their specs, checks and classifier classes stay; the picker, History filter,
plans and wrong-exercise names leave them out; the backend still accepts them. Depth/range bands are
data-derived — see utils/movementSpecs.js (e.g. good push-ups bottom out at a
median elbow angle of 98°, so the rep threshold is elbow < 128°, not 90°).

## Data Source per Exercise (one source of truth each)
Squat, Bicep Curl, Push-up, Side Bend ("abs"), Bent-over Row ("back"),
Shoulder Press ("shoulder"):
  Multi-View Raw Video Dataset of Seven Fitness Exercises
  (Mendeley, doi:10.17632/kgbb3yn47p.2, CC BY 4.0 — attribution in
  ml-pipeline/fitness7/README.md; videos never committed)
  25–26 subjects, front/side/diagonal, good + bad form, 15 fps
  → movement-spec bands, form-check verdicts, classifier classes
Deadlift, Hip Thrust: Kaggle gym-exercise frame sequences (not in the
  video dataset) → bands + classifier classes. Plan to replace with own
  recordings: ml-pipeline/fitness7/README.md
No image-dataset squat / curl / push-up data anywhere (asserted in
  train_classifier_unified.py). Retired models: ml-pipeline/archive/
Classifier: ONE 8-class model (utils/exerciseClassifierModel.json; press
  added 5 Dec, before / after in ml-pipeline/fitness7/reports/shoulder_press/),
  selectable exercises only; names the exercise in wrong-exercise
  alerts; counts as evidence only in squat / curl sessions
Form checks that don't separate good from bad form in the data
  (video AUC < 0.6) are `advisory`: live cue + accuracy, but they
  reject a rep only when off for ≥ 50% of it (a different movement).
  Squat valgus / forward lean also have a `severe` tier: past the
  good-rep p99 (per view) for ≥ 30% of a rep → rejected

## Future Exercises (Not in current scope)
Plank, Glute Bridge, Mountain Climber,
Burpee, Tricep Dip, Jumping Jack

## Error Thresholds
Knee valgus:    3D deviation > 0.05 units
Back rounding:  spine angle < 140° (squat)
                spine angle < 150° (deadlift)
                spine angle < 160° (push-up/lunge)
Shallow rep:    not crossing bottom threshold
Forward lean:   hip angle > 30°
Shoulder tilt:  > 10° deviation
Head drop:      nose z-depth > 0.2 from shoulder
Elbow flare:    > 0.08 units (push-up)
Hip sag:        spine < 170° (push-up)

## Key Numbers
Frame rate:              30 FPS (33.3ms per frame)
Landmarks per frame:     33 (x, y, z = 99 values)
Angles per frame:        8
Error checks per frame:  6
Simultaneous checks:     15 per frame
Feedback latency:        33ms
Data per session:        ~2 KB / 8 reps (session record; ~5 KB at 20 reps)
Raw video processed:     1.6GB per minute (local only)
Compression ratio:       80,000:1
MediaPipe model size:    30-50MB (cached by PWA)
Browser memory usage:    100-150MB during session
Min device RAM:          4GB
Min browser:             Chrome 90+
Min screen:              1280 x 720
Min lighting:            50 lux
Optimal distance:        1.5 to 2.5 metres

## MediaPipe Key Landmarks
NOSE:            0
LEFT_SHOULDER:   11
RIGHT_SHOULDER:  12
LEFT_ELBOW:      13
RIGHT_ELBOW:     14
LEFT_WRIST:      15
RIGHT_WRIST:     16
LEFT_HIP:        23
RIGHT_HIP:       24
LEFT_KNEE:       25
RIGHT_KNEE:      26
LEFT_ANKLE:      27
RIGHT_ANKLE:     28

## 3D Angle Formula
For three points A, B, C each with x, y, z:
  Vector_BA = { x: A.x-B.x, y: A.y-B.y, z: A.z-B.z }
  Vector_BC = { x: C.x-B.x, y: C.y-B.y, z: C.z-B.z }
  dot = BA.x*BC.x + BA.y*BC.y + BA.z*BC.z
  magBA = sqrt(BA.x²+BA.y²+BA.z²)
  magBC = sqrt(BC.x²+BC.y²+BC.z²)
  angle = acos(dot/(magBA*magBC)) * (180/π)
z is always included — this is what makes it 3D

## Movement Validation (replaces the per-exercise state machines)

Every selectable exercise has a movement spec (utils/movementSpecs.js), judged
on every frame by utils/movementValidator.js — not only at the top/bottom.
Bands are derived from good-form footage (ml-pipeline/fitness7); results and
limitations: docs/validation-results.md.

Spec parts:
  movers       joints that must travel each rep (start band → working end → back)
               e.g. squat knee start ≥145° end < 110°; push-up elbow ≥140° → < 128°;
               (the working end is judged on the One-Euro-smoothed angle, which trails the
               raw angle by < 1°: in practice the raw angle must go just past the value —
               held at exactly 110.0° it doesn't count. QA D-4: documented, engine unchanged)
               curl/row judged per arm (alternating = one rep per arm cycle)
  travel       other joints that must also move (squat hips drop ≥40°, row elbow
               goes back behind the torso)
  stabilizers  must stay still / in band all rep, vs the start-pose baseline
               or an absolute limit (curl upper arm, body swing, shrug; row hinge,
               forearm vertical; push-up body line; squat valgus, heels, lean)
  forbidden    patterns that mean a different movement (curl arm raise > 60°,
               row arm reaching forward, chest facing up, standing in a plank…)
  views        camera views it can be judged from (side bend: front only)

Per-frame states (drive AR + 3D colours):
  ok (green) · warn (amber, within 10% of a limit) · off (red) ·
  missing / not judged (grey — never green). Hidden required joints pause
  counting ("Move so your arms are visible"). Errors must persist 0.27 s.

Rep states (per mover unit):
  IDLE  → READY (mover in start band; stabilizer baseline recorded 0.4 s)
        → MOVING (left start band) → BOTTOM (working end reached)
        → READY again = rep complete
  ATTEMPT gate (spec.attemptGate, judged over the second half of the rep):
    squat hip drop ≥ 5° · push-up trunk incline ≥ 55° (prone) · row incline
    ≥ 10° (hinged) · side bend facing ratio ≥ 0.8 · curl upper arm within 60°
    of the start pose on every frame. Fails → not an attempt at all (standing
    up, walking, getting into / out of position, arm-only moves). Thresholds
    keep ≥ 99% of real dataset reps, good and bad form
    (ml-pipeline/fitness7/attempt_gate_stats.mjs). A hand-to-face is a curl
    by angles alone (indistinguishable). A REJECTED attempt that ended within
    END_GRACE_MS (2 s) of End is dropped; a "different movement" attempt
    while not engaged (see below) isn't logged.
  Partial reps (15 Oct): a rep that left the start band but missed the end
    band is ALWAYS rejected as partial_range. It is a wobble (not logged) only
    if it travelled < 0.75 × minRom from the REAL start pose (most start-ward
    value while at the start) or missed the end band in < 500 ms (a twitch).
    Back at the start pose, the rep's "go further" cue clears at once.
  Posture gates (legInclineDeg): row = standing support (forbidden prone_legs
    ≥ 45°; real rows ≤ 30° p99), push-up = prone (≥ 46° p1). A name needs its
    gate: never "row" in a plank. Tests: tests/regressionOct15.test.mjs;
    probe: ml-pipeline/fitness7/regression_probe.mjs; docs/regression-oct15.md
  Personal range (curl 0.7, row 0.7, side bend 0.55 — spec.personalRange): a
    valid rep also covers that share of the user's usual range (median of
    their full reps; dataset median per view until 3 exist). Good-form
    false rejections 4.0 / 4.5 / 4.5 %. Squat / push-up: unchanged.
  Push-up body line per view (limitByView): sag 0.065 side / 0.10 diag,
    pike −0.10 / −0.12 (old 0.13 / −0.235 never reached by real footage).
  Landmark stabilizer (utils/landmarkStabilizer.js, before angles): a
    low-visibility or jumping joint holds its last good position ≤ 200 ms,
    then reads as missing; < 20 fps → extra One Euro smoothing; required
    joints unreliable > 1 s → "Move so your full body is visible".
  Webcam model: full (complexity 1), drops to lite after 2 s below 20 fps;
    a fresh Pose per webcam session (no reuse / warm-up on its graph).
  Clearly past: a form check is recorded for a rep only if it peaked ≥ 15 %
    over its limit (like a red joint); safety checks count at the limit.
  Minimum duration (all checks): a form error is recorded in the rep's
    errors and costs rep accuracy only if it stayed past its limit
    continuously for ≥ its SHOW_MS (safety 120 ms, other 180 ms). Accept /
    reject still uses the raw per-frame off share.
  Per-view rules: advisoryViews (row elbow_wide / forearm_path: advisory in
    front view — cue + half-weight accuracy cost, never reject; strict side / diagonal);
    repOnlyViews (squat knee_valgus front view: judged only during descent /
    bottom / ascent — no cue, record or joint colour in the standing start
    pose between reps). Row camera hint: "For rows, stand side-on or at 45°
    to the camera."
  VALID only if: end reached + travel met + every stabilizer held ≥90% of
  frames (worst < 1.5× limit) + no forbidden pattern + tempo within limits.
  Otherwise REJECTED with a reason (partial_range, arm_swing, back_moved,
  different_movement, …) — "Rep not counted: <reason>" for 1.5 s.
  Rep accuracy = 100 − stabilizer off-share × weight − range shortfall −
  forbidden / tempo penalties (weights in constants.js MOVEMENT).

Wrong-exercise detection (utils/movementMismatch.js) — never switched off:
  4 s sliding window, motion gate (no alert while resting), evidence =
  motion that doesn't fit the selected spec, forbidden patterns, torso posture
  outside the exercise's envelope, other exercises' validators completing
  valid reps (they also name it), movement signatures (squat: knees AND
  hips must travel; deadlift: hips; row: elbow — missed while moving =
  misfit; squat: also a trigger on its own). Classifier: names; evidence
  in squat / curl sessions only (squat: only when its signature is missed).
  Only VISIBLE exercises are ever named, else a generic message.
  Armed only after a rep attempt or the start pose held still ≥ 1 s
  (walking into place / setting up never triggers it). Orientation gate:
  a name must fit the torso over the last 1.5 s — push-up / hip thrust
  only with median trunk incline ≥ 60°, others inside their posture
  envelope ± 10° (never "push-up" while upright). Mismatch time = time
  ACTIVE; an episode that ends by resting ends when the rest began.
  ENGAGED (evidence + triggers only then): a real selected attempt within
  ENGAGE_MS (5 s; "different movement" attempts don't count), other-exercise
  valid reps (1 within 10 s of a real attempt, else 2 — one hand-to-face
  read as a curl isn't a set), repeated forbidden bouts, or 8 s of movement
  with no real attempt. Setup, rest, walking, standing never count.
  Right after exercising (attempt ≤ 10 s ago) a generic trigger (posture,
  forbidden pattern, signature — and plain misfit once the user has LEFT the
  exercise's posture, e.g. stood up from a plank) needs repeated evidence:
  a completed valid rep of another exercise or ≥ 3 separate forbidden bouts.
  Exits (getting up, walking off, reaching for End) are one-offs.
  Probes on real footage: false_mismatch_probe.mjs, session_mismatch_probe.mjs
  (dataset clips + user clips wrapped in setup / exit / End movements) —
  < 5 s false mismatch per 3-min session for every exercise
  No rep counts while a mismatch is active or since its evidence began
  (reps revoked on activation); the rep that ends it doesn't count either.
  Clears after one valid rep that mostly fit (< 30% misfit) or 2 s of
  fitting motion after it started. Episodes shown on the summary.

## Database Tables

users:
  id (UUID PK)
  email (VARCHAR UNIQUE)
  hashed_password (VARCHAR)
  role (VARCHAR default 'user')
  is_active (BOOLEAN default true)
  show_on_leaderboard (BOOLEAN default true)
  notifications_settings (JSONB default '{}')
  created_at (TIMESTAMP)
  updated_at (TIMESTAMP)

profiles:
  id (UUID PK)
  user_id (UUID FK → users UNIQUE)
  full_name (VARCHAR)
  age (INTEGER)
  height_cm (DECIMAL)
  weight_kg (DECIMAL)
  fitness_level (VARCHAR default 'beginner')
  injury_history (TEXT)
  preferred_mode (VARCHAR default 'athlete')
  feedback_sensitivity (VARCHAR default 'medium')
  difficulty_level (VARCHAR default 'intermediate')
  workout_goal (VARCHAR(20) default 'strength')   ← 014
  days_per_week (INTEGER default 4)              ← 014
  workout_plan (JSONB)                           ← 014
  created_at (TIMESTAMP)
  updated_at (TIMESTAMP)

workout_sessions:
  id (UUID PK)
  user_id (UUID FK → users)
  mode (VARCHAR)
  started_at (TIMESTAMP)
  ended_at (TIMESTAMP)
  duration_seconds (INTEGER)
  overall_score (DECIMAL)
  total_reps (INTEGER default 0)
  injury_risk_score (DECIMAL)
  notes (TEXT)
  created_at (TIMESTAMP)

exercise_sets:
  id (UUID PK)
  session_id (UUID FK → workout_sessions)
  user_id (UUID FK → users)
  exercise_type (VARCHAR)
  rep_count (INTEGER default 0)
  avg_accuracy (DECIMAL)
  avg_speed_ms (DECIMAL)
  avg_depth_degrees (DECIMAL)
  started_at (TIMESTAMP)
  ended_at (TIMESTAMP)

rep_data:
  id (UUID PK)
  set_id (UUID FK → exercise_sets)
  rep_number (INTEGER)
  accuracy_score (DECIMAL)
  duration_ms (INTEGER)
  depth_degrees (DECIMAL)
  errors_detected (JSONB default '[]')
  created_at (TIMESTAMP)

injury_flags:
  id (UUID PK)
  session_id (UUID FK → workout_sessions)
  user_id (UUID FK → users)
  set_id (UUID FK → exercise_sets)
  risk_level (VARCHAR) -- low/medium/high
  body_part (VARCHAR)
  description (TEXT)
  flagged_at (TIMESTAMP)

gamification_profiles:  (a CACHE recomputed from the tables below — 009)
  id (UUID PK)
  user_id (UUID FK → users UNIQUE)
  xp_points (INTEGER default 0)      = SUM(xp_events.amount)
  level (INTEGER default 1)
  level_title (VARCHAR)
  current_streak (INTEGER default 0) (was perfect_streak)
  best_streak (INTEGER default 0)
  total_sessions (INTEGER default 0)
  last_awarded_session_at (TIMESTAMP)
  badges / challenges (JSONB)        legacy, no longer read
  updated_at (TIMESTAMP)

xp_events:  (the XP ledger — source of truth)
  id (UUID PK)
  user_id (UUID FK → users CASCADE)
  source (VARCHAR) -- session | badge | challenge | backfill | revoke
  source_id (VARCHAR) -- session id / badge key / challenge id (#n on re-award)
  amount (INTEGER)    -- negative for revoke
  breakdown (JSONB)   -- {base, rep_xp, perfect_set_xp, perfect_session_xp,
                          capped, local_date, level_before/after, new_badges, …}
  created_at (TIMESTAMP)
  UNIQUE (user_id, source, source_id) → idempotent awards

user_badges:
  id, user_id, badge_key, earned_at, session_id (qualifying session)
  UNIQUE (user_id, badge_key)

user_challenges:
  id, user_id, challenge_key, week_start (DATE, user's local Monday),
  target, progress, xp_reward, status (active | completed | expired),
  completed_at, completed_session_id
  UNIQUE (user_id, challenge_key, week_start)

chat_history:
  id (UUID PK)
  user_id (UUID FK → users)
  role (VARCHAR) -- 'user' or 'assistant'
  message (TEXT)
  created_at (TIMESTAMP)

## API Endpoints

Base URL: /api/v1

AUTH:
  POST /auth/register
  POST /auth/login
  POST /auth/logout
  POST /auth/refresh
  POST /auth/forgot-password
  POST /auth/reset-password
  PUT  /auth/change-password

PROFILE:
  GET  /profile/me
  POST /profile/me
  PUT  /profile/me

SESSIONS:
  POST   /sessions/complete   ← the app's save path (session record)
  POST   /sessions/start
  PUT    /sessions/{id}/end
  GET    /sessions?page&limit&exercise&from&to&status
  GET    /sessions/{id}
  DELETE /sessions/{id}
  POST   /sessions/{id}/sets
  GET    /sessions/{id}/sets
  POST   /sets/{id}/reps/batch
  GET    /sets/{id}/reps
  POST   /sessions/{id}/injury-flags
  GET    /sessions/{id}/injury-flags
  GET    /users/me/injury-flags

ANALYTICS (all take tz = IANA zone):
  GET /analytics/overview
  GET /analytics/progress?period=day|week|month
  GET /analytics/errors?period=&exercise=
  GET /analytics/exercises?period=
  GET /analytics/key-metrics?exercise=&weeks=8

GAMIFICATION (computed on the backend only):
  GET  /gamification/me?tz=
  GET  /gamification/challenges?tz=
  GET  /gamification/leaderboard?period=week|month|all&limit&offset
  POST /gamification/rebuild/{user_id}   (admin only)
  (awards happen inside POST /sessions/complete; its response and
   GET /sessions/{id} carry gamification_events)

CHATBOT (AI Chatbot Assistant, flag chatbot ON since 5 Dec; app/chatbot/):
  POST   /chatbot/message  {message, tz}  → {question, answer, sources, knowledge, model_ms}
                           503 offline · 429 over CHAT_DAILY_LIMIT (60 / 24 h) · 409 one at a time
  GET    /chatbot/history  → {items, suggestions (from the user's data), configured}
  DELETE /chatbot/history  (also in GET /users/me/export as chat_history)
  Retrieval (retrieval.py): the user's own data as chunks (profile, overview, one per
    exercise with trends / faults / last sessions, body check + pain, XP, Coach, nutrition)
    + app knowledge (knowledge.py), BM25-ranked against the question, 14,000-char budget,
    + the last 6 turns → food-claude-server POST /chat (Claude CLI on the Oracle VM, no
    tools) via CHAT_API_URL / CHAT_API_TOKEN in the backend .env (never in the browser).
  Never video / landmarks (not stored). The page shows a one-time notice of what is sent.

USERS:
  GET    /users/me
  DELETE /users/me
  GET    /users/me/export
  PUT    /users/me/notifications
  PUT    /users/me/leaderboard   {show}

## Gamification Progression System

Single source of truth = the backend (app/gamification/): catalog.py holds
every number, engine.py the rules (pure), service.py the ledger + cache.
The frontend only renders (no XP / level / badge maths in the app).
Migration 009_gamification.sql; backfill: scripts/backfill_gamification.py

### Eligibility (always)
Only sessions with status 'completed' (outcome completed + ≥ 20 s active
  + ≥ 1 valid rep) earn anything. Only VALID reps count — rejected reps
  and reps during a wrong-exercise mismatch never earn XP or progress.
  Posture analysis earns nothing. A session never awards XP twice.

### Level Formula
Level N → N+1 costs 500 + (N−1) × 100 XP. Total XP to reach level L =
  500·(L−1) + 50·(L−1)·(L−2). No cap.
  L1 0 · L2 500 · L3 1,100 · L4 1,800 · L5 2,600 · L6 3,500 · L10 8,100
Titles: 1–4 Beginner · 5–9 Active Mover · 10–14 Fitness Enthusiast ·
  15–19 Form Specialist · 20–29 Movement Master · 30+ MotionForge Elite

### Anti-farming (E2E 2026-12-06)
Workout counts are TRAINING DAYS: First Session / 10 Sessions / Week Warrior / Form Master
  (7 training days in a row, each day's mean score > 85) and the Consistency / Quality
  challenges. The +50 base and +100 perfect-session bonus: once per exercise per local day.
  Already-earned badges / completed challenges are kept (removed only when their qualifying
  session is deleted); existing session awards are never recomputed. tests/test_anti_farming.py

### Session XP (SDS Algorithm 4 + eligibility)
base 50 + 5 × valid reps ≥ 90% (max 50 reps → 250)
  + 20 per set with ≥ 5 valid reps and no form errors (one set/session;
    "no form errors" = none on a valid rep AND none in the session's
    error_counts — cues also fire between reps; range / mismatch keys
    don't count)
  + 100 if session score > 90 and ≥ 5 valid reps
Daily cap: 1,500 session XP per local day (breakdown.capped); badge and
  challenge XP are not capped.
Rule changes reach old awards via a recompute (backfill --recompute or
  POST /gamification/rebuild/{id}?recompute=true): revoke + corrected award
  (source_id <session>#2, breakdown.corrected) — ledger rows never edited.
  The summary shows the session's current (unrevoked) award.
Check: 8 valid reps ≥ 90%, score 92, set had errors → 50+40+0+100 = 190

### Badges (9, XP each, permanent unless the qualifying data is deleted)
first_session  1 completed session ............................ 100
perfect_form   one session ≥ 95 with ≥ 5 valid reps ........... 250
ten_sessions   10 completed sessions .......................... 200
no_knee_valgus 50 valid squat reps with no knee_valgus* error ... 500
streak_master  7 local days in a row .......................... 300
form_master    7 consecutive sessions each > 85 (resets) ....... 400
week_warrior   5 sessions in one Mon–Sun week ................. 150
century        100 valid reps ................................. 150
all_rounder    a session of each selectable exercise (5; an earlier
               row session fills the press's slot) ............ 300

### Weekly challenges (catalog in code, 3 per user per week)
Assigned lazily (first request / session of the week), local Monday,
  deterministic per (user, week): 1 exercise challenge (plan / last 14
  days, else squat), 1 consistency (consistency_5 | streak_3 |
  volume_150), 1 quality (quality_3 or a form challenge). Never the same
  set two weeks running. < 3 completed sessions → 60% targets.
Catalog: perfect_squats_10 · clean_knees_30 · strict_curls_30 ·
  deep_pushups_20 · strict_rows_25 (row hidden: not assigned) ·
  strict_presses_25 · side_bends_20 · neutral_deadlift_20
  (no deadlift form errors — no spine check exists yet) · glute_drive_25 ·
  consistency_5 · streak_3 · quality_3 · volume_150 (no Lunge anywhere)
Completion awards its XP once; unfinished → expired after the week.
"Coming next week" = the same seed function for next week.

### Ledger + sync
service.sync reconciles everything with the user's completed sessions:
  one award event per session (`session` live, `backfill` history),
  badges (historical earned_at), challenges, cache. Idempotent.
Runs inside POST /sessions/complete in a SAVEPOINT (a gamification bug is
  logged and never loses the workout), on DELETE /sessions/{id} (revoke
  event dated like the original; lost badges / challenges revoked) and
  on every GET /gamification/me (self-repair + lazy week assignment).

### Leaderboard
Period XP = SUM(xp_events) in the period (weeks / months in Asia/Karachi;
  all = total). Rows: rank (ties share: 1,2,2,4; earlier XP first),
  "First L." display name + initials, level (from TOTAL xp), period xp,
  trend vs previous period (All Time: vs 7 days ago; 'new' if unranked).
  Never emails, full surnames or user ids.
Who: active, show_on_leaderboard, ≥ 1 completed session, > 0 period XP.
  @motionforge.local accounts (demo) form a separate demo board.
me: rank, xp (period), level, percentile = ceil(rank / ranked × 100)
  only when ≥ 10 ranked (else "#N of M athletes"); hidden → no rank.

### GET /gamification/me (real values)
{ xp_points, level, level_title, current_level_xp, next_level_xp,
  xp_into_level, xp_level_span, xp_to_next_level, level_progress_percent,
  current_streak, best_streak, total_sessions,
  badges: [{ key, name, description, icon, xp_reward, earned, earned_at,
             progress, target, progress_percent, unit, remaining_text }],
  badges_earned, badges_total,
  next_badge (highest progress %, ties → lower target) | null,
  active_challenges: [{ id, key, title, description, xp_reward, progress,
             target, progress_percent, status, ends_at, hint }],
  suggestion_message (numbers match the bar: 32/50 → "18 more"),
  recent_xp_events (last 10, labelled) }

### Read path
GET /me and /challenges sync (with writes) only when needs_sync says so
  (unawarded completed session, week not assigned, stale active challenge);
  otherwise a write-free read (~10 statements, was ~17 with writes). The
  store retries a failed load twice (1 s, 3 s backoff), logs each failure;
  /me timeout 20 s; the Dashboard level card shows Retry if all fail.

### Frontend
services/gamificationService.js + store/gamificationStore.js (60 s
  cache; cleared after a session syncs and after a delete; keeps each
  session's gamification_events by client_session_id for the summary).
Level card: "{xp_into_level} / {xp_level_span} XP", bar =
  level_progress_percent, "N XP to Level L+1"; total in the XP box.
NextGoalCard (Dashboard + Gamification): next_goal — ONE badge or active
  challenge (closest to done), title / XP / progress / message all from it.
Tabs everywhere: This Week / This Month / All Time.
Summary: the save response's gamification_events (level-up banner, new
  badges, completed challenges); offline → "XP will be added when your
  session syncs"; not completed → "No XP: no valid reps".
Toasts (level up / badge / challenge) after a sync, per the saved
  Notification settings. No push notifications.

## Feedback System

Three simultaneous outputs every frame (33 ms at 30 FPS), driven by
utils/movementSession.js → movementValidator.js. Two layers, so the
feedback follows the movement instead of lagging it by a rep:

Layer A — joint colours (Canvas overlay + 3D skeleton):
  Judged on the RAW per-frame value, hysteresis only, no debounce
  Red   = past the limit for 2 frames (clearly past, ≥15% over),
          or for 100 ms when only just over (amber meanwhile);
          safety checks: 2 frames
  Amber = 80–100% of the limit (approaching)
  Green = back inside the limit by the hysteresis margin
          (4° for angles, 10% of a change limit, 3% of an
          absolute ratio limit)
  Target: ≤ 150 ms from the threshold crossing (measured 33 ms
          p95 at 30 FPS, 67 ms at 15 FPS)

Layer B — text cue (Feedback panel):
  Judged on the One-Euro-filtered value (minCutoff 1.0,
  beta 0.02, dCutoff 1.0 — replaces moving averages)
  Time-based leaky evidence: shown at SHOW_MS (safety 120 ms,
  other 180 ms; builds at half speed when only just past the
  limit, full speed from 15% over; safety always full speed),
  decays 2× as fast, cleared after 300 ms absent
  Forbidden patterns ("that's a different movement") keep the
  270 ms hold — they drive wrong-exercise detection
  One cue at a time, most severe first (safety > forbidden >
  stabilizer > range)
  Tips panel: leading-edge throttle (TIPS_THROTTLE_MS 150) —
  a new cue shows at once; fixed-height area, no layout jumps
  Target: ≤ 250 ms at 30 FPS, ≤ 350 ms at 15 FPS
          (measured p95 267 / 333 ms on movement faults)

Checks:
  Every check runs every frame of the rep (no waiting for rep
  end). 'bottom' checks: working half of the rep only.
  Absolute bands (absMax/absMin) always apply; baseline-
  relative checks are an extra layer. A start pose outside
  the band — or drifted past a check's limit from the last
  good start pose — is NOT adopted as the baseline.
  Start pose held ≥ 400 ms → its absolute bands are judged:
  "Fix your starting position: <cue>"
  Short rep → "go further" cue at the turnaround (withdrawn if
  the rep then reaches full range)
  Errors are attributed to the rep they FIRST appeared in
  (errors_detail: key, first_seen_ms, peak exceedance)
  Accept/reject of a rep is still judged per rep against its
  own start pose (unchanged rep-count behaviour)

Frame loop: refs, change-only setState (errors, status,
injury risk), no frame queueing. ?debug=1 shows real fps,
per-frame processing p50/p95, tips render lag and latency
p50/p95 (crossing → red joint / shown / cue).

Canvas AR Overlay: green / amber / red joints as above
Feedback Panel: exercise, live rep count, accuracy %,
  injury risk indicator, the current cue, ✓ for checks
  judged ok this frame
Three.js 3D Skeleton: joint colours mirror the overlay

Verify: npm test (tests/liveFeedbackLatency.test.mjs);
  scripts/latency-harness.mjs; ml-pipeline/fitness7/cue_probe.mjs
  (false cues on real good-form footage)

## Injury Risk Calculation
Per session running score (utils/injuryRisk.js sessionInjury — the live
indicator and the saved record use the same value):
  Each error detected:      +5   (rising edge of a shown form cue)
  High severity error:      +10  (spec checks with safety: true, e.g. valgus)
  3 consecutive same error: +20 → flag raised (same key in 3 reps in a row)
  range / partial_range / travel_* / exercise_mismatch aren't injury errors

Risk levels:
  0-30:   GREEN  LOW
  31-60:  AMBER  MODERATE
  61-100: RED    HIGH

At RED: warning shown, session NOT force stopped

## Injury body check + today-only load rules (branch feature/injury-load-rules, 5 Dec)
Body check (utils/injuryTracker.js = app/injury/tracker.py, parity fixture):
  a rep REJECTED for a joint fault with no recorded fault in that region counts it
    for 50 % of the rep (REJECTED_FAULT_SHARE; the engine records a fault only when
    ≥ 15 % past its limit); different-movement reps never count
  a region's score / trend use only sessions that COVER it (checked in their view
    and loading it, or a recorded fault there; side-on heel lift counts the knee)
  active time minus mismatch_episodes (another movement isn't judged)
  sessions count with ≥ 20 s active OR a set that reached its target with ≥ 5 valid reps
    (E2E 2026-12-06: short sets were left out — "knee: none of your workouts used it")
  shoulder press cue-only checks (shrug, hips / knees moving; dataset AUC ≤ 0.5) never feed
    joint risk (INJURY_IGNORED_CHECKS = catalog IGNORED_CHECKS); other exercises unchanged
  level = the FORM SCORE only (Simple Joint Health, branch feature/joint-health-simple, 9 Dec;
    the 0–10 pain check-in and every pain rule — red flags, "two 3+ in a row", pain-free ends, Other —
    are gone; old pain_checkins rows stay in the DB and change nothing). Score formula unchanged.
  Plan per joint (knee, spine, shoulder), outside a session = the score level:
    Low → default plan · Medium → the Medium load rule (−2 reps, min 5) · High → the joint's exercises
    are PAUSED (summary.paused[r] {rule score_high, score, ends, exercises}; ends when the score drops
    below High, at the latest 14 days after the last counted session = regions[r].last_counted) with
    "Try instead" alternatives that don't load it. Coach gate rule joint_pause; R2 paused days = days a
    joint was at High (InjuryContext.daily_high). Recovery = 2 weeks at Low.
  Instantly: a synced / deleted session fires injuryService.bodyCheckChanged() → useBodyCheck reloads →
    Today's Workout, My Plan and Setup show "Lighter · knee Medium" / "Paused · knee High" (loadTag).
  Start check-in (components/injury/StartCheckin, before the warm-up): only for Medium / High joints the
    exercise loads, once per joint per exercise per day (later sets use the lock): "Your <joint> risk is
    <level>. How does it feel today?" [Low] [Medium] [High], "Sharp pain or swelling? Stop and see a
    doctor." under High. Skip = the score level.
  Score reset (user's rule, 9 Dec): an answer at ANOTHER level than the joint's score at that moment
    resets the score to the band start (catalog BAND_START: Low 0 · Medium 31 · High 61) and is a new
    starting point: sessions before it no longer count for that joint, later sessions move the score
    from there; it ages out after 14 days. The same level keeps the score. tracker.reset_of =
    injuryTracker.resetOf (shared fixture); regions[r].reset {at, feel, score, from_score} → Joint Health
    "Set to Medium (31) by your check-in today (it was 67)". Saved in pain_checkins as feel (Low 0 /
    Medium 3 / High 5, no migration; same day replaces; the row's updated_at is the reset time). Only rows
    since RESET_SINCE (2026-12-08 21:00 UTC) — old 0–10 pain rows never move a score. So the answer sets
    the level everywhere (injuryLoadRules.planLevel = the answer; a sent check-in fires bodyCheckChanged →
    My Plan / Dashboard / Setup reload). Locks store the post-answer levels (lockScores(..., answers)).
    Skip at a High score: paused, Start Session re-opens the pop-up. Tests: tests/test_joint_health_simple.py,
    tests/jointHealthSimple.test.mjs
  Kept from the fix rounds: sessions with 0 attempts don't cover a joint; "Based on N sessions" =
    sessions covering a joint; the Coach recomputes each session's level from its saved reps;
    overall.source = the joint with the highest score at the overall level.
  Known limitation: error_counts still include cues during a mismatch (frozen engine).
Workout Setup (utils/injuryLoadRules.js todayLoad, constants INJURY_LOAD), worst loaded joint after
  the Start answer: Medium −2 reps (min 5) · paused → no set to start, "Track it as <exercise>"
  (exercises not loading the joint, counts for the planned one); everything paused → rest day.
  Today-only, locked at the first set, Coach −1 set never added on top. Notes: mf_injury_today:<user>.
Demo seed: knee 46.2 Medium (tests/test_demo_injury_seed.py, LOCAL test database).
Plan + findings: docs/injury_load_rules_plan.md

## Session Data Flow
BEFORE workout: nothing sent to server
DURING workout: zero network calls
                all AI runs in browser
Timestamps: TIMESTAMPTZ (migration 010), API = ISO 8601 UTC with 'Z'; the
  app parses offset-less values as UTC (sessionDisplay.parseTime). Local
  days / weeks: each session's own timezone; leaderboard weeks Asia/Karachi.
Save: POST /sessions/complete timeout 60 s (idempotent; Supabase ~280 ms per
  round trip, ~4 s per new connection — pool_recycle 30 min). A summary
  still showing a pending record online nudges the outbox every 5 s; a
  record is never sent twice at once. XP appears in place when it lands.
AT End Workout: ONE session record per completed exercise run
  built by utils/sessionRecord.js (LiveWorkoutPage.handleEnd)
  → services/sessionService.saveSession: written to the local
    OUTBOX first (localStorage, per user), then
    POST /sessions/complete — idempotent on client_session_id
    (UUID created at Start), retried on app load / `online`
  → backend stores session + 1 set + reps + injury flags in one
    transaction; XP / badges / challenges awarded in the same
    transaction (savepoint) → gamification_events in the response
  SessionSummaryPage shows the same record; Recent Sessions and
  History show outbox records as "syncing" until they're saved

## Session Record (the only workout payload — ~2 KB)
{ client_session_id, started_at, ended_at (ISO UTC), timezone (IANA),
  duration_seconds, active_seconds (body detected, not paused),
  mode, exercise_type (7 keys | posture_analysis), camera_view,
  plan: { date, plan_week, reps_target } | null,
  reps_valid, reps_rejected, rejected_reasons: { reason: n },
  accuracy_avg (session score — see Session Outcome; null = no score),
  accuracy_best_rep, outcome, outcome_reason,
  reps: [{ rep_number, valid, rejected_reason, accuracy_score,
           duration_ms, key_metric, side, extra?,
           errors: [{ key, first_ms, peak_severity, duration_ms }] }],
  error_counts: { key: rising-edge count },
  mismatch_episodes: [{ detected_as, start_ms, duration_ms }],
  injury: { overall_score, overall_level, regions, flags[] } | null,
  app_version }
key_metric = the mover's value at the turnaround (squat min knee,
  deadlift min hip, curl / push-up / row min elbow, hip thrust max hip,
  side bend max side bend; squat also extra.min_hip_angle)
Backend rejects: unknown exercise, accuracy ∉ 0–100, > 500 reps,
  > 200 KB, and ANY field that looks like landmarks / frames /
  angle streams / video (422)

## Session Outcome & Score (utils/sessionScoring.js — one pure module)
Used by the live page (running score) AND the record/summary, so the
last live accuracy == the summary score for the same reps.
Rep attempt = any completed cycle, valid or rejected. Rep score =
  its accuracy; rejected → at most 50 (REJECTED_REP_MAX);
  different_movement → 0.
Session score = mean rep score over ALL attempts; if the different-
  movement time > 25% of active time it's capped at 100×(1 − share).
  0 attempts → null ("No score" + why). NEVER default to 100 or 0
  (no `|| 100`, `?? 100`, useState(100), empty mean = 100).
Label: null → No score; ≥90 Excellent, ≥75 Good, ≥60 Needs
  Improvement, else Poor.
  (Validator TODO(range-penalty): a rejected shallow rep keeps ~92
  accuracy; the 50 cap covers it until the penalty scales.)
Outcome (first match, thresholds in constants.js SESSION_SCORING):
  no_movement     0 attempts and body out of frame > 50%
  too_short       active < 20 s
  completed       ≥ 1 valid rep (and ≥ 20 s active), WHATEVER the
                  score — counts for analytics, streak, base XP.
                  Score ≥ 75: trophy + 🎉. Score < 60 (reason
                  low_score): "Session complete: keep practising",
                  no trophy / 🎉, label Poor, advice card
  wrong_exercise  0 valid and different movement > 50% of active
  no_movement     0 attempts, moving < 25% of frames ("still")
  wrong_exercise  0 attempts but moving (no squat-like cycle at all)
  needs_work      ≥ 1 attempt but 0 valid reps (only this)
Only `completed` counts toward analytics (backend status_of also
  requires the base rule below, so a record can't count itself in).
  Low scores are shown, never hidden from analytics.
Summary (SessionSummaryPage → components/workout/SessionSummaryContent,
  view model = summaryView(record)) renders ONLY the saved record:
  nav state → outbox → GET /sessions/{id}. Headline / icon follow
  the outcome; XP / badges / challenges come from the backend's
  gamification_events (completed sessions only); otherwise "No XP:
  no valid reps this session". Valid reps is always a number, plus
  "Not counted: N" with reasons; plan completion uses valid reps.
Migration 008_session_outcome.sql adds outcome / outcome_reason.
Tests: tests/sessionOutcome.test.mjs; manual X-6 in
  docs/analytics-dashboard-test-plan.md

## Analytics Definitions (backend app/analytics/metrics.py)
Lists (Recent Sessions, History, summary): too_short / no_movement /
  wrong_exercise sessions show "No score" (sessionScoring.shownScore) —
  never their stored score.
Completed session: outcome == 'completed' (when present) AND
  active_seconds ≥ 20 AND reps_valid ≥ 1; otherwise saved as
  incomplete (History, greyed, labelled by outcome) and excluded
  from accuracy, streaks and charts. Posture analysis excluded too.
  A null session score is stored null and ignored by analytics.
Accuracy (any period): rep-weighted mean of accuracy_score over all
  attempted reps in completed sessions
Streak: consecutive LOCAL calendar days with ≥ 1 completed session,
  counted back from today (no session yet today doesn't break it)
Local calendar: each session bucketed in its own recorded timezone
  (00:30 Karachi belongs to that Karachi day); period boundaries in
  the requester's `tz`
Improvement text only from real data ("+2.3% vs last 30 days",
  "+3 this week", "First week, keep going") — never invented
Best bucket: highest accuracy with ≥ 1 completed session; ties →
  more valid reps
Frontend: services/analyticsService.js + store/analyticsStore.js
  (60 s cache per endpoint + params, cleared on save / delete);
  pages only render, with loading / empty / error states

## Environment Variables

Frontend (.env.local):
VITE_API_URL=http://localhost:8000

Backend (.env):
DATABASE_URL=postgresql://...supabase...
SUPABASE_URL=https://xxx.supabase.co
SUPABASE_ANON_KEY=your_key
SUPABASE_JWT_SECRET=your_secret
APP_ENV=development
CORS_ORIGINS=http://localhost:5173
OPENAI_API_KEY=your_key
SECRET_KEY=your_secret_key_32chars

## Training Modes (Gym / Athlete / Posture)
Modes share validated exercises and differ by training style, main exercises,
plan volumes and (for Athlete) performance metrics. The engine never sees the mode.
Catalog (utils/exerciseCatalog.js): EXERCISE_META = each exercise's metadata once;
  MODE_EXERCISE_KEYS lists keys per mode:
  Gym (strength and control with dumbbells: controlled reps, more sets):
    squat, dumbbell_bicep_curl, dumbbell_shoulder_press, dumbbell_side_bend, pushup
  Athlete (bodyweight performance and conditioning: more reps, short rest):
    pushup, squat, dumbbell_shoulder_press, dumbbell_side_bend (no curl)
  (the press took the hidden row's place on 5 Dec)
  Posture: posture_analysis. Deadlift / hip thrust: in no list (hidden).
session.mode = the user's selected / profile mode (Workout Setup stores
  mf_session_mode) — never derived from the exercise. Wrong-exercise detection is
  mode-independent (all visible selectable exercises).
Plan: Gym = Upper (curl · press · push-up) / Lower & core (squat · side bend),
  GYM_WEEK_VOLUMES, rest 90–120 s; Athlete = Conditioning A (push-up · squat) /
  B (press · side bend · push-up) / C (squat · push-up), ATHLETE_WEEK_VOLUMES, rest
  20–45 s (REST_SECONDS). planDays / planVolume / volumeText → "3 sets × 8 reps ·
  rest 90 s" in My Plan, Today's Workout and Setup; a mode change regenerates it.
Athlete metrics (utils/athleteMetrics.js, post-processing of the record's per-rep
  data, Athlete sessions only → record.athlete_metrics, migration 011): reps per
  minute (valid / active min), consistency % (valid reps within ±10% of the median
  key_metric; ≥ 3 reps), fatigue (first vs last third accuracy, drop ≥ 10 →
  "Your form dropped in the last reps; rest longer between sets."; ≥ 6 reps).
  "Max reps in 60 s" (Setup, Athlete): countdown, auto End at 60 s, score = valid
  reps, personal best per user + exercise (localStorage mf_pb_60s:<user>).
  Summary "Athlete stats" card; History line; Gym summaries unchanged.
Analytics: Performance page Mode filter All / Gym / Athlete (overview, progress,
  exercises take ?mode=). Tests: tests/modes.test.mjs, backend tests/test_modes.py

## Sets: One Set = One Workout Session (utils/setTracker.js)
Target (sets × reps, recommended rest) from TODAY'S PLAN (default when the exercise is in
  today's plan) or CUSTOM (sets 1–5, reps 5–50, rest = mode default: Gym 90 s, Athlete
  60 s; default when not in today's plan, 3 × 10), or (Athlete only) MAX REPS IN 60 s.
  One choice at a time (setupChoices). Gym never offers / honours the 60-s option.
A session runs ONLY the next unfinished set: "Set 1 of 3 · 7 / 10 reps" (valid reps
  only, read from the engine). At the set's reps → "Set 1 complete ✓" ~2 s → handleEnd
  (same path as End, runs once). Summary: "Set 1 of 3 done · Next: Set 2 (rest 90 s
  recommended)" + "Start Set 2" (rest countdown on the button) · last set: "All 3 sets
  done 🎉" · ended early: the set isn't covered, the next start repeats it.
Next set = backend GET /sessions/set-progress (today's saved sessions per user +
  exercise + local day + source + target: first set not reached) + outbox records.
  Changed custom values / a new day → Set 1. Spec handed to the live page in
  localStorage mf_session_spec { source, target, set_number, group_id }.
Record: target, source (plan | custom | challenge), set_number, target_reached,
  group_id (same for all sets of one exercise / day / source) — migration 013.
Outcome: a reached set (≥ 5 reps) is completed even under 20 s; else unchanged.
XP: base 50 only for Set 1 of a group; rep XP / bonuses every set; daily cap same.
  3 × 10 at 92 %: 3 sessions 660 → 560 (one in-session 3 × 10 was 320).
Workouts = unique group_id (older sessions: 1 each) for Dashboard "Total sessions",
  first / ten sessions, week warrior, session-count challenges. Rep numbers unchanged.
My Plan: done when the LAST plan set is reached ("2 / 3 sets" before); custom and the
  60-s challenge never count. Tests: tests/setTracker.test.mjs, backend test_targets.py

## Weekly report (branch feature/weekly-report-deep, 9 Dec; migration 026)
Replaces the weekly review / per-exercise Coach panel on My Plan, for EVERYONE (Workout only too, no 409).
POST /coach/weekly-report {tz} → the last completed Mon–Sun (user tz), saved once in weekly_reviews (key = this
  week's Monday, inputs.report v2); accounts < 7 days → "Week 1 · building your baseline" (live, not saved).
POST /coach/weekly-report/decide {action: accept | keep | got_it} (accept applies at once via plan_adjustments).
Rules: app/coach/report.py (pure, docstring = the rule list); facts: report_service.py; the plan per day:
  app/coach/plan_mirror.py = workoutPlanGenerator.js (parity: tests/test_plan_mirror.py) + that day's session
  targets + Coach changes in force + Joint Health that morning (Medium → lighter, High → paused).
Verdict: W+N by nutrition goal on the 7-day AVERAGE weight (lose −0.25…−1 %/wk, gain +0.25…+0.5, maintain ±0.5 kg,
  < 3 weigh-ins → not judged); targets off → adherence; Workout only by workout goal. CLOSE TO GOAL (user, 9 Dec):
  just outside the band = no change (lose −0.10…−0.25 / −1…−1.25 %, gain +0.10…+0.25 / +0.5…+0.75, maintain ≤ 1 kg,
  adherence / burn / days 70–80 %, sets 80–90 %, stamina 0…+5 %); only a FAR gap gets a change; gain far → +100 kcal
  (+150 if the weight didn't go up). FAR behind on a weight goal (user, 9 Dec) = the plan AND the calories, one Accept:
  lose → −100 kcal + 1 set (set goals), gain → +kcal + 1 set (muscle / strength); each part checked alone (safety, sets
  2–5, floor). A lose target is already TDEE − 500 = the floor, so for lose the calorie side is a line ("stays at X kcal,
  the lowest safe target" + the two checks), not a change. Transition: "This is your first weekly report" only in Week 1;
  later an unopened week before → "Last week (Week N): <verdict>. You didn't open that report…".
  Table + seed results: docs/weekly-report-scenarios.md. ONE suggestion, rules 1–6
  (safety blocks increases · reps adherence < 60 % OR < 60 % of the training days done (a day = ≥ 50 % of its
  planned reps) · food over on ≥ half of ≥ 4 logged days · behind → +1 set (exercise
  '_all') / ±100–150 kcal · ahead · on track). Calorie decreases never below max(BMR, TDEE − 500) (else the two
  checks). Workout days are NEVER changed. Adherence = done / planned reps on picked days, capped per exercise.
Weight: the targets use the weekly weight (avg of the latest completed week with ≥ 3 weigh-ins, else profile);
  the report writes it to profile.weight_kg once a week. "Log today's weight" card: Dashboard (everyone) + Journey;
  Mon / Wed / Fri morning reminder; > 2 kg from the last log asks "Is this right?" (page only; DB stays 25–350).
UI: components/coach/WeeklyReport.jsx (My Plan card in an ErrorBoundary + /weekly-report page), utils/weeklyReport.js.
History + monthly (app/coach/report_history.py): Week 1 = the account's first FULL Mon–Sun week (baseline until it ends,
  first report the Monday after); Weeks 1–4 = Month 1, 5–8 = Month 2 … GET /coach/weekly-reports (index),
  /weekly-reports/week?start= (latest = the live, answerable report; older = saved, else rebuilt read-only, nothing
  written), /weekly-reports/month?n= (summary + verdict, weight as the average rate a week, NO change). Picker on the
  /weekly-report page (ReportPicker, MonthlyReportView, hooks/useReportHistory). Tests: test_weekly_report_history.py
Migration 026 widens CHECKs only + the one-weekly-change index becomes per (user, week, FIELD) so sets + kcal fit
  (rollback: migrations/rollback/026_weekly_report_down.sql). Applied to the LOCAL
  test DB only; Supabase after merge, with a backup. Tests: test_weekly_report_rules.py, test_weekly_report.py
  (the 11 seed accounts weekly-a … k, scripts/seed_weekly_report.py), tests/weeklyReport.test.mjs

## My Plan (utils/workoutPlanGenerator.js)
Workout days (branch feature/workout-days, 9 Dec): the user ticks 1–6 of the 7 weekdays in Preferences (DayPicker;
  Settings → Workout Days → Change reopens it); the others are rest days. Saved as profile.workout_plan.training_days
  (0 = Sun … 6 = Sat, no migration) + days_per_week = how many. trainingDaysOf(prefs) = the choice, else the old fixed
  days for the count (TRAINING_DAYS.DEFAULT_DAYS: 3 → Mon · Wed · Fri …). The rotation runs over them Monday first
  (rotationIndex). The weekly Coach never changes the days: a level change = sets only; planned sessions = days_per_week.
  Tests: tests/trainingDays.test.mjs, backend tests/test_profiles.py
Rotations: planRotation(mode, goal) — one source for Today's Workout, the
  plan page and adherence; hidden exercises removed, empty days skipped.
Today = the real LOCAL date; ?debug=1&day=N (0 Sun … 6 Sat) is the only
  override. Dates are local "YYYY-MM-DD" (localDateStr), never toISOString.
Progress = SUM of valid reps over today's COMPLETED sessions of that
  exercise (mergeCompletionEntry, keyed by client_session_id; incomplete
  sessions add nothing).
Completion is built ONLY from real saved sessions (utils/planCompletion.js +
  hooks/usePlanCompletion): this week's completed sessions from the server
  (GET /sessions?from&to&status=completed) + completed outbox records, each
  on its LOCAL date in its own timezone, against that weekday's plan.
  Today's Workout, My Plan and Plan Adherence all read it; the localStorage
  map is a cache rewritten from it (stale entries dropped); no manual "Mark
  done"; the plan week unlocks from it (sessions before the unlock ignored).

## Current Priority (30% Implementation)
Build in this exact order:

Priority 1 — Must have for demo:
  1. Auth pages + backend auth working
     (Login, Register connected end to end)
  2. MediaPipe skeleton on live camera page
     (THE showstopper feature)
  3. Profile setup + Mode selection
  4. Live workout page full AI pipeline
     (angles, errors, feedback panel, 3D skeleton)

Priority 2 — Good to have:
  5. Dashboard connected to real backend data
  6. Session save to backend on End Workout
  7. Session summary with real numbers

Priority 3 — If time allows:
  8. Gamification dashboard with progression
  9. Basic analytics page
  10. Chatbot page UI

## What NOT to Build Yet
- Trainer module (removed from scope)
- Smartwatch integration (future scope)
- WebXR true AR (future scope)
- Mobile app (future scope)
- Payment integration (UI placeholder only)
- PWA push notifications (future scope)
- Full offline mode (future scope)

## Coding Conventions
- Functional components and hooks only
- No class components ever
- Tailwind for all styling
- No separate CSS files
- All Axios calls in services/api.js only
- Never call API directly from components
- All MediaPipe logic in hooks/ only
- All angle/error calculations in utils/ only
- All threshold values in utils/constants.js only
- Keep components clean — logic in hooks/utils
- Use Zustand for global state only
- Local state (useState) for component-only state

## Important Architectural Rules
1. Video NEVER sent to server — ever
2. MediaPipe runs in browser ONLY
3. Backend called ONLY at session start and end
4. All AI pipeline code in utils/ and hooks/
5. JWT stored in localStorage as "motionforge_token"
6. All protected routes wrapped in ProtectedRoute
7. All auth routes wrapped in AuthRoute
8. PWA service worker caches MediaPipe model
9. Constants NEVER hardcoded in components
   Always imported from utils/constants.js
10. Every API call has loading and error state

## Non-Functional Requirements
PER-1: Feedback within 1-2 seconds (actual: 33ms)
PER-2: Dashboard loads within 2 seconds
PER-3: Camera initialises within 3 seconds
ACE-1: Minimum 85% detection accuracy
USA-1: Registration within 1 minute
USA-2: Core actions within 3-5 interactions
REL-1: 99% uptime
SEC-3: No camera storage without consent
       (architecturally enforced — not policy)

## Pose Model Loading (hooks/poseInit.js + hooks/usePoseDetection.js)
Self-hosted: scripts/copy-mediapipe.mjs copies @mediapipe/pose + camera_utils
  (versions pinned exactly in package.json) into public/mediapipe/ (gitignored,
  ~51 MB) on predev / prebuild / postinstall. No CDN.
Stages: loading (real MB progress) → warming (first inference) → ready.
  Each stage ≤ POSE_INIT_TIMEOUT_MS (30 s). Video file: heavy → full → lite
  fallback; webcam: lite. All fail → "Couldn't load the pose model: check
  your connection" + Retry. Never an infinite spinner.
Every init / stop bumps a generation token: an older init in flight is
  cancelled and closes what it created. A ready Pose with the same model
  is reused (webcam ↔ file switching without a reload).
Start: the session (clock, REC, "Recording reps", active time) starts only
  once initPose resolves: model ready + webcam running / clip PLAYING.
  Source switching is disabled while a run is active (End first).
Video file, ready + playing, no person for NO_PERSON_MS (5 s): "No person
  detected in this video. Use a clip of a real person, full body in frame,
  side or 45° view."
Tests: tests/poseInit.test.mjs; manual P-1 to P-8 in
  docs/analytics-dashboard-test-plan.md

## Failure Handling
Camera denied:        show error, disable start button
Pose model won't load: 30 s per stage → lighter model → error + Retry
FPS below 20:         FPS counter turns red, warn user
FPS below 15:         widen thresholds by 5°, warn strongly
Internet drops:       workout continues, retry on reconnect
MediaPipe loses body: skeleton disappears, counting pauses;
                      filters restart after a > 500 ms gap and the
                      rep in progress isn't counted (its start was
                      not seen)
FPS below 15 (feedback): joint colours still follow the raw
                      value (2 frames ≈ 133 ms); text cues ≤ 350 ms
Landmark noise near a limit: amber, not red; text needs
                      sustained evidence — no flicker
Two sessions active:  HTTP 409, block second session
Account deleted:      cascade all tables, invalidate JWT
Tab closed mid-session: session stays open, 409 on next start