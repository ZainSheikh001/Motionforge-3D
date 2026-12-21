#!/usr/bin/env python3
"""
Self-test for mf_eval.py without videos or MediaPipe.

Writes synthetic landmark caches (side view, 33 MediaPipe landmarks) with
known rep counts, then you can run `analyze` / `sweep` on them:

  python make_synthetic.py --out selftest
  python mf_eval.py analyze --out selftest
  python mf_eval.py sweep   --out selftest

What's simulated per video: 5-10 full reps with varied depth and cadence,
occasional partial (shallow) reps that should NOT count, hip sag / bent-knee
form errors on some reps, rest pauses, landmark jitter, and short stretches
where the body is not detected. This only tests the counting/error logic;
it says nothing about how well MediaPipe tracks real people.
"""
import argparse
import json
from pathlib import Path

import numpy as np

L = dict(nose=0, shoulder=11, elbow=13, wrist=15, hip=23, knee=25, ankle=27)
R = dict(shoulder=12, elbow=14, wrist=16, hip=24, knee=26, ankle=28)


def rot(v, deg):
    r = np.radians(deg)
    c, s = np.cos(r), np.sin(r)
    return np.array([c * v[0] - s * v[1], s * v[0] + c * v[1]])


def unit(v):
    return v / np.linalg.norm(v)


def rep_curve(rng, rest_angle, plan, fps):
    """Per-frame target angle plus per-frame rep index (-1 = resting)."""
    angles, rep_idx = [], []
    hold = int(rng.uniform(0.8, 1.5) * fps)
    angles += [rest_angle] * hold
    rep_idx += [-1] * hold
    for k, depth in enumerate(plan):
        n = int(rng.uniform(1.4, 2.6) * fps)
        t = np.linspace(0, 1, n)
        shape = 0.5 * (1 - np.cos(2 * np.pi * t))
        angles += list(rest_angle - (rest_angle - depth) * shape)
        rep_idx += [k] * n
        pause = int(rng.uniform(0.1, 0.6) * fps)
        angles += [rest_angle] * pause
        rep_idx += [-1] * pause
    return np.array(angles), np.array(rep_idx)


def make_pushup(rng, fps):
    n_full = int(rng.integers(5, 11))
    plan, labels = [], []
    for _ in range(n_full):
        plan.append(rng.uniform(68, 96))      # some real reps only reach ~92-96
        labels.append("full")
    for _ in range(int(rng.integers(0, 3))):  # partial reps
        pos = int(rng.integers(0, len(plan) + 1))
        plan.insert(pos, rng.uniform(112, 128))
        labels.insert(pos, "partial")
    sag_reps = {i for i in range(len(plan)) if rng.random() < 0.25}
    rest = rng.uniform(165, 175)
    ang, idx = rep_curve(rng, rest, plan, fps)

    T = len(ang)
    lm = np.zeros((T, 33, 4), np.float32)
    lm[..., 3] = 0.3                          # far side poorly visible
    body = unit(np.array([1.0, 0.28]))
    for i in range(T):
        th = ang[i]
        W = np.array([0.38, 0.80])
        E = W + np.array([0, -0.14])
        S = E + 0.14 * unit(rot(np.array([0, 1.0]), -th))
        sag = idx[i] >= 0 and idx[i] in sag_reps
        spine = 155 if sag else rng.uniform(174, 179)
        H = S + 0.27 * body
        A = H + 0.42 * rot(body, (180 - spine))
        K = (H + A) / 2
        N = S + np.array([-0.08, -0.03])
        pts = dict(shoulder=S, elbow=E, wrist=W, hip=H, knee=K, ankle=A, nose=N)
        for name, j in L.items():
            lm[i, j, :2] = pts[name]
            lm[i, j, 2] = -0.05
            lm[i, j, 3] = 0.95
        for name, j in R.items():
            lm[i, j, :2] = pts[name] + 0.01
            lm[i, j, 2] = 0.05
    true = labels.count("full")
    return lm, true, dict(partial=labels.count("partial"), sag_reps=len(sag_reps))


def make_legraise(rng, fps):
    n_full = int(rng.integers(5, 11))
    plan, labels = [], []
    for _ in range(n_full):
        plan.append(rng.uniform(80, 108))     # some real reps stop around 100-108
        labels.append("full")
    for _ in range(int(rng.integers(0, 3))):
        pos = int(rng.integers(0, len(plan) + 1))
        plan.insert(pos, rng.uniform(135, 145))
        labels.insert(pos, "partial")
    bent = {i for i in range(len(plan)) if rng.random() < 0.25}
    rest = rng.uniform(165, 176)
    ang, idx = rep_curve(rng, rest, plan, fps)

    T = len(ang)
    lm = np.zeros((T, 33, 4), np.float32)
    lm[..., 3] = 0.3
    for i in range(T):
        phi = ang[i]
        H = np.array([0.55, 0.75])
        S = H + np.array([-0.30, 0.0])
        kdir = unit(rot(np.array([-1.0, 0.0]), phi))   # angle S-H-K = phi
        K = H + 0.22 * kdir
        b = 50 if (idx[i] >= 0 and idx[i] in bent) else rng.uniform(0, 8)
        A = K + 0.22 * unit(rot(kdir, b))
        E = S + np.array([0.08, 0.02])
        W = E + np.array([0.12, 0.0])
        N = S + np.array([-0.08, -0.02])
        pts = dict(shoulder=S, elbow=E, wrist=W, hip=H, knee=K, ankle=A, nose=N)
        for name, j in L.items():
            lm[i, j, :2] = pts[name]
            lm[i, j, 2] = -0.05
            lm[i, j, 3] = 0.95
        for name, j in R.items():
            lm[i, j, :2] = pts[name] + 0.01
            lm[i, j, 2] = 0.05
    true = labels.count("full")
    return lm, true, dict(partial=labels.count("partial"), bent_reps=len(bent))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="selftest")
    ap.add_argument("--n", type=int, default=30, help="videos per exercise")
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    rng = np.random.default_rng(args.seed)
    cache = Path(args.out) / "cache"
    cache.mkdir(parents=True, exist_ok=True)
    fps = 24.0
    meta = {}
    for ex, fn in [("pushup", make_pushup), ("legraise", make_legraise)]:
        for k in range(args.n):
            lm, true, info = fn(rng, fps)
            lm[..., :3] += rng.normal(0, 0.004, lm[..., :3].shape)   # tracking jitter
            if rng.random() < 0.4:                                   # body lost briefly
                s = int(rng.integers(0, len(lm) - 12))
                lm[s:s + int(rng.integers(4, 12)), :, 3] = 0.1
            key = f"synthetic_{ex}_{k:02d}"
            np.savez_compressed(cache / f"{key}.npz", lm=lm, fps=fps, width=224,
                                height=224, exercise=ex, video=f"{key}.mp4",
                                true_reps=true)
            meta[key] = dict(true_reps=true, **info)
    (Path(args.out) / "synthetic_truth.json").write_text(json.dumps(meta, indent=1))
    print(f"Wrote {2 * args.n} synthetic sequences to {cache}")


if __name__ == "__main__":
    main()
