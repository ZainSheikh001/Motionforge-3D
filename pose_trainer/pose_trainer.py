#!/usr/bin/env python3
"""
Pose Trainer — data-driven exercise feedback using MediaPipe Pose + OpenCV.

Loads exercise definitions from exercises.json, tracks joint angles in
real-time, colours joints green/red based on per-phase tolerances, counts
reps on closed→open transitions, and shows correction cues when the pose
deviates from the expected phase.

Usage:
    python pose_trainer.py --exercise squats [--cam 0]

Press ESC or Q to quit.
"""

import argparse
import json
import math
import sys
import time
from collections import deque
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np

# ── MediaPipe setup ──────────────────────────────────────────────────────────
mp_pose = mp.solutions.pose

# ── Landmark indices (MediaPipe Pose 33-point model) ─────────────────────────
LM = {
    'nose':           0,
    'leftShoulder':  11, 'rightShoulder': 12,
    'leftElbow':     13, 'rightElbow':    14,
    'leftWrist':     15, 'rightWrist':    16,
    'leftHip':       23, 'rightHip':      24,
    'leftKnee':      25, 'rightKnee':     26,
    'leftAnkle':     27, 'rightAnkle':    28,
    'leftHeel':      29, 'rightHeel':     30,
}

# ── JOINT_MAP ─────────────────────────────────────────────────────────────────
# joint_name → (landmark_A, landmark_B, landmark_C)
# Angle is measured at B (the vertex between BA and BC).
JOINT_MAP = {
    'leftShoulder':  (LM['leftElbow'],  LM['leftShoulder'],  LM['leftHip']),
    'rightShoulder': (LM['rightElbow'], LM['rightShoulder'], LM['rightHip']),
    'leftElbow':     (LM['leftShoulder'],  LM['leftElbow'],  LM['leftWrist']),
    'rightElbow':    (LM['rightShoulder'], LM['rightElbow'], LM['rightWrist']),
    'leftHip':       (LM['leftShoulder'],  LM['leftHip'],    LM['leftKnee']),
    'rightHip':      (LM['rightShoulder'], LM['rightHip'],   LM['rightKnee']),
    'leftKnee':      (LM['leftHip'],   LM['leftKnee'],  LM['leftAnkle']),
    'rightKnee':     (LM['rightHip'],  LM['rightKnee'], LM['rightAnkle']),
}

# Skeleton connections to draw background bones
SKELETON_BONES = [
    (LM['leftShoulder'],  LM['rightShoulder']),
    (LM['leftShoulder'],  LM['leftElbow']),
    (LM['leftElbow'],     LM['leftWrist']),
    (LM['rightShoulder'], LM['rightElbow']),
    (LM['rightElbow'],    LM['rightWrist']),
    (LM['leftShoulder'],  LM['leftHip']),
    (LM['rightShoulder'], LM['rightHip']),
    (LM['leftHip'],       LM['rightHip']),
    (LM['leftHip'],       LM['leftKnee']),
    (LM['leftKnee'],      LM['leftAnkle']),
    (LM['rightHip'],      LM['rightKnee']),
    (LM['rightKnee'],     LM['rightAnkle']),
]

# ── Colours (BGR) ─────────────────────────────────────────────────────────────
GREEN  = (0,   210,  80)
RED    = (50,   50, 230)
YELLOW = (30,  200, 230)
CYAN   = (200, 200,  30)
WHITE  = (240, 240, 240)
GRAY   = (120, 120, 120)
DARK   = ( 20,  20,  20)
ORANGE = ( 30, 140, 230)


# ── Maths helpers ─────────────────────────────────────────────────────────────

def angle_between(a, b, c):
    """Angle at vertex b given three 2-D (x, y) pixel points. Returns degrees."""
    ba = (a[0] - b[0], a[1] - b[1])
    bc = (c[0] - b[0], c[1] - b[1])
    dot    = ba[0] * bc[0] + ba[1] * bc[1]
    mag_ba = math.hypot(*ba)
    mag_bc = math.hypot(*bc)
    if mag_ba < 1e-6 or mag_bc < 1e-6:
        return 0.0
    cos_a = max(-1.0, min(1.0, dot / (mag_ba * mag_bc)))
    return math.degrees(math.acos(cos_a))


def lm_to_px(lm, idx, w, h):
    """Normalized landmark → (x_px, y_px)."""
    p = lm[idx]
    return int(p.x * w), int(p.y * h)


# ── Phase matching ─────────────────────────────────────────────────────────────

def score_phase(computed_angles, phase_def):
    """
    Returns (score: float [0–1], states: dict[joint → 'ok'|'off'|'missing']).
    Score = fraction of defined joints that are within tolerance.
    """
    joint_specs = phase_def.get('jointAngles', {})
    if not joint_specs:
        return 0.0, {}

    states = {}
    ok_count = 0
    for joint, spec in joint_specs.items():
        angle = computed_angles.get(joint)
        if angle is None:
            states[joint] = 'missing'
        elif abs(angle - spec['target']) <= spec['tolerance']:
            states[joint] = 'ok'
            ok_count += 1
        else:
            states[joint] = 'off'

    return ok_count / len(joint_specs), states


# ── Drawing helpers ────────────────────────────────────────────────────────────

def put_text(img, text, pos, color=WHITE, scale=0.55, thickness=1):
    """Draw text with a dark outline for readability."""
    cv2.putText(img, text, pos, cv2.FONT_HERSHEY_SIMPLEX,
                scale, DARK,  thickness + 2, cv2.LINE_AA)
    cv2.putText(img, text, pos, cv2.FONT_HERSHEY_SIMPLEX,
                scale, color, thickness,     cv2.LINE_AA)


def draw_stats_panel(img, exercise, reps, confirmed_phase, elapsed):
    """Semi-transparent stats panel in the top-left corner."""
    h, w = img.shape[:2]
    pw = min(300, w // 3)
    ph = 175
    overlay = img.copy()
    cv2.rectangle(overlay, (0, 0), (pw, ph), (15, 15, 30), -1)
    cv2.addWeighted(overlay, 0.65, img, 0.35, 0, img)
    cv2.rectangle(img, (0, 0), (pw, ph), (60, 60, 90), 1)

    put_text(img, exercise['name'],        (10, 28), YELLOW, 0.65, 2)
    mins, secs = divmod(int(elapsed), 60)
    put_text(img, f"Time  : {mins:02d}:{secs:02d}",       (10, 58), WHITE)
    put_text(img, f"Reps  : {reps}",                       (10, 82), WHITE)
    cal = elapsed / 60.0 * exercise.get('caloriesPerMinute', 5.0)
    put_text(img, f"Cal   : {cal:.1f} kcal",               (10, 106), WHITE)
    phase_color = GREEN if confirmed_phase == 'closed' else (
        CYAN if confirmed_phase == 'open' else GRAY)
    put_text(img, f"Phase : {confirmed_phase}",            (10, 130), phase_color)
    target_reps = exercise.get('defaultReps', '—')
    put_text(img, f"Target: {reps}/{target_reps} reps",    (10, 154), GRAY, 0.48)


def draw_cues(img, cues, bad_joints):
    """Show correction cues at the bottom when joints are off-target."""
    if not bad_joints or not cues:
        return
    h, w = img.shape[:2]
    y = h - 18 - len(cues) * 28
    for cue in cues:
        put_text(img, f"! {cue}", (14, y), ORANGE, 0.52, 1)
        y += 28


def draw_skeleton(img, lm, w, h):
    """Draw skeleton bones in grey behind the coloured joint dots."""
    for a, b in SKELETON_BONES:
        try:
            if lm[a].visibility > 0.3 and lm[b].visibility > 0.3:
                ax, ay = lm_to_px(lm, a, w, h)
                bx, by = lm_to_px(lm, b, w, h)
                cv2.line(img, (ax, ay), (bx, by), GRAY, 2, cv2.LINE_AA)
        except IndexError:
            pass


def draw_joints(img, lm, joint_states, computed_angles, w, h):
    """
    Draw filled circles at tracked joints coloured by state:
      GREEN  = within tolerance for current phase
      RED    = outside tolerance
      YELLOW = visible but not in the active phase spec
    Also overlays the computed angle next to each joint.
    """
    for joint, (ia, ib, ic) in JOINT_MAP.items():
        try:
            if lm[ib].visibility < 0.3:
                continue
            bx, by = lm_to_px(lm, ib, w, h)
            state = joint_states.get(joint)
            if state == 'ok':
                color = GREEN
            elif state == 'off':
                color = RED
            else:
                color = YELLOW  # visible but not part of active phase spec

            cv2.circle(img, (bx, by), 9,  color, -1)
            cv2.circle(img, (bx, by), 9,  WHITE,  1)

            # Angle label
            angle = computed_angles.get(joint)
            if angle is not None:
                label_color = GREEN if state == 'ok' else (RED if state == 'off' else GRAY)
                put_text(img, f"{angle:.0f}°", (bx + 12, by - 4), label_color, 0.40, 1)
        except IndexError:
            pass


def draw_fps(img, fps):
    h, w = img.shape[:2]
    put_text(img, f"{fps:.0f} fps", (w - 75, h - 10), GRAY, 0.45)
    put_text(img, "ESC / Q to quit", (w - 130, 20), GRAY, 0.42)


def draw_no_pose(img):
    h, w = img.shape[:2]
    put_text(img, "No pose detected — step into frame", (w // 2 - 200, h // 2),
             ORANGE, 0.65, 2)


# ── Rep counter ────────────────────────────────────────────────────────────────

class RepCounter:
    """
    Counts reps as complete closed→open cycles.
    Uses a sliding window of recent confirmed phases to debounce noise.
    """

    WINDOW = 6          # frames needed to confirm a phase
    CONFIRM_FRAC = 0.7  # fraction of window that must agree

    def __init__(self):
        self._window   = deque(maxlen=self.WINDOW)
        self._last     = None   # last confirmed phase ('open'|'closed')
        self._saw_closed = False
        self.count     = 0

    def update(self, raw_phase):
        """raw_phase: 'open' | 'closed' | 'partial-open' | 'partial-closed' | 'none'"""
        # Collapse partial labels to their base phase
        simple = raw_phase.replace('partial-', '') if raw_phase else 'none'
        self._window.append(simple)

        if len(self._window) < self.WINDOW:
            return

        counts = {}
        for p in self._window:
            counts[p] = counts.get(p, 0) + 1
        dominant, dom_count = max(counts.items(), key=lambda x: x[1])

        if dom_count / self.WINDOW < self.CONFIRM_FRAC:
            return  # not yet stable

        if dominant == self._last:
            return  # same as already confirmed

        self._last = dominant
        if dominant == 'closed':
            self._saw_closed = True
        elif dominant == 'open' and self._saw_closed:
            self.count += 1
            self._saw_closed = False

    @property
    def confirmed_phase(self):
        return self._last or 'none'


# ── Main ──────────────────────────────────────────────────────────────────────

def load_exercises(json_path: Path):
    if not json_path.exists():
        sys.exit(f"[ERROR] exercises.json not found at {json_path}")
    with json_path.open(encoding='utf-8') as f:
        exercises = json.load(f)
    return {e['id']: e for e in exercises}


def compute_angles(lm, w, h):
    """Compute all joint angles defined in JOINT_MAP. Returns {joint: degrees}."""
    angles = {}
    for joint, (ia, ib, ic) in JOINT_MAP.items():
        try:
            if (lm[ia].visibility > 0.3 and
                    lm[ib].visibility > 0.3 and
                    lm[ic].visibility > 0.3):
                a = (lm[ia].x * w, lm[ia].y * h)
                b = (lm[ib].x * w, lm[ib].y * h)
                c = (lm[ic].x * w, lm[ic].y * h)
                angles[joint] = angle_between(a, b, c)
        except IndexError:
            pass
    return angles


def determine_phase(computed, phases):
    """
    Score both phases and return:
      (raw_phase_label, joint_states, bad_joints_list)
    raw_phase_label = 'open' | 'closed' | 'partial-open' | 'partial-closed' | 'none'
    """
    open_score,   open_states   = score_phase(computed, phases.get('open',   {}))
    closed_score, closed_states = score_phase(computed, phases.get('closed', {}))

    FULL_MATCH = 1.0

    if closed_score >= FULL_MATCH and open_score < FULL_MATCH:
        phase, states = 'closed', closed_states
    elif open_score >= FULL_MATCH and closed_score < FULL_MATCH:
        phase, states = 'open',   open_states
    elif closed_score >= FULL_MATCH and open_score >= FULL_MATCH:
        # Both match (e.g. plank hold) — prefer closed
        phase, states = 'closed', closed_states
    elif closed_score > open_score:
        phase, states = 'partial-closed', closed_states
    elif open_score > closed_score:
        phase, states = 'partial-open',   open_states
    else:
        phase, states = 'none',           {}

    bad = [j for j, s in states.items() if s == 'off']
    return phase, states, bad


def main():
    parser = argparse.ArgumentParser(description='Pose Trainer — real-time exercise feedback')
    parser.add_argument('--exercise', default='squats',
                        help='Exercise id from exercises.json (default: squats)')
    parser.add_argument('--cam', type=int, default=0,
                        help='Webcam index (default: 0)')
    parser.add_argument('--list', action='store_true',
                        help='List all available exercises and exit')
    args = parser.parse_args()

    json_path = Path(__file__).parent / 'exercises.json'
    ex_map    = load_exercises(json_path)

    if args.list:
        print("Available exercises:")
        for eid, ex in ex_map.items():
            print(f"  {eid:25s}  {ex['name']}")
        sys.exit(0)

    if args.exercise not in ex_map:
        print(f"[ERROR] Unknown exercise '{args.exercise}'.")
        print(f"Available: {', '.join(ex_map)}")
        sys.exit(1)

    exercise = ex_map[args.exercise]
    phases   = exercise['referenceAngles']['phases']
    cues     = exercise.get('cues', [])

    cap = cv2.VideoCapture(args.cam)
    if not cap.isOpened():
        sys.exit(f"[ERROR] Cannot open camera index {args.cam}.")

    # Prefer 1280×720 — fall back gracefully if unsupported
    cap.set(cv2.CAP_PROP_FRAME_WIDTH,  1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT,  720)

    rep_counter = RepCounter()
    start_time  = time.time()
    prev_time   = start_time
    fps_smooth  = 30.0

    print(f"[INFO] Starting '{exercise['name']}'. Press ESC or Q to quit.")

    with mp_pose.Pose(
        min_detection_confidence=0.5,
        min_tracking_confidence=0.5,
        model_complexity=1,
        smooth_landmarks=True,
    ) as pose:

        while True:
            ret, frame = cap.read()
            if not ret:
                print("[WARN] Camera read failed — retrying…")
                time.sleep(0.05)
                continue

            frame = cv2.flip(frame, 1)          # mirror for natural feel
            h, w  = frame.shape[:2]

            # ── Pose inference ───────────────────────────────────────────────
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            rgb.flags.writeable = False
            results = pose.process(rgb)
            rgb.flags.writeable = True

            joint_states = {}
            bad_joints   = []
            raw_phase    = 'none'

            if results.pose_landmarks:
                lm = results.pose_landmarks.landmark

                computed   = compute_angles(lm, w, h)
                raw_phase, joint_states, bad_joints = determine_phase(computed, phases)

                rep_counter.update(raw_phase)

                draw_skeleton(frame, lm, w, h)
                draw_joints(frame, lm, joint_states, computed, w, h)
            else:
                rep_counter.update('none')
                draw_no_pose(frame)

            # ── UI overlay ───────────────────────────────────────────────────
            elapsed = time.time() - start_time
            draw_stats_panel(frame, exercise, rep_counter.count,
                             rep_counter.confirmed_phase, elapsed)
            draw_cues(frame, cues, bad_joints)

            # Smooth FPS
            now = time.time()
            fps_smooth = fps_smooth * 0.9 + (1.0 / max(now - prev_time, 1e-4)) * 0.1
            prev_time  = now
            draw_fps(frame, fps_smooth)

            cv2.imshow('Pose Trainer', frame)
            key = cv2.waitKey(1) & 0xFF
            if key in (27, ord('q'), ord('Q')):   # ESC or Q
                break

    cap.release()
    cv2.destroyAllWindows()
    elapsed = time.time() - start_time
    cal = elapsed / 60.0 * exercise.get('caloriesPerMinute', 5.0)
    print(f"\n── Session Summary ──────────────────────────")
    print(f"  Exercise : {exercise['name']}")
    print(f"  Reps     : {rep_counter.count}")
    print(f"  Duration : {elapsed:.0f}s")
    print(f"  Calories : {cal:.1f} kcal")
    print(f"────────────────────────────────────────────")


if __name__ == '__main__':
    main()
