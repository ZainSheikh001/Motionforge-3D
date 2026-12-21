# MotionForge 3D: Team Handover

**For:** the project team (and the team's Claude Code sessions).
**As of:** 30 November 2026, `main` @ `763d8bc`.
**Purpose:** everything one teammate (with Claude Code) has built, decided and learned, in one place, so the other
teammate can carry on without the original chat history.

> **If you use Claude Code:** it reads `CLAUDE.md` automatically, but not this file. Start a session with
> "Read docs/HANDOVER.md first". `CLAUDE.md` holds the detailed technical spec (engine, scoring, gamification
> numbers, analytics definitions); this file holds the rules, history, state and how-tos that are not in the code.

---

## 1. Getting started on your PC

1. **Code:**
   ```
   git checkout main
   git pull
   ```
   Every branch now points at the same commit as `main`, so `main` is the only branch you need.

2. **Frontend:**
   ```
   cd motionforge-frontend
   npm install
   ```
   `postinstall` copies the MediaPipe pose model into `public/mediapipe/` (about 51 MB) and the food-recognition
   models into `public/models/`. Both folders are gitignored and regenerated on `npm install`, `npm run dev` and
   `npm run build`.

3. **Backend** (Python 3.12):
   ```
   cd motionforge-backend
   python -m venv venv
   venv\Scripts\python -m pip install -r requirements.txt -r requirements-dev.txt
   ```

4. **Secrets (never in Git):**
   - `motionforge-backend/.env`: `DATABASE_URL` (Supabase), `SUPABASE_*`, `SECRET_KEY`, `CORS_ORIGINS`, …
   - `motionforge-frontend/.env.local`: `VITE_API_URL=http://localhost:8000`

   Get both files from your teammate privately. They are listed in `.gitignore`. Never commit them, and never paste
   them into a chat or an issue.

5. **Run it:**
   - Backend:
     ```
     cd motionforge-backend
     venv\Scripts\python -m uvicorn app.main:app --port 8000
     ```
   - Frontend:
     ```
     cd motionforge-frontend
     npm run dev
     ```
     The app is at http://localhost:5173. For a production-like build, run `npm run build` and then
     `npm run preview` (also on port 5173).
   - Windows tip: when backend scripts print to a file, set `PYTHONIOENCODING=utf-8`. Some outputs print ✅,
     which crashes the default cp1252 encoding.

6. **The database:** one shared Supabase PostgreSQL database for the whole team, in the **Mumbai region
   (`ap-south-1`)** since 1 December 2026. Migrations **001–024 are all applied**, so there is nothing to run. Your
   `.env` must point at the Mumbai project. Get the 4 lines (`DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
   `SUPABASE_JWT_SECRET`) from your teammate privately.

---

## 2. Ground rules the team agreed (follow these)

1. **The golden rule:** no video and no landmarks ever leave the browser. Only scores, errors and rep counts reach
   the backend. The backend rejects any field that looks like landmarks, frames or video (422).
2. **ENGINE FREEZE.** Do not edit:
   - the exercise engine, validators, specs or exercise definitions;
   - mismatch detection, set tracking, rep counting or scoring;
   - the classifier files, `form_rules.json` or engine thresholds;
   - the engine logic in `LiveWorkoutPage`.

   New code only **reads** what the engine outputs or saves. If something seems to need an engine change, stop and
   discuss it first. After any change, the regression results must be identical (see §7).
3. **Never invent numbers.** Every number shown to users comes from data or from a published source with a citation.
   Anything that is our own choice is labelled `DESIGN CHOICE` in the code and docs.
4. **Back up before any migration.** Run `scripts/backup_db.py`, test-restore the backup, and agree as a team before
   applying a migration to Supabase (§5).
5. **No secrets in Git.**
   - The `.env` files stay local.
   - The demo password is never committed. Scripts read it from the environment variable `MF_DEMO_PASSWORD`.
   - Backups in `D:\MotionForge-backups` contain user data (emails, password hashes, health answers). Keep them
     private and out of Git.
6. **Git habits:**
   - Work on `main` unless the team agrees on a feature branch.
   - Merge with plain Git merge commits, and keep the branch afterwards.
   - Don't commit:
     - `__pycache__` files;
     - the `docs/testing/results/*.json` files that test runs rewrite (undo them with
       `git checkout -- docs/testing/results`);
     - `motionforge-backend/.coverage`.
7. **Leave the gamification tests as they are until after the evaluation.** The plan is to give them a fixed clock
   afterwards (§7).

---

## 3. What the app is and how it works

MotionForge 3D is a browser web app (React + Vite PWA, with a FastAPI backend and Supabase PostgreSQL). It watches
you exercise through the webcam, judges your form in real time with 3D pose estimation (MediaPipe, entirely in the
browser), counts only valid reps, and builds plans, analytics, gamification, nutrition and injury-risk features on
top of the saved results. Full technical detail is in `CLAUDE.md`; this section gives the big picture.

### 3.1 The workout pipeline (the "engine")

```
webcam → MediaPipe Pose (browser) → landmark stabilizer → 3D angles → movement validator (per frame)
      → rep state machine + wrong-exercise detection → live feedback (AR overlay, 3D skeleton, cue panel)
      → at End: one session record (~2 KB) → outbox (localStorage) → POST /sessions/complete
```

- **Exercises** (selectable):
  - Squat
  - Dumbbell Bicep Curl
  - Push-up
  - Dumbbell Side Bend
  - Bent-over Dumbbell Row
  - Posture Analysis

  Deadlift and Hip Thrust are hidden but still in the code.
- **Movement specs** (`utils/movementSpecs.js`):
  - **Bands:** derived from real good-form footage. The source is the Mendeley *Multi-View Raw Video Dataset of
    Seven Fitness Exercises* (CC BY 4.0; attribution in `ml-pipeline/fitness7/README.md`).
  - **Each spec defines:**
    - movers (joints that must travel each rep);
    - travel (other joints that must also move);
    - stabilizers (joints that must stay still);
    - forbidden patterns;
    - the camera views it can be judged from.
- **Rep states:** IDLE → READY → MOVING → BOTTOM → READY = one rep. A rep is **valid** only if:
  - it reached the end of its range;
  - its travel was met;
  - its stabilizers held;
  - no forbidden pattern appeared;
  - its tempo was within limits.

  Otherwise it is **rejected** with a reason, shown as "Rep not counted: …".
- **Feedback** has two layers:
  - **Joint colours** (green / amber / red) follow the raw value within about 33 ms.
  - **Text cues** follow a smoothed value (One Euro filter) within about 250 ms.
- **Wrong-exercise detection** (`utils/movementMismatch.js`):
  - **How it works:** a 4-second window, plus a 7-class classifier that names the exercise you're actually doing.
  - **Effect:** no reps count while a mismatch is active.
- **Scoring** (`utils/sessionScoring.js`):
  - **Session score:** the mean rep score over all attempts. A rejected rep scores at most 50; a "different
    movement" scores 0.
  - **Outcomes:** completed, needs_work, too_short, no_movement or wrong_exercise.
  - **What counts:** only *completed* sessions count anywhere (analytics, XP, streaks).
  - **No default:** a score is never defaulted to 100 or 0.
- **Sets:** one set is one saved session.
  - **Target:** today's plan or a custom target. Athlete mode can also pick "max reps in 60 s".
  - **End:** a set ends automatically when its reps are reached.
  - **Next set:** comes from the backend (`GET /sessions/set-progress`).

### 3.2 Modes and My Plan

- **Gym:** dumbbells, controlled reps, more sets, 90–120 s rest.
- **Athlete:** bodyweight conditioning, more reps, 20–45 s rest.
- **Posture:** posture analysis only.
- **My Plan** (`utils/workoutPlanGenerator.js`):
  - builds a weekly rotation from the mode and goal;
  - marks completion **only from real saved sessions**, with no manual "mark done".

### 3.3 Analytics and gamification (backend is the single source of truth)

- **Analytics** (`app/analytics/`):
  - **Accuracy:** a rep-weighted mean over completed sessions.
  - **Local days:** each session is bucketed in its own timezone.
  - **Improvement text:** comes from real data only.
- **Gamification** (`app/gamification/`): `catalog.py` holds every number, `engine.py` the pure rules, and
  `service.py` the XP ledger and cache.
  - **Session XP:** base 50 + 5 per valid rep at ≥ 90 % + a perfect-set bonus + a perfect-session bonus. Capped at
    1,500 XP per local day.
  - **Badges:** 9.
  - **Challenges:** 3 weekly challenges per user.
  - **Leaderboard:** shows "First L." names only. The demo accounts have a separate board.
  - **Integrity:** `xp_events` is the ledger. It is idempotent: a session never pays twice, and a deleted session's
    XP is revoked.
  - **Frontend:** only renders.

### 3.4 Nutrition module (merged 29 Nov 2026)

- **Food log** (`/nutrition`, `/nutrition/log`): log food by photo, text or search.
- **Photo recognition** (entirely in the browser; no photo leaves it):
  - **Classifier:** CLIP (on WASM) or SigLIP 4-bit (on WebGPU).
  - **Portions:** a YOLOv8n-seg food-region detector estimates them.
  - **Hosting:** models are self-hosted (`scripts/copy-food-models.mjs`; manifest
    `src/utils/nutrition/modelManifest.json` with SHA-256 checks).
- **Nutrition data:** USDA bulk files plus Pakistani / South Asian dishes. Every value is sourced; reports are in
  `ml-pipeline/food/reports/`.
- **Daily targets:** Mifflin-St Jeor equation, a BMR floor, and a deficit capped at 500 kcal. Sources are in
  `ml-pipeline/food/nutrition/targets_sources.md`.
- **Safety rules:** under 18, over 65, BMI under 18.5, pregnancy, and a "hide calories" option.
- **Journey** (`/journey`): weight trend, eaten vs target, and workout kcal (shown separately, never added to the
  budget).
- **Adaptive Coach:** backend rules (`app/coach/`).
  - **What it suggests:** ±1 set or ±2 reps per exercise per week.
  - **Approval:** the user approves or rejects each suggestion in My Plan.
  - **Records:** there's an audit log and undo.
- **Nutrition layer** (`/nutrition/setup`):
  - **Set-up and switch:** a per-user set-up and an on/off switch (off by default for existing users).
  - **Daily features:** a workout window and a fuel check.
- **Levels and weekly review:** Start → Build → …, with one change per week. The review shows on My Plan and waits
  for Approve / Not now.
- **Habit XP:**
  - +10 for a day with 2 or more meals logged;
  - +15 for a planned session completed;
  - +10 for protein met;
  - capped at 150 per week.
- **Meal plans** (`/nutrition/plan`): 60 meal templates, a daily plan, swaps, and "I ate something else".
- **Hosting:**
  - The photo models need cross-origin isolation headers (COOP / COEP). They are set in `vite.config.js` for dev and
    preview, and in `vercel.json` and `public/_headers` for hosting.
  - In production builds, ONNX Runtime's loader is served from `/ort/`, with a single-thread fallback.

### 3.5 Injury module (merged 30 Nov 2026, flag on)

- **Body check** (`/injury/analysis`): a form-risk level (Low / Medium / High) for the knee, back and
  shoulder / elbow.
  - **Inputs:** the per-rep form errors the engine already saves (since 9 Dec the level is the form score only).
  - **Score per session:**
    `min(100, 100·t_error/t_active + 50·t_high/t_active + 20·flags)`, where `t_error` is time past a limit,
    `t_high` the same for safety checks only, and `flags` the same fault on 3 reps in a row. The weights are a
    labelled design choice.
  - **Overall level:** a 14-day window with a 7-day half-life. Levels: ≤ 30 Low, ≤ 60 Medium, > 60 High.
  - **Camera view:** knee valgus is counted from the front view only.
- **The score drives the plan** (branch `feature/joint-health-simple`, 9 Dec): per joint, Low = default plan,
  Medium = −2 reps on the exercises that load it, High = those exercises are paused with alternatives (the pause
  ends when the score drops below High, at the latest 14 days after the last counted session). The plan updates as
  soon as a saved session moves a score across a band.
- **Start check-in** (table `pain_checkins`, migration 023, no new migration): for Medium / High joints loaded by
  the exercise, one pop-up before the warm-up asks "How does it feel today?" Low / Medium / High. An answer at a
  different level resets that joint's score to the band start (Low 0, Medium 31, High 61) and later sessions move it
  from there; the same level keeps the score; Skip keeps the score level. The old 0–10 pain rules (Silbernagel model,
  warning signs, professional prompt) were removed; rows saved before 8 Dec 21:00 UTC never move a score.
- **Consent:** asked once (migration 024). Check-ins are kept for 12 months and purged daily after that.
- **Coach precedence** (most cautious wins):
  1. Pause (a joint at High).
  2. High → −1 set (only reached when the pause is off).
  3. Nutrition guards → hold.
  4. Not enough data → no suggestion.
  5. Progress, which the user approves.
- **Live page:** the only engine-page change is a read-only "High form risk: …" banner.
- **Session summary:** a "Body check" line.
- **Details:** `docs/injury-module/report-summary.md`, plus checkpoints IA, IB and IC in the same folder.
- **Load rules (branch `feature/injury-load-rules`, 5 Dec, not merged):**
  - Body-check fixes: a rejected rep counts its joint fault; a region averages only the sessions that cover it;
    wrong-exercise time is left out of the active time.
  - An inline check-in on the Session Summary.
  - Today-only load cuts on Workout Setup by region level: Medium −2 reps; at High it asks about pain, then gives a
    lighter session or moves the exercise to tomorrow once, with a "Safer version" offer.
  - The demo seed changed so the knee stays Medium. **After merging, the evaluation-day demo refresh is required**:
    with the old demo data the knee reads High.
  - Details and measured results: `docs/injury_load_rules_plan.md`.

### 3.6 Feature flags (`motionforge-frontend/src/utils/features.js`)

| Flag | State | Controls |
|---|---|---|
| `injury` | **on** (since 30 Nov) | body check, Start check-in, live banner, summary line |
| `chatbot` | **on** (since 5 Dec) | AI Chatbot Assistant: answers from the user's own data via Claude on the Oracle VM (`/chat`); backend needs `CHAT_API_URL` / `CHAT_API_TOKEN` |
| `injuryRisk`, `coach` | on | Injury Risk page, local AI Coach preview |
| `nutrition`, `journey`, `nutritionLayer`, `mealPlans` | on | the nutrition module parts |

Turning a flag off hides its UI and redirects its pages; no data or code is deleted.

---

## 4. Code map (where things live)

| Area | Frontend (`motionforge-frontend/src`) | Backend (`motionforge-backend/app`) |
|---|---|---|
| Engine (FROZEN) | `utils/movement*.js`, `utils/landmarkStabilizer.js`, `utils/angleCalculator3D.js`, `utils/exerciseClassifierModel.json`, `hooks/usePoseDetection.js`, `hooks/poseInit.js` | – |
| Session save | `utils/sessionRecord.js`, `utils/sessionScoring.js`, `services/sessionService.js` (outbox) | `sessions/` |
| Sets and plans | `utils/setTracker.js`, `utils/workoutPlanGenerator.js`, `utils/planCompletion.js` | `sessions/` (set-progress) |
| Analytics | `services/analyticsService.js`, `store/analyticsStore.js`, `pages/analytics` | `analytics/` |
| Gamification | `services/gamificationService.js`, `store/gamificationStore.js` | `gamification/`, `habits/` |
| Nutrition | `pages/nutrition`, `utils/nutrition/` | `nutrition/`, `meals/`, `preferences/` |
| Journey and Coach | `pages/journey`, `components/coach`, `utils/coach/` | `nutrition/journey*.py`, `coach/` |
| Injury | `pages/injury` | `injury/` |
| Design system | `theme/theme.css`, `components/ui/Kit.jsx`, `components/layout/AppShell` | – |
| ML | `ml-pipeline/fitness7` (exercise data and probes), `ml-pipeline/food` (food models and reports) | – |

---

## 5. Database, migrations and backups

- **Migrations:** `motionforge-backend/migrations/001…024`, all applied on Supabase (latest: 023 `pain_checkins`,
  024 injury consent and the check-in `exercise` column).
- **Backups:**
  ```
  cd motionforge-backend
  venv\Scripts\python scripts/backup_db.py --out D:/MotionForge-backups
  ```
  - **Format:** one CSV per table plus a manifest. It's read-only on the database. We don't use `pg_dump`, because
    Supabase runs Postgres 17 and our local `pg_dump` is version 16.
  - **Restore:** documented at the top of the script. Run the migrations in order into an empty database, then COPY
    each CSV in, naming the columns from the CSV header (Supabase's column order differs).
  - **Latest backups:** `D:\MotionForge-backups\2026-11-30T070052Z` and `…\2026-11-30T145014Z`. Both restore-tested;
    2,155 rows.
- **Procedure for any new migration:** back up → test the restore → agree as a team → apply → verify row counts.
- **Region move, 1 December 2026: Sydney → Mumbai.** Each query took about 313 ms from Pakistan to Sydney and takes
  about 70 ms to Mumbai. The meal plan went from 7.4 s to 1.8 s on its own, and from 11.3 s to 2.6 s while the
  rest of the page loads.
  - **How:**
    1. Backed up Sydney (`D:\MotionForge-backups\2026-11-30T191545Z`, 2,280 rows, restore-tested).
    2. Built Mumbai from migrations 001–024.
    3. Copied the data in one transaction.
    4. Checked every table by value against the backup. Indexes, RLS, the 16 access policies, functions and
       triggers are the same as Sydney.
    5. Confirmed Sydney had not changed since the backup.
  - **One schema difference (intended):** Sydney's `profiles` table had drifted from the migrations. It had naive
    timestamps, no `difficulty_level` / `feedback_sensitivity` columns, and no CHECK constraints. Mumbai follows
    migration 002, which is also what `app/profiles/models.py` expects. Naive times were stored as UTC (the app's
    rule).
  - **Model files:** the 3 food-model files are now in Mumbai's Storage bucket `food-models/v1`, with SHA-256
    checks matching the manifest.
  - **Fallback:** the Sydney project (old Supabase account) is kept untouched as a fallback until after the
    evaluation. To go back, restore `.env` from the saved Sydney copy and revert the manifest commit. Anything saved
    to Mumbai after the move would then be missing from Sydney.

---

## 6. The demo account and evaluation-day runbook

- **Account:** `demo@motionforge.local`.
  - **Password:** never in Git. It was changed on 30 Nov 2026; get it from your teammate privately.
  - **Leaderboard:** demo accounts appear only on a separate demo board.
- **Sample data:** created by `scripts/seed_nutrition_demo.py`, tagged `app_version = "demo-seed"`. It covers:
  - 2 weeks of workouts;
  - meals;
  - weights;
  - nutrition set up (South Asian + halal);
  - consent given;
  - no pain check-ins.
- **What the demo shows after a refresh** (verified on 30 Nov 2026):
  - **Body check:** knee **Medium** (about 35), "Knee caved in on 21 of 48 squat reps this week"; back and
    shoulder Low.
  - **My Plan:** "Level: Start", with a waiting review: "Level up: Start → Build (4 sessions a week)? Squats stay at
    2 × 8 while knee form risk is Medium." Don't press Approve before the demo.
  - **Meal plan, Food log and Journey:** all show data.
- **Evaluation-day refresh:** the sample data must end on the evaluation day. Run these steps that morning, with the
  backend running from `main`:
  1. Back up the database:
     ```
     cd motionforge-backend
     venv\Scripts\python scripts/backup_db.py --out D:/MotionForge-backups
     ```
  2. Set `MF_DEMO_PASSWORD` in your terminal to the demo password.
  3. Do a dry run (read-only; it shows what will change):
     ```
     venv\Scripts\python scripts/refresh_demo_dates.py --api http://127.0.0.1:8000/api/v1 --eval-date YYYY-MM-DD
     ```
  4. Do the real run. The script refuses it on any day other than `--eval-date`:
     ```
     venv\Scripts\python scripts/refresh_demo_dates.py --api http://127.0.0.1:8000/api/v1 --eval-date YYYY-MM-DD --yes
     ```
  5. Sign in as the demo and check the points above.

  The script touches only the demo account. It refuses if the API and the database disagree about that account. It
  deletes through the app's own endpoints, so the ledger revokes XP correctly, and then re-seeds.

---

## 7. Testing

| Suite | Command | Last result (`main`, 30 Nov) |
|---|---|---|
| Backend | `cd motionforge-backend && venv\Scripts\python -m pytest` | 497 / 497 (about 17 min) |
| Frontend unit | `cd motionforge-frontend && npm test` | 328 / 328 |
| QA suite | `npm run test:qa` | 439 / 443: the same 4 known "UF-bound-end D-4" cases, documented and accepted (engine unchanged) |
| Build | `npm run build` | OK |
| Engine regression | `cd motionforge-frontend && node scripts/simulate-movements.mjs` | must stay 249 / 249 and identical to `main` |

- **Backend database:** backend tests use an embedded local PostgreSQL (`pgserver`), never Supabase.
- **Known flaky window:** about 7 gamification / leaderboard tests fail between **00:00 and about 03:35 Karachi
  time**. The tests post sessions up to 3 hours back, and weeks / days are Karachi-local. It's a test-clock issue,
  not an app bug: re-run after 03:40. A fixed test clock is planned after the evaluation.
- **Test result files:** test runs rewrite `docs/testing/results/*.json`. Undo that with
  `git checkout -- docs/testing/results`.
- **Engine accuracy checks** (before touching anything engine-related; currently frozen anyway):
  - `ml-pipeline/fitness7/` probes: `validate_movement.mjs`, `validate_switch.mjs`, `cue_probe.mjs`,
    `false_mismatch_probe.mjs`, `session_mismatch_probe.mjs`;
  - `scripts/latency-harness.mjs`.

  Results and limitations are in `docs/validation-results.md`.
- **QA campaign:** 870 cases.
  - **Report:** `docs/testing/test-report.md`, rebuilt with `python docs/testing/tools/build_report.py`.
  - **Defects:** D-1…D-10 fixed with their commits listed. Engine-accuracy defects D-11…D-18 are documented and
    left open (engine freeze).

---

## 8. Project history (timeline)

| Date (2026) | Milestone |
|---|---|
| 25 Apr | Scaffold: React / Vite frontend, FastAPI backend, all routers |
| Apr–Sep | Auth, onboarding, live workout with MediaPipe, AR overlay, 3D skeleton, dashboard, analytics, gamification, sessions |
| 10–12 Oct | Push-up, side bend and row added from the Mendeley video dataset. All exercises moved to the full-movement validator. Real-time two-layer feedback. Squat and curl retrained on video only; one 7-class classifier |
| 15 Oct | Partial-rep and posture-gate regression fixes (`docs/regression-oct15.md`) |
| 16–17 Oct | UI redesign (black + lime glass), merged to `main` |
| 17 Oct | QA campaign (SDS chapter 5): 10 defects fixed on `fix/qa-defects`, merged |
| 19 Oct | 60 % evaluation build; `docs/CODE_DEFENCE_MAP.md` (viva notes, at commit `da7efd6`) |
| 22–29 Nov | Nutrition module, phases 0–6c, with a checkpoint review after each phase. Merged to `main` 29 Nov (`6f3f136`) |
| 30 Nov | Production photo-recognition fix merged (`1dece3c`) |
| 30 Nov | Injury module merged (`cd0aa1c`) and flag turned on |
| 30 Nov | Demo refreshed (rehearsal) |
| 30 Nov | All branches fast-forwarded to `main` (`763d8bc`) |

---

## 9. Git state

- **`main` @ `763d8bc`** holds everything. These old branches all point at the same commit; nothing is unmerged:
  - `feature/injury-module`
  - `feature/nutrition-module`
  - `fix/prod-photo-threads`
  - `ui-redesign`
  - `qa-*`
  - …
- **`gh`** (GitHub CLI) is not set up on the original PC. Pull requests were made with GitHub compare links.
- **Extra working folders** on the original PC: `D:\mf-main` and `D:\mf-injury`. These are Git worktrees used for
  testing. They're local only and not needed by you.

---

## 10. Known limitations and open items

- **Engine accuracy on real footage** (measured 12 Oct; details in `docs/validation-results.md`):
  - row counting 78.7 %;
  - side-bend counting 84 %;
  - real exercise switching detected within 4 s: 78.7 % (target 90 %);
  - deadlift → squat switches aren't detected (deadlift is hidden).

  QA defects D-11…D-18 cover these; all are open because of the engine freeze.
- **Deadlift and hip thrust** still use Kaggle frame sequences. The plan is to replace them with our own recordings
  (`ml-pipeline/fitness7/README.md`).
- **The 4 known QA failures** (UF-bound-end, D-4): a rep held at exactly the band value doesn't count. This is
  documented as intended behaviour.
- **Manual check M-1** (a real webcam start / end, 3 times) is still to be done by a person.
- **Chatbot** (`chatbot` flag): built 5 Dec (branch `feature/chatbot`). It needs the Oracle VM's food API (`/chat`) to be up;
  when it isn't, the page says the assistant can't be reached (nothing is saved). Daily limit 60 questions per user.
- **No deploy host** is set up yet. Hosting header files exist for Vercel, Netlify and Cloudflare Pages.
- **After the evaluation:** a fixed clock for the gamification tests.
- **Nutrition:** limitations are listed in `ml-pipeline/food/reports/limitations.md`:
  - portion estimates have a median error of about 38 %;
  - some dishes use proxy nutrition values (labelled).

---

## 11. Where to read more

| Topic | File |
|---|---|
| Full technical spec (engine, scoring, gamification, analytics, API, DB) | `CLAUDE.md` (tracked as `claude.md`) |
| Viva preparation: every claim mapped to code | `docs/CODE_DEFENCE_MAP.md` |
| Engine validation results and how to reproduce them | `docs/validation-results.md` |
| QA test plan, report and defects | `docs/testing/` |
| Nutrition reports (phases 0–6c) | `ml-pipeline/food/reports/` |
| Nutrition merge guide and PR text | `docs/nutrition_merge_guide.md`, `docs/nutrition_pr_description.md` |
| Model hosting | `docs/food-model-hosting.md` |
| Injury module (summary, checkpoints, manual checklist) | `docs/injury-module/` |
| SDS changes | `docs/sds-updates.md` |
| Image credits | `docs/credits.md` |
