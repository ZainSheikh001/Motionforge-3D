# Dumbbell Shoulder Press (added 2026-12-05, branch feature/shoulder-exercise)

The press replaces the **bent-over row**, which is hidden. The row's spec, checks, classifier class and backend support
are kept. Old row sessions stay in History, Analytics, calories and the injury check. The press uses the same data,
engine and pipeline as the other exercises. Engine changes are additive and press-only. The original 249 engine
scenarios are byte-identical to main.

## Data

- **Dataset:** Multi-View Raw Video Dataset of Seven Fitness Exercises (Mendeley, doi:10.17632/kgbb3yn47p.2,
  CC BY 4.0), `shoulder` folder. It has 25 subjects, filmed front / side / 45°, good and bad form, 150 videos.
  The videos are never committed.
- **Why the press:** its movement measured with the app's own angles: elbow ~85° → ~160°, wrists finish ~0.8 torso
  lengths above the shoulders, shoulder flexion ~180°. That is a dumbbell overhead press, not a lateral raise.
  It is the only upper-body exercise in the dataset that isn't in the app already. It needs dumbbells (Gym) and is a
  bodyweight-style conditioning move with light weights (Athlete).
- **Pipeline:** `derive_specs.py --only shoulder` → `rules.py shoulder` → `train_form_rules.py` →
  `calibrate_stabilizers.mjs` / `validate_movement.mjs` → `train_classifier_unified.py`. Details are in
  `ml-pipeline/fitness7/README.md` ("Dumbbell shoulder press").

## The exercise in the app

| What | Value | Source |
|---|---|---|
| Rep (per arm) | elbow ≤ 110° (dumbbells at the shoulders) → ≥ 148° overhead → back; ROM ≥ 35° | good reps: start @min p97 108°, lockout @max p3 149°, ROM p2 40° |
| Attempt gate | wrist ≥ 0.3 torso lengths above the shoulder in the top half | press reps p2 0.35; curls never above 0.11 |
| Views | **front and 45° only** (side view shows "Face the camera or stand at 45° — shoulder presses can’t be tracked side-on") | side-on the form checks don't separate good / bad (41.5 % vs 34.4 % flagged) |
| Elbow flare (rejects) | upper arm > 55° out to the side front-on, > 65° at 45°, in the pressing half | AUC 0.60; good-rep rejections 0.9 % front / 2.3 % at 45° |
| Partial range (rejects) | lockout not reached | AUC 0.61 |
| Back arch (advisory, safety) | trunk leans back > 19° from the start pose, or > 31° | AUC 0.48 → cue + score only |
| Shrug (advisory) | shoulder-to-ear gap drops > 0.23 (or below 0.13) | AUC 0.45 |
| Hips / knees still (advisory) | hips > 18°, knees > 27° from the start pose | AUC 0.50 |
| Different movement | lying back (chest up < 55°), bent over (> 45°), arm straightening downward inside a rep (`arm_down`) | — |
| Classifier | one 8-class model; press 94.8 % held-out (front 93.9 %, 45° 95.7 %), F1 0.968 | `ml-pipeline/fitness7/reports/shoulder_press/` |
| Injury regions | shoulder / elbow (elbow flare, shrug) + back (back arch) | deltoids: Saeterbakken & Fimland 2013, J Strength Cond Res 27(7):1824–31, doi:10.1519/JSC.0b013e318276b873; back: the press's own back-arch check (DESIGN CHOICE, no external source) |
| Safer alternative | offered for a paused **knee** (the press doesn't load it); never for back or shoulder | the library's rule: supported exercises that don't load the region |
| Calories | MET 3.5 (code 02054) → 6.0 (02050) by pace, like the other dumbbell exercises | 2024 Adult Compendium (Herrmann et al., J Sport Health Sci 2024;13(1):6–12); no press-specific entry |
| Key metric | elbow angle at lockout (higher is better) | the mover's extreme |
| Plans | Gym Upper: curl · **press** · push-up; Athlete B: **press** · side bend · push-up (the row's slot, same volumes) | — |
| Gamification | XP like every exercise; All-Rounder = squat, curl, push-up, side bend + press (an earlier **row** session fills the press's slot, so holders keep the badge); weekly challenge `strict_presses_25` (25 valid presses, 250 XP) | — |

## Results

- **Real footage, rep counts** (`validate_movement.mjs shoulder`):
  - good front: 289 counted / 8 rejected;
  - good 45°: 290 / 14;
  - bad front: 221 / 77 (elbow flare 49, partial 24);
  - bad 45°: 221 / 85 (flare 55, partial 30).
- **Real sessions** (`session_mismatch_probe.mjs`, 50 good clips wrapped in set-up and exit movements): 0.09 s false
  "wrong exercise" per 3-minute session (worst 4.7 s; target < 5 s). The other exercises' results are identical,
  clip by clip, to the commit before the press.
- **Synthetic scenarios** (`scripts/simulate-shoulder.mjs`): 56/56. Report in
  `ml-pipeline/fitness7/reports/shoulder_press/scenarios.md`.
- **Original 249 scenarios:** byte-identical to main.

## Known limits

- **Front / 45° only.** Side-on it isn't judged at all, and the Setup camera hint says so.
- **Elbow flare at 45°** rejects only ~18 % of the dataset's bad reps (55 of 306 attempts). The bad clips mix several
  faults, and the limit is set so good reps aren't rejected (2.3 %).
- **Advisory only:** back arch / leaning back, shrug, hips and knees moving. The data can't tell good from bad
  (AUC ≤ 0.5), so they cue and lower the rep score but don't reject a rep unless off for ≥ 50 % of it.
- **Uneven arms is not checked.** Good clips alternate arms.
- The **seated** press looks like the standing one to the checks. Hips / knees are advisory because some clips are
  seated.
- **Not run:** real webcam tests. The checklist is below.

## Engine changes (additive, press-only)

- the press spec (`movementSpecs.js`), including `nameGate.maxElbow`;
- `movementMismatch.js`: `nameGate.maxElbow` is read only for specs that set it (the press is named only if an elbow
  bent ≤ 120° in the window, so jumping jacks stay generic), plus `MOVER_JOINTS_BY_TYPE` gets the press;
- classifier: 8 classes;
- the simulator's optional `bendUp`.

No existing exercise's spec, threshold or rule changed.

## Camera checklist (by hand)

Front view and 45° view, standing 1.5–2.5 m away, full body in frame:

1. **Good reps:** 2 × 8 presses, both arms together, then 6 alternating. Expect every rep counted, no "wrong exercise".
2. **Partial reps:** stop each press at about forehead height. Expect "Rep not counted: partial range" and the cue
   "Press all the way up".
3. **Elbow flare:** press with the elbows straight out to the sides at shoulder height. Expect the arm joints red,
   "Elbows forward", and the rep rejected (elbow flare).
4. **Back arch:** lean back as you press. Expect the cue "Don’t lean back — brace your core and keep your ribs down",
   reps still counted (advisory), and a back entry in the body check.
5. **Side view:** turn side-on. Expect the hint "Face the camera or stand at 45° — shoulder presses can’t be tracked
   side-on" and no reps.
6. **Wrong exercise:** in a press session do 4 curls. Expect "wrong exercise" naming the curl, and no reps counted.
