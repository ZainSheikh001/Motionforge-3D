"""
QA Part D — independent REFERENCE rep counts (no app code involved).

MediaPipe Pose Landmarker HEAVY (model complexity 2) → own NumPy joint angles from the 3-D
world landmarks → own peak detection on the key joint angle. Nothing here imports the app's
engine (angleCalculator3D, movementSpecs, …) or the pipeline's reps.py, so the count is an
independent reference, not a re-run of the app. The dataset has no rep labels: these are
"reference counts", spot-checked by eye (docs/testing/gt-spotcheck.md).

  ml-pipeline/venv/Scripts/python ml-pipeline/fitness7/part_d/reference_counts.py [--workers 8]

Reads  : the Mendeley dataset videos (evaluation subjects) + the team clips in ~/Downloads
Writes : docs/testing/results/part-d/manifest.csv, reference_counts.csv
         docs/testing/results/part-d/tmp/heavy/*.npz (heavy landmarks; git-ignored)
Never writes into the app or the pipeline's own landmark caches.
"""
import argparse
import csv
import json
import sys
import time
from multiprocessing import Pool
from pathlib import Path

import numpy as np

FIT7 = Path(__file__).resolve().parents[1]
REPO = FIT7.parents[1]
DATASET = REPO / "A Multi-View Raw Video Dataset of Seven Fitness Ex" / "Dataset Exercise Quality-wise"
HEAVY = FIT7.parent / "pose_landmarker_heavy.task"
OUT = REPO / "docs" / "testing" / "results" / "part-d"
TMP = OUT / "tmp" / "heavy"
EVAL_SUBJECTS = ["003", "008", "020", "022", "023"]          # classifier CV fold 0
EXERCISES = {"squat": "squat", "bicep_curl": "dumbbell_bicep_curl", "push_up": "pushup",
             "back": "dumbbell_bent_over_row", "abs": "dumbbell_side_bend"}
TEAM = {  # the only footage never used to build the engine (in-scope exercises)
    "U02_bicep_curl": "bicep.mp4", "U03_bicep_curl": "bicep curllllll.mp4",
    "U04_bicep_curl": "WhatsApp Video 2026-10-10 at 12.56.01 AM.mp4",
    "U05_bicep_curl": "WhatsApp Video 2026-10-10 at 1.05.13 AM.mp4",
    "U06_bicep_curl": "WhatsApp Video 2026-10-10 at 1.08.15 AM.mp4",
    "U07_squat": "WhatsApp Video 2026-10-08 at 12.26.42 AM.mp4",
    "U08_squat": "WhatsApp Video 2026-10-07 at 11.48.50 PM.mp4",
}
L = dict(ls=11, rs=12, le=13, re=14, lw=15, rw=16, lh=23, rh=24, lk=25, rk=26, la=27, ra=28)


def manifest():
    rows = []
    for folder, key in EXERCISES.items():
        for q in ("good", "bad"):
            for v in sorted((DATASET / folder / q).glob("*.mp4")):
                parts = v.stem.split("_")             # subject_003_push_up_good_front
                subj, view = parts[1], parts[-1]
                if subj in EVAL_SUBJECTS:
                    rows.append(dict(id=v.stem, source="dataset", exercise=key, folder=folder, quality=q,
                                     view=view, subject=subj, path=str(v)))
    for name, f in TEAM.items():
        p = Path.home() / "Downloads" / f
        folder = name.split("_", 1)[1]
        rows.append(dict(id=f"team_{name}", source="team", exercise=EXERCISES[folder], folder=folder, quality="good",
                         view="user", subject=name.split("_")[0], path=str(p)))
    return rows


def extract(row):
    import cv2
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision
    out = TMP / f"{row['id']}.npz"
    if out.exists():
        return row["id"], -1, 0.0
    opts = vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(HEAVY)),
                                        running_mode=vision.RunningMode.VIDEO, num_poses=1,
                                        min_pose_detection_confidence=0.5, min_tracking_confidence=0.5)
    t0 = time.time()
    cap = cv2.VideoCapture(row["path"])
    fps = cap.get(cv2.CAP_PROP_FPS) or 15.0
    world, found = [], []
    with vision.PoseLandmarker.create_from_options(opts) as lmk:
        i = 0
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            res = lmk.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)),
                                       int(i * 1000 / fps))
            if res.pose_world_landmarks:
                world.append([[p.x, p.y, p.z, p.visibility] for p in res.pose_world_landmarks[0]])
                found.append(True)
            else:
                world.append(np.full((33, 4), np.nan))
                found.append(False)
            i += 1
    cap.release()
    np.savez_compressed(out, world=np.asarray(world, np.float32), found=np.asarray(found), fps=fps)
    return row["id"], len(found), time.time() - t0


# ── independent angles + peaks ───────────────────────────────────────────────
def angle(a, b, c):
    ba, bc = a - b, c - b
    cos = np.sum(ba * bc, -1) / (np.linalg.norm(ba, axis=-1) * np.linalg.norm(bc, axis=-1) + 1e-9)
    return np.degrees(np.arccos(np.clip(cos, -1, 1)))


def fill(x):
    x = x.copy()
    idx = np.arange(len(x))
    ok = ~np.isnan(x)
    if ok.sum() < 2:
        return x
    x[~ok] = np.interp(idx[~ok], idx[ok], x[ok])
    return x


def smooth(x, k=5):
    from scipy.ndimage import median_filter
    return median_filter(x, size=k, mode="nearest")


def peaks(sig, fps, min_prom, min_gap_s=0.7):
    from scipy.signal import find_peaks
    rng = np.nanpercentile(sig, 95) - np.nanpercentile(sig, 5)
    p, _ = find_peaks(sig, prominence=max(0.35 * rng, min_prom), distance=max(1, int(min_gap_s * fps)))
    return p


def merge(times, window=0.5):
    out = []
    for t in sorted(times):
        if not out or t - out[-1] > window:
            out.append(t)
    return out


def signals(w):
    P = {k: w[:, i, :3] for k, i in L.items()}
    vis = {k: w[:, i, 3] for k, i in L.items()}
    knee = (angle(P["lh"], P["lk"], P["la"]) + angle(P["rh"], P["rk"], P["ra"])) / 2
    el_l, el_r = angle(P["ls"], P["le"], P["lw"]), angle(P["rs"], P["re"], P["rw"])
    sh, hp = (P["ls"] + P["rs"]) / 2, (P["lh"] + P["rh"]) / 2
    trunk = sh - hp
    hx = P["rh"] - P["lh"]
    hx = hx / (np.linalg.norm(hx, axis=-1, keepdims=True) + 1e-9)
    lean = np.degrees(np.arctan2(np.sum(trunk * hx, -1), -trunk[:, 1]))     # world y points down
    return dict(knee=knee, el_l=el_l, el_r=el_r, el=(el_l + el_r) / 2, lean=lean,
                vis_l=np.nanmean(vis["le"]), vis_r=np.nanmean(vis["re"]))


def reference(row):
    d = np.load(TMP / f"{row['id']}.npz")
    w, fps = d["world"], float(d["fps"])
    if np.isnan(w[:, 0, 0]).all():
        return dict(ref_count=0, peak_times="[]", signal="none", frames=len(w), fps=fps, pose_frames=0)
    s = signals(w)
    ex = row["exercise"]
    if ex == "squat":
        times, sig = list(peaks(-smooth(fill(s["knee"])), fps, 15) / fps), "knee angle (min)"
    elif ex == "pushup":
        times, sig = list(peaks(-smooth(fill(s["el"])), fps, 12) / fps), "elbow angle (min)"
    elif ex in ("dumbbell_bicep_curl", "dumbbell_bent_over_row"):
        prom = 25 if ex == "dumbbell_bicep_curl" else 15
        arms = [a for a, v in (("el_l", s["vis_l"]), ("el_r", s["vis_r"])) if v >= 0.5] or ["el_l", "el_r"]
        times = merge([t for a in arms for t in peaks(-smooth(fill(s[a])), fps, prom) / fps])
        sig = f"elbow angle (min) per arm {arms}, merged within 0.5 s"
    else:   # side bend: each bend to either side is one rep
        x = smooth(fill(s["lean"]))
        times, sig = list(peaks(np.abs(x - np.nanmedian(x)), fps, 4, 0.6) / fps), "|trunk side lean| (max)"
    return dict(ref_count=len(times), peak_times=json.dumps([round(float(t), 2) for t in times]), signal=sig,
                frames=len(w), fps=round(fps, 3), pose_frames=int(d["found"].sum()))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()
    TMP.mkdir(parents=True, exist_ok=True)
    rows = manifest()
    with (OUT / "manifest.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print(f"{len(rows)} clips ({sum(r['source'] == 'team' for r in rows)} team), {args.workers} workers", flush=True)
    t0 = time.time()
    with Pool(args.workers) as pool:
        for k, (cid, n, dt) in enumerate(pool.imap_unordered(extract, rows), 1):
            print(f"[{k}/{len(rows)}] {cid}: {'cached' if n < 0 else f'{n} frames, {dt:.0f}s'} ({(time.time() - t0) / 60:.1f} min)", flush=True)
    out = []
    for r in rows:
        out.append({**{k: r[k] for k in ("id", "source", "exercise", "quality", "view", "subject")}, **reference(r)})
    with (OUT / "reference_counts.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(out[0]))
        w.writeheader()
        w.writerows(out)
    print(f"wrote reference_counts.csv ({len(out)} clips) in {(time.time() - t0) / 60:.1f} min")


if __name__ == "__main__":
    sys.exit(main())
