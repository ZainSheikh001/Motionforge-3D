### Rep counting on good-form videos (count accuracy vs reference)

| Exercise | Videos | Before | After (counted valid reps) | After (all rep attempts) |
|---|---|---|---|---|
| push_up | 72 | 87.4% | 86.4% | 90.3% |
| abs | 25 | 95.7% | 79.5% | 90.6% |
| back | 72 | 89.0% | 79.2% | 88.8% |
| squat | 75 | 94.5% | 91.3% | 95.0% |
| bicep_curl | 74 | 74.0% | 85.9% | 89.1% |

### Rejections (share of rep attempts not counted)

| Exercise | Good-form videos: rejected | Bad-form videos: rejected | Top reasons on good / bad |
|---|---|---|---|
| squat | 3.8% (37/965) | 29.0% (277/955) | partial_range 36, different_movement 1 / partial_range 261, back_moved 10, heels_lifted 4, knee_valgus 1 |
| deadlift | 0.0% (0/0) | — | — / — |
| bicep_curl | 6.3% (48/762) | 17.1% (169/989) | partial_range 40, body_swing 7, arm_swing 1 / partial_range 147, body_swing 16, arm_swing 3, shrug 2 |
| hip_thrust | 0.0% (0/0) | — | — / — |
| push_up | 4.5% (39/868) | 23.7% (131/553) | hip_sag 13, elbow_flare 10, partial_range 8, head_drop 3 / hip_pike 37, hip_sag 30, partial_range 27, elbow_flare 16 |
| abs | 12.3% (39/318) | 32.8% (101/308) | partial_range 23, legs_moved 4, over_bend 4, arm_drift 3 / partial_range 43, forward_lean 41, different_movement 6, rotated 6 |
| back | 15.0% (150/998) | 38.2% (387/1012) | partial_range 109, back_moved 16, arm_path 7, different_movement 6 / back_moved 147, partial_range 129, different_movement 69, arm_path 27 |

### False wrong-exercise alerts on genuine videos (exercise selected = exercise performed)

| Exercise | Videos | Any alert (all) | Any alert (good form) | Any alert (bad form) | Time in alert |
|---|---|---|---|---|---|
| squat | 150 | 2.0% | 0.0% | 4.0% | 0.8% |
| deadlift | 0 | nan% | nan% | — | nan% |
| bicep_curl | 149 | 0.0% | 0.0% | 0.0% | 0.0% |
| hip_thrust | 0 | nan% | nan% | — | nan% |
| push_up | 144 | 2.1% | 1.4% | 2.8% | 0.6% |
| abs | 50 | 2.0% | 0.0% | 4.0% | 0.2% |
| back | 144 | 4.9% | 1.4% | 8.3% | 2.0% |
| **all** | 637 | 2.2% | 0.6% | 3.8% | 0.8% |

### User test clips (heavy model, exercise selected = exercise performed)

| Clip | Counted | Rejected (reasons) | Alert |
|---|---|---|---|
| bicep_curl U02 | 1 | 0  | no |
| bicep_curl U03 | 1 | 0  | no |
| bicep_curl U04 | 2 | 0  | no |
| bicep_curl U05 | 2 | 0  | no |
| bicep_curl U06 | 2 | 0  | no |
| squat U07 | 2 | 0  | no |
| squat U08 | 1 | 0  | no |
