# MotionForge 3D – push-up & leg-raise evaluation

Runs your exact browser pipeline offline on a folder of videos
(MediaPipe Pose → 3D angle formula → state machine → reps + form errors),
compares rep counts to ground truth, and tunes the thresholds.

## 1. Setup (once)

```bash
pip install mediapipe opencv-python numpy matplotlib
```

Python 3.10–3.12 recommended. The pose model (`full`, the same one the
browser uses by default) downloads automatically on first run into
`results/models/`.

## 2. Get the videos

Download the **Pushups** and **Leg Raises** sets from InfiniteRep
(https://github.com/toinfinityai/InfiniteRep → download link in the README).
Each video has a matching `.json`; keep them side by side. The rep count
labels are read from those automatically.

Put each exercise in a folder whose name says what it is:

```
data/
  pushup/      0.mp4  0.json  1.mp4  1.json ...
  leg_raise/   0.mp4  0.json ...
```

Your own recordings work too. Put them in the same kind of folders and add a
`labels.csv`:

```
video,exercise,true_reps
my_pushups_01.mp4,pushup,12
my_legraise_01.mp4,legraise,10
```

## 3. Run

```bash
# extract landmarks (slow, once) + analyse
python mf_eval.py run --videos data/ --out results/

# tune thresholds on 70% of videos, check on the other 30%
python mf_eval.py sweep --out results/

# re-analyse with the tuned thresholds
python mf_eval.py analyze --out results/ --thresholds results/best_thresholds.json
```

Useful flags: `--limit 10` (quick test), `--exercise pushup`,
`--labels labels.csv`, `--aspect-correct` (non-square video, see below),
`--model-variant heavy`.

To check the install without any videos:

```bash
python make_synthetic.py --out selftest
python mf_eval.py analyze --out selftest
python mf_eval.py sweep   --out selftest
```

## 4. What you get

| File | What it is |
|---|---|
| `summary.csv` | One row per video: predicted vs true reps, detection rate, shallow reps, form errors, depth |
| `videos/<name>_frames.csv` | Every frame: angle, spine, knee, head offset, visibility, state machine state (the per-frame "monitor") |
| `videos/<name>_reps.csv` | Every rep: duration, depth, errors (same shape as the `rep_data` table) |
| `videos/<name>.png` | Angle over time with thresholds; green = clean rep, red = rep with a form error, orange = shallow (not counted), grey = body lost |
| `best_thresholds.json` | Output of `sweep` |

The console prints, per exercise: **rep-count accuracy**
(1 − total miscounted reps / total true reps), exact-match rate, within ±1,
MAE, and the worst videos. Open the PNGs of the worst ones first.

## 5. What's checked

**Push-up** (thresholds from CLAUDE.md): elbow angle state machine
EXTENDED >160 → DESCENDING <130 → BOTTOM <90 → ASCENDING >130 → EXTENDED >160.
Errors: hip sag (shoulder-hip-ankle < 170°), head drop (|nose z − shoulder z| > 0.2),
shallow rep. An error must last 3 consecutive frames to count, which filters jitter.

**Leg raise** (new, not in CLAUDE.md yet): hip angle = shoulder-hip-knee,
≈175° lying flat, ≈90° legs vertical. DOWN >150 → RAISING <140 → TOP <100 → LOWERING >130 → DOWN >150.
Errors: bent knees (hip-knee-ankle < 150°), shallow rep.
Suggested `utils/constants.js` entry (update the numbers after `sweep`):

```js
export const LEG_RAISE = {
  DOWN_ABOVE: 150,      // hip angle, lying flat
  RAISING_BELOW: 140,
  TOP_BELOW: 100,       // rep threshold
  LOWERING_ABOVE: 130,
  KNEE_STRAIGHT_MIN: 150,
};
```

The script uses the body side facing the camera (higher landmark visibility),
and pauses counting on frames where the needed joints have visibility < 0.5,
like "MediaPipe loses body" in your failure-handling spec.

## 6. Things to know

- **InfiniteRep is 224×224 at 24 fps**, well below your 1280×720 spec.
  Accuracy on it is a lower bound. Validate on a few of your own webcam
  recordings before trusting the numbers.
- **Only copy tuned thresholds if the test accuracy improved.** A train-only
  gain is overfitting.
- **Non-square video:** MediaPipe scales x by width and y by height, which
  stretches angles. The browser code has the same issue. `--aspect-correct`
  fixes it here. If accuracy improves with it, apply the same correction in
  `angleCalculator3D.js` (multiply y by height/width).
- **Elbow flare isn't checked.** It needs a front view, and "> 0.08 units"
  in CLAUDE.md doesn't say what is measured. Side-view videos can't show it.
- The synthetic self-test only proves the counting/tuning logic. It says
  nothing about how well MediaPipe tracks real bodies.
