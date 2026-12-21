"""
Landmarks for deadlift / romanian deadlift / hip thrust from the original Kaggle frame
sequences (ml-pipeline/data/extracted/<split>/<class>/<video>/frame-*.jpg). The fitness7
dataset has no deadlift or hip thrust, so these are the only good-form sequences for
deriving those two movement specs.

Frame rate isn't recorded in the Kaggle data; KAGGLE_FPS is an assumption used only for
timestamps (band derivation uses angles, not timing).

Output: landmarks/kaggle/<class>/subject_K<nnn>_<exercise>_good_kaggle.npz
"""
import sys
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent
SRC = ROOT.parent / "data" / "extracted"
MODEL_PATH = ROOT.parent / "pose_landmarker_full.task"
OUT = ROOT / "landmarks" / "kaggle"
KAGGLE_FPS = 10.0
CLASSES = {"deadlift": "deadlift", "romanian deadlift": "deadlift", "hip thrust": "hip_thrust"}


def extract(job):
    k, folder, exercise = job
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision

    out = OUT / exercise / f"subject_K{k:03d}_{exercise}_good_kaggle.npz"
    if out.exists():
        return out.name, -1
    out.parent.mkdir(parents=True, exist_ok=True)
    opts = vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(MODEL_PATH)),
                                        running_mode=vision.RunningMode.VIDEO, num_poses=1)
    image, world, found = [], [], []
    frames = sorted(Path(folder).glob("frame-*.jpg"))
    w = h = 0
    with vision.PoseLandmarker.create_from_options(opts) as lmk:
        for i, f in enumerate(frames):
            img = cv2.imread(str(f))
            if img is None:
                continue
            h, w = img.shape[:2]
            res = lmk.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB)),
                                       int(i * 1000 / KAGGLE_FPS))
            if res.pose_landmarks:
                image.append([[p.x, p.y, p.z, p.visibility] for p in res.pose_landmarks[0]])
                world.append([[p.x, p.y, p.z, p.visibility] for p in res.pose_world_landmarks[0]])
                found.append(True)
            else:
                image.append(np.full((33, 4), np.nan)); world.append(np.full((33, 4), np.nan)); found.append(False)
    np.savez_compressed(out, image=np.asarray(image, np.float32), world=np.asarray(world, np.float32),
                        found=np.asarray(found), fps=KAGGLE_FPS, width=w, height=h)
    return out.name, len(found)


def main():
    jobs, k = [], 0
    for split in ("processed-train", "processed-test"):
        for cls, ex in CLASSES.items():
            for vid in sorted((SRC / split / cls).glob("*")):
                if vid.is_dir():
                    k += 1
                    jobs.append((k, str(vid), ex))
    print(f"{len(jobs)} sequences", flush=True)
    with Pool(9) as pool:
        for n, (name, cnt) in enumerate(pool.imap_unordered(extract, jobs), 1):
            print(f"[{n}/{len(jobs)}] {name}: {cnt} frames", flush=True)


if __name__ == "__main__":
    sys.exit(main())
