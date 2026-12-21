"""
Extract joint angles from the labeled exercise image dataset using MediaPipe Pose,
replicating the exact same angle formulas the live app uses in angleCalculator3D.js
(same calculateAngle3D vector math, same world-landmark source), so the classifier
trains on the identical feature space the browser computes at runtime.

Outputs train_angles.csv and test_angles.csv under ml-pipeline/data/.
"""
import os
import csv
import math
import time
import cv2
import mediapipe as mp
from mediapipe.tasks.python import vision, BaseOptions

DATA_ROOT = r"D:\MotionForge-3D\ml-pipeline\data\extracted"
OUT_DIR = r"D:\MotionForge-3D\ml-pipeline\data"
MODEL_PATH = r"D:\MotionForge-3D\ml-pipeline\pose_landmarker_full.task"

CLASSES = [
    "squat", "push-up", "deadlift", "shoulder press", "hammer curl",
    "lateral raise", "barbell biceps curl", "plank", "tricep dips",
    "romanian deadlift", "leg raises", "hip thrust",
]

L = {
    "NOSE": 0, "LEFT_SHOULDER": 11, "RIGHT_SHOULDER": 12,
    "LEFT_ELBOW": 13, "RIGHT_ELBOW": 14, "LEFT_WRIST": 15, "RIGHT_WRIST": 16,
    "LEFT_HIP": 23, "RIGHT_HIP": 24, "LEFT_KNEE": 25, "RIGHT_KNEE": 26,
    "LEFT_ANKLE": 27, "RIGHT_ANKLE": 28,
}

FIELDNAMES = [
    "label", "split", "file",
    "leftKneeAngle", "rightKneeAngle", "avgKneeAngle",
    "leftHipAngle", "rightHipAngle", "avgHipAngle",
    "leftElbowAngle", "rightElbowAngle", "avgElbowAngle",
    "leftShoulderAbductionAngle", "rightShoulderAbductionAngle", "avgShoulderAbductionAngle",
    "leftShoulderElevationAngle", "rightShoulderElevationAngle", "avgShoulderElevationAngle",
    "spineAngle", "shoulderTilt", "trunkForwardLeanDeg", "hipShoulderLateralDeg",
]


class Point:
    __slots__ = ("x", "y", "z")
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z


def angle3d(a, b, c):
    """Same formula as angleCalculator3D.js's calculateAngle3D: angle at B formed by A-B-C."""
    if a is None or b is None or c is None:
        return None
    ba = (a.x - b.x, a.y - b.y, a.z - b.z)
    bc = (c.x - b.x, c.y - b.y, c.z - b.z)
    dot = ba[0] * bc[0] + ba[1] * bc[1] + ba[2] * bc[2]
    mag_ba = math.sqrt(sum(v * v for v in ba))
    mag_bc = math.sqrt(sum(v * v for v in bc))
    if mag_ba == 0 or mag_bc == 0:
        return None
    cos_angle = max(-1.0, min(1.0, dot / (mag_ba * mag_bc)))
    return math.degrees(math.acos(cos_angle))


def midpoint(a, b):
    if a is None or b is None:
        return None
    return Point((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)


def avg(*vals):
    present = [v for v in vals if v is not None]
    return round(sum(present) / len(present), 2) if present else None


def get(landmarks, name, min_vis=0.3):
    lm = landmarks[L[name]]
    if lm.visibility is not None and lm.visibility < min_vis:
        return None
    return Point(lm.x, lm.y, lm.z)


def r(v):
    return round(v, 2) if v is not None else None


def compute_angles(world_landmarks):
    lm = world_landmarks
    ls, rs = get(lm, "LEFT_SHOULDER"), get(lm, "RIGHT_SHOULDER")
    le, re_ = get(lm, "LEFT_ELBOW"), get(lm, "RIGHT_ELBOW")
    lw, rw = get(lm, "LEFT_WRIST"), get(lm, "RIGHT_WRIST")
    lh, rh = get(lm, "LEFT_HIP"), get(lm, "RIGHT_HIP")
    lk, rk = get(lm, "LEFT_KNEE"), get(lm, "RIGHT_KNEE")
    la, ra = get(lm, "LEFT_ANKLE"), get(lm, "RIGHT_ANKLE")

    shoulder_mid = midpoint(ls, rs)
    hip_mid = midpoint(lh, rh)
    knee_mid = midpoint(lk, rk)

    lka, rka = angle3d(lh, lk, la), angle3d(rh, rk, ra)
    lha, rha = angle3d(ls, lh, lk), angle3d(rs, rh, rk)
    lea, rea = angle3d(ls, le, lw), angle3d(rs, re_, rw)
    spine = angle3d(shoulder_mid, hip_mid, knee_mid)
    tilt = angle3d(ls, shoulder_mid, rs)
    lsab, rsab = angle3d(lh, ls, le), angle3d(rh, rs, re_)
    lsel, rsel = angle3d(le, ls, lh), angle3d(re_, rs, rh)

    trunk_lean = None
    if shoulder_mid is not None and hip_mid is not None:
        vy = hip_mid.y - shoulder_mid.y
        if vy > 1e-4:
            vx = shoulder_mid.x - hip_mid.x
            vz = (shoulder_mid.z or 0) - (hip_mid.z or 0)
            horiz = math.sqrt(vx * vx + vz * vz)
            trunk_lean = math.degrees(math.atan2(horiz, vy))
        else:
            trunk_lean = 45.0

    lateral = None
    if shoulder_mid is not None and hip_mid is not None:
        dx = shoulder_mid.x - hip_mid.x
        dy = hip_mid.y - shoulder_mid.y
        lateral = 45.0 if dy <= 0.001 else math.degrees(math.atan2(abs(dx), dy))

    return {
        "leftKneeAngle": r(lka), "rightKneeAngle": r(rka), "avgKneeAngle": avg(lka, rka),
        "leftHipAngle": r(lha), "rightHipAngle": r(rha), "avgHipAngle": avg(lha, rha),
        "leftElbowAngle": r(lea), "rightElbowAngle": r(rea), "avgElbowAngle": avg(lea, rea),
        "leftShoulderAbductionAngle": r(lsab), "rightShoulderAbductionAngle": r(rsab),
        "avgShoulderAbductionAngle": avg(lsab, rsab),
        "leftShoulderElevationAngle": r(lsel), "rightShoulderElevationAngle": r(rsel),
        "avgShoulderElevationAngle": avg(lsel, rsel),
        "spineAngle": r(spine), "shoulderTilt": r(tilt),
        "trunkForwardLeanDeg": r(trunk_lean), "hipShoulderLateralDeg": r(lateral),
    }


def process_split(split_dir_name, out_csv, landmarker):
    rows_written = 0
    no_pose = 0
    processed = 0
    t0 = time.time()
    with open(out_csv, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDNAMES)
        writer.writeheader()
        for cls in CLASSES:
            cls_dir = os.path.join(DATA_ROOT, split_dir_name, cls)
            if not os.path.isdir(cls_dir):
                print(f"WARNING: missing dir {cls_dir}", flush=True)
                continue
            cls_rows = 0
            for vid_folder in sorted(os.listdir(cls_dir)):
                vid_path = os.path.join(cls_dir, vid_folder)
                if not os.path.isdir(vid_path):
                    continue
                for fname in sorted(os.listdir(vid_path)):
                    if not fname.lower().endswith((".jpg", ".jpeg", ".png")):
                        continue
                    fpath = os.path.join(vid_path, fname)
                    img = cv2.imread(fpath)
                    processed += 1
                    if img is None:
                        continue
                    img_rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
                    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=img_rgb)
                    result = landmarker.detect(mp_image)
                    if not result.pose_world_landmarks:
                        no_pose += 1
                        continue
                    angles = compute_angles(result.pose_world_landmarks[0])
                    row = {"label": cls, "split": split_dir_name, "file": f"{vid_folder}/{fname}"}
                    row.update(angles)
                    writer.writerow(row)
                    rows_written += 1
                    cls_rows += 1
                    if processed % 1000 == 0:
                        elapsed = time.time() - t0
                        print(f"  [{split_dir_name}] processed {processed} images "
                              f"({rows_written} rows, {no_pose} no-pose) "
                              f"{elapsed/60:.1f} min elapsed", flush=True)
                        f.flush()
            print(f"  [{split_dir_name}] {cls}: {cls_rows} rows", flush=True)
    elapsed = time.time() - t0
    print(f"{split_dir_name}: {rows_written} rows written, {no_pose} no-pose, "
          f"{elapsed/60:.1f} min total", flush=True)


def main():
    options = vision.PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=MODEL_PATH),
        running_mode=vision.RunningMode.IMAGE,
        num_poses=1,
        min_pose_detection_confidence=0.3,
    )
    with vision.PoseLandmarker.create_from_options(options) as landmarker:
        process_split("processed-test", os.path.join(OUT_DIR, "test_angles.csv"), landmarker)
        process_split("processed-train", os.path.join(OUT_DIR, "train_angles.csv"), landmarker)


if __name__ == "__main__":
    main()
