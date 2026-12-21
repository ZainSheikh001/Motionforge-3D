in-rep frames: {'deadlift': 3194, 'dumbbell_bent_over_row': 34927, 'dumbbell_bicep_curl': 33331, 'dumbbell_side_bend': 10095, 'hip_thrust': 1338, 'pushup': 23996, 'squat': 32819}
groups: {'deadlift': 129, 'dumbbell_bent_over_row': 24, 'dumbbell_bicep_curl': 25, 'dumbbell_side_bend': 25, 'hip_thrust': 55, 'pushup': 24, 'squat': 25}

base19     depth  8  min class 0.853  mean 0.932  deadlift=0.90  dumbbell_bent_over_row=0.85  dumbbell_bicep_curl=0.99  dumbbell_side_bend=0.93  hip_thrust=0.94  pushup=0.98  squat=0.93
base19     depth 10  min class 0.872  mean 0.938  deadlift=0.91  dumbbell_bent_over_row=0.87  dumbbell_bicep_curl=0.99  dumbbell_side_bend=0.94  hip_thrust=0.93  pushup=0.98  squat=0.93
base19     depth 12  min class 0.877  mean 0.941  deadlift=0.90  dumbbell_bent_over_row=0.88  dumbbell_bicep_curl=0.99  dumbbell_side_bend=0.95  hip_thrust=0.95  pushup=0.98  squat=0.94
base+body  depth  8  min class 0.920  mean 0.956  deadlift=0.92  dumbbell_bent_over_row=0.92  dumbbell_bicep_curl=0.99  dumbbell_side_bend=0.96  hip_thrust=0.98  pushup=0.99  squat=0.92
base+body  depth 10  min class 0.923  mean 0.962  deadlift=0.93  dumbbell_bent_over_row=0.92  dumbbell_bicep_curl=0.99  dumbbell_side_bend=0.98  hip_thrust=0.99  pushup=0.99  squat=0.93
base+body  depth 12  min class 0.927  mean 0.963  deadlift=0.93  dumbbell_bent_over_row=0.93  dumbbell_bicep_curl=0.99  dumbbell_side_bend=0.98  hip_thrust=0.98  pushup=0.99  squat=0.94

chosen: base+body, depth 12

Held-out accuracy by class and view (subject-grouped 5-fold CV, in-rep frames)
| Class | View | Frames | Accuracy | Most common wrong label |
|---|---|---|---|---|
| deadlift | kaggle | 3194 | 92.9% | dumbbell_bent_over_row (5%) |
| dumbbell_bent_over_row | diagonal | 13130 | 91.7% | deadlift (5%) |
| dumbbell_bent_over_row | front | 8887 | 95.0% | dumbbell_bicep_curl (2%) |
| dumbbell_bent_over_row | side | 12910 | 92.1% | squat (4%) |
| dumbbell_bicep_curl | diagonal | 11815 | 99.7% | dumbbell_bent_over_row (0%) |
| dumbbell_bicep_curl | front | 10753 | 99.9% | dumbbell_bent_over_row (0%) |
| dumbbell_bicep_curl | side | 10763 | 98.3% | squat (1%) |
| dumbbell_side_bend | front | 10095 | 97.9% | dumbbell_bent_over_row (1%) |
| hip_thrust | kaggle | 1338 | 98.3% | pushup (1%) |
| pushup | diagonal | 8310 | 99.3% | deadlift (0%) |
| pushup | front | 8616 | 99.2% | deadlift (1%) |
| pushup | side | 7070 | 98.5% | hip_thrust (1%) |
| squat | diagonal | 11218 | 92.1% | deadlift (5%) |
| squat | front | 10500 | 95.9% | deadlift (3%) |
| squat | side | 11101 | 93.4% | deadlift (6%) |

Domain check (held-out predictions)
  video dumbbell_bent_over_row   → deadlift 3.6%  hip_thrust 0.0%
  video dumbbell_bicep_curl      → deadlift 0.0%  hip_thrust 0.0%
  video squat                    → deadlift 4.6%  hip_thrust 0.0%
  kaggle deadlift                → any video class 7.0%  ({'dumbbell_bent_over_row': 172, 'squat': 33, 'pushup': 15})
  kaggle hip_thrust              → any video class 1.7%  ({'pushup': 16, 'dumbbell_bent_over_row': 4, 'squat': 2})
wrote 5 fold models to cv_models/ (209 subjects)

classes: ['deadlift', 'dumbbell_bent_over_row', 'dumbbell_bicep_curl', 'dumbbell_side_bend', 'hip_thrust', 'pushup', 'squat']
wrote exerciseClassifierModel.json (2295 KB)
