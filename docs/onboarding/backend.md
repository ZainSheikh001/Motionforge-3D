# Backend (`motionforge-backend/`), side projects and docs: what each file does

Written 2026-12-05 from each module's own docstring at `main` `23aea52`. Local onboarding file (not committed).
Paths: BE = `motionforge-backend/app`. [n] = line count.

## 0. What changed since 1 Dec (read first)

| Change | Where | Status / watch out |
|---|---|---|
| **AI Chatbot Assistant** (SRS 1.7.10), flag `chatbot: true` | BE `chatbot/` | Calls a Claude Code server on an **Oracle VM** (`food-claude-server` `POST /chat`) server-side with `CHAT_API_URL` / `CHAT_API_TOKEN`. **Zain's `.env` has neither** → the chatbot answers 503 ("assistant offline") locally |
| **Claude food-photo API**, flag `claudeFoodApi: true` | `food-claude-server/` + Log meal page | The meal PHOTO is sent to that server (local `127.0.0.1:8787` or the VM). This **contradicts the team rule "No video, photos or landmarks leave the browser"** and HANDOVER §3.4 ("no photo leaves it"). Needs `VITE_FOOD_API_URL` / `VITE_FOOD_API_TOKEN` in `.env.local` (Zain has no `.env.local`). Ask Zain / Hamza how this is presented in the viva |
| **Migration 025 `custom_foods`** | `migrations/025_custom_foods.sql` | `meal_items.food_id` optional + `custom_name` + portion_source `ai`. Commit `f500c8d` says **NOT applied to Supabase**. If it still isn't, saving a Claude-identified non-table food fails on the live DB. UNVERIFIED now |
| Workout only / Workout + Nutrition | `docs/nutrition-modes.md` | Onboarding step 4, Profile switch, plan vs free workouts. Replaced my reverted checkpoints A + B (`7cc33cf`) |
| Meal plan show-only (`mealPlanActions: false`) | BE `meals/week.py`, `docs/nutrition_simple_2_plan.md` | Today + This week, read-only, no writes |
| Calories burned per session + Analytics trend (SRS FE-1/FE-2) | BE `analytics/calories.py`, `calorie_trend.py`, `docs/srs_gaps_check.md` | MET follows the session's pace |
| Injury fixes + inline check-in + today-only load rules | `docs/injury_load_rules_plan.md` | Demo knee is now **46.2 Medium** with the new seed (was ~35). The live demo needs the eval-day refresh |
| First-week weekly review | `tests/test_weekly_first_week.py`, simple-2 plan item 2 | No review until a full plan week has passed |
| Test counts grew | injury plan: frontend 408/408, backend 546 passed (Hamza's PC) | My venv311 count of 490 is out of date |

## 1. Core files

| File | What it does |
|---|---|
| `main.py` [84] | FastAPI app, CORS, mounts every router under `/api/v1`, `/health` |
| `config.py` [48] | pydantic-settings `Settings` from `.env` (DATABASE_URL, SUPABASE_*, SECRET_KEY, CORS, SMTP, CHAT_API_*) |
| `database.py` [45] | SQLAlchemy engine (pool_pre_ping, pool_recycle 1800; Supabase pooler aware), `SessionLocal`, `get_db` |
| `timeutil.py` [23] | Every timestamp is aware UTC, API ISO with 'Z'; local days use each session's own timezone |

## 2. Modules (BE `app/`)

| Module | Files → role |
|---|---|
| **auth** | `router.py` register / login / logout / forgot / reset / change-password / onboarding-step / me · `service.py` bcrypt + JWT (HS256, 60 min; reset tokens 30 min, emailed by SMTP) · `dependencies.py` current user / active user / admin · `schemas.py` |
| **users** | `router.py` `/users/me`, delete (cascade), notifications, leaderboard opt-in · `export.py` [88] GET `/users/me/export`: the caller's own data only, never the password hash or pose data · `models.py` User |
| **profiles** | `router.py` [107] `/profile/me` GET / POST / PUT + PATCH mode / preferences / workout-plan · `schemas.py` · `models.py` Profile |
| **sessions** | `router.py` [218] `POST /sessions/complete` (THE save path, idempotent) + set-progress, personal-best, list / get / delete, legacy fine-grained endpoints · `schemas.py` [258] `SessionRecordIn` (extra fields forbidden → no landmarks / frames / video) · `service.py` [296] save in one transaction, `status_of`, user-scoped queries (RLS doesn't apply to the backend), gamification in a savepoint · `models.py` WorkoutSession / ExerciseSet / RepData / InjuryFlag |
| **analytics** | `metrics.py` [142] the definitions (rep-weighted accuracy, local-day streaks, best bucket) · `service.py` [272] SQL aggregation per local calendar · `router.py` overview / progress / exercises / errors / key-metrics (+ calories) · **NEW** `calories.py` [65] kcal per session = MET × kg × active hours, MET by pace (pure) · **NEW** `calorie_trend.py` [76] calories burned on Analytics, same periods / buckets as `progress` |
| **gamification** | `catalog.py` [156] every number (levels, titles, XP, 9 badges, challenges, leaderboard) · `engine.py` [330] pure rules over completed sessions · `service.py` [592] ledger (`xp_events`), sync, revoke, cache, leaderboard · `router.py` me / challenges / leaderboard / rebuild · `models.py` |
| **habits** | `service.py` [139] habit XP (+10 day logged, +15 plan session, +10 protein; 150 / week; consistency only) · `router.py` POST `/habits/sync`, GET `/habits/me` |
| **nutrition** | `targets.py` [153] daily targets (Mifflin, FAO PAL, 500 kcal cap, BMR floor, safety rules; pure, sourced) · `journey.py` [56] workout kcal, moving average, weekly rate (pure) · `journey_service.py` [290] + `journey_router.py` [116] nutrition profile, screening, targets, target history, weights, Journey · `service.py` [207] + `router.py` [105] meals (idempotent `client_meal_id`), daily totals, days, feedback, settings, foods · `schemas.py` (≤ 30 items, no image data) · `models.py` [163] food_items, meal_logs, meal_items, feedback, settings, nutrition_profiles, weight_logs, screenings, target_history |
| **preferences** | `service.py` [92] + `router.py` [114] nutrition switch (`nutrition_enabled` = the Workout + Nutrition mode), set-up steps, workout window · `window.py` [82] suggested window (DESIGN CHOICES, pure) · `models.py` user_preferences |
| **coach** | `rules.py` [260] per-exercise Coach (pure): ±1 set / ±2 reps, gates · `service.py` [324] inputs from the last 7 days, proposals, approve / reject / undo / reset audit · `levels.py` [47] Start / Build / Strong = 3/4/5 · `weekly.py` [212] weekly review (pure, first match) · `weekly_service.py` [303] facts, one proposal per week, apply / revert · `router.py` [101] · `models.py`, `weekly_models.py` |
| **meals** | `catalog.py` [155] 60 templates (nutrition always from food_items) · `rules.py` [112] who may see which template (cuisine, diet, allergies; "if unsure, exclude") · `planner.py` [164] daily plan / swap / what should I eat (pure, DESIGN CHOICES) · `service.py` [193] + `router.py` [77] `/meal-plan` · **NEW** `week.py` [115] show-only plan for today + the week (read-only, deterministic, no writes) · `models.py` meal_plans, template_feedback |
| **injury** | `catalog.py` [116] numbers (mirror of the frontend's INJURY constants) · `tracker.py` [365] region scores, 14-day levels, pain overrides (pure; same rules as `injuryTracker.js`) · `coaching.py` [198] THE one gate for both Coach paths · `service.py` [168] check-ins, consent, 12-month retention, summary · `router.py` [60] pain-checkins / consent / flags / summary · `models.py` pain_checkins, injury_settings |
| **chatbot** (NEW) | `service.py` [127] FE-1 answers about form / training / progress, FE-2 personalised from the user's own history · `retrieval.py` [334] turns the user's data into small text chunks on every question (profile, overview, sessions…; always fresh) · `knowledge.py` [76] fixed app-knowledge entries (exercises, faults, rules), keyword-retrieved · `llm.py` [30] server-side call to the VM's `/chat` with the token (the browser never sees it) · `router.py` [35] POST `/chatbot/message` (503 offline · 429 daily limit · 409), history GET / DELETE · `models.py` chat_history (migration 005) |

## 3. Migrations, scripts, tests

- **Migrations** `001…025`: see `database.md`. **025** (`custom_foods`) is new; Supabase status UNVERIFIED (commit says
  not applied).
- **Scripts:**
  - `backup_db.py`: CSV backup, read-only;
  - `refresh_demo_dates.py`: eval-day demo refresh, real run only ON `--eval-date`;
  - `seed_nutrition_demo.py`: the demo's 2 weeks, now with the knee-Medium seed;
  - `seed_demo_user.py`: the old 6-week demo;
  - `backfill_gamification.py`: idempotent XP backfill / recompute;
  - `injury_behaviour_sim.py`: tracker behaviour table.
- **Tests:** one file per feature (`test_<area>.py`) + `tests/qa/` (the QA campaign suite + `e2e_server.py` for
  Playwright).
  - Recent additions: `test_chatbot`, `test_calories`, `test_custom_foods`, `test_meal_week`, `test_injury_load_rules`,
    `test_injury_regions`, `test_demo_injury_seed` (the real seed on a local DB), `test_weekly_first_week`,
    `test_simplify` (plan vs free workouts), `test_business_rules`, `test_auth_login`.
  - Every test uses an embedded local Postgres (`conftest.py`, pgserver), never Supabase.
  - Run on Zain's PC: `venv311\Scripts\python -m pytest --ignore tests/test_analytics.py` (Python 3.12-only syntax in
    that file).
  - Don't run between 00:00 and 03:40 Karachi.
- **`pytest.ini`:** test settings. **`requirements*.txt`:** unpinned app requirements + dev (pytest, pgserver, tzdata,
  pytest-cov).

## 4. Side projects at the repo root

| Folder | What it is | Used by the app? |
|---|---|---|
| `food-claude-server/` | Small Python server (`server.py`, `test_server.py`). `POST /analyze` (multipart photo → Claude Code CLI identifies any food, grams / pieces, nutrients; plausibility-checked ≤ 9.1 kcal/g) and `POST /chat` (the chatbot's model). Bearer token (`FOOD_API_TOKEN`), `GET /health`. Runs locally on 8787 or on the Oracle VM | **Yes**: Log meal photos (flag `claudeFoodApi`) and the chatbot (backend `llm.py`) |
| `pose_trainer/` | An early standalone OpenCV + MediaPipe webcam demo (`pose_trainer.py`, `exercises.json`: squats, lunges, wall push-ups, plank, jumping jacks…, closed→open rep counting) | No: a prototype from before the web app |
| `motionforge_eval/` | Early offline evaluation tool (`mf_eval.py`, `make_synthetic.py`): runs a copy of the old browser pipeline on InfiniteRep push-up / leg-raise videos and tunes thresholds | No: superseded by `ml-pipeline/fitness7` |
| `test/`, `train/` (≈ 220 MB + 580 MB, gitignored) | An image dataset with Good / Bad Back / Bad Heel folders (squat-form images) | No: local data only |
| `.claude/` | Claude Code project settings (empty here) | – |

## 5. Docs (`docs/`) map

- **Team / state:**
  - `HANDOVER.md` (source of truth);
  - `CODE_DEFENCE_MAP.md` (viva notes, 19 Oct; stale);
  - `onboarding/` (these files, local);
  - `credits.md`.
- **Nutrition:**
  - `nutrition_v2_plan.md`, `nutrition_merge_guide.md`, `nutrition_pr_description.md`, `food-model-hosting.md`;
  - **`nutrition-modes.md`** (current: Workout only / + Nutrition);
  - **`nutrition_simple_2_plan.md`** (first-week review, show-only meal plan…);
  - checklists `phase5-manual-test-checklist.md` (A–J), `nutrition-manual-test-checklist.md`.
- **Injury:**
  - `injury-module/` (summary, checkpoints IA / IB / IC, manual checklist K–O + L8, merge plan, PR text);
  - **`injury_load_rules_plan.md`** (A1–A5 fixes, B1 inline check-in, B2 today-only load rules; built 5 Dec).
- **SRS:** **`srs_gaps_check.md`** (calories FE-1 / FE-2, injury alternatives FE-3).
- **Engine / QA:**
  - `validation-results.md` (superseded), `regression-oct15.md`, `analytics-dashboard-test-plan.md`, `sds-updates.md`;
  - `testing/`: test plan, report (`.md` + `.docx`), appendix, business rules, defects, gt spot-check, manual
    checklist;
  - `tools/` (`build_report.py`, `business_rules.py`, `part_d_section.py`);
  - `results/`: raw run outputs; test runs rewrite `results/*.json`, undo with `git checkout -- docs/testing/results`.
