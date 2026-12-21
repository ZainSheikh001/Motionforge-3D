# Manual test checklist (things automation could not cover)

Run on the real app (Chrome, real webcam). Write the result (Pass / Fail + a note or screenshot)
next to each item and report failures as defects (steps, expected, actual).

## M-1 Real webcam: start → end → start, 3 times, without reloading

Why: Chrome's fake webcam disappears for the whole browser after the first pose-model run, so
the automated suite runs every camera test in a fresh browser and never starts the camera twice
on one page.

1. Log in, Workout Setup → any exercise → Custom 1 × 5 → Start Session.
2. Start Workout → wait until "Recording reps" and the skeleton follow you → End Workout.
3. On the summary press Back / Start Workout again (same tab, **no page reload**) → Start Workout.
4. Repeat until the camera has started **3 times** in a row.

| Run | Camera starts (≤ 3 s) | Skeleton tracks you | End → summary | Notes |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |

Expected: every run starts the camera and tracking without "Pose tracking failed to start" or
"Requested device not found"; the camera light goes off after each End; exactly one session per
run in History.

## M-2 Export My Data (fixed D-2)
Settings → Privacy & Security → Export → a `motionforge-data-<date>.json` file downloads; it holds
your account (no password), profile, sessions, XP events, badges and challenges, and nobody
else's data.

## M-3 My Plan on a second browser (fixed D-9)
Set preferences (e.g. Beginner, 5 days) on one browser; log in on another browser / incognito →
My Plan shows the same level, days and rotation.

## Deferred engine phase
Real-person accuracy, latency and camera-angle testing (Part D) is planned for the next phase;
its recording checklist will be added here then.

## Old manual test list (docs/analytics-dashboard-test-plan.md) → QA coverage

Mapped on 17 Oct 2026 (Part D). "Covered" = an automated QA test checks the same behaviour (IDs are
the table keys in `docs/testing/results/raw/**`); "Partly" = the logic is tested, the exact UI step is not;
"Still manual" = do it by hand (M-4 … below).

| Old ID | What | Status | Covered by |
|---|---|---|---|
| X-6a | Wrong movement (curls with squat selected) → "This didn't look like a Squat", no score | Partly | UF-session-outcome #5/#7, UF-mismatch, Part D live wrong-exercise runs (`results/part-d/da/switch/`) |
| X-6b | 10 shallow squats → no reps counted, partial range | Partly | UF-validator (2 full + 3 half reps), UF-session-outcome #9, FT-summary #6 (needs work) |
| X-6c | 8 full + 2 shallow squats → completed, 8 valid / 2 not counted, XP | Covered | FT-summary #1, #2, IT-1 #2/#5, UF-score-session #3 |
| X-6c2 | Counted reps with poor form, score < 60 → "keep practising" | Covered | FT-summary #5, UF-session-outcome #3 |
| X-6d | Stand still 30 s → "We couldn't see a workout" | Partly | UF-session-outcome #6/#8 (logic); FT-live #6 ends a no-person run (too short) |
| X-6e | 3 squats, End after 10 s → "too short" | Covered | FT-summary #7, FT-live #6 |
| X-6f | Reopen from History / after reload → same summary | Partly | FT-dashboard #4 and FT-summary open the saved record by id (summary read from the server) |
| G-1 | New user's gamification pages | Partly | FT-dashboard #1, UF-gamification-display, IT-2 (badge/challenge state) |
| G-2 | First session +190 XP + First Session badge | Covered | IT-2 #1–#5, FT-summary #2 |
| G-3 | Wrong-movement session earns nothing | Covered | IT-2 #10, UF-shown-score #5/#6, FT-summary #6 |
| G-4 | Offline session → "XP will be added when your session syncs" → once | Partly | IT-6 (outbox → sync → XP once), UF-gamification-display "Summary XP: offline" (text); UI offline step still manual |
| G-5 | Level-up banner + toast per settings | Covered | IT-2 #7, UF-gamification-display (toasts honour settings), FT-summary #1 (level-up confetti) |
| G-6 | Hide / show on leaderboard, persists | Covered | IT-8 #5–#8, FT-gamification #6–#7 |
| G-7 | Delete session → XP / badge revoked | Covered | IT-7, FT-history #4 |
| G-8 | Two accounts: own data only, "First L." names | Covered | IT-9, IT-8 #3 |
| G-9 | Leaderboard tabs: rank card = row = level | Partly | FT-gamification #5 (tabs + rank), IT-8 |
| G-10 | Levels match XP, ties 1-2-2-4, medals 1–3 | Partly | IT-8 #1–#2 (ties, order); medals not checked |
| G-11 | 0 XP this week → not listed this week | Partly | UF-gamification-display rank card text, IT-8 #4 |
| G-12 | < 10 ranked → "#N of M"; demo account separate | Covered | IT-8 #9–#10, UF-gamification-display |
| P-1 | Video file → loading MB + warming → plays with skeleton | Partly | FT-live #11 (loads + plays); MB progress text not checked |
| P-2 | Webcam → End → Video file → tracked | Still manual | fake webcam can't restart in one browser (see M-1) |
| P-3 | Switch to Video file while the webcam loads | Still manual | — |
| P-4 | Pause / resume during a file run; inputs locked | Partly | FT-live #5 (inputs locked); pause / resume still manual |
| P-5 | Choose a second / third file before Start | Still manual | — |
| P-6 | Block the heavy model → "Trying a lighter pose model…" | Partly | `tests/poseInit.test.mjs` (fallback logic); the UI message still manual |
| P-7 | Offline → "Couldn't load the pose model" + Retry | Partly | `tests/poseInit.test.mjs` (30 s timeout per stage); the UI step still manual |
| P-8 | Clip with no person → "No person detected…" after ~5 s | Covered | FT-live #11 |

### Still manual (from the old list)
- **M-4 (P-2 / M-1):** webcam → End → Video file → Start in the same tab: the clip is tracked.
- **M-5 (P-3):** press Start on Webcam, switch to Video file while it loads, choose a clip, Start: the file run plays.
- **M-6 (P-4):** during a file run, Pause / Resume and Pause clip / Play clip, then End: the summary opens.
- **M-7 (P-5):** before Start, choose a second and then a third file: Start tracks the last one.
- **M-8 (P-6 / P-7 UI):** DevTools → block `pose_landmark_heavy.tflite` → "Trying a lighter pose model…"; DevTools → Offline → "Couldn't load the pose model: check your connection" + Retry works once back online.
- **M-9 (G-4 UI):** DevTools → Offline, do a session: the summary says "XP will be added when your session syncs"; back online → XP added once.
- **M-10 (G-10):** leaderboard medals only on ranks 1–3.
