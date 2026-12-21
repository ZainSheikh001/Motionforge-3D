# Testing, flags, demo and evaluation day

## 1. Feature flags (`motionforge-frontend/src/utils/features.js:15-26`)
| Flag | Value | Controls |
|---|---|---|
| `injury` | **true** | Body check, pain check-ins, live banner, summary line |
| `chatbot` | **false** | Old chatbot page (not built) |
| `injuryRisk` | **true** | `/injury` page. With `injury` on, it routes to the new body check |
| `coach` | **true** | Local AI Coach preview `/coach` |
| `nutrition` | **true** | Food log `/nutrition`, `/nutrition/log` |
| `journey` | **true** | Targets card, `/journey`, Coach suggestions |
| `nutritionLayer` | **true** | Per-user switch, set-up, window, fuel check, own-plan mode, levels, review, habit XP |
| `mealPlans` | **true** | `/nutrition/plan` |

Off → its UI is hidden and its routes redirect to the Dashboard; nothing is deleted.

## 2. Suites and expected counts
| Suite | Command | Expected | Status here |
|---|---|---|---|
| Frontend unit | `cd motionforge-frontend && npm test` | 328 / 328 | **Run 2026-11-30 (twice): 328 / 328**, 617 s then 112 s |
| QA | `npm run test:qa` | 439 / 443 (4 known D-4) | not run by me (Hamza's commits `8bc25b0`, `f74230d` report 439 / 443) |
| Build | `npm run build` | OK | **Run 2026-11-30: OK** (35 s) |
| Engine regression | `node --import ./scripts/esm-loader.mjs scripts/simulate-movements.mjs` | 249 / 249, identical to main | not run by me |
| Backend | `cd motionforge-backend && venv\Scripts\python -m pytest` | 497 / 497, ~17 min (HANDOVER §7) | not run: pytest isn't installed in Zain's venv (Python 3.13; requirements-dev missing) |
| E2E | `npm run test:e2e` | – | not run |

- **Test clock:** don't run the backend suite between 00:00 and ~03:40 Asia/Karachi. About 7 gamification / leaderboard
  tests fail there (they post sessions up to 3 h back; weeks are Karachi-local). This is a test issue, not an app bug.
  The fixed clock is parked until after the evaluation (HANDOVER §7).
- **Result files:** test runs rewrite `docs/testing/results/*.json`. Undo with `git checkout -- docs/testing/results`.
- **Engine probes:** `ml-pipeline/fitness7/` (validate_movement, validate_switch, cue_probe, false_mismatch_probe,
  session_mismatch_probe) and `scripts/latency-harness.mjs`.
- **Manual checklists still to do:**
  - nutrition A–J: docs/phase5-manual-test-checklist.md, plus docs/nutrition-manual-test-checklist.md;
  - injury K–O + L8: docs/injury-module/manual-checklist.md;
  - M-1, a real webcam start / end ×3: docs/testing/manual-test-checklist.md.

## 3. Demo account
- **Account:** `demo@motionforge.local`.
- **Password:** only through `MF_DEMO_PASSWORD`, never in Git or chat. It was changed on 30 Nov; get it from Hamza
  privately.
- **Rule:** Never press Approve on the demo before the evaluation.
- **Sample data:** made by `scripts/seed_nutrition_demo.py` and tagged `app_version="demo-seed"`. It covers:
  - 2 weeks of workouts (3 sets a day);
  - meals and weights;
  - nutrition on (South Asian + halal);
  - consent given;
  - squat knee faults in front view;
  - no pain check-ins.
- **Expected after a refresh** (HANDOVER §6, verified by Hamza 30 Nov):
  - Body check: knee **Medium (~35)**, "Knee caved in on 21 of 48 squat reps this week";
  - My Plan: "Level: Start" and a waiting review: "Level up: Start → Build (4 sessions a week)? Squats stay at 2 × 8
    while knee form risk is Medium.";
  - meal plan, Food log and Journey have data.

## 4. `refresh_demo_dates.py` (`motionforge-backend/scripts/refresh_demo_dates.py`)
**What it does** (`:1-16`):
1. Lists the demo's sample sessions, meals and weights through the API.
2. With `--yes`, deletes them through the app's own endpoints, so the ledger revokes their XP and badges.
3. Clears the demo's weekly review and that week's changes, its saved level and its pain check-ins.
4. Re-seeds the same 2 weeks with `seed_nutrition_demo.py --today <eval day>`.

**Arguments** (`:40-42`):
- `--api` (default `http://127.0.0.1:8000/api/v1`);
- `--eval-date YYYY-MM-DD` (required, an Asia/Karachi date);
- `--yes` (otherwise a dry run).

**Checks:**
- `--eval-date` is parsed with `date.fromisoformat`, so any valid ISO date is accepted (`:44`).
- A dry run works on any day.
- The real `--yes` run is REFUSED unless `--eval-date` equals today in Asia/Karachi (`:46-51`).
- It refuses if `MF_DEMO_PASSWORD` is unset (`:45`), or if the API's account isn't the DB's demo account (`:64-65`).
- It touches only the demo account. It takes 1–2 min (about 150 API calls) and is safe to run twice
  (nutrition_merge_guide.md §5).

## 5. Evaluation-day runbook (HANDOVER §6)
1. Start the backend from `main`, with `.env` pointing at Mumbai.
2. Back up: `venv\Scripts\python scripts/backup_db.py --out D:/MotionForge-backups`.
3. Set `MF_DEMO_PASSWORD` in the terminal (never echo it).
4. Dry run: `venv\Scripts\python scripts/refresh_demo_dates.py --api http://127.0.0.1:8000/api/v1 --eval-date YYYY-MM-DD`.
5. Real run, ON the day: add `--yes`.
6. Sign in as the demo and check §3, but do NOT open My Plan before the demo if you can avoid it: the weekly review
   is saved on the first open of the week (nutrition_merge_guide.md §6).
7. If someone approved the level-up in a rehearsal, run the refresh again.

**Review timing:** calculated on day E, E+1 or E+2 → Level up; E+3–E+4 → Keep going; E+5+ → Simplify
(nutrition_merge_guide.md §6).

## 6. Production fixes to know
- **ORT from `/ort/`:** a bundled ORT loader crashed the thread workers in production builds. The loader and `.wasm`
  are now copied to `public/ort/` and loaded by URL, with a 1-thread fallback probe (nutrition_merge_guide.md §3;
  nutrition.md §2).
- **COOP / COEP:** `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` in
  `vite.config.js` (dev + preview), `vercel.json` and `public/_headers`. Without them WASM is about 2.5× slower.
  Check `crossOriginIsolated === true`.
- **Preview port:** `npm run preview` runs on port 5173 (strictPort, in CORS). Stop `npm run dev` first.
- **Timeouts:** slow multi-query calls get 30 s (`SYNC.SLOW_TIMEOUT_MS`, `8bc25b0`); session save 60 s.
- **No deploy host is set up yet.** Header files exist for Vercel, Netlify and Cloudflare Pages (HANDOVER §10).
