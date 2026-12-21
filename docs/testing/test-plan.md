# MotionForge 3D — Test Plan (60 % evaluation)

## 1. Scope

In scope (60 %): Dashboard, Workout (Setup, Live, Summary, sets), My Plan, Profile / onboarding / modes, Analytics + History, Gamification (levels, XP, badges, challenges, leaderboard), authentication, and the workout engine's logic on synthetic data. Injury and Chatbot: only verified hidden (feature flags). Deadlift and Hip Thrust: only verified not selectable.

Part D (Module 3, engine accuracy / camera angles / latency) was run afterwards, fully automated on dataset clips and a virtual camera — see its section in the report. Out of scope: Part E manual recording checklist (manual-test-checklist.md), lighting, Analytics CSV / PDF export (not in this build).

## 2. Approach

| Level | Framework | What | Location |
|---|---|---|---|
| 5.1 Unit | node:test (frontend), PyTest (backend) | pure functions, engine rules with synthetic sequences, angle boundaries ±1/5/10° | `motionforge-frontend/tests/qa/unit/`, `motionforge-backend/tests/qa/test_unit_core.py` |
| 5.2 Functional | Playwright (Chrome) + PyTest API | every user-facing requirement through the UI / HTTP; non-functional checks | `motionforge-frontend/e2e/`, `motionforge-backend/tests/qa/test_functional_api.py` |
| 5.4 Integration | PyTest + real FastAPI + PostgreSQL (+ real frontend modules via bridge) | 10 cross-module scenarios with SQL checks | `motionforge-backend/tests/qa/test_integration.py`, `motionforge-frontend/tests/qa/tools/bridge.mjs` |

Each case records the ACTUAL value from the run and Pass / Fail into `docs/testing/results/raw/**.json`; the report is generated only from those files.

## 3. Test data and environment

Throwaway embedded PostgreSQL built from the migrations for every run (never Supabase), accounts created by the tests, a synthetic no-person video clip (`e2e/fixtures/no_person_4s.mp4`) and Chrome's fake webcam. No real user data; no email is sent (SMTP blanked).

| Item | Value |
|---|---|
| Build under test | Original run: main @ 0c457bd (tests on qa-testing, 85de72d). Retest: branch fix/qa-defects (fix commits 8cfa71f … 3ca1977 on main 85de72d). Part D (engine accuracy): main @ 61dbc48, tests on qa-part-d |
| Test date | 17 October 2026 |
| OS | Microsoft Windows 11 Home 10.0.26200 |
| CPU / RAM | AMD Ryzen 5 7535HS with Radeon Graphics, 15.2 GB RAM (AMD Radeon + NVIDIA RTX 2050) |
| Browser | Google Chrome 155.0.8059.40 (Playwright channel 'chrome', headless) |
| Frontend runtime | Node.js 22.14.0, React 19 + Vite 8, node:test runner |
| Backend runtime | Python 3.12.4, FastAPI, SQLAlchemy 2, PyTest 8 + pytest-cov 5 |
| E2E tool | Playwright 1.48.2 (@playwright/test, test-only dependency) |
| Database | Throwaway embedded PostgreSQL 16 (pgserver) built from migrations 001–015 for every run; never Supabase |
| Test accounts | Created by the tests (…@example.com, demo …@motionforge.local seeded locally); no real user data |
| Timezone | Asia/Karachi (browser emulation and API tz parameter) |

## 4. Entry / exit criteria

Entry: build main @ 0c457bd installs and starts; migrations 001–014 apply. Exit: every planned table executed; every failure logged as a defect with evidence; report generated. Defects are not fixed during testing.

## 5. Commands

| Suite | Command |
|---|---|
| Frontend unit (existing suite) | `cd motionforge-frontend && npm test` |
| Frontend unit + engine (QA, Part A) | `cd motionforge-frontend && npm run test:qa` |
| Frontend coverage | `cd motionforge-frontend && npm run test:qa:coverage` |
| Backend unit + API + integration (Parts A–C) | `cd motionforge-backend && venv/Scripts/python -m pytest tests` |
| Backend coverage | `cd motionforge-backend && venv/Scripts/python -m pytest tests --cov=app` |
| E2E functional (Part B) | `cd motionforge-frontend && npm run test:e2e` |
| Build this report | `python docs/testing/tools/build_report.py` |

## 6. Requirements traceability matrix (status from the recorded run)

| Req. | Requirement | Test tables | Cases | Passed | Failed | Deferred | Status (retest) | Defects found → resolution |
|---|---|---|---|---|---|---|---|---|
| FR-01 | Register, log in, log out; protected routes; password reset / change | Functional Testing 27; Functional Testing 28; Functional Testing 29; Functional Testing 1; Functional Testing 2; Unit Testing 9; Integration Testing 9 | 73 | 73 | 0 | 0 | Pass | D-5 fixed (492f95f), D-7 fixed (9a24bc5) |
| FR-02 | Onboarding: profile, training mode, preferences, plan | Functional Testing 1; Functional Testing 30; Unit Testing 18 | 27 | 27 | 0 | 0 | Pass | — |
| FR-03 | Edit profile; Gym ↔ Athlete mode changes exercises and plan | Functional Testing 22; Integration Testing 5; Unit Testing 30 | 19 | 19 | 0 | 0 | Pass | — |
| FR-04 | Landing page for visitors | Functional Testing 21 | 4 | 4 | 0 | 0 | Pass | — |
| FR-05 | Dashboard KPIs, recent sessions, Today's Workout | Functional Testing 3; Integration Testing 3 | 17 | 17 | 0 | 0 | Pass | D-8 fixed (6f73f62) |
| FR-06 | Workout Setup: plan / custom sets 1–5 × reps 5–50 / Athlete 60 s challenge | Functional Testing 4; Unit Testing 39; Unit Testing 40 | 38 | 38 | 0 | 0 | Pass | — |
| FR-07 | Live Workout: camera / video file, set progress, End once, refresh safe | Functional Testing 5; Functional Testing 24; Unit Testing 7 | 27 | 23 | 3 | 1 | Fail | — |
| FR-08 | Rep validation: counted vs not counted, partial range, form faults (synthetic) | Unit Testing 4; Unit Testing 28; Unit Testing 2; Unit Testing 21; Unit Testing 22; Unit Testing 23; Unit Testing 24; Unit Testing 25; Unit Testing 3; Unit Testing 26; Unit Testing 27 | 119 | 115 | 0 | 0 | Pass (D-4 rows closed, documentation corrected) | D-4 closed (doc) |
| FR-09 | Wrong-exercise detection | Unit Testing 29 | 15 | 15 | 0 | 0 | Pass | — |
| FR-10 | Session score and outcome (never defaulted to 100) | Unit Testing 37; Unit Testing 5; Unit Testing 6; Unit Testing 38 | 33 | 33 | 0 | 0 | Pass | — |
| FR-11 | Session record saved once (idempotent), offline outbox + sync | Integration Testing 1; Integration Testing 6; Unit Testing 34; Unit Testing 10 | 56 | 56 | 0 | 0 | Pass | — |
| FR-12 | Session Summary: outcome, reps, XP, set result | Functional Testing 6 | 7 | 7 | 0 | 0 | Pass | — |
| FR-13 | One set = one session; My Plan sets and adherence | Integration Testing 4; Functional Testing 7; Unit Testing 33; Unit Testing 44; Unit Testing 41 | 42 | 42 | 0 | 0 | Pass | D-3 fixed (92b0ac4), D-9 fixed (0ab41d3) |
| FR-14 | Plan generator: modes, goals, levels, days; selectable exercises only | Unit Testing 31; Unit Testing 32 | 78 | 78 | 0 | 0 | Pass | — |
| FR-15 | Analytics: periods, mode filter, breakdown, errors; History + delete | Functional Testing 25; Functional Testing 26; Unit Testing 48; Integration Testing 3; Integration Testing 7 | 43 | 43 | 0 | 0 | Pass | — |
| FR-16 | Gamification: levels, session XP, 9 badges, weekly challenges | Unit Testing 45; Unit Testing 11; Unit Testing 12; Unit Testing 46; Integration Testing 2; Functional Testing 8; Unit Testing 36 | 117 | 117 | 0 | 0 | Pass | D-6 fixed (bf35e18) |
| FR-17 | Leaderboard: ranking, ties, 'First L.' names, privacy toggle | Integration Testing 8; Unit Testing 47; Functional Testing 8 | 25 | 25 | 0 | 0 | Pass | — |
| FR-18 | Athlete metrics and 60 s challenge personal best | Unit Testing 8; Integration Testing 10; Functional Testing 23 | 28 | 28 | 0 | 0 | Pass | — |
| FR-19 | Injury and Chatbot hidden (flags); Deadlift / Hip Thrust not selectable | Unit Testing 17; Functional Testing 9 | 14 | 14 | 0 | 0 | Pass | — |
| FR-20 | Privacy page: export my data; delete account | Functional Testing 10; Functional Testing 31 | 6 | 6 | 0 | 0 | Pass | D-2 fixed (8cfa71f) |
| NFR-01 | Golden Rule: no video / landmarks leave the browser; nothing sent during a workout | Functional Testing 5 (rows 7, 8); Integration Testing 1 (rows 9, 10); Unit Testing 10 (rows 12, 13, 101, 102, 103, 104, 105) | 11 | 11 | 0 | 0 | Pass | — |
| NFR-02 | PER-2 Dashboard ≤ 2 s; API calls < 300 ms | Functional Testing 11 (rows 4); Functional Testing 32 | 8 | 8 | 0 | 0 | Pass | — |
| NFR-03 | PER-3 Camera initialises ≤ 3 s | Functional Testing 5 (rows 2, 3) | 2 | 2 | 0 | 0 | Pass | — |
| NFR-04 | Responsive 390 / 768 / 1440 px; reduced motion; accessibility basics | Functional Testing 11 (rows 1, 2, 3, 5, 6) | 5 | 5 | 0 | 0 | Pass | D-10 fixed (293f5ab) |
| NFR-05 | Data isolation between users; invalid tokens refused | Integration Testing 9 | 11 | 11 | 0 | 0 | Pass | — |
