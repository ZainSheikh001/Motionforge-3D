# Dashboard, analytics and session summary: manual test plan

Run with the backend and frontend running against a database that has migrations 001–008 applied.
Checks X-1 to X-5 are the end-to-end checklist in `motionforge-backend/README.md` (steps 1–7).
Write the results in the Result column.

## X-6: the Session Summary matches what happened in the workout

Select **Squat** for every row. Stand 1.5–2.5 m from the camera, in decent light.

| # | What you do | Expected summary | Expected elsewhere | Result |
|---|---|---|---|---|
| X-6a | Do only bicep curls for about 45 s, then End Workout | Headline "This didn't look like a Squat", warning icon, no 🎉 or trophy. Score "No score" (or below 60 if any squat-like attempt was judged). Valid Reps **0**. "Different movement detected: N s (detected as Dumbbell Bicep Curl)". "No XP: no valid reps this session". No badge. Buttons "Switch exercise" and "Try again" | History: greyed row, "different movement". Dashboard totals and avg accuracy unchanged | _not run yet_ |
| X-6b | Do 10 shallow squats (stop well above parallel) | "Session ended — no reps counted". Score below 60, label Poor or Needs Improvement, never Excellent. Valid Reps 0, "Not counted: 10" with reason "partial range". Tips mention depth. No XP, no badge | Greyed in History ("no reps counted"). Not in analytics | _not run yet_ |
| X-6c | Do 8 full squats and then 2 shallow ones | "Session Complete" with trophy. 🎉 only if the score is ≥ 75. Score = mean of all 10 rep scores; it equals the last accuracy shown on the live page. Valid Reps 8, "Not counted: 2". Plan line "8 / N valid reps · X% form score". XP shown | Counts in Dashboard / Analytics. Avg accuracy matches the summary score | _not run yet_ |
| X-6c2 | Do 5 squats with poor form that still count (e.g. knees caving), about 30 s | If the score is < 60: "Session complete: keep practising", no trophy or 🎉, label Poor, tips shown, base XP. Valid Reps 5 | Counts in Dashboard / Analytics: the low score lowers the average accuracy | _not run yet_ |
| X-6d | Stand still in view for 30 s | "We couldn't see a workout", camera icon. "No score". Camera tips | Greyed, "no workout seen" | _not run yet_ |
| X-6e | Do 3 squats, End Workout after about 10 s | "Session too short to score", clock icon. Says at least 20 s is needed | Greyed, "too short" | _not run yet_ |
| X-6f | Reopen each of the above from History, and once more after reloading the page | The same numbers and headline as straight after End Workout. The summary is read back from the saved record, not recomputed | n/a | _not run yet_ |

Automated equivalents: `motionforge-frontend/tests/sessionOutcome.test.mjs` replays (a)–(e)
through the real pipeline (movementSession → session record → summary view). It also checks that
the live score equals the summary score for (b) and (c).


## G-1 to G-12: Gamification

Run after applying migration 009 and the backfill script (`motionforge-backend/scripts/backfill_gamification.py --yes`). Use two test accounts with a full name set in the profile.

| # | What you do | Expected | Result |
|---|---|---|---|
| G-1 | New user: open Gamification, Badges, Challenges, Leaderboard | Level 1 Beginner, 0 XP, "0 / 500 XP", 0 Earned · 9 Locked (all progress 0), 3 challenges for this week, leaderboard card "Not ranked…", Next Goal "Complete your first workout to earn 100 XP and your first badge" | _not run yet_ |
| G-2 | One completed session: 8 squat reps ≥ 90%, score about 92, one form error | Summary: +190 XP (Base 50 + Reps ≥ 90% 40 + Perfect session 100), New badge First Session +100. Plus any weekly challenge it completes (a new user's targets are 60%). Gamification page, Dashboard Level card and Leaderboard show the same total | _not run yet_ |
| G-3 | A wrong-movement session (squat selected, only curls) | Summary "No XP: no valid reps". No XP, badge or challenge progress anywhere | _not run yet_ |
| G-4 | Go offline, do a session, End Workout | Summary "XP will be added when your session syncs". Reconnect → XP added once (one session event; reopening the summary shows it) | _not run yet_ |
| G-5 | Reach 500 total XP | Summary level-up banner "You reached Level 2"; toast "Level 2!" if Level Up alerts are on (off in Notifications → no toast) | _not run yet_ |
| G-6 | Leaderboard: switch "Show on leaderboard" off, then on | Off: toast, card "You're hidden…" with "Show me", your row not pinned, the other account no longer sees you. On: back in both lists. Reload: the setting persists; Settings → Privacy shows the same | _not run yet_ |
| G-7 | Delete the session that earned First Session (History) | XP revoked (totals drop), First Session locked again, challenge progress reverted | _not run yet_ |
| G-8 | Two accounts | Each sees only their own XP, badges and challenges; the leaderboard shows "First L." names only (no emails, no surnames) | _not run yet_ |
| G-9 | Leaderboard tabs This Week / This Month / All Time | For each tab, the rank card's #N and XP equal your row in the list; the level equals the Gamification page and the Dashboard | _not run yet_ |
| G-10 | Check rows | Each row's level matches its total XP (higher total never shows a lower level); ties show the same rank (1, 2, 2, 4); medals only for ranks 1–3 | _not run yet_ |
| G-11 | A user with 0 XP this week | Not listed under This Week; their card says "No XP this week yet…"; still listed under All Time | _not run yet_ |
| G-12 | Fewer than 10 ranked users | The card shows "#N of M athletes", not a percentage; trend arrows only from real rank changes ("new" for newcomers); the demo account never appears for real users | _not run yet_ |

Automated equivalents: `motionforge-backend/tests/test_gamification.py` and `motionforge-frontend/tests/gamification.test.mjs`.


## P-1 to P-8: Pose model loading and Video file mode

Run `npm run dev` (it copies the MediaPipe files into `public/mediapipe/` first). Use a dataset squat clip, side view.

| # | What you do | Expected | Result |
|---|---|---|---|
| P-1 | Fresh tab, Live Workout → Video file → choose the squat clip → Start Workout | Overlay "Loading pose model (heavy)…" with real "X / Y MB" and a bar, then "Warming up…", then the clip plays with the skeleton. The REC badge, "Recording reps" and the session clock appear only once the clip is playing | _not run yet_ |
| P-2 | Webcam → Start → End, then Back to Live Workout → Video file → clip → Start | Camera light goes off after End; the clip starts and is tracked (no endless spinner) | _not run yet_ |
| P-3 | Press Start on Webcam, and while it loads switch to Video file, choose a clip, Start | The webcam init is cancelled; the file run loads and plays | _not run yet_ |
| P-4 | During a file run: Pause / Resume, Pause clip / Play clip, End | The clip pauses and resumes, End opens the summary. Webcam / Video file / Choose file are disabled while a run is active | _not run yet_ |
| P-5 | Before Start: choose a second file, then a third | Each replaces the preview; Start tracks the latest one | _not run yet_ |
| P-6 | DevTools → Network → block `pose_landmark_heavy.tflite`, then Start a file run | "Trying a lighter pose model…", then it runs on the full model | _not run yet_ |
| P-7 | DevTools → Network → Offline (no service worker yet), Start | Within 30 s per stage: "Couldn't load the pose model: check your connection" with Retry. Back online → Retry works | _not run yet_ |
| P-8 | A clip with no person in it (e.g. an empty room) | After about 5 s of playback: "No person detected in this video. Use a clip of a real person, full body in frame, side or 45° view." | _not run yet_ |

Automated equivalents: `motionforge-frontend/tests/poseInit.test.mjs` (fresh init, re-init after the webcam, timeout → error → retry, heavy → full → lite fallback, cancellation, download progress).
