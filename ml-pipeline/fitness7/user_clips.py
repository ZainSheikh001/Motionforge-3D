"""
Runs the user's own test clips (outside the dataset) through the same extraction, with
the HEAVY pose model that the app's file-upload mode uses (modelComplexity 2).

Clips are stored under landmarks/user/clips/ with dataset-style names
(subject_U<n>_<exercise>_good_user) so export_bin / validate_app pick them up.

  python user_clips.py
"""
from pathlib import Path

import extract_landmarks as X

DOWNLOADS = Path.home() / "Downloads"
CLIPS = {
    "U01_deadlift": "WhatsApp Video 2026-10-08 at 12.47.20 AM.mp4",
    "U02_bicep_curl": "bicep.mp4",
    "U03_bicep_curl": "bicep curllllll.mp4",
    "U04_bicep_curl": "WhatsApp Video 2026-10-10 at 12.56.01 AM.mp4",
    "U05_bicep_curl": "WhatsApp Video 2026-10-10 at 1.05.13 AM.mp4",
    "U06_bicep_curl": "WhatsApp Video 2026-10-10 at 1.08.15 AM.mp4",
    "U07_squat": "WhatsApp Video 2026-10-08 at 12.26.42 AM.mp4",
    "U08_squat": "WhatsApp Video 2026-10-07 at 11.48.50 PM.mp4",
    "U09_hip_thrust": "WhatsApp Video 2026-10-10 at 1.26.30 AM.mp4",
}


def main():
    X.MODEL_PATH = X.ROOT.parent / "pose_landmarker_heavy.task"
    X.DATASET = DOWNLOADS
    out_dir = X.OUT / "user" / "clips"
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, fname in CLIPS.items():
        subj, ex = name.split("_", 1)
        target = out_dir / f"subject_{subj}_{ex}_good_user.npz"
        if target.exists():
            continue
        X.OUT = X.ROOT / "landmarks_tmp"
        rel, n, nf, dt = X.extract(str(DOWNLOADS / fname))
        produced = (X.OUT / rel).with_suffix(".npz")
        produced.replace(target)
        print(f"{name}: {nf}/{n} frames with pose")
        X.OUT = X.ROOT / "landmarks"


if __name__ == "__main__":
    main()
