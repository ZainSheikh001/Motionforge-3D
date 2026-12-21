# MotionForge 3D — backend (FastAPI)

```bash
python -m venv venv && venv/Scripts/python -m pip install -r requirements.txt
venv/Scripts/uvicorn app.main:app --reload          # http://localhost:8000/docs
```

`.env` holds `DATABASE_URL` (Supabase Postgres) and the other settings in `app/config.py`.

### DATABASE_URL: use Supabase's transaction pooler (port 6543)

Supabase → Project Settings → Database → Connection string → **Transaction pooler**:

```
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-1-<region>.pooler.supabase.com:6543/postgres
```

- **Port 6543 (transaction mode)**: built for apps; many clients can share it. The backend turns
  off psycopg's server-side prepared statements automatically for this port (`app/database.py`).
- **Port 5432 (session mode)**: only **15 clients for the whole project**, shared by every
  developer's backend. Two backends plus the burst of requests after a workout used them all up
  (`EMAXCONNSESSION max clients reached`). Avoid it.
- Each backend keeps a small pool (`DB_POOL_SIZE=3`, `DB_MAX_OVERFLOW=2` by default, override in
  `.env`); extra requests wait up to 30 s for a free connection instead of failing.

## Database migrations

Run each file in `migrations/` once, in order, in the **Supabase SQL Editor**. All of them are
idempotent (`IF NOT EXISTS`).

| File | What |
|---|---|
| 001–006 | users, profiles, sessions / sets / reps / injury flags, gamification, chat, RLS |
| **007_session_analytics_fields.sql** | the session record fields (`client_session_id` unique, `exercise_type`, `timezone`, `status`, rep `valid` / `key_metric` / `side` / `extra`, …) and the analytics indexes. **Required by the new sessions and analytics endpoints.** |
| **008_session_outcome.sql** | `workout_sessions.outcome` (completed / needs_work / wrong_exercise / no_movement / too_short) and `outcome_reason`. **Required by the Session Summary fix**: the backend stores the outcome the frontend computed, and only `completed` counts toward analytics. |
| **009_gamification.sql** | the XP ledger `xp_events` (unique per user + source + source id, so awards are idempotent), `user_badges`, `user_challenges`; `gamification_profiles` becomes a cache (`perfect_streak` → `current_streak`, plus `best_streak`, `level_title`, `last_awarded_session_at`). **Required by gamification.** Afterwards run the backfill once (below). |
| **010_timestamptz.sql** | session, rep, injury-flag and gamification timestamps become `TIMESTAMPTZ` (existing values read as UTC, no data change). The API returns ISO 8601 UTC with `Z`. **Fixes "5 h ago" for a session just finished.** Safe to re-run. |
| **011_athlete_metrics.sql** | `workout_sessions.athlete_metrics` (JSONB): Athlete-mode stats and the 60-s challenge result (the personal best is computed from these on the server). **Required by Gym/Athlete modes.** |

RLS doesn't protect the backend's direct connection, so every sessions and analytics query
filters by the logged-in user. That filter is the real protection. Another user's session
returns 404.

## Sessions and analytics

The app saves a finished workout with one call: `POST /api/v1/sessions/complete`, with the
**session record** (shape in `claude.md` → *Session record*). It creates the session, its
exercise set, every rep and the injury flags in one transaction. It's idempotent on
`client_session_id`: a retry returns the same session with `200`. The endpoint validates the
record and rejects:
- unknown exercises
- accuracy outside 0–100
- more than 500 reps
- bodies over 200 KB (413)
- **any field that looks like landmarks, frames, angle streams or video**

| Endpoint | |
|---|---|
| `POST /sessions/complete` | save a session record (idempotent) |
| `GET /sessions?page&limit&exercise&from&to&status` | history, newest first |
| `GET /sessions/{id}` · `DELETE /sessions/{id}` | full record · delete (cascades to sets, reps, flags) |
| `GET /analytics/overview?tz=` | totals, week deltas, 30-day accuracy vs the previous 30, streaks, recent sessions |
| `GET /analytics/progress?period=day\|week\|month&tz=` | time buckets + best bucket + period totals |
| `GET /analytics/exercises?period=&tz=` | per exercise: accuracy, best session, reps, top error, trend |
| `GET /analytics/errors?period=&exercise=&tz=` | top 6 errors, left/right merged (side breakdown kept) |
| `GET /analytics/key-metrics?exercise=&weeks=8&tz=` | weekly median of each rep's key metric per exercise |

The older fine-grained endpoints (`/sessions/start`, `/sessions/{id}/sets`,
`/sets/{id}/reps/batch`, `/sessions/{id}/injury-flags`, `PUT /sessions/{id}/end`,
`/users/me/injury-flags`) still work.

Definitions (accuracy, completed session, streak, local-calendar buckets) are in
`app/analytics/metrics.py`. The XP award on session end is a marked hook
(`sessions.service.after_session_saved`): `app/gamification/` is still a stub.

## Tests

```bash
venv/Scripts/python -m pip install -r requirements-dev.txt
venv/Scripts/python -m pytest
```

The tests start a **throwaway local PostgreSQL 16** (`pgserver`, embedded: no Docker, never the
Supabase database), apply migrations 001–010 and run the app against it. `conftest.py` refuses
any non-localhost database. 66 tests cover:
- the save path, idempotency, validation and landmark rejection
- the 200 KB limit and ownership (404s, isolated analytics)
- streaks across timezones (00:30 Karachi counts for the Karachi day)
- rep-weighted accuracy, incomplete / posture exclusion, the best-bucket tie-break
- key-metric weekly medians, delete cascade
- session outcome: only `completed` counts; a record can't mark itself completed without a valid rep; a session with no score is stored as `null`, never 0 or 100
- performance: every endpoint answers in 3–10 ms locally with 1,000 sessions / 11,000 reps (target < 300 ms)
- the demo seed (including its gamification backfill and the demo-only leaderboard)
- the 14 Oct end-to-end fixes (`tests/test_e2e_oct14.py`, `test_timezones.py`, `test_save_cost.py`):
  the real session's XP (100, not 120), the ledger correction, Clean Knees counting, one next
  goal, hidden users without a rank, UTC timestamps with `Z`, Karachi day / week bucketing, and a
  bound on SQL statements per save
- gamification (`tests/test_gamification.py`): level maths, session XP and eligibility, daily
  cap, idempotency, all 9 badges, weekly challenges (assignment, completion, expiry, Karachi
  weeks), streaks, the leaderboard (privacy, ties, opt-out, trend, demo board), deletion
  revokes, ownership
- the exact record the frontend builds (`tests/fixtures/frontend_record.json`, written by
  `motionforge-frontend/scripts/make-record-fixture.mjs`)

## Gamification backfill (once, after migration 009)

```bash
venv/Scripts/python scripts/backfill_gamification.py --yes                 # every user
venv/Scripts/python scripts/backfill_gamification.py --yes --email a@b.c   # one user
venv/Scripts/python scripts/backfill_gamification.py --yes --recompute     # also correct awards
                                         # written under older XP rules (revoke + corrected award)
```

Awards XP, badges and weekly challenges for sessions saved before gamification existed, with
their historical dates. It's safe to run again: each session has exactly one award event. Any
`GET /gamification/me` also repairs a user's data, and admins can call
`POST /api/v1/gamification/rebuild/{user_id}`.

## Demo data (testing and the viva only)

```bash
venv/Scripts/python scripts/seed_demo_user.py --yes            # create / top up
venv/Scripts/python scripts/seed_demo_user.py --yes --reset    # wipe the demo accounts' sessions first
venv/Scripts/python scripts/seed_demo_user.py --yes --athletes 0   # demo user only
```

Creates `demo@motionforge.local` plus 4 demo athletes ("Demo
Ayesha", …; `demo.athlete<N>@motionforge.local`). The password comes from the `MF_DEMO_PASSWORD`
environment variable (shared privately; never committed) for a **demo-only
leaderboard**. All `@motionforge.local` accounts are hidden from real users and only see each
other. The demo user gets about 6 weeks of sessions across all 7 exercises:
- accuracy and depth improving over time
- some rejected reps and injury flags
- a few incomplete sessions
- streaks with gaps (a 3-day break in week 3)
- gamification backfilled at the end: levels, earned badges, completed weekly challenges and
  leaderboard history

Every record goes through the same validation as the app. It never runs automatically, never
touches any other user, and writes to whatever `DATABASE_URL` points at, which is why it needs
`--yes`.

## End-to-end manual check

Run after applying migrations 007, 008 and 009, with backend and frontend running. Record the results here.
The Session Summary checks (X-6) and the gamification checks (G-1 … G-12) are in
`docs/analytics-dashboard-test-plan.md`.

| # | Step | Expected | Result |
|---|---|---|---|
| 1 | Log in as a fresh user; open Dashboard, Analytics (Day/Week/Month), Detailed, History | every page shows its empty state, no numbers | _not run yet_ |
| 2 | Do a 10-rep squat, End Workout, open Dashboard | Total Sessions 1; Avg Accuracy = the summary page's score; Recent Sessions lists it; streak 1 day | _not run yet_ |
| 3 | Analytics → Week | today's bar shows 1 session; Exercise Breakdown shows Squat | _not run yet_ |
| 4 | Detailed Analytics | the session's errors appear with the right counts; a Squat row in Joint Angle Progress | _not run yet_ |
| 5 | History | the session is listed and opens its summary | _not run yet_ |
| 6 | Disconnect the network, do a curl session | it appears as "syncing" in Recent Sessions and History; reconnect → it syncs once (no duplicate) | _not run yet_ |
| 7 | Delete a session in History (in-page confirm) | it disappears from every page; totals update | _not run yet_ |
