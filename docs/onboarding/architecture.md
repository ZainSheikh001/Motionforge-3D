# Architecture

Written 2026-11-30 from the code at `main` `f74230d`. Paths: **FE** = `motionforge-frontend/src`, **BE** =
`motionforge-backend/app`. "UNVERIFIED" marks things I could not confirm from code or docs.

## 1. Stack
| Layer | What | Source |
|---|---|---|
| Frontend | React 19, Vite 8, Tailwind 3, React Router 7, Zustand 5, Three.js, Recharts, framer-motion, vite-plugin-pwa, lucide-react | docs/CODE_DEFENCE_MAP.md §9 (`claude.md` still says React 18) |
| Pose | `@mediapipe/pose` 0.5.1675469404 + camera_utils, self-hosted in `public/mediapipe/` | `scripts/copy-mediapipe.mjs`; build log 2026-11-30 |
| Food models | onnxruntime-web (from `public/ort/`), Transformers.js (SigLIP / CLIP), YOLOv8n-seg | FE `hooks/foodModels.js:10,80-101` |
| Backend | FastAPI, SQLAlchemy 2, Pydantic v2, uvicorn | `requirements.txt` |
| DB | Supabase PostgreSQL 17, Mumbai `ap-south-1` since 2026-12-01 (Sydney kept as a fallback) | docs/HANDOVER.md §1.6, §5; commit `f74230d` |
| Tests | node:test (`npm test`, `npm run test:qa`), Playwright e2e, pytest + embedded `pgserver` (never Supabase) | `package.json` scripts; `requirements-dev.txt` |

## 2. Routers (all under `/api/v1`, BE `main.py:61-74`)
| Prefix | Router | Main endpoints |
|---|---|---|
| `/auth` | `auth/router.py` | register, login, logout, forgot / reset / change password |
| `/users` | `users/router.py` | me, export, delete, notifications, leaderboard opt-in |
| `/profile` | `profiles/router.py` | `/me` GET / POST / PUT, mode, preferences, workout-plan |
| (none) | `sessions/router.py` | `POST /sessions/complete` (the save path), set-progress, list / get / delete |
| `/analytics` | `analytics/router.py` | overview, progress, errors, exercises, key-metrics |
| `/gamification` | `gamification/router.py` | me, challenges, leaderboard, rebuild (admin) |
| (none) | `injury/router.py:25-58` | pain-checkins, consent, flags, summary |
| `/chatbot` | `chatbot/router.py` | stub (flag off) |
| (none) | `nutrition/router.py:32-103` | meals CRUD, daily, days, feedback, settings, foods |
| (none) | `nutrition/journey_router.py:57-113` | nutrition profile, screening, targets, target-history, weights, journey |
| `/coach` | `coach/router.py:53-99` | review, weekly-review (+ answer), adjustments approve / reject / undo / reset |
| (none) | `preferences/router.py:97-111` | preferences GET / PUT, workout-window |
| `/habits` | `habits/router.py:17-22` | sync, me |
| `/meal-plan` | `meals/router.py:41-66` | plan, swap, choose, hide, next, templates |

## 3. Workout data flow (browser → Supabase)
1. **Camera to pose:**
   - `usePoseDetection` (FE `hooks/usePoseDetection.js`) runs MediaPipe in the browser.
   - Each frame → `onResults` in `LiveWorkoutPage` → stabiliser → `calculateAllAngles` → `movementSession.onFrame`.
   - Details in engine.md.
2. **At End:**
   - `handleEnd` (FE `pages/workout/LiveWorkoutPage.jsx:661`) builds the record with `buildSessionRecord` (`:681`,
     `utils/sessionRecord.js`).
   - It then calls `saveSession(record)` (`:704`).
   - The record holds scores, errors and rep counts only, **no video or landmarks**.
3. **Outbox** (FE `services/sessionOutbox.js`):
   - `save()` writes the record to localStorage first, as status `pending` (`:70-77`).
   - It then sends it once with `sendOne` (`:42`).
   - On failure: a 4xx other than 401 / 408 / 429 marks the record `failed` and it is not retried (`:36-39, :60`).
     Anything else stays `pending`.
   - Storage key: `mf_session_outbox:<user id>` (FE `utils/constants.js:837`).
4. **Retries** (FE `services/sessionService.js`):
   - `scheduleRetry` backs off as `min(5 min, 5 s × 2^attempt)` (`:39-45`; `SYNC.RETRY_BASE_MS` 5 000).
   - The outbox flushes on app load and on the browser's `online` event (`:106-109`).
5. **API call:**
   - `completeSession` → `POST /sessions/complete` with a 60 s timeout (FE `services/api.js:85-86`;
     `SYNC.SAVE_TIMEOUT_MS`).
   - The default axios timeout is 10 s (`api.js:11`). Multi-query reads (meal plan, Coach, Journey, targets, body
     check) get 30 s (`SYNC.SLOW_TIMEOUT_MS`, commit `8bc25b0`).
6. **Backend** (BE `sessions/router.py:30-54`):
   - body > 200 KB → 413 (`schemas.py:28`);
   - `assert_no_raw_pose` → 422 if any key contains landmark / keypoint / frames / video / image / pixel /
     angle_stream … (`service.py:24-33`);
   - Pydantic `SessionRecordIn` (≤ 500 reps);
   - `save_record` (`service.py:86`): a repeat `client_session_id` returns the stored session with 200 (idempotent),
     a new one returns 201.
7. **Status:**
   - `status_of` (`service.py:45-55`) gives `completed` only if the outcome is completed AND (active ≥ 20 s and
     ≥ 1 valid rep). A reached set of ≥ 5 reps also counts as completed (`set_reached`, `:61-64`).
8. **Gamification:**
   - `after_session_saved` (`service.py:139-141, 219-226`) → `gamification.service.award_for_session`, inside a
     savepoint. A gamification bug is logged and never loses the workout (`gamification/service.py:302`).
   - The response carries `gamification_events` for the summary.

Meals follow the same idempotent pattern: `POST /meals` on `client_meal_id`, with its own outbox
(ml-pipeline/food/reports/phase4_report.md §4–5). Pain check-ins use `utils/injuryOutbox.js` (checkpoint-IC C3).

## 4. Privacy guards
- Golden rule: video, photos and landmarks stay in the browser. The server enforces it twice:
  - session saves: `assert_no_raw_pose` (BE `sessions/service.py:24-33`);
  - meals: a 32 KB cap and unknown fields are refused (phase4_report.md §4).
- Food photos are analysed in the browser. Only meal JSON and prediction feedback are sent (phase4_report.md §5;
  `nutrition_feedback` "never carries image data").

## 5. Frontend state
- **Zustand stores:** `store/` (auth, profile, analytics, gamification, session, toast …).
- **Caches:** the analytics and gamification stores cache for 60 s and are cleared after a save or delete
  (`claude.md` "Frontend").
- **Flags:** `utils/features.js:15-26` (see testing-and-demo.md §1).
