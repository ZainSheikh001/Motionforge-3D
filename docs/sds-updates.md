# SDS updates

**60% scope: Dashboard, Workout, My Plan, Profile, Analytics, Gamification. Injury and Chatbot planned for the final evaluation.**

# Workout data in the Dashboard and Analytics (2026-10-13)

Text to carry into the SDS. Sections refer to the SDS chapters. Every figure below was measured
on the current code; replace the SDS's claimed results with these.

## Ch. 3 — Data design

**Session record.** One record per completed exercise run is the only workout data that leaves
the browser: per-rep and per-session summaries, about 2 KB for 8 reps (~5 KB at 20). No video,
landmarks or angle streams. The backend rejects any field that looks like them. The record is
built in `utils/sessionRecord.js` at End Workout; its shape is listed in `claude.md` →
*Session Record*.

**Entities.**
- **`workout_sessions`** (one per run): `client_session_id` (unique, idempotency key),
  `exercise_type`, `mode`, `timezone`, `started_at` / `ended_at` (UTC), `duration_seconds`,
  `active_seconds`, `camera_view`, `status` (completed / incomplete), accuracy (mean over all
  attempted reps) and best rep, `reps_valid` / `reps_rejected`, `rejected_reasons`,
  `error_counts`, `mismatch_episodes`, `injury_summary`, plan link (date, week, target).
- **`exercise_sets`**: one per session.
- **`rep_data`**: one per attempt, rejected ones included. Fields: `attempt_index`,
  `rep_number`, `valid`, `rejected_reason`, `accuracy_score`, `duration_ms`, **`key_metric`**
  (the exercise's range-of-motion value at the turnaround), `side`, `extra`, and
  `errors_detected` (`[{ key, first_ms, peak_severity, duration_ms }]`).
- **`injury_flags`**: per flag raised.

Delete cascades from session → set → reps / flags. Indexes:
- `(user_id, started_at DESC)`
- `(user_id, exercise_type, started_at)`
- `rep_data(set_id)`

Migration `007_session_analytics_fields.sql`.

**Outbox.** The browser keeps each record in a per-user `localStorage` outbox until the backend
confirms it (`services/sessionOutbox.js`):
- it's sent at once, then retried on app load, on reconnect and with backoff
- saving is idempotent on `client_session_id`, so retries never duplicate
- records the server refused are kept on the device and marked, not retried

**Analytics** are computed server-side by SQL aggregation (`app/analytics/`):
- **Accuracy:** rep-weighted.
- **Completed session:** ≥ 20 s active and ≥ 1 valid rep.
- **Streak:** consecutive local days.
- **Local calendar:** each session is bucketed in its own recorded timezone.

## Ch. 4 — UI

- **Dashboard.** Four stat cards:
  - Total Sessions, with "+N this week"
  - Avg Accuracy over 30 days, with the delta vs the previous 30 days (green up / amber down)
  - Current Streak, with personal best
  - Level, which shows "—" until gamification is switched on

  Recent Sessions (5) show relative time and exercise icons, merged with unsynced outbox
  records marked "syncing"; a row opens its summary. Today's Workout is unchanged. New users see
  a "Start your first workout" card.
- **Performance Analytics.** Day / Week / Month tabs:
  - stat cards with period totals (sessions, accuracy, valid reps, active minutes)
  - Accuracy Over Time and Sessions charts from real buckets (hours / Mon–Sun / W1–W5)
  - Exercise Breakdown
  - Best Session / Day / Week from the best bucket
  - plan adherence
- **Detailed Analytics.**
  - **Most Common Errors:** top 6, left/right merged, side split in the tooltip; period
    selector and exercise filter.
  - **Joint Angle Progress:** per exercise done, weekly median of the key metric for the first,
    middle and latest week, with a trend arrow whose direction depends on the exercise.
  - **Per-exercise cards:** accuracy, sessions, reps, top error, best session, change vs the
    previous period.
- **Session History.** Paginated, with filters for exercise, date range and completed /
  incomplete. Incomplete sessions are greyed; outbox records are marked; delete uses an in-page
  confirmation.
- **Every page:** skeleton loading, an empty state, and "Couldn't load … — retry" while pending
  local sessions stay visible. Exercise names, icons and colours come from `exerciseCatalog`
  (the 7 exercises; no Lunge).
- **Session Summary.** Renders only the saved session record (from navigation, the outbox or
  `GET /sessions/{id}`), so its numbers match analytics and stay the same when reopened. The
  headline, icon, XP and badges follow the session **outcome**:
  - **completed:** ≥ 1 valid rep and ≥ 20 s active, whatever the score. It counts for analytics,
    the streak and base XP, so low scores are shown in analytics, not hidden. Celebrated only at
    ≥ 75. Below 60 the headline is "Session complete: keep practising": no trophy or
    celebration, label "Poor", and an advice card.
  - **needs_work:** ≥ 1 rep attempt but no valid rep.
  - **wrong_exercise:** a different movement for > 50% of active time and no valid rep. The
    page names the detected exercise and offers "Switch exercise" / "Try again".
  - **no_movement:** the user stood still or was out of frame; the page shows camera tips.
  - **too_short:** < 20 s active.

  The score is the mean over all rep attempts. A rep that wasn't counted scores at most 50; a
  different-movement rep scores 0. The score is capped when a different movement took > 25% of
  active time. With no attempts there is no score (shown as "No score"; never 0 or 100). XP and
  badges appear only for completed sessions; Perfect Form needs ≥ 5 valid reps at ≥ 95%. The
  page also shows valid reps with "Not counted: N" and reasons, errors, different-movement time,
  active / total time, injury risk and 1–3 tips. Migration `008_session_outcome.sql`.

  *Known issue:* the validator gives a rejected shallow rep about 92% accuracy because its range
  penalty is too small. The 50-point cap on rejected reps covers this in the session score until
  the penalty scales with the shortfall (a separate task; see the frontend README).


## Ch. 5 — Testing (actual results)

| Test | How it was run | Result |
|---|---|---|
| Backend unit + integration (PyTest) | `motionforge-backend`: `python -m pytest`, throwaway local PostgreSQL 16 with migrations 001–008 | **28 / 28 pass** |
| Session outcome (backend) | 0 valid reps → needs_work, incomplete; 3 valid reps at 55 → completed and counted (overview average = rep-weighted (10 × 85 + 3 × 55) / 13); wrong exercise with no attempts → score stored `null`; outcome `completed` with 0 valid → still incomplete; unknown outcome → 422; overview counts only the completed sessions | pass |
| Session save path (integration) | `POST /sessions/complete` → 1 session, 1 set, 10 reps, 1 flag in one transaction | pass |
| Idempotency | same `client_session_id` twice → 201 then 200, one row | pass |
| Validation / privacy | unknown exercise, accuracy 101, unknown timezone, count mismatch, 501 reps → 422; `landmarks`, `worldLandmarks` (nested), `frames`, `angle_stream`, unknown fields → 422; 210 KB body → 413 | pass |
| Ownership | user B: 404 on A's session (get / delete), 0 sessions in history and analytics | pass |
| Streak across timezones | sessions at 15:00, 15:00 and 00:30 Karachi time on three days → streak 3 (UTC bucketing would give 2); the day after with no session still 3; two days later 0 | pass |
| Rep-weighted accuracy | 90% × 10 reps + 60% × 30 reps → 67.5% | pass |
| Incomplete / posture exclusion | 5 s session and posture session excluded from totals and accuracy, still listed in history | pass |
| Best bucket tie-break | equal accuracy → day with more reps | pass |
| Key-metric weekly medians | weeks with reps 100 / 104 / 110 and 92 / 96 / 98 / 99 → medians 104, 97, trend "improving" | pass |
| Delete cascade | sets, reps, flags removed; overview total drops from 2 to 1 | pass |
| Performance (PER-2 support) | 1,000 sessions / 11,000 reps: overview 10.0 ms, progress 3.4–3.8 ms, exercises 4.9 ms, errors 3.9 ms, key-metrics 3.9 ms (local DB; target < 300 ms; network latency to Supabase adds to this) | pass |
| Frontend ↔ backend contract | a record built by the frontend's own builder from a synthetic curl set is accepted and round-trips (`tests/test_frontend_record.py`) | pass |
| Frontend (node:test, `npm test`) | outbox: offline save → pending row → flush on reconnect → sent once, no duplicate; per-user outboxes; refused record kept as failed, not retried; analytics cache cleared after save; the record from a real synthetic workout (accuracy over every attempt, key metrics, < 200 KB, no pose-data keys) | **60 / 60 pass** (54 existing + 6 new) |
| Session score / outcome / summary (`tests/sessionOutcome.test.mjs`) | 0 attempts → `null`, never 100; 5 rejected at 40 → 40, needs_work; 8 valid at 90 + 2 rejected at 30 → 78; 3 valid at 55 → completed and counted, "keep practising", Poor, advice, base XP; a rejected rep scores ≤ 50; 60% different movement → ≤ 40; Perfect Form not met with 0 or 4 valid reps; no XP without valid reps; the summary component for each outcome (headline, trophy and 🎉 only when completed, Valid Reps 0, "No score"); replayed sessions: curls under Squat → wrong_exercise, shallow squats → needs_work, 8 good + 2 shallow → completed with score = mean of the 10, standing still → no_movement, 10 s → too_short; live score = summary score | **15 / 15 pass**; `npm test` **75 / 75** |
| Live workout regression | scenario harness 249 / 249; latency tests unchanged | pass |
| End-to-end manual check (5.7 / 5.11 / 5.12) | checklist in `motionforge-backend/README.md` | **not run yet**: needs migrations 007 and 008 applied to Supabase and a browser session |
| Session Summary manual check (X-6) | `docs/analytics-dashboard-test-plan.md` | **not run yet** |


---

# SDS updates: Gamification (2026-10-14)

All gamification logic runs on the backend (`app/gamification/`). The app only renders it.

## Algorithm 4: XP award (replaces the old pseudocode)

```
ON session saved (inside the /sessions/complete transaction, in a savepoint):
  facts ← user's COMPLETED exercise sessions (valid reps only)
  FOR each fact without an award event:                 # idempotent: UNIQUE(user, source, source_id)
      IF fact.status ≠ 'completed': award 0             # eligibility check
      hi            ← count(valid reps with accuracy ≥ 90), at most 50
      base          ← 50
      rep_xp        ← 5 × hi
      perfect_set   ← 20 IF valid reps ≥ 5 AND no form errors ELSE 0
      perfect_sess  ← 100 IF score > 90 AND valid reps ≥ 5 ELSE 0
      xp            ← min(base + rep_xp + perfect_set + perfect_sess,
                          1500 − session XP already earned that local day)
      INSERT xp_events(source = 'session' | 'backfill', source_id = session id, amount = xp, breakdown)
  FOR each of the 9 badges:
      IF condition met AND not owned            → INSERT user_badges + xp_events('badge')
      IF owned AND condition no longer met      → DELETE + xp_events('revoke')
  FOR this week's 3 challenges (assigned on first use):
      progress ← count over the week's completed sessions
      IF progress ≥ target AND not completed    → completed + xp_events('challenge')
  profile.xp ← SUM(xp_events.amount); level ← level_for_xp(xp); streaks ← local-day runs
  RETURN gamification_events {xp_earned, breakdown, level_before, level_after, leveled_up,
                              new_badges, completed_challenges}

level_for_xp(xp) = max L such that 500·(L−1) + 50·(L−1)·(L−2) ≤ xp
```

Worked example (SDS Table 5.7): 8 valid reps ≥ 90%, score 92%, the set had errors → 50 + 40 + 0 + 100 = **190 XP**.

## Table 5.10: level thresholds (new formula)

| Case | Before | XP added | After | Result |
|---|---|---|---|---|
| 1 | Level 1, 450 XP (next threshold 500) | +190 | 640 XP | **Level up → 2** (next threshold 1,100) |
| 2 | Level 2, next threshold 1,100 total, 490 XP | +190 | 680 XP | **No level up** |
| 3 | Level 5 (2,600 XP), next threshold 3,500 | +920 | 3,520 XP | **Level up → 6** |

Thresholds: L2 500 · L3 1,100 · L4 1,800 · L5 2,600 · L6 3,500 · L10 8,100. Each level costs 100 XP more than the one before (500, 600, 700, …). Case 1 is an example of my own; if the SDS's original case 1 differs, keep its scenario and recompute it with these thresholds.

## Fig 3.4: activity diagram changes

Insert after "Session saved":
1. **Eligibility check:** is the session completed? If not: 0 XP, no badge or challenge progress → end.
2. Compute session XP (daily cap) → ledger.
3. Evaluate badges → ledger.
4. **Update weekly challenges** (assign the week if needed; complete → ledger).
5. Recompute the profile (level, title, streaks) → return gamification events to the summary.

## ER diagram additions

- **`xp_events`** (id, user_id → users, source, source_id, amount, breakdown, created_at). UNIQUE (user_id, source, source_id).
- **`user_badges`** (id, user_id → users, badge_key, earned_at, session_id → workout_sessions). UNIQUE (user_id, badge_key).
- **`user_challenges`** (id, user_id → users, challenge_key, week_start, target, progress, xp_reward, status, completed_at, completed_session_id → workout_sessions). UNIQUE (user_id, challenge_key, week_start).
- **`gamification_profiles`** becomes a cache: `perfect_streak` is renamed `current_streak`; `best_streak`, `level_title` and `last_awarded_session_at` are added.

Relationships: users 1–N for all three tables; workout_sessions 1–N xp_events (by source_id); badges and challenges reference their qualifying session.

## Leaderboard

- **Period XP:** the sum of ledger events in the period. Weeks and months use the Asia/Karachi calendar.
- **Who is listed:** active users who opted in (`show_on_leaderboard`), with ≥ 1 completed session and > 0 XP in the period.
- **Names:** "First L." and initials only, with no emails, surnames or ids.
- **Ties** share a rank (1, 2, 2, 4).
- **Trend** compares with the previous period.
- **Percentile** is shown only with ≥ 10 ranked users.
- **Demo accounts** form a separate board.

## Testing (actual results)

| Test | Result |
|---|---|
| Backend `tests/test_gamification.py`: level maths, session XP (SDS 190 case, eligibility, rep cap, daily cap), idempotency (same session twice, backfill twice), every badge just below / at its threshold, form_master reset, challenge assignment (deterministic, no repeat, easier targets, no Lunge), completion awarded once, expiry, Karachi week boundary, local-day streak, leaderboard (privacy, ties, opt-out, periods, trend, zero-XP exclusion, demo board, percentile, paging), deletion (revoke, badge removed, challenge reverted, re-earn), ownership | **26 / 26 pass**; backend total **54 / 54** |
| Frontend `tests/gamification.test.mjs`: store invalidated after a save syncs (real outbox), events kept per session; summary renders level-up / badges / challenges; pending-sync message; not-completed "No XP"; level card / next goal / badges / challenge card; ranking preview + pinned row; rank-card texts; toasts honour the notification settings | **12 / 12 pass**; `npm test` **86 / 86** |
| Manual G-1 … G-12 | in `docs/analytics-dashboard-test-plan.md`, **not run yet** (needs migration 009 on Supabase and a browser) |


---

# SDS updates: controlled retest fixes (2026-10-15)

**60% scope:** Dashboard, Workout, My Plan, Profile, Analytics, Gamification. Injury and Chatbot are planned for the final evaluation. They are hidden behind feature flags (`utils/features.js`). The injury tracker still records its data with every session.

## Rep attempts (all 5 exercises)

A rep only counts as an attempt when the exercise's own movement happens in the second half of the rep:

| Exercise | Condition |
|---|---|
| Squat | The hip flexes with the knee |
| Push-up | Elbows bend while prone |
| Row | Elbow bends while hinged |
| Side bend | Bends while facing the camera |
| Curl | Upper arm stays still |

Standing up, walking, getting into or out of position and arm-only movement never create attempts. A rejected attempt in the last 2 s before End is dropped. The gate thresholds keep at least 99% of real dataset reps, good and bad form.

## Wrong-exercise time (all 5 exercises)

**Rule:** evidence only counts while the user is engaged: a real attempt recently, another exercise's valid reps, a repeated different movement, or sustained movement. Right after exercising, leaving the exercise needs repeated evidence of another movement before it counts.

**Test method:** real dataset clips and the user's own clips, wrapped in setup, exit and End movements.

**False wrong-exercise time per 3-minute session:**

| Exercise | Before | After |
|---|---|---|
| Side bend | 8.7 s | 0.0 s |
| Row | 14.5 s | 1.4 s |
| Curl | 6.7 s | 0.2 s |
| Push-up | 17.8 s | 2.9 s |
| Squat | 6.9 s | 2.2 s |

**Trade-off:** real-switch detection within 4 s is lower, though switches are still caught eventually (≥ 95% for 4 of 5 exercises).

## Plan completion

Today's Workout, My Plan and Plan Adherence are built only from saved completed sessions, each on its local date (Asia/Karachi). Stale local entries are dropped, and days can't be marked done by hand.

## Gamification read path

`GET /gamification/me` writes only when something needs syncing; otherwise it is a write-free read of about 10 statements. The app retries a failed load with backoff and shows Retry if every attempt fails.

## Testing (actual results)

| Test | Result |
|---|---|
| Frontend `tests/retestOct15.test.mjs` (attempts per exercise and view, fidget, End grace, switches per exercise, store retry and slow response, plan completion from sessions, feature flags) | 16 / 16 pass; `npm test` 119 / 119 |
| Backend `tests/test_save_cost.py` (GET /me write-free when nothing to sync; still syncs when needed) | pass; backend 67 / 67 |
| Scenario harness | 249 / 249 |
| Form-check audit (`ml-pipeline/fitness7/form_check_audit.md`) | 2 checks over 5% on good form (row front view: `elbow_wide` 6.0%, `forearm_path` 9.5%) |


---

# SDS updates: form-check decisions (2026-10-15)

- **Row, front view:** `elbow_wide` and `forearm_path` are advisory front-on. They still give a live cue and a small accuracy cost (half the check's weight), but never reject a rep. They stay strict in the side and diagonal views. The row's camera hint is now "For rows, stand side-on or at 45° to the camera."
- **Squat knee valgus:** the threshold is unchanged. Front-on, the check runs only during the descent, bottom and ascent; it is never cued or recorded in the standing start position between reps.
- **Minimum duration (every form check, every exercise):** an error enters the rep's errors and costs rep accuracy only after it stays past its limit continuously for at least the cue's show threshold (`SHOW_MS`: 120 ms for safety checks, 180 ms for others). Example: the 86 ms knee warning at 1.1× the limit in the 15 Oct session no longer counts. Accept / reject logic is unchanged.

| Measure | Before | After |
|---|---|---|
| Row `forearm_path`, front view (warning fired: good / bad form) | 9.5% / 3.2% | 4.9% / 2.8% |
| Row `elbow_wide`, front view (good / bad form) | 6.0% / 4.3% | 4.9% / 3.9% |
| Checks over 5% on good form, in any view | 2 | 0 |
| Squat knee cue, front view (good / bad videos with a cue) | 8% / 32% | 4% / 16% |
| Squat knee cues between reps on good-form videos | half of them | 0 |
| Row rep counting, good form (real reps counted) | 90.2% | 92.8% (over-counts 17 → 29) |
| Rep counting, other exercises | — | unchanged |
| False wrong-exercise time per 3-min session | unchanged | side bend 0.0 · curl 0.2 · row 1.4 · squat 2.2 · push-up 2.9 s |
| Scenario harness | 249 / 249 | 249 / 249 |

**Known limitation:** a hand raised to the face reads like a curl rep. It bends the elbow from the arms-down start pose, with about 34° of upper-arm movement, inside the range of real curls (≤ 52°, bad-form p99). Joint angles alone can't separate the two. The curl attempt gate blocks only larger arm movements, such as reaching or raising the arm. Wrong-exercise detection is unaffected: a single such motion is never treated as a set.


# SDS updates: Gym and Athlete modes (2026-10-15)

Modes share validated exercises and differ by training style, main exercises, plan volumes and (for Athlete) performance metrics. Exercise detection, rep counting, validation and scoring are identical in every mode: no engine file changed, and the 249-scenario table is identical.

- **Gym:** strength and control with dumbbells: controlled reps, more sets. Squat, dumbbell bicep curl, bent-over row, side bend and push-up. The plan alternates Upper (curl, row, push-up) and Lower & core (squat, side bend) days, with fewer reps, more sets and 90–120 s rest.
- **Athlete:** bodyweight performance and conditioning: more reps, short rest, endurance. Push-up, squat, bent-over row and side bend. The plan rotates Conditioning A (push-up, squat), B (row, side bend, push-up) and C (squat, push-up), with more reps and 20–45 s rest.
- **Session mode:** the session's mode is the user's selected mode, never derived from the exercise. Wrong-exercise detection uses the same candidate set in every mode.
- **Athlete performance metrics:** computed after the session from the per-rep data:
  - reps per minute;
  - consistency (share of valid reps within ±10% of the median depth);
  - a fatigue check (first vs last third of form scores; a drop of 10 points or more suggests longer rest);
  - an optional "Max reps in 60 s" challenge with a personal best.

  Shown on the summary and in History, and saved as `athlete_metrics` (migration 011).
- **Analytics:** the Performance page has a Mode filter (All / Gym / Athlete).


# SDS updates: sets, target and auto-end (2026-10-16)

- **Target:** Workout Setup shows today's target (sets × reps · rest) from the plan, or the mode and level default. The user can edit it (sets 1–5, reps 1–50, rest 0–180 s, at least 5 reps in total) or choose a free workout. The Athlete plan's sets of more than 50 reps are capped at 50 in the editor.
- **Live workout:**
  - It shows "Set 1 of 3 · 7 / 10 reps". Only valid reps count.
  - After each set there is a rest countdown (with "Skip rest"). Nothing is recorded during rest.
  - When the last set is done, the session ends by itself after "Target reached! 🎉". It goes through the same steps as pressing End: one session, the same summary, the same saving.
  - Ending early is a normal session ("2 of 3 sets"). With the 60-second challenge on, the target is ignored.
- **Session record:** `target`, `sets_completed`, `target_reached` and `rest_seconds_total` (migration 012). Rest is part of the total duration, never of the active time.
- **Unchanged:** outcome rules (a very small target finished in under 20 s of activity stays "too short"), XP (the "perfect set" bonus still refers to the session's single set), badges, challenges and analytics. Athlete reps per minute uses active time.
- **My Plan:** a planned exercise counts as done for its day once a completed session of it exists, and "Target hit ✓" shows when the target was reached.
- **Future work:** target-based badges and weekly challenges (for example "hit your target 5 times this week"), and an XP "perfect set" bonus per real target set. Both are deliberately left out so that XP results don't change.


# SDS updates: one set = one workout session (2026-10-16)

This replaces the in-session sets and rest countdown described in the previous section.

- **What each session runs:** a target (for example 3 × 10) comes from today's plan or from custom values (1–5 sets, 5–50 reps per set, rest fixed by mode: Gym 90 s, Athlete 60 s). Each workout session runs one set. It ends by itself when that set's valid reps are reached, through the same steps as pressing End.
- **After each set:** the summary offers "Start Set N" with a recommended rest countdown. After the last set it shows "All N sets done". Ending early leaves the set to repeat.
- **Progress through the sets:** decided on the server from today's saved sessions (per exercise, local day, source and target), so it is the same on every device. A new day starts again at Set 1.
- **Modes:** Gym has no 60-second challenge. Athlete keeps "Max reps in 60 s" unchanged; that challenge has no sets.
- **Rules:**
  - A reached set of at least 5 reps counts as a completed session even when shorter than 20 s.
  - Base XP is given only for Set 1 of an exercise each day.
  - Session counts (Dashboard total, session badges and challenges) count workouts, so all sets of one exercise on one day count as one.
  - My Plan marks an exercise done when its last planned set is reached. Custom sets never count toward the plan.
- **Athlete plan volumes reduced:**

  | Level | Rest | Weeks 1–4 |
  |---|---|---|
  | Beginner | 60 s | 3×10 · 3×12 · 4×12 · 4×15 |
  | Intermediate | 45 s | 3×15 · 4×15 · 4×20 · 5×20 |
  | Advanced | 30 s | 4×20 · 4×25 · 5×25 · 5×30 |

- **Future work:** target-based badges and weekly challenges.
