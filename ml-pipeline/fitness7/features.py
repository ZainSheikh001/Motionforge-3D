"""
Shared loading + feature helpers for the fitness7 analysis/training scripts.

Base features come from angles.csv (app's own calculateAllAngles(), replayed in Node).
A few candidate features that the app doesn't compute yet are prototyped here from the
raw landmarks; any that prove useful get ported to angleCalculator3D.js and then
re-verified through the Node replay, so what ships is always the JS version.
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
BIN = ROOT / "bin"

# Dataset folder name → app exercise key
APP_KEY = {"push_up": "pushup", "abs": "dumbbell_side_bend", "back": "dumbbell_bent_over_row",
           "squat": "squat", "bicep_curl": "dumbbell_bicep_curl"}

LS, RS, LE, RE, LW, RW, LH, RH, LK, RK, LA, RA = 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28


def load_index() -> pd.DataFrame:
    return pd.DataFrame(json.loads((BIN / "index.json").read_text()))


def load_landmarks(vid: str, frames: int) -> np.ndarray:
    return np.fromfile(BIN / f"{vid}.bin", dtype=np.float32).reshape(frames, 33, 8)


def _unit(v):
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.where(n < 1e-9, np.nan, n)


def prototype_features(lm: np.ndarray) -> dict[str, np.ndarray]:
    """Candidate features from world landmarks (cols 4:7). All per frame."""
    w = lm[:, :, 4:7].astype(np.float64)
    sh = (w[:, LS] + w[:, RS]) / 2
    hp = (w[:, LH] + w[:, RH]) / 2
    an = (w[:, LA] + w[:, RA]) / 2
    trunk = _unit(sh - hp)
    hip_axis = _unit(w[:, RH] - w[:, LH])
    sh_axis = _unit(w[:, RS] - w[:, LS])
    lat_axis = _unit(hip_axis + sh_axis)
    out = {}
    # Lateral flexion relative to the body's own left-right axis: view-independent,
    # and ~0 for pure forward bending (trunk stays perpendicular to the hip axis).
    out["trunkLateralBendDeg"] = np.degrees(np.arcsin(np.clip(np.abs(np.sum(trunk * hip_axis, -1)), 0, 1)))
    out["trunkLateralBendShDeg"] = np.degrees(np.arcsin(np.clip(np.abs(np.sum(trunk * lat_axis, -1)), 0, 1)))
    # Signed hip offset from the shoulder→ankle line, as a fraction of that line's length.
    # World y points down, so + = hip below the line (sag), − = hip above it (pike).
    line = an - sh
    L = np.linalg.norm(line, axis=-1)
    t = np.sum((hp - sh) * line, -1) / np.where(L < 1e-9, np.nan, L ** 2)
    closest = sh + t[:, None] * line
    off = hp - closest
    out["bodyLineHipOffset"] = np.sign(off[:, 1]) * np.linalg.norm(off, axis=-1) / L
    # Shoulder-hip-ankle angle (whole-body line; spineAngle in the app uses the knee).
    ba, bc = sh - hp, an - hp
    cos = np.sum(ba * bc, -1) / (np.linalg.norm(ba, axis=-1) * np.linalg.norm(bc, axis=-1))
    out["bodyLineAngle"] = np.degrees(np.arccos(np.clip(cos, -1, 1)))
    # Elbow position relative to torso along the trunk-forward axis: how far behind
    # the torso the elbows travel on a row (shoulder extension), normalised by torso length.
    fwd = _unit(np.cross(lat_axis, trunk))
    tl = np.linalg.norm(sh - hp, axis=-1)
    for side, (s, e) in {"left": (LS, LE), "right": (RS, RE)}.items():
        out[f"{side}ElbowBehindTorso"] = np.sum((w[:, e] - w[:, s]) * fwd, -1) / tl
    # Trunk incline from vertical via acos, 0 = upright, 90 = horizontal, no fallback
    # branch (the app's trunkForwardLeanDeg returns a fixed 45 when shoulders drop below
    # hip height, which is most of the time in a push-up). World y points down.
    out["trunkInclineDeg"] = np.degrees(np.arccos(np.clip(-trunk[:, 1], -1, 1)))
    # Trunk tilt decomposed against gravity into sideways vs forward components, using
    # the horizontal projection of the hip axis as "sideways". MediaPipe's hip landmarks
    # tilt with the torso during a side bend, so a purely body-relative measure cancels
    # out; gravity is the stable reference. Signed: + = toward the body's right.
    up = np.array([0.0, -1.0, 0.0])
    lat_h = np.stack([lat_axis[:, 0], np.zeros(len(lat_axis)), lat_axis[:, 2]], -1)
    lat_h = _unit(lat_h)
    fwd_h = np.cross(lat_h, up[None, :].repeat(len(lat_h), 0))
    up_c = np.sum(trunk * up, -1)
    out["trunkSideBendDeg"] = np.degrees(np.arcsin(np.clip(np.sum(trunk * lat_h, -1), -1, 1)))
    out["trunkSideBendAbsDeg"] = np.abs(out["trunkSideBendDeg"])
    out["trunkSagittalLeanDeg"] = np.degrees(np.arctan2(np.abs(np.sum(trunk * fwd_h, -1)), up_c))
    # Torso twist: angle between shoulder line and hip line (rotation about the trunk).
    out["torsoTwistDeg"] = np.degrees(np.arccos(np.clip(np.abs(np.sum(hip_axis * sh_axis, -1)), 0, 1)))
    return out


def load_frames(exercises=None) -> pd.DataFrame:
    """angles.csv joined with index metadata and prototype features."""
    idx = load_index()
    if exercises:
        idx = idx[idx.exercise.isin(exercises)]
    ang = pd.read_csv(ROOT / "angles.csv")
    ang = ang[ang.id.isin(idx.id)]
    protos = []
    for v in idx.itertuples():
        p = prototype_features(load_landmarks(v.id, v.frames))
        df = pd.DataFrame(p)
        df["id"], df["frame"] = v.id, np.arange(v.frames)
        protos.append(df)
    protos = pd.concat(protos)
    # Once a prototype has been ported to angleCalculator3D.js, the JS value wins.
    # (Python's signed trunkSideBendDeg ships in JS as trunkSideBendSignedDeg.)
    protos = protos.rename(columns={"trunkSideBendDeg": "trunkSideBendSignedDeg"})
    protos = protos.drop(columns=[c for c in protos.columns if c in ang.columns and c not in ("id", "frame")])
    out = ang.merge(protos, on=["id", "frame"], how="left")
    return out.merge(idx, on="id")
