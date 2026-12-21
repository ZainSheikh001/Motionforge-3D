# Exercise engine regression investigation (15 Oct)

Reported failures:
- **A.** Row and curl: shallow reps counted as valid.
- **B.** Curl and push-up: correct form flagged.
- **C.** Push-up: "This looks like Bent-over Dumbbell Row" during push-ups, and it stays.
- **D.** After a shallow rep, the error keeps showing at the start position.
- **E.** Side bend: run the same checks.

The user's own clips folder (`my_clips/`) was not present. User clips available: the earlier ones from `user_clips.py`, which are 5 curls and 2 squats (+ deadlift and hip thrust, not selectable).

## Step 1: is it a regression?

**Known-good engine: `d87daed`.** This is the last commit before the 14 Oct engine changes (`acad1a0`), the 15 Oct attempt gate and engagement rules (`b850860`), and the form-check decisions (`4ecc619`). `git log` shows that the engine files (`movementValidator`, `movementMismatch`, `movementSession`, `movementSpecs`) last changed before that in `b05e1d7`.

**Method.** Both engines ran the same inputs through the same scripts. The known-good copy is a detached worktree; the HEAD scripts were copied into it.
- `regression_probe.mjs` (new). Run with `APP=<engine copy>`. It feeds every case through the app's own `createMovementSession` + classifier and covers:
  - synthetic "6 full + 3 partial" for each exercise, every view, both-arm and alternating;
  - push-up plank hold;
  - curl selected while doing squats;
  - every dataset clip (good + bad, all views) and the user clips.
- `depth_sweep.mjs` (new): the verdict for one rep at each depth from 30% to 100%.
- `simulate-movements.mjs`: the 249 scenarios.
- `form_check_audit.mjs`: false-flag rate per check per view on dataset good-form reps.

**Results:**
- 249 scenarios: 249/249 pass on both engines.
- Form-check audit: every check is ≤ 5% on good form at HEAD. The known-good engine had two above 5% (row `forearm_path` front 9.4%, `elbow_wide` front 5.9%).

Full tables: `ml-pipeline/fitness7/regression_step1_tables.md` (raw JSON next to it).

### Finding per failure

**A. Shallow reps counted: not caused by the recent commits.** `depth_sweep.mjs` gives the same verdict on both engines at every depth, for every exercise and view. The causes are older (11 Oct redesign) and show up in both engines:
1. **Partial reps are silently dropped, not rejected.**
   - The "wobble" rule in `finishRep` measures travel from the start BAND (curl 140°), not from the rep's own start pose (about 165°).
   - So a curl from 165° to 125° (40° of movement) is treated as a wobble and never logged: no "Rep not counted: partial range".
   - Synthetic 6 full + 3 partial: squat, curl and push-up reject 1 of 3 partials and drop 2; row drops 3 of 3; side bend drops 3 of 3.
   - The attempt gate changes nothing here: same counts with or without it.
2. **The end bands are lenient by construction (p97 of good-form turnaround).** Row needs 138° (a full row reaches about 85°); curl needs 112° (a full curl about 77°). A rep two-thirds of the way down counts as valid.
   - The personal-range rule rejects only reps below 50% of the user's own range (`PERSONAL_PARTIAL_FRACTION` 0.5).
   - For curls and rows done with both arms, one arm reaching the end is enough. Side-on, the far arm is occluded.

**B. Correct form flagged.**
- Dataset good-form reps with a form flag, HEAD vs known-good:

  | exercise | HEAD | known-good |
  |---|---|---|
  | squat | 2.0% | 2.5% |
  | curl | 3.1% | 4.6% |
  | push-up | 0.0% | 0.8% |
  | side bend | 0.0% | 2.7% |
  | row | 2.7% | 0.7% |

- Row is higher only because of the agreed front-view advisory decision: those reps now count, with a cue.
- On the user's own curl clips, 5 of 8 valid reps are flagged on BOTH engines (shrug, hips/knees moving, elbow drift). That is real, but not a regression.
- The push-up false flags could not be reproduced without the user's push-up clips.

**C. Push-up called a row: not caused by the recent commits.**
- The row validator accepts real push-ups as valid rows on both engines: 17 reps in 4 good side-view clips, 21 in bad side-view clips, 9 diagonal.
- The row naming envelope (trunk incline 5–122°) includes a plank.
- The row's `plank_position` pattern needs hips > 165°, and real side-on push-ups often read lower.
- HEAD has less push-up mismatch than known-good: 0.1 s vs 5.8 s on good clips, 11.4 s vs 35.8 s on bad.

**D. Error stays at the start position: not a regression.**
- The "go further" cue is held for `RANGE_CUE_MS` (1.5 s) from the turnaround, so it is still shown about 2 s after the user is back at the start. This is the same on both engines.
- On real good-form footage, carry-over at the start is lower at HEAD for squat (45 vs 268 ms per minute) and about equal for the others.

**E. Side bend.** Same verdicts on both engines; partial bends are dropped (as in A1); no false flags at HEAD.

**What the recent commits did change (all improvements or agreed decisions):**
- false-mismatch time went down on every exercise;
- push-up synthetic reps are no longer rejected as "different movement";
- row front-view reps that only had an elbow-path cue now count.

Nothing was made worse on these measures, so nothing is reverted. The fixes target the older causes above.

## Step 2: fixes (commit c50ee4b)

These are engine-only changes (`movementValidator`, `movementSpecs`, `movementMismatch`, `constants`). Nothing outside the engine changed.

1. **A: partial reps are always rejected, never silently dropped.**
   - A rep that leaves the start band and misses the end band is now `partial_range`.
   - Travel is measured from the REAL start pose: the most start-ward mover value while at the start. The median baseline already includes the start of the descent (a squat from 175° read as about 151°).
   - It is a wobble (not logged) only if it travelled less than 0.75 × minRom (`WOBBLE_ROM_FRACTION`), or it is a twitch that misses the end band in under 500 ms (`PARTIAL_MIN_MS`). On good-form row footage, resting-arm twitches last 270–400 ms; 95% of valid reps take 400 ms or more.
   - The attempt gate is also sampled from the real start pose.
2. **D: errors clear at the start pose.** When the user is back at the start, the rep's "go further" cue is resolved (it used to stay up to 1.5 s after the turnaround).
3. **B: a form error is recorded for a rep only once clearly past its limit.**
   - "Clearly past" means ≥ 15% over the limit, the same threshold as a red joint. Safety checks still count at the limit.
   - The user's correct curls flagged shrug at 1.06× and elbow drift at 1.13×.
   - Accept/reject is unchanged.
4. **C: posture gates, from `legInclineDeg`** (hip → ankle line from vertical). Real rows stay ≤ 30° (p99); real push-ups ≥ 46° (p1).
   - A row is now a different movement when the legs are prone (`prone_legs`). The row validator used to accept 47 real push-up reps; now it accepts 0.
   - Names: "row" only with standing support, "push-up" only when prone. With legs not visible, "row" is not named while the torso is horizontal.

## Step 3: proof

**New tests.** `tests/regressionOct15.test.mjs`, 23 tests:
- 6 full + 3 partial for every exercise, view and arm mode;
- push-up held in the plank;
- row validator on push-ups;
- curl selected while doing squats;
- a twitch.

19 of them fail on the pre-fix engine.

**Test runs:**

| check | result |
|---|---|
| frontend tests | 156/156 |
| backend tests | 67/67 |
| 249 scenarios | 249/249 |
| form audit | max 4.6% good-form false flags, no check above 5% |
| session mismatch probe | equal or lower than HEAD-before for every exercise; push-up 2.63 s per 3 min (was 2.86 s) |

**Real-footage switches.** Same or better on 17 of 20 pairs. Row → push-up is caught within 4 s in 64% of clips (was 50%), with 0 reps counted after the switch (was 18). Three pairs dip slightly: push-up → side bend 46 → 43%, push-up → curl 62 → 61%, and row → side bend counts 1 more rep after the switch.

Full tables (known-good vs HEAD-before vs fixed): `ml-pipeline/fitness7/regression_final_tables.md`.

### Where fixed is worse than known-good, and why

- **False partial rejections on good-form footage:** row 58 vs 54 (72 clips), push-up 7 vs 4, side bend 9 vs 3. This is the cost of never dropping a real partial rep silently.
- **Row form flags 1.8% vs 0.7%:** the agreed front-view advisory decision. Those reps now count, with a cue.
- **Bad-form sensitivity is lower for checks whose bad-form hits were only just over the limit:**

  | check | before | after |
  |---|---|---|
  | side bend `arm_drift` | 10.9% | 3.6% |
  | side bend `over_bend` | 8.6% | 2.9% |
  | push-up `elbow_flare` front | 5.0% | 0.5% |

  This is the cost of the B fix.
- **Side bend's shallowest partial in the probe is still treated as a wobble.** It reaches only 9.4°, just past the 8° start band, for less than 0.5 s.

### Still open (needs a decision)

**Shallow reps that reach the end band still count.** The end bands are p97 of good-form turnaround: row 138° (a full row reaches about 85°), curl 112° (a full curl about 77°). A row to about 120° is valid by the spec. Tightening the bands would reject more than 5% of good-form dataset reps. The alternative is the personal-range rule: `PERSONAL_PARTIAL_FRACTION` is 0.5, so a rep is partial below 50% of the user's own range. Raising it is a one-constant change, but it changes behaviour for every exercise, so it was not made without approval.

### Manual retest

The user's new clips (`my_clips/`) were not present, so the live cases (B on push-ups, C on webcam) are verified only on dataset and synthetic footage. Retest live with:
- 6 full + 3 half reps for row and curl;
- push-ups held in the plank, front-on and side-on;
- a shallow rep, then back to the start (the cue should be gone within about 0.3 s).
