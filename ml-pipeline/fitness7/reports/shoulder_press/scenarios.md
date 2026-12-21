| Metric | Result | Target met |
|---|---|---|
| False rejections on good-form reps (target ≤ 5%) | 0.0% | yes |
| Faulty reps not counted (target ≥ 80%) | 100.0% | yes |
| Switch detected within 4 s (target ≥ 90%) | 100.0% (8/8) | yes |
| Switch named correctly | 50.0% (4/8) | yes |
| False mismatch on genuine sessions (target ≤ 2%) | 0.0% (0/27) | yes |

Press scenario checks passed: **56/56**

| Group | Scenario | Expected | Got | Pass |
|---|---|---|---|---|
| A good reps | clean, front | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | slow (6 s reps), front | 3 valid, no mismatch | 3 valid, 0 rejected | ✓ |
| A good reps | fast (1 s reps), front | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | pause at the top, front | 3 valid, no mismatch | 3 valid, 0 rejected | ✓ |
| A good reps | pause at the shoulders, front | 3 valid, no mismatch | 3 valid, 0 rejected | ✓ |
| A good reps | mirrored camera, front | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | low FPS (15), front | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | very low FPS (12, +5° widening), front | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | noisy landmarks (±1 cm), front | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | alternating arms (6 = 3 per arm), front | 6 valid, no mismatch | 6 valid, 0 rejected | ✓ |
| A good reps | single arm (left), front | 4 valid, no mismatch | 4 valid, 0 rejected | ✓ |
| A good reps | single arm (right), front | 4 valid, no mismatch | 4 valid, 0 rejected | ✓ |
| A good reps | clean, 45° | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | slow (6 s reps), 45° | 3 valid, no mismatch | 3 valid, 0 rejected | ✓ |
| A good reps | fast (1 s reps), 45° | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | pause at the top, 45° | 3 valid, no mismatch | 3 valid, 0 rejected | ✓ |
| A good reps | pause at the shoulders, 45° | 3 valid, no mismatch | 3 valid, 0 rejected | ✓ |
| A good reps | mirrored camera, 45° | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | low FPS (15), 45° | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | very low FPS (12, +5° widening), 45° | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | noisy landmarks (±1 cm), 45° | 5 valid, no mismatch | 5 valid, 0 rejected | ✓ |
| A good reps | alternating arms (6 = 3 per arm), 45° | 6 valid, no mismatch | 6 valid, 0 rejected | ✓ |
| A good reps | single arm (left), 45° | 4 valid, no mismatch | 4 valid, 0 rejected | ✓ |
| A good reps | single arm (right), 45° | 4 valid, no mismatch | 4 valid, 0 rejected | ✓ |
| B side view | clean reps filmed side-on | camera hint shown, 0 reps | 0 reps, message: "Face the camera or stand at 45° — shoulder presses can’t be tracked side-on" | ✓ |
| C faults | partial range (half reps after 2 full), front | partial_range, none counted | 0 counted, 5 rejected (partial_range) | ✓ |
| C faults | elbows flaring out wide, front | elbow_flare, none counted | 0 counted, 5 rejected (elbow_flare) | ✓ |
| C faults | leaning back / back arch (advisory), front | back_arch recorded on every rep (advisory: cue + score, rep may count) | 0 counted (5/5 with back_arch recorded), 5 rejected | ✓ |
| C faults | shrugging (advisory), front | shrug recorded on every rep (advisory: cue + score, rep may count) | 0 counted (5/5 with shrug recorded), 5 rejected | ✓ |
| C faults | driving with the legs (advisory), front | knees_moving recorded on every rep (advisory: cue + score, rep may count) | 0 counted (5/5 with knees_moving recorded), 5 rejected | ✓ |
| C faults | partial range (half reps after 2 full), 45° | partial_range, none counted | 0 counted, 5 rejected (partial_range) | ✓ |
| C faults | elbows flaring out wide, 45° | elbow_flare, none counted | 0 counted, 5 rejected (elbow_flare) | ✓ |
| C faults | leaning back / back arch (advisory), 45° | back_arch recorded on every rep (advisory: cue + score, rep may count) | 0 counted (5/5 with back_arch recorded), 5 rejected | ✓ |
| C faults | shrugging (advisory), 45° | shrug recorded on every rep (advisory: cue + score, rep may count) | 0 counted (5/5 with shrug recorded), 5 rejected | ✓ |
| C faults | driving with the legs (advisory), 45° | knees_moving recorded on every rep (advisory: cue + score, rep may count) | 0 counted (5/5 with knees_moving recorded), 5 rejected | ✓ |
| D switch & back | dumbbell_shoulder_press → squat → dumbbell_shoulder_press | flag ≤ 4 s, none counted, clears on return | flagged 1.7 s as squat, 0 counted during, cleared, 3 counted after return | ✓ |
| D switch & back | dumbbell_shoulder_press → dumbbell_bicep_curl → dumbbell_shoulder_press | flag ≤ 4 s, none counted, clears on return | flagged 2.4 s as dumbbell_bicep_curl, 0 counted during, cleared, 3 counted after return | ✓ |
| D switch & back | dumbbell_shoulder_press → pushup → dumbbell_shoulder_press | flag ≤ 4 s, none counted, clears on return | flagged 1.7 s as pushup, 0 counted during, cleared, 3 counted after return | ✓ |
| D switch & back | dumbbell_shoulder_press → dumbbell_side_bend → dumbbell_shoulder_press | flag ≤ 4 s, none counted, clears on return | flagged 1.6 s as dumbbell_side_bend, 0 counted during, cleared, 3 counted after return | ✓ |
| D switch & back | squat → dumbbell_shoulder_press → squat | flag ≤ 4 s, none counted, clears on return | flagged 2.1 s as generic, 0 counted during, cleared, 2 counted after return | ✓ |
| D switch & back | dumbbell_bicep_curl → dumbbell_shoulder_press → dumbbell_bicep_curl | flag ≤ 4 s, none counted, clears on return | flagged 2.4 s as generic, 0 counted during, cleared, 3 counted after return | ✓ |
| D switch & back | pushup → dumbbell_shoulder_press → pushup | flag ≤ 4 s, none counted, clears on return | flagged 2.4 s as generic, 0 counted during, cleared, 2 counted after return | ✓ |
| D switch & back | dumbbell_side_bend → dumbbell_shoulder_press → dumbbell_side_bend | flag ≤ 4 s, none counted, clears on return | flagged 3.1 s as generic, 0 counted during, cleared, 2 counted after return | ✓ |
| E no reps during a mismatch | dumbbell_shoulder_press → squat | flagged; 0 counted while active or since its evidence began | 1 episode(s), 0 counted while active, 0 counted in evidence/active span | ✓ |
| E no reps during a mismatch | dumbbell_shoulder_press → arm_wave | flagged; 0 counted while active or since its evidence began | 1 episode(s), 0 counted while active, 0 counted in evidence/active span | ✓ |
| F other movements | dumbbell_shoulder_press + front_raise | none counted | flagged as generic, 0 counted | ✓ |
| F other movements | dumbbell_shoulder_press + lateral_raise | none counted | flagged as generic, 0 counted | ✓ |
| F other movements | dumbbell_shoulder_press + leg_raise | none counted | flagged as generic, 0 counted | ✓ |
| F other movements | dumbbell_shoulder_press + jumping_jack | none counted | flagged as generic, 0 counted | ✓ |
| F other movements | dumbbell_shoulder_press + arm_wave | none counted | flagged as dumbbell_bicep_curl, 0 counted | ✓ |
| F other movements | dumbbell_shoulder_press + walk | none counted | flagged as generic, 0 counted | ✓ |
| G not exercising | stand | no mismatch, no reps | 0 reps, no mismatch | ✓ |
| G not exercising | rest | no mismatch, no reps | 0 reps, no mismatch | ✓ |
| G not exercising | camera adjust | no mismatch, no reps | 0 reps, no mismatch | ✓ |
| H out of frame | arms cut off | paused + "move into frame", no reps, nothing green | 0 reps, message: "Move so your arms is visible", no green | ✓ |
| H out of frame | leaves mid-set and returns | ≤ 6 reps, no phantom reps | 4 valid, 0 rejected | ✓ |
