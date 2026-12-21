# Pose Trainer

Real-time exercise feedback demo powered by MediaPipe Pose and OpenCV.
Loads exercise definitions from `exercises.json`, computes joint angles at
30 FPS, colours joints green (within tolerance) or red (off-target), counts
reps on every closed→open cycle, and shows correction cues when the pose
deviates from the expected phase.

## Quick Start

```bash
cd pose_trainer
pip install -r requirements.txt
python pose_trainer.py --exercise squats
```

Press **ESC** or **Q** to quit.

## Options

| Flag          | Default   | Description                              |
|---------------|-----------|------------------------------------------|
| `--exercise`  | `squats`  | Exercise id from `exercises.json`        |
| `--cam`       | `0`       | Webcam index                             |
| `--list`      | —         | Print all available exercises and exit   |

```bash
python pose_trainer.py --list
python pose_trainer.py --exercise jumping_jacks
python pose_trainer.py --exercise high_knees --cam 1
```

## Available Exercises

| ID                 | Name                  | Goal tags                        |
|--------------------|-----------------------|----------------------------------|
| squats             | Squats                | strength, general_fitness        |
| lunges             | Lunges                | strength, general_fitness        |
| wall_pushups       | Wall Push-ups         | strength                         |
| plank              | Plank Hold            | strength, general_fitness        |
| jumping_jacks      | Jumping Jacks         | weight_loss, general_fitness     |
| high_knees         | High Knees            | weight_loss, general_fitness     |
| arm_circles        | Arm Circles           | flexibility, general_fitness     |
| calf_raises        | Calf Raises           | strength, flexibility            |
| marching_in_place  | Marching in Place     | weight_loss, general_fitness     |
| side_steps         | Side Steps            | weight_loss, general_fitness     |
| light_squats       | Light Squats          | strength, general_fitness        |
| hamstring_stretch  | Hamstring Stretch     | flexibility                      |
| quad_stretch       | Quad Stretch          | flexibility                      |
| chest_opener       | Chest Opener Stretch  | flexibility, general_fitness     |
| side_bend_stretch  | Side Bend Stretch     | flexibility                      |
| torso_twists       | Torso Twists          | flexibility, general_fitness     |

## How It Works

### Pipeline

```
Webcam frame
    │
    ▼
MediaPipe Pose  →  33 landmarks (x, y, visibility)
    │
    ▼
compute_angles()  →  8 joint angles via 3-point formula
    │
    ▼
score_phase()     →  compare angles to exercises.json targets ± tolerances
    │
    ▼
determine_phase() →  'open' | 'closed' | 'partial-*' | 'none'
    │
    ├── RepCounter.update()  →  closed→open cycle = +1 rep
    │
    └── draw_joints()        →  green (ok) / red (off) / yellow (untracked)
```

### Joint Map

Every joint angle is computed as the interior angle at the **vertex** (B)
of the triplet (A → B ← C):

| Joint name     | A              | B (vertex)     | C             |
|----------------|----------------|----------------|---------------|
| leftShoulder   | leftElbow      | leftShoulder   | leftHip       |
| rightShoulder  | rightElbow     | rightShoulder  | rightHip      |
| leftElbow      | leftShoulder   | leftElbow      | leftWrist     |
| rightElbow     | rightShoulder  | rightElbow     | rightWrist    |
| leftHip        | leftShoulder   | leftHip        | leftKnee      |
| rightHip       | rightShoulder  | rightHip       | rightKnee     |
| leftKnee       | leftHip        | leftKnee       | leftAnkle     |
| rightKnee      | rightHip       | rightKnee      | rightAnkle    |

### Phase Matching

A phase **fully matches** when every defined joint in that phase is within
its tolerance band. The `RepCounter` uses a 6-frame sliding window
(requiring 70 % agreement) to debounce noise before confirming a phase
change.

### Adding a New Exercise

Add a JSON object to `exercises.json`:

```json
{
  "id": "my_exercise",
  "name": "My Exercise",
  "goalTag": ["strength"],
  "defaultDurationSec": 60,
  "defaultReps": 12,
  "caloriesPerMinute": 5.0,
  "referenceAngles": {
    "phases": {
      "open":   { "minConfidence": 0.6, "jointAngles": { "leftKnee": { "target": 175, "tolerance": 20 } } },
      "closed": { "minConfidence": 0.6, "jointAngles": { "leftKnee": { "target": 90,  "tolerance": 15 } } }
    }
  },
  "cues": ["Keep your back straight", "Control the movement"]
}
```

No code changes needed — the pipeline picks it up automatically.
