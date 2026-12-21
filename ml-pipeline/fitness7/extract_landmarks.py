"""
Extract MediaPipe pose landmarks from the Multi-View Fitness Exercise dataset
(Mendeley kgbb3yn47p v2) for the exercises we're adding to the app.

Only the raw landmarks are stored here (image-space + world-space, with visibility).
Angles are computed afterwards by replaying these landmarks through the app's own
calculateAllAngles() in Node (replay_angles.mjs), so the training features are
byte-for-byte what the browser computes at runtime — no Python re-implementation
to drift out of sync.

Output: landmarks/<exercise>/<quality>/<stem>.npz with
  image  (N, 33, 4)  x, y, z, visibility   — normalised image coords
  world  (N, 33, 4)  x, y, z, visibility   — metric, hip-centred
  found  (N,)        bool, pose detected on that frame
  fps, width, height
"""
import argparse
import os
import sys
import time
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent
DATASET = ROOT.parent.parent / "A Multi-View Raw Video Dataset of Seven Fitness Ex" / "Dataset Exercise Quality-wise"
MODEL_PATH = ROOT.parent / "pose_landmarker_full.task"
OUT = ROOT / "landmarks"

# Dataset folder name → kept as-is on disk; mapped to app exercise keys in replay.
EXERCISES = ["push_up", "abs", "back"]


def extract(video_path: str) -> tuple[str, int, int, float]:
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision

    video = Path(video_path)
    rel = video.relative_to(DATASET)
    out_path = (OUT / rel).with_suffix(".npz")
    if out_path.exists():
        return str(rel), -1, -1, 0.0
    out_path.parent.mkdir(parents=True, exist_ok=True)

    options = vision.PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(MODEL_PATH)),
        running_mode=vision.RunningMode.VIDEO,
        num_poses=1,
        min_pose_detection_confidence=0.5,
        min_tracking_confidence=0.5,
    )
    t0 = time.time()
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS) or 15.0
    w, h = int(cap.get(3)), int(cap.get(4))
    image, world, found = [], [], []
    with vision.PoseLandmarker.create_from_options(options) as lmk:
        i = 0
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            res = lmk.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb),
                                       int(i * 1000 / fps))
            if res.pose_landmarks:
                image.append([[p.x, p.y, p.z, p.visibility] for p in res.pose_landmarks[0]])
                world.append([[p.x, p.y, p.z, p.visibility] for p in res.pose_world_landmarks[0]])
                found.append(True)
            else:
                image.append(np.full((33, 4), np.nan))
                world.append(np.full((33, 4), np.nan))
                found.append(False)
            i += 1
    cap.release()
    np.savez_compressed(out_path, image=np.asarray(image, np.float32),
                        world=np.asarray(world, np.float32), found=np.asarray(found),
                        fps=fps, width=w, height=h)
    return str(rel), len(found), int(np.sum(found)), time.time() - t0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--limit", type=int, default=0, help="quick test: N videos per exercise")
    ap.add_argument("--exercises", nargs="+", default=EXERCISES)
    ap.add_argument("--quality", nargs="+", default=["good", "bad"])
    args = ap.parse_args()

    videos = []
    for ex in args.exercises:
        vids = sorted(v for q in args.quality for v in (DATASET / ex / q).glob("*.mp4"))
        videos += vids[: args.limit] if args.limit else vids
    print(f"{len(videos)} videos, {args.workers} workers", flush=True)

    t0 = time.time()
    with Pool(args.workers) as pool:
        for k, (rel, n, nf, dt) in enumerate(pool.imap_unordered(extract, map(str, videos)), 1):
            msg = "cached" if n < 0 else f"{nf}/{n} frames with pose, {dt:.0f}s"
            print(f"[{k}/{len(videos)}] {rel}: {msg}  ({(time.time()-t0)/60:.1f} min)", flush=True)


if __name__ == "__main__":
    sys.exit(main())
