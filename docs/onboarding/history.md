# History, decisions, and doc-vs-code mismatches

## 1. Timeline (2026; HANDOVER §8 + git log)
| Date | Milestone |
|---|---|
| 25 Apr | Scaffold: React / Vite frontend, FastAPI backend |
| Apr–Sep | Auth, onboarding, live workout (MediaPipe, AR overlay, 3D skeleton), dashboard, analytics, gamification, sessions |
| 10–12 Oct | Push-up, side bend and row added from the Mendeley video dataset; full-movement validator; two-layer real-time feedback; one 7-class classifier |
| 15 Oct | Partial-rep and posture-gate regression fixes (docs/regression-oct15.md) |
| 16–17 Oct | UI redesign (black + lime glass) |
| 17 Oct | QA campaign (870 cases): D-1…D-10 fixed on `fix/qa-defects`; Part D engine accuracy → D-11…D-18 |
| 19 Oct | 60 % evaluation build; CODE_DEFENCE_MAP at `da7efd6` |
| 22–29 Nov | Nutrition module, phases 0–6c, a checkpoint after each (ml-pipeline/food/reports/); merged 29 Nov (`6f3f136`) |
| 30 Nov | Production photo-recognition fix (ORT in `/ort/`, `1dece3c`); injury module merged (`cd0aa1c`), flag turned on; demo rehearsal; branches fast-forwarded to main (`763d8bc`); HANDOVER (`428010e`) |
| 30 Nov | `8bc25b0`: slow multi-query calls get 30 s instead of 10 s |
| 1 Dec | `f74230d`: database moved from Sydney to Mumbai (ap-south-1); food models served from the new project |

## 2. Key decisions and why
- **Engine freeze:** the engine's accuracy numbers are already in the report and the viva notes, so any change would
  invalidate them days before the evaluation (HANDOVER §2).
- **One source per exercise:** the Mendeley video dataset for the 5 visible exercises; Kaggle only for the hidden
  deadlift / hip thrust (`claude.md` "Data Source per Exercise").
- **Gamification only on the backend,** as an idempotent ledger. A session can never pay twice, and deleting one
  revokes its XP (`claude.md` "Gamification").
- **Nutrition is a per-user LAYER,** not a mode. Training modes stay Gym / Athlete / Posture; existing users see no
  change until they switch it on (Zain; phase6a_report.md).
- **Guided vs Self-directed** ("I'll manage my own plan"): Self-directed users get insights only, no proposals.
- **Weekly levels** Start / Build / Strong = 3 / 4 / 5 sessions (DESIGN CHOICE, mapped onto the existing 3/4/5-day
  plans).
- **Diagnose-then-act weekly review;** most cautious wins: pause > High > Medium / recovering > nutrition guards >
  not enough data > progress (`app/injury/coaching.py:1-13`). Safety rules can't be switched off.
- **Habit XP rewards consistency only,** never eating less or weight lost.
- **No invented numbers:** e.g. the calculator activity factors 1.2 / 1.375… were dropped for FAO's, because they
  have no primary source (targets_sources.md "Choices").
- **The team collects no data,** so there are no own meal photos and no weighed plates. Every accuracy figure is on
  public data, and this is said openly (limitations.md).
- **Both food encoders ship:** WebGPU → SigLIP (more accurate), WASM → CLIP (faster) (phase3_report.md §6).
- **Mumbai move (1 Dec):** about 313 ms → 70 ms per query from Pakistan; the meal plan load went 7.4 s → 1.8 s
  (`f74230d`).

## 3. Parked (not to be worked on unless Zain says)
- Bicep curl counting a rep twice / arm joint sync: engine, frozen.
- D-20: Dashboard counts distinct workout groups, Analytics counts rows. Not in any repo document (Zain, 2026-11-30).
- A fixed clock for the gamification tests: after the evaluation.

## 4. Open defects (docs/testing/test-report.md lines 1012-1038)
- **Open, real:** D-11…D-14, D-16…D-18 (engine accuracy).
- **Open:** D-19 (Athlete beginner rest).
- **Closed:** D-4 (documentation corrected; this is the source of the 4 QA failures) and D-15 (test artifact).

## 5. Docs that don't match the code (the code wins)
| # | Doc says | Code / state says |
|---|---|---|
| 1 | HANDOVER §1.2: `postinstall` copies the food models into `public/models/` | Only with `FOOD_MODELS_LOCAL=1` (`scripts/copy-food-models.mjs` header); normally they download from the manifest hosts |
| 2 | HANDOVER §2.6: "Work on `main` unless the team agrees on a feature branch" | Zain's rule: never push to main, work on branches, Hamza merges |
| 3 | `claude.md` / HANDOVER §3.2: Athlete rest 20–45 s | `workoutPlanGenerator.js:41` gives Athlete beginner 60 s (D-19, open) |
| 4 | HANDOVER §7: "D-1…D-10 fixed" | D-4 was closed by documentation, not fixed; D-15 was closed as an artifact; D-19 is open and not mentioned |
| 5 | `claude.md`: React 18, Python 3.12 | React 19 (CODE_DEFENCE_MAP §9). Zain's venv is Python 3.13.16; the docs and test report use 3.12 |
| 6 | `claude.md` "Pose Model Loading": "webcam: lite" | The same file elsewhere, and the code: webcam full → lite (`constants.js` PERFORMANCE `CAMERA_MODEL_ORDER [1,0]`) |
| 7 | `claude.md` lists `FEATURES = { injury, chatbot }` | 8 flags (`features.js:15-26`) |
| 8 | `claude.md` "Current Priority (30% Implementation)" (`:997`) and the 60 % scope header | Stale. Nutrition, Coach and the new injury body check aren't described in `claude.md` at all |
| 9 | docs/nutrition-manual-test-checklist.md §H "not expected to work yet": plate scale, editing a saved meal, targets / Journey / Coach | All built since (phase4b, phase5 reports) |
| 10 | docs/injury-module/report-summary.md: flag "off in production until the team turns it on" | On (`features.js:16`) |
| 11 | docs/CODE_DEFENCE_MAP.md (19 Oct, `da7efd6`): migrations 001–015, injury / chatbot routers "empty", old LiveWorkoutPage lines | 001–024; injury router is real; LiveWorkoutPage lines moved (banner). Needs a refresh before the final viva |
| 12 | docs/validation-results.md figures | Superseded by test-report.md Part D (the file says so itself) |
| 13 | Repo root has an untracked `HANDOVER.md` | It equals docs/HANDOVER.md at `428010e` apart from line endings, so it is now OLDER than docs/HANDOVER.md (`f74230d` added the Mumbai section) |
| 14 | Test report (Chapter 5) | Covers the 60 % build only; no testing chapter yet for nutrition or injury |
