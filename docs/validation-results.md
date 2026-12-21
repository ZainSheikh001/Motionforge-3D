> **Superseded (2026-10-17):** these figures are replaced by Part D — "Module 3 — Real-Time Pose Detection & Form Correction (AI engine)" in `docs/testing/test-report.md` (live app on real clips, virtual camera angles, latency; previous-vs-current table there). Kept for history.

# Full-movement validation & continuous wrong-exercise detection — results

Scope: all 7 selectable exercises (`squat`, `deadlift`, `dumbbell_bicep_curl`, `hip_thrust`,
`pushup`, `dumbbell_side_bend`, `dumbbell_bent_over_row`).

## What changed

| Before | Now |
|---|---|
| Each frame compared to two poses (`open` / `closed`); joints between them never checked | Every frame judged against a **movement spec**: movers (must travel), stabilizers (must stay still / in band all rep), forbidden patterns (a different movement) |
| Lenient counter: `partial-closed` counted as `closed` — holding the row hinge alone scored "closed" | Rep = mover leaves its start band, reaches its working end, returns. Valid only if range, stabilizers, forbidden patterns and tempo all pass |
| Curl judged from 2 fields; averaged elbows hid one arm | Curls and rows judged **per arm** (alternating / single-arm counted per arm cycle) |
| Wrong-exercise check switched off after the first strict rep; 8 s grace, 2 reps | Runs **all session** on a 4 s window; other exercises' validators run in the background |
| Classifier label shown directly ("looks like Leg Raises") | Only selectable exercises are ever named; classifier only breaks ties; otherwise a generic message |
| Unjudged / hidden joints drawn green | Green = judged and correct; amber = near the limit; red = off; grey = not judged; hidden joints pause counting |

Code: `utils/bodyKinematics.js` (per-side body-frame angles), `utils/movementSpecs.js` (all bands,
each with its data source), `utils/movementValidator.js`, `utils/movementMismatch.js`,
`utils/movementSession.js` (wires them for the page), `LiveWorkoutPage.jsx` (wiring only),
`SessionSummaryPage.jsx` (valid vs rejected reps, reasons, switch episodes). Thresholds:
`MOVEMENT`, `MISMATCH`, `REP_REJECT_LABELS` in `utils/constants.js`. Posture mode is unchanged.

Every band comes from good-form footage replayed through the app's own `calculateAllAngles()`
(`ml-pipeline/fitness7/derive_specs.py`), then checked per rep with the validator's own rules
(`calibrate_stabilizers.mjs`) and widened where more than ~2% of good reps failed. Several
intuitive limits were far too tight for real movement — e.g. upper-arm drift on a good curl
reaches ~42° (not 25°), and the wrist on a good row travels ~0.5 torso lengths horizontally,
so the row checks forearm verticality instead.

## Acceptance targets

### Synthetic scenario harness (`scripts/simulate-movements.mjs`, 235 checks, sections 7.1–7.22)

| Metric | Result | Target |
|---|---|---|
| False rejections on good-form reps | **0.0%** | ≤ 5% ✓ |
| Cheating / faulty reps not counted | **96.4%** | ≥ 80% ✓ |
| Mid-session switch detected within 4 s (42 pairs) | **90.5%** | ≥ 90% ✓ |
| False mismatch on genuine sessions | **0.0%** (0/103) | ≤ 2% ✓ |
| Non-selectable exercise names shown | **0** | 0 ✓ |

230 / 235 scenario checks pass (229 before the real-time change) — full table: `ml-pipeline/fitness7/scenario_results.md`.
Failing checks: deadlift→squat, deadlift→side bend, push-up→row and row→deadlift switches not
flagged within 4 s; push-up elbow flare at 95° not rejected; a curl followed by random arm waving
counted one rep before the alert.

### Real footage (`ml-pipeline/fitness7/validate_movement.mjs`, 825 videos + 9 user clips)

| Metric | Result | Target |
|---|---|---|
| False rejections on good-form reps | squat 2.1% · push-up 3.3% · curl 4.6% · side bend 6.3% · row 12.4% | ≤ 5% — met for squat, push-up, curl |
| False wrong-exercise alerts, genuine good-form videos | **2.0%** | ≤ 2% ✓ |
| False wrong-exercise alerts, genuine bad-form videos | 7.2% (mostly rows with the torso below horizontal) | — |
| Mid-session switch within 4 s (1,255 real switches: two videos of the same person & view joined) | **78.7%** (94.3% flagged at all, 76.9% named correctly) | ≥ 90% ✗ |
| Non-selectable names shown | 0 | 0 ✓ |

Deadlift (22%) and hip thrust (14%) good-rep rejections are mostly partial reps cut off at the
ends of the short Kaggle frame sequences, not form faults.

### Rep-count accuracy on good-form videos (vs an independent reference count)

| Exercise | Before (old phase engine) | Now: counted valid reps | Now: all rep attempts |
|---|---|---|---|
| Squat | 94.5% | 92.8% | 94.8% |
| Bicep curl | 74.0% | **86.6%** | 89.7% |
| Push-up | 87.4% | 86.0% | 88.9% |
| Side bend (front view) | 95.7% | 84.0% | 89.2% |
| Row | 89.0% | 78.7% | 85.6% |

Rep *attempts* are detected at or above the old engine's level for squat, curl and push-up; the
"counted" columns are lower by the reps now rejected for form, which the old engine never did.
**Side bend and row counting are below the old numbers** — the old engine counted any partial
match; the new one needs the full range and a held position.

## Follow-up: mismatch rep counting, squat safety tiers, squat switching (2026-10-13)

Details: `ml-pipeline/fitness7/README.md` → *Follow-up (2026-10-13)*.

- **No rep counts during a wrong-exercise mismatch**, or since its evidence began. Reps that
  ended while evidence was building are revoked, the rep that ends a mismatch doesn't count,
  and recovery needs a rep that mostly fit. All 7 exercises; new scenario 23. **Scenario
  harness 249/249** (235 original + 14 new), now run with the app's classifier.
- **Squat valgus / forward lean: two tiers.** Advisory as before. Severe = past the good-rep p99
  per view (lean front 79° · side 71° · diagonal 109°; valgus drop 0.13) for ≥ 30% of the rep →
  rejected. No effect on real footage (counting 91.3%, good-form rejected 4.0%, bad 29.1%).
- **Squat counting 92.5 → 91.3% is entirely the per-view hip-depth check** (94.4% without it).
  It's kept, as the only separating squat check.
- **Squat-selected switch detection 75 → 85.6%** on supported views (front 62 → 80%, side 90%,
  diagonal 89%), squat false alerts 3.3% (2.7% without the mislabelled clip), curl 0%. This comes
  from the squat signature (knee and hip must travel), classifier evidence gated by it, and legs
  in the posture envelope. The "other" class met the ≤ 2-point rule but added nothing (85.6%
  either way), so it isn't shipped.
- **All real switches:** caught ≤ 4 s 79.0 → 83.9%, named correctly 77.9 → 81.4%.
- **Known regression vs the old engine** (push-up / side bend / row 87.4 / 95.7 / 89.0 → 86.8 /
  83.2 / 79.1%): mostly front-view rows (85.6 → 55.4%: mover never leaves its start band for 23%
  of reps, `arm_path` / `partial_range` reject another 25%) and front-view side bends. Per-view
  table in the README. Next task.

## Squat & bicep curl retrained on the video dataset (one source per exercise)

Squat and curl now come only from the Multi-View Raw Video Dataset (doi:10.17632/kgbb3yn47p.2,
CC BY 4.0), like push-up / side bend / row. Deadlift and hip thrust stay on Kaggle frame sequences
(not in that dataset). Full write-up, per-view tables, domain check and the deadlift / hip-thrust
recording plan: `ml-pipeline/fitness7/README.md`.

- **One 7-class classifier** (`train_classifier_unified.py`): selectable exercises only, held-out
  subjects squat 92–96%, curl 98–100% (were 67–73% / 61–95%), push-up 99%, side bend 98%,
  row 92–95%, deadlift 93%, hip thrust 98%. It replaces both old models (`ml-pipeline/archive/`).
  It names the exercise everywhere, and counts as mismatch evidence only in squat / curl sessions.
- **Form checks scored by AUC** (subject-grouped CV). Squat hip depth (0.65) and curl partial
  range (0.68) separate good from bad form and reject reps. The new per-view squat hip-depth
  requirement is front 114° · side 102° · diagonal 95°. The other squat / curl checks (AUC
  0.47–0.57) are advisory: live cue and accuracy, rejection only when off for ≥ 50% of a rep.

| Metric (held-out classifier) | Squat | Curl | Target |
|---|---|---|---|
| Rep counting, good form | 92.5 → 91.3% | 86.9 → 88.1% | ≥ 88% |
| Good-form reps rejected | 2.8 → 4.0% | 4.8 → 2.7% | ≤ 5% |
| Bad-form reps rejected | 19.2 → 29.1% | 12.9 → 7.6% | aim ≥ 25% |
| False "wrong exercise" alerts | 2.7 → 3.3% (1 video) | 0.0 → 0.0% | ≤ 3% |
| Switch caught ≤ 4 s (supported views) | 71 → 75% | 85 → 93% | ≥ 85% |

Push-up / side bend / row: rep counting and rejections identical. False alerts: push-up and
side bend unchanged, row 11.1 → 9.0%. Live latency unchanged (joint 33 ms, cue 267 ms p95 at
30 fps). Scenario harness 229/235.

**Missed:** squat-selected switch detection (75%, front view 62%), squat false alerts 3.3% (one
side-view clip with no visible squat), curl bad-form flagging 7.6% (no curl check separates good
from bad in this dataset).

## Real-time form feedback (form errors in sync with the movement)

Problem reported after testing: on the *correct* exercise, a wrong angle was flagged 1–2 reps
late. Measured first (`scripts/latency-harness.mjs`: timed faults injected into synthetic
trajectories, run through the real `movementSession` at 30 and 15 fps); causes found in the code:

| Cause | Fix |
|---|---|
| Joint colour waited for the text debounce (270 ms persistence, restarted by any 130 ms gap) | **Two layers**: joint colour from the raw per-frame value with hysteresis only; text from time-based leaky evidence (`SHOW_MS` safety 120 / other 180 ms, decay 2×, clear after 300 ms absent) |
| Checks compared only with the rep's start pose, and a start pose that was already wrong was adopted as "normal" | Absolute bands (`absMax`/`absMin`, good-rep p98/p2) always apply; a start pose outside them, or drifted past a check's limit from the last good start pose, is not adopted as the baseline |
| Most checks skipped outside the rep (start pose) | Checks run on every frame of the rep; the start pose is judged once held 400 ms ("Fix your starting position: …") |
| 100 ms moving average on every judged value | One Euro filter (minCutoff 1.0, beta 0.02, dCutoff 1.0) for the text layer; none for joint colour |
| Short-range verdict only at rep end | "Go further" cue at the turnaround (withdrawn if the rep then reaches full range) |
| Tips panel re-armed a 140 ms timeout on every change (a changing cue could be postponed indefinitely) | Leading-edge throttle (150 ms): a new cue shows at once |
| `setInjuryRisk` every frame | Change-only (like errors and status); no frame queueing (already guarded) |

Errors are attributed to the rep they **first appeared** in; each rep carries
`errors_detail: [{ key, first_seen_ms, peak }]` (time from rep start, exceedance — no angles or
landmarks). Accept/reject of a rep is still judged against that rep's own start pose, so rep
counting keeps its meaning.

### Latency, before → after (time from fault onset)

"Before" excludes the tips panel's extra 140 ms+ delay, which was on the page, not in the session.

| fps | Case | Joint red: before → after | Text cue: before → after | Recorded in rep (expected): before → after |
|---|---|---|---|---|
| 30 | Squat — knees cave in from mid-descent of rep 2 | 533 ms → **33 ms** | 533 ms → **100 ms** | 2 (2) → 2 (2) |
| 30 | Squat — rep 2 too shallow (cue at the turnaround) *(event)* | never → **300 ms** | never → **300 ms** | none (2) → 2 (2) |
| 30 | Curl — elbows drift forward on the way up, rep 1 | 367 ms → **33 ms** | 367 ms → **200 ms** | 1 (1) → 1 (1) |
| 30 | Curl — starts with elbows already forward *(event)* | never → **467 ms** | never → **600 ms** | none (1) → 1 (1) |
| 30 | Row — stands up mid-pull, rep 2 | 500 ms → **33 ms** | 500 ms → **167 ms** | 2 (2) → 2 (2) |
| 30 | Row — arms go out sideways with the hinge held, rep 2 | 300 ms → **33 ms** | 300 ms → **200 ms** | 2 (2) → 2 (2) |
| 30 | Push-up — hips sag on the way down, rep 3 | 567 ms → **33 ms** | 567 ms → **267 ms** | 3 (3) → 3 (3) |
| 30 | Deadlift — arms bend mid-rep 2 | 433 ms → **33 ms** | 433 ms → **200 ms** | 2 (2) → 2 (2) |
| 30 | Hip thrust — knees straighten mid-rep 2 | 467 ms → **33 ms** | 467 ms → **200 ms** | 2 (2) → 2 (2) |
| 30 | Side bend — leans forward mid-rep 2 | never → **33 ms** | never → **133 ms** | none (2) → 2 (2) |
| 15 | Squat — knees cave in from mid-descent of rep 2 | 533 ms → **67 ms** | 533 ms → **67 ms** | 2 (2) → 2 (2) |
| 15 | Squat — rep 2 too shallow (cue at the turnaround) *(event)* | never → **333 ms** | never → **333 ms** | none (2) → 2 (2) |
| 15 | Curl — elbows drift forward on the way up, rep 1 | 400 ms → **67 ms** | 400 ms → **133 ms** | 1 (1) → 1 (1) |
| 15 | Curl — starts with elbows already forward *(event)* | never → **467 ms** | never → **533 ms** | none (1) → 1 (1) |
| 15 | Row — stands up mid-pull, rep 2 | 533 ms → **67 ms** | 533 ms → **133 ms** | 2 (2) → 2 (2) |
| 15 | Row — arms go out sideways with the hinge held, rep 2 | 333 ms → **67 ms** | 333 ms → **200 ms** | 2 (2) → 2 (2) |
| 15 | Push-up — hips sag on the way down, rep 3 | 600 ms → **67 ms** | 600 ms → **333 ms** | 3 (3) → 3 (3) |
| 15 | Deadlift — arms bend mid-rep 2 | 467 ms → **67 ms** | 467 ms → **200 ms** | 2 (2) → 2 (2) |
| 15 | Hip thrust — knees straighten mid-rep 2 | 467 ms → **67 ms** | 467 ms → **200 ms** | 2 (2) → 2 (2) |
| 15 | Side bend — leans forward mid-rep 2 | never → **67 ms** | never → **67 ms** | none (2) → 2 (2) |

Movement faults (8 cases): joint red p95 **33 ms** at 30 fps / **67 ms** at 15 fps (target
≤ 150 ms); text cue p95 **267 ms** at 30 fps / **333 ms** at 15 fps (targets 250 / 350 ms).
**Missed at 30 fps by 17 ms in one case**: a hip sag that only just passes its limit, so the
filtered value needs ~5 frames to cross it. All 10 faults are recorded in the right rep (before: 7/10).
Frame processing p95 < 1 ms. Event cases are slower by design: a short rep can only be known
at its turnaround, and a start position is judged once it has been held for 400 ms.

Near-threshold jitter (squat trunk incline held at the bottom): ±2° around the limit → never
shown, no flicker; 3° past it with a dip below every 4th frame → shown once, never hidden while
it lasts. Both at 30 and 15 fps (`tests/liveFeedbackLatency.test.mjs`).

### No new false cues, no rep-count or wrong-exercise regressions (real footage)

Live cues on genuine videos, exercise selected = exercise performed
(`ml-pipeline/fitness7/cue_probe.mjs`; before = the committed version, run on the same data):

| Exercise | Form | Form cues/min: before → after | Range cues/min (new) | Red joints/min: before → after |
|---|---|---|---|---|
| push_up | good | 1.6 → 1.9 | 0.2 | 1.1 → 2.5 |
| push_up | bad | 3.5 → 4.2 | 1.1 | 3.5 → 5.9 |
| abs | good | 1.1 → 3.0 | 0.2 | 0.9 → 6.0 |
| abs | bad | 9.1 → 20.7 | 0.2 | 4.4 → 13.4 |
| back | good | 1.1 → 2.7 | 1.0 | 0.8 → 4.0 |
| back | bad | 9.5 → 16.0 | 0.8 | 7.3 → 14.3 |
| squat | good | 0.5 → 1.4 | 0.1 | 0.5 → 1.4 |
| squat | bad | 0.8 → 2.7 | 2.7 | 0.8 → 6.0 |
| bicep_curl | good | 0.3 → 1.3 | 0.7 | 0.3 → 2.5 |
| bicep_curl | bad | 1.0 → 3.7 | 1.8 | 0.8 → 6.1 |
| deadlift | good | 0.0 → 1.5 | 1.7 | 0.0 → 3.1 |
| hip_thrust | good | 6.2 → 7.2 | 1.0 | 4.6 → 5.9 |

Form cues on good-form footage rise a little (+0.3 to +1.9 per minute). That's the price of
showing a sustained fault in ~0.2 s, not 0.3–0.6 s. The leaky evidence builds at half speed
when a value is only just past its limit, which kept this down from up to +11 per minute in the
first version. Range cues are new: they mirror the partial-range rejections that before were only
shown after the rep. On good-form footage, 1 of 12 curl reps with a range cue was still counted.
For rows it was 9 of 19, all two-arm reps where one arm stopped short and the other completed.
Red-joint blinks on good-form side bends (6/min) are mostly the shoulder-facing check on
diagonal-camera videos, where the person really is turned towards the camera.

| Check | Before | After |
|---|---|---|
| Rep counting on good-form videos (push-up / side bend / row / squat / curl) | 86.0 / 84.0 / 78.7 / 92.8 / 86.6% | 87.1 / 83.2 / 79.3 / 92.5 / 86.9% |
| False wrong-exercise alerts on genuine videos | 4.0% | 4.0% (same videos) |
| User test clips (9) | — | identical counts and reasons |
| Real switches flagged ≤ 4 s | 78.7% (named correctly 76.9%) | 79.0% (named correctly 77.7%) |
| Scenario harness | 229/235 | 230/235 |

Side bend −0.8 points and squat −0.3 points (±1 rep on a few videos, from the different
smoothing); the other three improved. In scenario 17 (the person leaves the frame for 2.4 s and
comes back mid-rep) one fewer rep is counted: before, the stale smoothed value made the
half-seen rep look like it started from standing. The filters now restart after a gap of more
than 500 ms, so a rep whose start wasn't seen isn't counted.

## Known limitations

- **Deadlift vs squat** overlap in the Kaggle deadlift data (floor pulls bend the knees a lot):
  any rule separating them rejected 17–30% of good deadlifts, so a switch from deadlift to squat
  isn't flagged. Naming picks squat when the knees bend past 95°.
- **Front-view rows:** elbow travel is foreshortened, so motion-pattern evidence is off there
  (only posture rules act) and the UI asks for a 45° turn. Rows selected while doing curls or
  side bends are caught only 35–55% of the time within 4 s.
- **Elbow flare (push-up), heel lift (squat), knee valgus (squat)** are only caught when gross:
  good reps already reach 96–107° abduction, ~10 cm heel rise, and knee-width drops of 0.13 in
  monocular pose. Valgus is judged facing the camera only.
- **Side bends** are front view only (facing ratio ≥ 0.75).
- Real-footage switching was simulated by joining two videos; true mid-set switches may look
  different. The dataset is 15 fps phone video; live runs at 30 fps.

## Reproduce

```bash
cd motionforge-frontend
npm test                                                   # unit + live-feedback latency tests
node --import ./scripts/esm-loader.mjs scripts/latency-harness.mjs --label AFTER --md ../ml-pipeline/fitness7/latency_after.md
node --import ./scripts/esm-loader.mjs scripts/simulate-movements.mjs --md ../ml-pipeline/fitness7/scenario_results.md

cd ../ml-pipeline/fitness7                                  # needs the extracted dataset (README)
node --import ./esm-loader.mjs replay_angles.mjs
../venv/Scripts/python.exe derive_specs.py                 # bands → spec_bands.json
node --import ./esm-loader.mjs calibrate_stabilizers.mjs   # per-rep check of every stabilizer
node --import ./esm-loader.mjs validate_movement.mjs && ../venv/Scripts/python.exe evaluate_movement.py
node --import ./esm-loader.mjs validate_switch.mjs
node --import ./esm-loader.mjs cue_probe.mjs AFTER          # live-cue noise on real footage
APP=<copy of the previous motionforge-frontend> node --import ./esm-loader.mjs cue_probe.mjs BEFORE
```

## Dumbbell shoulder press (added 2026-12-05)

Full results and limits: docs/shoulder-press.md. On real footage: good front 289 counted / 8 rejected,
good 45° 290 / 14; bad front 221 / 77, bad 45° 221 / 85 (elbow flare + partial range). Side view not judged.
False wrong-exercise time 0.09 s per 3-min session (worst 4.7 s). Synthetic scenarios 56/56 (separate from the 249,
which stay byte-identical). Advisory only: back arch, shrug, hips / knees.
