#!/usr/bin/env python3
"""
MotionForge 3D - offline evaluation of the push-up and leg-raise pipeline.

Mirrors the browser pipeline from CLAUDE.md:
  MediaPipe Pose (33 landmarks, x/y/z) -> 3D joint angles -> state machine
  -> rep count + form errors.

Stages
  extract : run MediaPipe on every video once, cache landmarks (.npz)
  analyze : run state machines on the cache, write per-video reports + summary
  sweep   : grid-search thresholds against ground-truth rep counts
  run     : extract + analyze

Ground truth (optional, needed for accuracy numbers)
  * InfiniteRep: a <video>.json next to each <video>.mp4 is read automatically
    (final value of the per-frame `rep_count` annotation).
  * Your own videos: a labels.csv with columns  video,exercise,true_reps

Examples
  python mf_eval.py run   --videos data/ --out results/
  python mf_eval.py sweep --out results/ --exercise pushup
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import itertools
import json
import math
import sys
import urllib.request
from dataclasses import dataclass, asdict, field
from pathlib import Path

import numpy as np

# ---------------------------------------------------------------------------
# Landmarks (same indices as utils/constants.js)
# ---------------------------------------------------------------------------
NOSE = 0
L_SHOULDER, R_SHOULDER = 11, 12
L_ELBOW, R_ELBOW = 13, 14
L_WRIST, R_WRIST = 15, 16
L_HIP, R_HIP = 23, 24
L_KNEE, R_KNEE = 25, 26
L_ANKLE, R_ANKLE = 27, 28

SIDES = {
    "left": dict(shoulder=L_SHOULDER, elbow=L_ELBOW, wrist=L_WRIST,
                 hip=L_HIP, knee=L_KNEE, ankle=L_ANKLE),
    "right": dict(shoulder=R_SHOULDER, elbow=R_ELBOW, wrist=R_WRIST,
                  hip=R_HIP, knee=R_KNEE, ankle=R_ANKLE),
}

VIDEO_EXT = {".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v"}

MODEL_URLS = {
    "lite": "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task",
    "full": "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task",
    "heavy": "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task",
}


# ---------------------------------------------------------------------------
# Thresholds. Push-up values are the ones in CLAUDE.md. Leg raise is new:
# hip angle = shoulder-hip-knee; ~175 deg lying flat, ~90 deg legs vertical.
# ---------------------------------------------------------------------------
@dataclass
class Thresholds:
    start_above: float      # resting position (EXTENDED / DOWN)
    descend_below: float    # movement started
    bottom_below: float     # rep threshold - must be crossed to count
    ascend_above: float     # coming back
    finish_above: float     # back to rest -> rep counted
    # form checks
    spine_min: float = 170.0        # push-up hip sag: shoulder-hip-ankle
    knee_min: float = 150.0         # leg raise: legs must stay straight
    head_drop_z: float = 0.2        # push-up: |nose.z - shoulder.z|
    min_visibility: float = 0.5     # below this the frame is "body lost"
    error_frames: int = 3           # consecutive frames before an error counts


DEFAULTS = {
    "pushup": Thresholds(start_above=160, descend_below=130, bottom_below=90,
                         ascend_above=130, finish_above=160),
    "legraise": Thresholds(start_above=150, descend_below=140, bottom_below=100,
                           ascend_above=130, finish_above=150),
}

STATE_NAMES = {
    "pushup": ["EXTENDED", "DESCENDING", "BOTTOM", "ASCENDING"],
    "legraise": ["DOWN", "RAISING", "TOP", "LOWERING"],
}


# ---------------------------------------------------------------------------
# Geometry - the CLAUDE.md 3D angle formula, vectorised over frames
# ---------------------------------------------------------------------------
def angle3d(a: np.ndarray, b: np.ndarray, c: np.ndarray) -> np.ndarray:
    """Angle ABC in degrees for arrays shaped (T, 3)."""
    ba = a - b
    bc = c - b
    dot = np.sum(ba * bc, axis=-1)
    mag = np.linalg.norm(ba, axis=-1) * np.linalg.norm(bc, axis=-1)
    cos = np.clip(dot / np.maximum(mag, 1e-9), -1.0, 1.0)
    return np.degrees(np.arccos(cos))


def detect_exercise(name: str) -> str | None:
    n = name.lower().replace("-", "").replace("_", "").replace(" ", "")
    if "push" in n:
        return "pushup"
    if "legraise" in n or "legrais" in n or "leglift" in n:
        return "legraise"
    return None


# ---------------------------------------------------------------------------
# Ground truth
# ---------------------------------------------------------------------------
def _collect_key(obj, key, out):
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k == key and isinstance(v, (int, float)):
                out.append(float(v))
            else:
                _collect_key(v, key, out)
    elif isinstance(obj, list):
        for v in obj:
            _collect_key(v, key, out)


def infiniterep_true_reps(json_path: Path) -> int | None:
    """InfiniteRep stores rep_count per frame as completed reps + fraction."""
    try:
        data = json.loads(json_path.read_text())
    except Exception:
        return None
    vals: list[float] = []
    _collect_key(data, "rep_count", vals)
    if not vals:
        return None
    return int(math.floor(max(vals) + 0.05))


def load_labels_csv(path: Path | None) -> dict[str, dict]:
    if not path or not path.exists():
        return {}
    out = {}
    with path.open() as f:
        for row in csv.DictReader(f):
            stem = Path(row["video"]).stem
            out[stem] = {
                "exercise": (row.get("exercise") or "").strip().lower() or None,
                "true_reps": int(row["true_reps"]) if row.get("true_reps") else None,
            }
    return out


# ---------------------------------------------------------------------------
# Stage 1: extraction
# ---------------------------------------------------------------------------
def ensure_model(variant: str, models_dir: Path) -> Path:
    models_dir.mkdir(parents=True, exist_ok=True)
    path = models_dir / f"pose_landmarker_{variant}.task"
    if not path.exists():
        print(f"Downloading MediaPipe pose model ({variant}) ...")
        try:
            urllib.request.urlretrieve(MODEL_URLS[variant], path)
        except Exception as e:
            path.unlink(missing_ok=True)
            sys.exit(f"Could not download the model: {e}\n"
                     f"Download it manually from {MODEL_URLS[variant]} "
                     f"and pass --model <path>.")
    return path


def extract_video(video: Path, model_path: Path) -> dict:
    import cv2
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions
    from mediapipe.tasks.python.vision import (PoseLandmarker,
                                               PoseLandmarkerOptions,
                                               RunningMode)

    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        raise RuntimeError(f"cannot open {video}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    options = PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(model_path)),
        running_mode=RunningMode.VIDEO,
        num_poses=1,
        min_pose_detection_confidence=0.5,
        min_pose_presence_confidence=0.5,
        min_tracking_confidence=0.5,
    )
    frames = []
    with PoseLandmarker.create_from_options(options) as landmarker:
        i = 0
        while True:
            ok, bgr = cap.read()
            if not ok:
                break
            rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            ts = int(round(i * 1000.0 / fps))
            res = landmarker.detect_for_video(image, ts)
            arr = np.zeros((33, 4), dtype=np.float32)  # x, y, z, visibility
            if res.pose_landmarks:
                for j, lm in enumerate(res.pose_landmarks[0]):
                    arr[j] = (lm.x, lm.y, lm.z, lm.visibility)
            frames.append(arr)
            i += 1
    cap.release()
    if not frames:
        raise RuntimeError(f"no frames read from {video}")
    return dict(lm=np.stack(frames), fps=float(fps), width=width, height=height)


def cmd_extract(args) -> None:
    videos_dir = Path(args.videos)
    cache = Path(args.out) / "cache"
    cache.mkdir(parents=True, exist_ok=True)
    videos = sorted(p for p in videos_dir.rglob("*") if p.suffix.lower() in VIDEO_EXT)
    if args.limit:
        videos = videos[: args.limit]
    if not videos:
        sys.exit(f"No videos found under {videos_dir}")
    model = Path(args.model) if args.model else ensure_model(args.model_variant, Path(args.out) / "models")
    labels = load_labels_csv(Path(args.labels) if args.labels else None)

    for n, video in enumerate(videos, 1):
        key = cache_key(video, videos_dir)
        target = cache / f"{key}.npz"
        if target.exists() and not args.force:
            continue
        label = labels.get(video.stem, {})
        exercise = (args.exercise or label.get("exercise")
                    or detect_exercise(str(video.relative_to(videos_dir))))
        if exercise not in DEFAULTS:
            print(f"[{n}/{len(videos)}] skip {video.name}: can't tell the exercise "
                  f"(put 'pushup' or 'legraise' in the folder/file name, or use --exercise)")
            continue
        true_reps = label.get("true_reps")
        if true_reps is None and video.with_suffix(".json").exists():
            true_reps = infiniterep_true_reps(video.with_suffix(".json"))
        print(f"[{n}/{len(videos)}] {exercise:8s} {video.name}", flush=True)
        try:
            d = extract_video(video, model)
        except Exception as e:
            print(f"   failed: {e}")
            continue
        np.savez_compressed(
            target, lm=d["lm"], fps=d["fps"], width=d["width"], height=d["height"],
            exercise=exercise, video=str(video),
            true_reps=-1 if true_reps is None else int(true_reps))


def cache_key(video: Path, root: Path) -> str:
    rel = str(video.relative_to(root))
    safe = rel.replace("/", "__").replace("\\", "__").rsplit(".", 1)[0]
    return safe


# ---------------------------------------------------------------------------
# Stage 2: analysis
# ---------------------------------------------------------------------------
@dataclass
class Signals:
    t_ms: np.ndarray
    primary: np.ndarray          # elbow (push-up) or hip (leg raise) angle
    spine: np.ndarray            # shoulder-hip-ankle
    knee: np.ndarray             # hip-knee-ankle
    head_dz: np.ndarray          # |nose.z - shoulder.z|
    visible: np.ndarray          # bool per frame
    side: str


def compute_signals(lm: np.ndarray, fps: float, width: int, height: int,
                    exercise: str, th: Thresholds, aspect_correct: bool) -> Signals:
    xyz = lm[..., :3].astype(np.float64).copy()
    vis = lm[..., 3]
    if aspect_correct and width and height:
        # MediaPipe normalises x by width and y by height; put them on one scale.
        xyz[..., 1] *= height / width

    # Use the side of the body facing the camera (higher mean visibility).
    scores = {s: vis[:, list(j.values())].mean() for s, j in SIDES.items()}
    side = max(scores, key=scores.get)
    j = SIDES[side]
    P = lambda k: xyz[:, j[k]]

    if exercise == "pushup":
        primary = angle3d(P("shoulder"), P("elbow"), P("wrist"))
        needed = ["shoulder", "elbow", "wrist", "hip", "ankle"]
    else:
        primary = angle3d(P("shoulder"), P("hip"), P("knee"))
        needed = ["shoulder", "hip", "knee", "ankle"]
    spine = angle3d(P("shoulder"), P("hip"), P("ankle"))
    knee = angle3d(P("hip"), P("knee"), P("ankle"))
    head_dz = np.abs(xyz[:, NOSE, 2] - P("shoulder")[:, 2])
    visible = vis[:, [j[k] for k in needed]].min(axis=1) >= th.min_visibility
    t_ms = np.arange(len(lm)) * 1000.0 / fps
    return Signals(t_ms, primary, spine, knee, head_dz, visible, side)


@dataclass
class Rep:
    number: int
    start_ms: float
    end_ms: float
    duration_ms: float
    depth_deg: float
    errors: list = field(default_factory=list)


def _run_flag(mask: np.ndarray, n: int) -> bool:
    """True if mask has >= n consecutive True values."""
    run = 0
    for v in mask:
        run = run + 1 if v else 0
        if run >= n:
            return True
    return False


def run_state_machine(sig: Signals, exercise: str, th: Thresholds):
    """
    Same 4-state machine as CLAUDE.md:
      REST -> (below descend) MOVING -> (below bottom) BOTTOM
           -> (above ascend) RETURNING -> (above finish) REST => rep counted
    A movement that returns to rest without crossing `bottom_below` is a
    shallow rep: not counted, logged as an error.
    Frames where the body isn't visible pause the machine (state is kept).
    """
    names = STATE_NAMES[exercise]
    REST, MOVING, BOTTOM, RETURNING = 0, 1, 2, 3
    state = None              # unknown until the user is seen at rest
    states = np.full(len(sig.primary), -1, dtype=np.int8)
    reps: list[Rep] = []
    shallow: list[Rep] = []
    rep_start = None
    depth = 999.0

    def rep_errors(i0, i1):
        sl = slice(i0, i1 + 1)
        v = sig.visible[sl]
        errs = []
        if exercise == "pushup":
            if _run_flag((sig.spine[sl] < th.spine_min) & v, th.error_frames):
                errs.append("hip_sag")
            if _run_flag((sig.head_dz[sl] > th.head_drop_z) & v, th.error_frames):
                errs.append("head_drop")
        else:
            if _run_flag((sig.knee[sl] < th.knee_min) & v, th.error_frames):
                errs.append("bent_knees")
        return errs

    for i, a in enumerate(sig.primary):
        if not sig.visible[i]:
            states[i] = -1 if state is None else state
            continue
        if state is None:
            if a > th.start_above:
                state = REST
        elif state == REST:
            if a < th.descend_below:
                state, rep_start, depth = MOVING, i, a
        elif state == MOVING:
            depth = min(depth, a)
            if a < th.bottom_below:
                state = BOTTOM
            elif a > th.finish_above:          # came back up without depth
                shallow.append(Rep(len(shallow) + 1, sig.t_ms[rep_start], sig.t_ms[i],
                                   sig.t_ms[i] - sig.t_ms[rep_start], float(depth),
                                   ["shallow_rep"]))
                state = REST
        elif state == BOTTOM:
            depth = min(depth, a)
            if a > th.ascend_above:
                state = RETURNING
        elif state == RETURNING:
            if a < th.bottom_below:            # dipped again
                state = BOTTOM
            elif a > th.finish_above:
                reps.append(Rep(len(reps) + 1, sig.t_ms[rep_start], sig.t_ms[i],
                                sig.t_ms[i] - sig.t_ms[rep_start], float(depth),
                                rep_errors(rep_start, i)))
                state = REST
        states[i] = -1 if state is None else state

    return reps, shallow, states, names


def load_cache(path: Path) -> dict:
    d = np.load(path, allow_pickle=False)
    return dict(lm=d["lm"], fps=float(d["fps"]), width=int(d["width"]),
                height=int(d["height"]), exercise=str(d["exercise"]),
                video=str(d["video"]), true_reps=int(d["true_reps"]))


def load_all(out: Path, exercise: str | None, labels: dict) -> list[tuple[str, dict]]:
    items = []
    for p in sorted((out / "cache").glob("*.npz")):
        d = load_cache(p)
        lab = labels.get(Path(d["video"]).stem) or labels.get(p.stem)
        if lab:
            if lab.get("true_reps") is not None:
                d["true_reps"] = lab["true_reps"]
            if lab.get("exercise"):
                d["exercise"] = lab["exercise"]
        if exercise and d["exercise"] != exercise:
            continue
        items.append((p.stem, d))
    return items


def thresholds_from_args(exercise: str, args) -> Thresholds:
    th = Thresholds(**asdict(DEFAULTS[exercise]))
    if getattr(args, "thresholds", None):
        over = json.loads(Path(args.thresholds).read_text())
        for k, v in over.get(exercise, over).items():
            if hasattr(th, k):
                setattr(th, k, float(v) if k != "error_frames" else int(v))
    return th


def plot_video(path: Path, sig: Signals, reps, shallow, th: Thresholds,
               exercise: str, title: str) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    t = sig.t_ms / 1000.0
    a = np.where(sig.visible, sig.primary, np.nan)
    fig, ax = plt.subplots(figsize=(11, 3.6), dpi=110)
    ax.plot(t, a, lw=1.4, color="#1A56DB",
            label="elbow angle" if exercise == "pushup" else "hip angle")
    if exercise == "pushup":
        ax.plot(t, np.where(sig.visible, sig.spine, np.nan), lw=0.9,
                color="#64748B", alpha=0.7, label="spine (hip sag check)")
    else:
        ax.plot(t, np.where(sig.visible, sig.knee, np.nan), lw=0.9,
                color="#64748B", alpha=0.7, label="knee (straight-leg check)")
    for y, c, lab in [(th.finish_above, "#10B981", "rest / finish"),
                      (th.descend_below, "#F59E0B", "movement"),
                      (th.bottom_below, "#EF4444", "rep threshold")]:
        ax.axhline(y, color=c, ls="--", lw=0.9, label=f"{lab} {y:.0f}°")
    for r in reps:
        ax.axvspan(r.start_ms / 1000, r.end_ms / 1000,
                   color="#EF4444" if r.errors else "#10B981", alpha=0.10)
        ax.text(r.end_ms / 1000, th.finish_above + 6, str(r.number),
                ha="center", fontsize=8)
    for r in shallow:
        ax.axvspan(r.start_ms / 1000, r.end_ms / 1000, color="#F59E0B", alpha=0.18)
    lost = ~sig.visible
    if lost.any():
        ax.fill_between(t, 0, 200, where=lost, color="black", alpha=0.06,
                        step="mid", label="body not visible")
    ax.set_ylim(0, 200)
    ax.set_xlabel("seconds")
    ax.set_ylabel("degrees")
    ax.set_title(title, fontsize=10)
    ax.legend(fontsize=7, loc="lower right", ncol=3)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def cmd_analyze(args) -> None:
    out = Path(args.out)
    labels = load_labels_csv(Path(args.labels) if args.labels else None)
    items = load_all(out, args.exercise, labels)
    if not items:
        sys.exit(f"No cached landmarks in {out/'cache'} - run `extract` first.")
    rep_dir = out / "videos"
    rep_dir.mkdir(parents=True, exist_ok=True)

    summary = []
    for key, d in items:
        ex = d["exercise"]
        th = thresholds_from_args(ex, args)
        sig = compute_signals(d["lm"], d["fps"], d["width"], d["height"], ex, th,
                              args.aspect_correct)
        reps, shallow, states, names = run_state_machine(sig, ex, th)

        # per-frame CSV - the "monitor every frame" view
        with (rep_dir / f"{key}_frames.csv").open("w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["frame", "t_ms", "visible", "primary_angle", "spine_angle",
                        "knee_angle", "head_dz", "state"])
            for i in range(len(sig.primary)):
                w.writerow([i, f"{sig.t_ms[i]:.1f}", int(sig.visible[i]),
                            f"{sig.primary[i]:.2f}", f"{sig.spine[i]:.2f}",
                            f"{sig.knee[i]:.2f}", f"{sig.head_dz[i]:.3f}",
                            names[states[i]] if states[i] >= 0 else "UNKNOWN"])
        # per-rep CSV - matches the rep_data table
        with (rep_dir / f"{key}_reps.csv").open("w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["rep_number", "counted", "duration_ms", "depth_degrees",
                        "errors_detected"])
            for r in reps:
                w.writerow([r.number, 1, f"{r.duration_ms:.0f}", f"{r.depth_deg:.1f}",
                            json.dumps(r.errors)])
            for r in shallow:
                w.writerow([f"s{r.number}", 0, f"{r.duration_ms:.0f}",
                            f"{r.depth_deg:.1f}", json.dumps(r.errors)])

        true = d["true_reps"] if d["true_reps"] >= 0 else None
        title = (f"{key}  |  {ex}  |  counted {len(reps)}"
                 + (f"  vs true {true}" if true is not None else "")
                 + f"  |  shallow {len(shallow)}  |  side {sig.side}")
        if not args.no_plots:
            plot_video(rep_dir / f"{key}.png", sig, reps, shallow, th, ex, title)

        err_counts = {}
        for r in reps:
            for e in r.errors:
                err_counts[e] = err_counts.get(e, 0) + 1
        summary.append(dict(
            video=key, exercise=ex, frames=len(sig.primary), fps=round(d["fps"], 2),
            resolution=f"{d['width']}x{d['height']}",
            detection_rate=round(float(sig.visible.mean()), 3),
            predicted_reps=len(reps), true_reps="" if true is None else true,
            abs_error="" if true is None else abs(len(reps) - true),
            shallow_reps=len(shallow),
            reps_with_errors=sum(1 for r in reps if r.errors),
            errors=json.dumps(err_counts),
            mean_depth=round(float(np.mean([r.depth_deg for r in reps])), 1) if reps else "",
            min_angle=round(float(np.nanmin(np.where(sig.visible, sig.primary, np.nan))), 1)
                      if sig.visible.any() else "",
        ))

    with (out / "summary.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(summary[0].keys()))
        w.writeheader()
        w.writerows(summary)
    print_report(summary, out)


def metrics(rows) -> dict | None:
    lab = [r for r in rows if r["true_reps"] != ""]
    if not lab:
        return None
    pred = np.array([r["predicted_reps"] for r in lab], dtype=float)
    true = np.array([r["true_reps"] for r in lab], dtype=float)
    err = np.abs(pred - true)
    return dict(
        videos=len(lab),
        exact=float((err == 0).mean()),
        within_1=float((err <= 1).mean()),
        mae=float(err.mean()),
        rep_accuracy=float(max(0.0, 1 - err.sum() / max(true.sum(), 1))),
    )


def print_report(summary, out: Path) -> None:
    print()
    for ex in sorted({r["exercise"] for r in summary}):
        rows = [r for r in summary if r["exercise"] == ex]
        det = np.mean([r["detection_rate"] for r in rows])
        print(f"== {ex}: {len(rows)} videos, pose detected in {det:.1%} of frames")
        m = metrics(rows)
        if m:
            print(f"   rep-count accuracy {m['rep_accuracy']:.1%} | exact {m['exact']:.1%} "
                  f"| within ±1 {m['within_1']:.1%} | MAE {m['mae']:.2f} reps "
                  f"({m['videos']} labelled videos)")
            worst = sorted((r for r in rows if r["abs_error"] != ""),
                           key=lambda r: -r["abs_error"])[:5]
            worst = [r for r in worst if r["abs_error"] > 0]
            if worst:
                print("   worst: " + ", ".join(
                    f"{r['video']} ({r['predicted_reps']} vs {r['true_reps']})" for r in worst))
        else:
            print("   no ground truth labels - add labels.csv to get accuracy")
    print(f"\nWrote {out/'summary.csv'} and per-video CSVs/plots in {out/'videos'}")


# ---------------------------------------------------------------------------
# Stage 3: threshold sweep with a hold-out split
# ---------------------------------------------------------------------------
def split_of(key: str, holdout: float) -> str:
    h = int(hashlib.md5(key.encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
    return "test" if h < holdout else "train"


def count_with(sigs, ex, th):
    return [len(run_state_machine(s, ex, th)[0]) for s in sigs]


def score(pred, true):
    err = np.abs(np.array(pred) - np.array(true))
    return 1 - err.sum() / max(np.sum(true), 1), float((err == 0).mean())


def cmd_sweep(args) -> None:
    out = Path(args.out)
    labels = load_labels_csv(Path(args.labels) if args.labels else None)
    exercises = [args.exercise] if args.exercise else ["pushup", "legraise"]
    best_all = {}
    for ex in exercises:
        items = [(k, d) for k, d in load_all(out, ex, labels) if d["true_reps"] >= 0]
        if len(items) < 4:
            print(f"== {ex}: need at least 4 labelled videos to sweep (have {len(items)})")
            continue
        base = thresholds_from_args(ex, args)
        sigs, trues, splits = [], [], []
        for k, d in items:
            sigs.append(compute_signals(d["lm"], d["fps"], d["width"], d["height"],
                                        ex, base, args.aspect_correct))
            trues.append(d["true_reps"])
            splits.append(split_of(k, args.holdout))
        tr = [i for i, s in enumerate(splits) if s == "train"]
        te = [i for i, s in enumerate(splits) if s == "test"]
        if not te:  # tiny datasets: force at least one test video
            te, tr = tr[-1:], tr[:-1]

        if ex == "pushup":
            rest = [150, 155, 160, 165]
            move = [120, 130, 140]
            bottom = [80, 85, 90, 95, 100, 105, 110]
        else:
            rest = [140, 145, 150, 155, 160]
            move = [130, 140, 150]
            bottom = [90, 95, 100, 105, 110, 115, 120]

        results = []
        for r, m, b in itertools.product(rest, move, bottom):
            if not (b < m < r):
                continue
            th = Thresholds(**{**asdict(base), "start_above": r, "finish_above": r,
                               "descend_below": m, "ascend_above": m, "bottom_below": b})
            pred = count_with([sigs[i] for i in tr], ex, th)
            acc, exact = score(pred, [trues[i] for i in tr])
            results.append((acc, exact, r, m, b))
        # ties -> stay as close as possible to the current thresholds
        results.sort(key=lambda x: (-x[0], -x[1],
                                    abs(x[4] - base.bottom_below)
                                    + abs(x[3] - base.descend_below)
                                    + abs(x[2] - base.finish_above)))

        def test_acc(r, m, b):
            th = Thresholds(**{**asdict(base), "start_above": r, "finish_above": r,
                               "descend_below": m, "ascend_above": m, "bottom_below": b})
            return score(count_with([sigs[i] for i in te], ex, th), [trues[i] for i in te])

        d_tr = score(count_with([sigs[i] for i in tr], ex, base), [trues[i] for i in tr])
        d_te = test_acc(base.finish_above, base.descend_below, base.bottom_below)
        print(f"== {ex}: {len(tr)} train / {len(te)} test videos")
        print(f"   current  rest>{base.finish_above:.0f} move<{base.descend_below:.0f} "
              f"bottom<{base.bottom_below:.0f}: train {d_tr[0]:.1%}  test {d_te[0]:.1%}")
        print("   top settings (ranked on train, checked on test):")
        for acc, exact, r, m, b in results[:5]:
            t = test_acc(r, m, b)
            print(f"     rest>{r} move<{m} bottom<{b}: train {acc:.1%} (exact {exact:.0%})"
                  f"  test {t[0]:.1%} (exact {t[1]:.0%})")
        acc, exact, r, m, b = results[0]
        t = test_acc(r, m, b)
        best_all[ex] = dict(start_above=r, finish_above=r, descend_below=m,
                            ascend_above=m, bottom_below=b,
                            train_accuracy=round(acc, 4), test_accuracy=round(t[0], 4),
                            baseline_test_accuracy=round(d_te[0], 4))

    if best_all:
        (out / "best_thresholds.json").write_text(json.dumps(best_all, indent=2))
        print(f"\nWrote {out/'best_thresholds.json'}")
        print("Only copy these into utils/constants.js if the TEST accuracy also "
              "improved - a train-only gain is overfitting.")


# ---------------------------------------------------------------------------
def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    def common(sp):
        sp.add_argument("--out", default="results", help="output folder (default results/)")
        sp.add_argument("--labels", help="labels.csv with video,exercise,true_reps")
        sp.add_argument("--exercise", choices=list(DEFAULTS),
                        help="force/limit to one exercise")
        sp.add_argument("--thresholds", help="JSON file overriding thresholds "
                        "(e.g. best_thresholds.json)")
        sp.add_argument("--aspect-correct", action="store_true",
                        help="scale y by height/width before computing angles "
                        "(fixes distortion on non-square video)")

    def ext(sp):
        sp.add_argument("--videos", required=True, help="folder with videos (searched recursively)")
        sp.add_argument("--model", help="path to a pose_landmarker .task file")
        sp.add_argument("--model-variant", default="full", choices=list(MODEL_URLS),
                        help="full matches the browser's default model")
        sp.add_argument("--limit", type=int, help="only process the first N videos")
        sp.add_argument("--force", action="store_true", help="re-extract cached videos")

    sp = sub.add_parser("extract"); common(sp); ext(sp)
    sp = sub.add_parser("analyze"); common(sp)
    sp.add_argument("--no-plots", action="store_true")
    sp = sub.add_parser("run"); common(sp); ext(sp)
    sp.add_argument("--no-plots", action="store_true")
    sp = sub.add_parser("sweep"); common(sp)
    sp.add_argument("--holdout", type=float, default=0.3,
                    help="fraction of labelled videos kept for testing (default 0.3)")

    args = p.parse_args(argv)
    if args.cmd == "extract":
        cmd_extract(args)
    elif args.cmd == "analyze":
        cmd_analyze(args)
    elif args.cmd == "run":
        cmd_extract(args)
        cmd_analyze(args)
    elif args.cmd == "sweep":
        cmd_sweep(args)


if __name__ == "__main__":
    main()
