# Reference-count spot check (Part D)

The dataset has no rep labels, so Part D compares the app with an independent **reference count**
(MediaPipe heavy model + peak detection on the key joint angle, `ml-pipeline/fitness7/part_d/reference_counts.py`).
Please watch these 10 randomly chosen clips (seed 20261017) and count the reps yourself. A rep = one full
movement (side bend: each bend to either side counts). Fill in **Your count**, then tell me: the agreement % goes into the report.

| # | Clip (file) | Exercise / form / view | Reference count | Reference rep times (s, bottom / peak of each rep) | Your count | Notes |
|---|---|---|---|---|---|---|
| 1 | `push_up/good/subject_022_push_up_good_side.mp4` | pushup / good / side | 18 | 0.67, 1.67, 2.6, 3.6, 4.6, 5.53, 6.47, 7.4, 8.4, 9.27, 10.2, 11.13, 12.0, 12.93, 13.93, 14.87, 15.73, 16.8 | | |
| 2 | `squat/good/subject_020_squat_good_front.mp4` | squat / good / front | 16 | 1.53, 3.27, 5.0, 6.8, 8.73, 10.6, 12.53, 14.53, 16.6, 18.53, 20.4, 22.4, 24.4, 26.53, 28.6, 30.8 | | |
| 3 | `back/bad/subject_020_back_bad_front.mp4` | dumbbell_bent_over_row / bad / front | 10 | 4.87, 6.67, 8.6, 10.6, 12.8, 14.8, 17.07, 19.07, 23.0, 25.0 | | |
| 4 | `bicep_curl/bad/subject_003_bicep_curl_bad_front.mp4` | dumbbell_bicep_curl / bad / front | 16 | 0.67, 2.8, 4.8, 6.73, 8.67, 10.73, 12.53, 14.6, 16.47, 18.47, 20.13, 22.13, 23.8, 25.33, 27.47, 29.0 | | |
| 5 | `bicep_curl/good/subject_003_bicep_curl_good_front.mp4` | dumbbell_bicep_curl / good / front | 13 | 0.4, 2.8, 5.33, 7.53, 9.73, 12.53, 15.47, 17.4, 20.73, 22.67, 25.2, 27.87, 30.53 | | |
| 6 | `abs/good/subject_008_abs_good_front.mp4` | dumbbell_side_bend / good / front | 15 | 0.8, 2.93, 5.07, 7.2, 8.8, 10.87, 13.2, 15.0, 17.07, 19.2, 21.4, 23.47, 25.4, 27.6, 29.67 | | |
| 7 | `abs/good/subject_023_abs_good_side.mp4` | dumbbell_side_bend / good / side | 5 | 0.87, 3.33, 6.6, 9.2, 12.93 | | |
| 8 | `abs/bad/subject_003_abs_bad_diagonal.mp4` | dumbbell_side_bend / bad / diagonal | 19 | 0.73, 2.47, 4.07, 5.93, 7.6, 9.33, 11.13, 12.67, 14.6, 16.33, 18.0, 19.73, 21.6, 23.27, 25.13, 26.73, 28.67, 30.4, 32.2 | | |
| 9 | `abs/good/subject_023_abs_good_front.mp4` | dumbbell_side_bend / good / front | 12 | 1.27, 3.07, 5.13, 7.27, 9.33, 11.4, 13.4, 15.47, 17.73, 19.87, 22.13, 24.13 | | |
| 10 | `abs/bad/subject_020_abs_bad_front.mp4` | dumbbell_side_bend / bad / front | 18 | 1.0, 2.13, 3.27, 4.8, 5.67, 6.87, 8.33, 9.93, 11.13, 12.6, 13.93, 15.8, 18.73, 20.27, 22.0, 23.4, 25.27, 26.73 | | |

Dataset clips are under `A Multi-View Raw Video Dataset of Seven Fitness Ex/Dataset Exercise Quality-wise/` in the repo
folder (not in git). Team clips are in your Downloads folder.
