# Nutrition module: merge guide, demo refresh and demo timing

**For:** the team member who merges `feature/nutrition-module` into `main` and runs the evaluation demo.
**Status (2026-11-29):** ready to merge. All migrations below are on Supabase (re-checked read-only on merge day); merge-day backup `2026-11-29T125336Z` restore-tested.

## 1. Migrations (all additive, already on Supabase)

| # | File | What it adds | Applied on Supabase |
|---|---|---|---|
| 016 | `016_nutrition.sql` | `food_items`, `meal_logs`, `meal_items`, `nutrition_feedback`, `nutrition_settings` (+ RLS) | 2026-11-26 |
| 017 | `017_food_items_seed.sql` | the 63 foods | 2026-11-26 |
| 018 | `018_targets_journey_coach.sql` | `nutrition_profiles`, `weight_logs`, `plan_adjustments` | 2026-11-26 |
| 019 | `019_safety_history.sql` | `health_screenings`, `target_history`; pregnancy / hide-calories columns; activity "sedentary" | 2026-11-28 (after a backup) |
| 020 | `020_user_preferences.sql` | `user_preferences` (nutrition switch, set-up, routine, window, style) | 2026-11-29 (after a backup) |
| 021 | `021_levels_weekly_habits.sql` | `habit` XP source, level / kcal plan changes, one weekly change per week, `weekly_reviews`, `user_preferences.level` | 2026-11-29 (after a backup; ledger identical by checksum) |
| 022 | `022_meal_plans.sql` | `meal_plans`, `template_feedback`, `user_preferences.meal_split`, more cuisine choices | 2026-11-29 (after a backup) |

A fresh database needs 001 → 022 in order (the backend tests build one exactly that way).

## 2. Feature flags (`motionforge-frontend/src/utils/features.js`)

Turn these on in production (they are on in the branch):

| Flag | What it shows | When off |
|---|---|---|
| `nutrition` | Food log `/nutrition`, Log meal `/nutrition/log` (photo / text) | menu item hidden, routes → Dashboard |
| `journey` | Daily targets, `/journey`, the Coach's plan suggestions, health check / safety settings | no targets card, no Journey, plan = generated volume |
| `nutritionLayer` | The per-user "Track nutrition" switch (off for existing users), Set up nutrition, workout window, fuel check, "I'll manage my own plan", weekly levels + review, habit XP | none of these |
| `mealPlans` | `/nutrition/plan` (daily plan, Swap, What should I eat, I ate something else) for users with the switch on | no meal plan |

Existing users keep their Phase 5 experience until they switch "Track nutrition" on themselves.

## 3. Hosting

- **Two headers on every page of the frontend** (cross-origin isolation; faster multi-threaded WASM for photo
  recognition). `npm run dev` / `preview` already send them (`vite.config.js`):
  ```
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  ```
  **Where they come from (no host is configured in the repo yet; the files below are ready for the usual ones):**
  - **Vercel:** `motionforge-frontend/vercel.json` (`headers` for every path + the SPA rewrite to `index.html`). Set
    the Vercel project's root directory to `motionforge-frontend`.
  - **Netlify / Cloudflare Pages:** `motionforge-frontend/public/_headers` (Vite copies it into `dist/`), plus
    `public/_redirects` for React Router deep links on Netlify.
  - **nginx:** `add_header Cross-Origin-Opener-Policy same-origin always;` and
    `add_header Cross-Origin-Embedder-Policy require-corp always;` in the frontend's `server` block.
  - **Check after deploying:** DevTools → Network → the page document → Response headers shows both; in the
    console, `crossOriginIsolated` is `true`.

  Without them everything works, only photo recognition on WASM is ~2.5× slower.
- **onnxruntime-web files must be served from `/ort/`, not bundled** (fix/prod-photo-threads, 2026-11-30). With
  the two headers ORT uses threads, and its thread workers load ORT's JS loader by URL. When the loader was bundled
  into the app's JS, the workers loaded the whole app and crashed ("document is not defined"), and photo
  recognition never finished. This happened in production builds only, since dev keeps the loader separate. Now
  `scripts/copy-food-models.mjs` (run by `npm install` / `predev` / `prebuild`) copies the loader
  (`ort-wasm-simd-threaded.jsep.mjs`), the `.wasm` and `ort.webgpu.min.mjs` into `public/ort/`. Both the detector
  and the Transformers.js encoders load from there (`hooks/foodModels.js`).
  - **Safety net:** before the models start, a throwaway worker tries a threaded ORT start
    (`hooks/ortThreadProbe.js`, about 0.6 s). If it fails or doesn't answer in 20 s, the models use 1 thread
    (logged as `[food models] … using 1 thread`). A real failure is remembered per ORT version; a download failure
    is not, and is re-checked on the next load. 1 thread is about 2.5× slower, but photos keep working.
  - **The host must serve `/ort/*.mjs` as JavaScript.** Vercel, Netlify, Cloudflare Pages and nginx do by default.
- **`npm run preview` runs on port 5173** (`vite.config.js`, `strictPort`), like `npm run dev`. That port is in the
  backend's `CORS_ORIGINS`; preview's default 4173 is not. If 5173 is busy, preview stops with an error instead of
  moving to another port, so stop `npm run dev` first. No `.env` change is needed.
- **Food models:** Supabase Storage bucket `food-models/v1` (public, CORS) + pinned Hugging Face encoders, SHA-256
  checked (`docs/food-model-hosting.md`). Don't change files in `v1/`.
- **Backend:** no new environment variables. The demo scripts need `MF_DEMO_PASSWORD`, which is shared privately
  and never committed.

## 4. Merge-day checklist

1. **Back up Supabase:**
   - `cd motionforge-backend && venv/Scripts/python scripts/backup_db.py --out D:/MotionForge-backups`;
   - keep the folder private;
   - optional: a restore test into a local database, as in the Phase 5b report.
2. **Confirm the migrations are on Supabase:** the tables `meal_plans`, `weekly_reviews`, `user_preferences` and
   `target_history` exist (SQL editor: `select to_regclass('public.meal_plans')` etc.).
3. **Final test run on the branch:**
   - backend: `venv/Scripts/python -m pytest` (+ `tests/qa`);
   - frontend: `npm test`, `npm run test:qa` (the same 4 known D-4 failures), `npm run build`.
   - **Known test issue (the tests, not the app): don't run the backend suite between 00:00 and about 03:35
     Karachi time.** Some gamification, leaderboard and plan-set tests post sessions up to 3 hours in the past,
     while weeks and days are Karachi-local. Just after midnight those sessions fall on the previous day (or, on a
     Monday, the previous week), and the tests fail. Seen on Monday 2026-11-30 at 00:30: 7 failed; the same code passed 450/450 outside that window (2026-11-29).
     `test_streak_follows_local_days` skips itself between 00:00 and 00:30 for the same reason. Planned
     fix after the evaluation: give these tests a fixed clock. They are unchanged for now.
4. **Merge** the PR (`feature/nutrition-module` → `main`) on GitHub. No conflicts were expected on 2026-11-29 (the
   branch is ahead of `main`, nothing behind).
5. **Deploy:**
   - backend as usual;
   - frontend with the two headers (section 3) and `VITE_API_URL` pointing at the backend.
6. **Flags:** confirm the four flags in section 2 are `true` in the deployed build.
7. **Smoke test on the deployed app** (a fresh private window):
   - sign in;
   - Food log → Log meal → Photo: the one-time model download, then a result;
   - Settings → Nutrition & health → Track nutrition on → Set up.
8. **Manual checklists** (testers, ~1.5 h in total):
   - `docs/nutrition-manual-test-checklist.md` (photo / text logging, edits, offline, plate, coin, privacy);
   - `docs/phase5-manual-test-checklist.md`, sections **A–J**: targets, Journey, Coach, safety (G), switch / set-up /
     window / fuel (H), levels / weekly review / habit XP (I), meal plans (J).
9. **On the evaluation day:** run the demo refresh (section 5) before the demo.

## 5. Demo refresh (`motionforge-backend/scripts/refresh_demo_dates.py`)

Moves **only** `demo@motionforge.local`'s sample data (sessions and meals tagged `demo-seed`, and its weight logs) to
the 14 days before the evaluation day, so My Plan shows "**Level up: Start → Build**" waiting.
On `feature/injury-module` the same sample also gives the body check **one region at Medium** (knee, about 35), and
the refresh clears the demo's pain check-ins (see `docs/injury-module/checkpoint-IB.md`).

**How it works:**
1. It deletes the sample data through the app's own endpoints. The existing ledger rules revoke the XP of deleted
   sessions; nothing is edited by hand.
2. It clears the demo's weekly review and weekly-review changes for that week, and the demo's saved level.
3. It re-creates the same 2 weeks with `seed_nutrition_demo.py --today <evaluation day>`.

No other user is touched. It refuses to run if the API and the database disagree about the demo account.

**When and how to run it** (on the PC with the backend's `.env`, i.e. the Supabase `DATABASE_URL`):
1. **On the evaluation day, before the demo** (any time that day; a real run on another day is refused):
   ```
   cd motionforge-backend
   venv/Scripts/python -m uvicorn app.main:app --port 8000          # in one terminal (the API, connected to Supabase)
   venv/Scripts/python scripts/backup_db.py --out D:/MotionForge-backups
   set MF_DEMO_PASSWORD=<shared privately>
   venv/Scripts/python scripts/refresh_demo_dates.py --api http://127.0.0.1:8000/api/v1 --eval-date <YYYY-MM-DD>          (dry run)
   venv/Scripts/python scripts/refresh_demo_dates.py --api http://127.0.0.1:8000/api/v1 --eval-date <YYYY-MM-DD> --yes    (real run)
   ```
2. It takes about 1–2 minutes on Supabase (about 150 API calls).
3. **Then open My Plan as the demo:** "Level: Start" and the level-up waiting.

**Safe to run twice:** yes. Each run deletes the sample data and re-creates the same 2 weeks, so the second run
gives the same result.
- Tested locally three times in a row, including after a rehearsal that **approved** the level-up: every time 21
  sessions, 39 meals (today's later meals are still in the future), 8 weights, no duplicates, no future sessions,
  XP ledger total = cached XP, level Start, review "Level up".
- Each run adds revoke + award rows to the XP ledger (the audit trail); the totals stay consistent.

## 6. Demo timing: when the weekly review is recalculated

- **Week start:** the user's **local Monday** (the app sends the browser's timezone, Asia/Karachi on the demo PC).
- **Calculated once per week, on the first open:**
  - the first time My Plan opens in a Mon–Sun week, the weekly review is calculated and **saved** (one row per user
    per week);
  - every later open that week shows the saved row: it is **not** recalculated until next Monday;
  - the refresh deletes that week's row, so the next open recalculates.
- **What it looks at:** rolling windows ending on the day of that first open. "This week" = the 7 days ending that
  day, "last week" = the 7 days before. These are not Mon–Sun weeks.
- **The refreshed sample** (evaluation day E):

  | Window | Workout days |
  |---|---|
  | This week | E−1, E−2, E−4 |
  | The week before | E−8, E−9, E−11 |

  All at ~86–89 % form with no pain, at level Start (3 sessions a week).
- **The review's outcome, by the day it is first calculated:**

  | First calculated on | Outcome |
  |---|---|
  | E, E+1, E+2 | **Level up** (3 of 3 sessions in both windows) |
  | E+3, E+4 (3–4 days without new sessions) | **Keep going**: 2 of 3 sessions this week, 67 %, not under 60 % and not "progressing" |
  | E+5 and later | **Simplify** + "what got in the way?" (1 of 3 = 33 %) |

- **A new week between the refresh and the demo:** since the refresh runs on E, this can only happen if E is a
  Sunday and the demo is after midnight. The first open on Monday (E+1) recalculates and still shows Level up.
- **A review already saved on E** (e.g. someone opened My Plan after the refresh) stays "Level up" for the rest of
  that Mon–Sun week, whatever day the demo is.
- **Latest safe time to run the refresh:** right before the demo on the evaluation day, as long as it finishes
  (1–2 min) before My Plan is opened for the demo.
  - Earliest: the start of the evaluation day. The day before is refused, because the sample's "yesterday" workout
    would be in the future.
  - If someone approves the level-up while rehearsing, run the refresh again: it resets the level and the
    suggestion.
