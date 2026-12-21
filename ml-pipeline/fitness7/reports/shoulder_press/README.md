# Shoulder press: classifier before / after (2026-12-05)

`python train_classifier_unified.py` (random forest, base+body features, depth 12,
subject-grouped 5-fold CV, seed 42). Held-out in-rep frames.

- `classifier_before.txt`: the shipped 7-class model (no press), with the per-class F1 table.
- `classifier_after.txt`: the shipped 8-class model (press added; press side view left out,
  since the press is judged front / 45° only).

| Class | Before acc / F1 | After acc / F1 |
|---|---|---|
| deadlift (hidden) | 92.9% / 0.654 | 93.0% / 0.601 |
| bent-over row (hidden) | 92.7% / 0.949 | 92.1% / 0.943 |
| bicep curl | 99.3% / 0.989 | 99.0% / 0.983 |
| side bend | 97.9% / 0.981 | 97.8% / 0.978 |
| hip thrust (hidden) | 98.3% / 0.963 | 98.1% / 0.965 |
| push-up | 99.1% / 0.993 | 98.9% / 0.993 |
| squat | 93.8% / 0.955 | 92.9% / 0.947 |
| shoulder press (new) | — | 94.8% / 0.968 (front 93.9%, 45° 95.7%) |

Drops of 0.1–0.9 points on existing classes were accepted by the project owner (option 1:
one 8-class model, no separate press model). The 249 engine scenarios stay byte-identical.
