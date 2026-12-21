# Database

- **Engine:** Supabase PostgreSQL 17.
- **Location:** Mumbai `ap-south-1` since 2026-12-01. The Sydney project is kept untouched as a fallback until after
  the evaluation (docs/HANDOVER.md §5, commit `f74230d`).
- **Shared and LIVE:** back up (`scripts/backup_db.py`), test the restore and ASK before any migration or write.
- **Migrations:** `motionforge-backend/migrations/001…024`. All are applied on Mumbai per HANDOVER §1.6
  (UNVERIFIED by me: I did not query the DB).
- **Tests:** the backend tests build a throwaway local DB from these migrations (pgserver), never Supabase.

## Migrations
| # | Added (file:line) |
|---|---|
| 001 | `users` |
| 002 | `profiles` (preferred_mode CHECK gym / athlete / posture) |
| 003 | `workout_sessions`, `exercise_sets`, `rep_data`, `injury_flags` |
| 004 | `gamification_profiles` |
| 005 | `chat_history` (not used) |
| 006 | RLS on all tables (the backend connects directly and scopes every query by user) |
| 007 | Session record fields + analytics indexes |
| 008 | `outcome` / `outcome_reason` |
| 009 | Gamification ledger: `xp_events` (UNIQUE user, source, source_id), `user_badges`, `user_challenges` |
| 010 | TIMESTAMPTZ |
| 011 | `athlete_metrics` |
| 012 | Session `target` |
| 013 | One set = one session: `source`, `set_number`, `group_id`, `target_reached` |
| 014 | Profile `workout_goal`, `days_per_week`, `workout_plan` |
| 015 | Unique `lower(email)` (QA D-7) |
| **016** | `food_items`, `meal_logs` (client_meal_id UNIQUE, local_date), `meal_items`, `nutrition_feedback`, `nutrition_settings` + RLS (`016_nutrition.sql:14, 42, 60, 84, 97`) |
| **017** | Seed: 63 foods (copy of `ml-pipeline/food/nutrition/food_items_seed.sql`; a test checks the copy is current) |
| **018** | `nutrition_profiles`, `weight_logs`, `plan_adjustments` (Coach, with bounds CHECKs) (`018…sql:13, 27, 37`) |
| **019** | `nutrition_profiles.pregnant_or_breastfeeding`, `.hide_calories`; `health_screenings`, `target_history`; activity CHECK widened with `sedentary` (`019…sql:11-27`) |
| **020** | `user_preferences` (nutrition switch, set-up, cuisines, diet rules, allergies, routine, window, style) (`020…sql:10`) |
| **021** | `xp_events.source` allows `habit`; `plan_adjustments.field` widened (level / kcal); `plan_adjustments_one_weekly_change` partial unique index; `user_preferences.level`; `weekly_reviews` (`021…sql:24-29`) |
| **022** | `user_preferences.meal_split`; `meal_plans`, `template_feedback`; cuisine choice widened (`022…sql:15-26`) |
| **023** | `pain_checkins` (region, 0–10, 4 red flags, local_date; one per user + region + day; CASCADE; RLS) (`023…sql:11`) |
| **024** | `pain_checkins.exercise`; `injury_settings` (consent) (`024…sql:9-11`) |

Migration headers 018–024 say "BACK UP THE DATABASE FIRST and tell the team".

## Key tables (spec in `claude.md` "Database Tables")
- **Session save:** writes `workout_sessions`, `exercise_sets`, `rep_data` and `injury_flags` in one transaction.
- **XP:**
  - `xp_events` is the source of truth;
  - `gamification_profiles` is a cache equal to SUM(ledger);
  - deleting a session adds a `revoke` row, dated like the original. Ledger rows are never edited.
- **Export:** `GET /users/me/export` includes meals, weights, nutrition profile, plan adjustments, preferences,
  weekly reviews, meal plans, template feedback, pain check-ins and injury consent (phase reports; merge-plan.md
  step 8).
- **Account deletion:** cascades to everything above.

## Backups (`motionforge-backend/scripts/backup_db.py:1-16`)
```
cd motionforge-backend
venv\Scripts\python scripts/backup_db.py --out D:/MotionForge-backups
```
- **What it writes:** one CSV per table plus `manifest.json` (row counts, SHA-256), in one REPEATABLE READ transaction.
  It is read-only on the DB. `pg_dump` isn't used, because the local `pg_dump` 16 is older than Supabase's 17.
- **Restore:** run the migrations in order into an empty DB, `TRUNCATE food_items`, then COPY each CSV, naming the
  columns from its header (the column order differs on Supabase). There is deliberately no `--restore` option.
- **Privacy:** backups contain emails, password hashes and health answers. They must never go into Git.
- **Latest, per HANDOVER:** `2026-11-30T191545Z` (2,280 rows, used for the Mumbai move). Earlier:
  `2026-11-30T070052Z` and `…145014Z`. These are on Hamza's PC (UNVERIFIED that they exist on Zain's PC).
