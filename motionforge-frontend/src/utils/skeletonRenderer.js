import { PERFORMANCE } from './constants'

/**
 * BlazePose-style upper + lower body topology (subset + neck). Indices 0–32 MediaPipe Pose.
 */
const POSE_CONNECTIONS = [
  // Face → shoulders (helps “empty” torso look when elbows are flagged low-vis)
  [0, 1], [1, 2], [2, 3], [3, 7],
  [0, 4], [4, 5], [5, 6], [6, 8],
  [9, 10],
  [0, 11], [0, 12],
  // Arms
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  // Hands optional chain (if joints visible)
  [15, 17], [15, 19], [15, 21], [17, 19],
  [16, 18], [16, 20], [16, 22], [18, 20],
  // Torso / legs / feet
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 29], [27, 31], [29, 31],
  [24, 26], [26, 28], [28, 30], [28, 32], [30, 32],
]

/**
 * MediaPipe landmarks are normalized to the full native camera frame, but the <video>
 * element is displayed with CSS `object-fit: cover` — scaled and cropped to fill its box
 * while preserving the camera's aspect ratio. Drawing landmarks directly against the
 * display box's size (without accounting for that crop) misaligns every point whenever
 * the box's on-screen shape differs from the camera's native resolution shape, which is
 * the common case (e.g. a 4:3 webcam feed inside a near-square panel) — worse toward the
 * edges of frame than the center, so it reads as drift/jitter as the person moves.
 */
export const mapLandmarksToCoverBox = (landmarks, videoW, videoH, boxW, boxH) => {
  if (!landmarks || !videoW || !videoH || !boxW || !boxH) return landmarks
  const scale     = Math.max(boxW / videoW, boxH / videoH)
  const visibleW  = boxW / scale
  const visibleH  = boxH / scale
  const offsetX   = (videoW - visibleW) / 2
  const offsetY   = (videoH - visibleH) / 2
  return landmarks.map((lm) => {
    if (!lm) return lm
    return {
      ...lm,
      x: (lm.x * videoW - offsetX) / visibleW,
      y: (lm.y * videoH - offsetY) / visibleH,
    }
  })
}

function visScore(lm) {
  if (!lm) return 0
  const v = lm.visibility
  return v === undefined || v === null ? 1 : Math.max(0, Math.min(1, v))
}

/** Colours per joint state from the movement validator. 'missing' and unjudged joints are
 *  neutral grey — green only ever means "judged and correct". */
export const JOINT_STATE_RGB = {
  ok: [16, 185, 129],      // #10B981
  warn: [245, 158, 11],    // #F59E0B
  off: [239, 68, 68],      // #EF4444
  neutral: [100, 116, 139], // #64748B
}
const stateRgb = (st) => JOINT_STATE_RGB[st] ?? JOINT_STATE_RGB.neutral
const STATE_RANK = { off: 3, warn: 2, ok: 1 }
/** Bone colour = the worse of its two joints; unjudged on both ends → neutral. */
const boneState = (states, s, e) => {
  const a = states[s], b = states[e]
  if (!a && !b) return 'neutral'
  return (STATE_RANK[a] ?? 0) >= (STATE_RANK[b] ?? 0) ? (a ?? 'neutral') : (b ?? 'neutral')
}

/**
 * Draw softer than old 0.5 cut-off so overlays show in marginal lighting (same data path as push-up).
 * @param jointStates optional { [landmarkIndex]: 'ok' | 'warn' | 'off' | 'missing' } — when
 *   given, joints are coloured green / amber / red and everything unjudged is grey;
 *   otherwise the legacy errorJoints (red) vs everything else (green) applies.
 */
export const drawSkeleton = (canvas, landmarks, errorJoints = [], width = 640, height = 480, jointStates = null) => {
  if (!canvas || !landmarks) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.clearRect(0, 0, canvas.width, canvas.height)
  canvas.width = width
  canvas.height = height

  const vBone = PERFORMANCE.LANDMARK_DRAW_BONE_VIS ?? 0.18
  const vJoint = PERFORMANCE.LANDMARK_DRAW_JOINT_VIS ?? 0.08

  // Bones — draw if weakest endpoint still has some visibility; alpha scales with confidence.
  POSE_CONNECTIONS.forEach(([s, e]) => {
    const sLm = landmarks[s]
    const eLm = landmarks[e]
    if (!sLm || !eLm) return
    const vs = visScore(sLm)
    const ve = visScore(eLm)
    const vmin = Math.min(vs, ve)
    if (vmin < Math.min(vBone * 0.5, 0.06)) return
    const isErr = errorJoints.includes(s) || errorJoints.includes(e)
    const strength = Math.max(0.25, vmin)
    const base = jointStates ? stateRgb(boneState(jointStates, s, e)) : isErr ? [239, 68, 68] : [16, 185, 129]
    ctx.strokeStyle = `rgba(${base[0]},${base[1]},${base[2]},${0.35 + 0.55 * strength})`
    ctx.lineWidth = 2 + 2 * strength
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(sLm.x * width, sLm.y * height)
    ctx.lineTo(eLm.x * width, eLm.y * height)
    ctx.stroke()
  })

  // All 33 landmarks as dots (indexed 0–32 array from MediaPipe)
  const n = Array.isArray(landmarks) ? landmarks.length : 0
  for (let idx = 0; idx < n; idx++) {
    const lm = landmarks[idx]
    const v = visScore(lm)
    if (v < Math.min(vJoint * 0.5, 0.04)) continue
    const st = jointStates ? (jointStates[idx] ?? 'neutral') : null
    const isErr = jointStates ? st === 'off' : errorJoints.includes(idx)
    const x = lm.x * width
    const y = lm.y * height
    const r = Math.max(3, Math.min(7, 4 + Math.floor(v * 4)))
    if (isErr) {
      ctx.beginPath()
      ctx.arc(x, y, r + 4, 0, 2 * Math.PI)
      ctx.strokeStyle = 'rgba(239,68,68,0.25)'
      ctx.lineWidth = 2
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 2 * Math.PI)
    if (jointStates) {
      const c = stateRgb(st)
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${0.45 + 0.5 * v})`
    } else {
      ctx.fillStyle = isErr
        ? `rgba(239,68,68,${0.5 + 0.45 * v})`
        : `rgba(16,185,129,${0.45 + 0.48 * v})`
    }
    ctx.fill()
  }
}

const ERROR_JOINT_MAP = {
  knee_valgus_left: [25, 27],
  knee_valgus_right: [26, 28],
  back_rounding: [11, 12, 23, 24],
  hip_sag: [23, 24],
  elbow_flare: [13, 14],
  head_drop: [0],
  pushup_hip_pike: [23, 24],
  pushup_knees_bent: [25, 26],
  side_bend_forward_lean: [11, 12, 23, 24],
  side_bend_arm_drift: [11, 13, 15, 12, 14, 16],
  side_bend_over_bend: [11, 12, 23, 24],
  row_too_upright: [11, 12, 23, 24],
  row_torso_too_low: [11, 12, 23, 24],
  row_torso_swing: [11, 12, 23, 24],
  hyperextension: [23, 24, 11, 12],
  forward_lean: [23, 24, 11, 12],
  squat_lateral_sway: [23, 24, 11, 12],
  squat_knee_asymmetry: [25, 26, 27, 28],
  squat_spine_soft: [11, 12, 23, 24],
  shoulder_tilt: [11, 12],
  shoulder_press_impingement: [11, 13, 12, 14],
  shoulder_press_elbow_flare: [13, 14],
  shoulder_press_lumbar: [23, 24, 11, 12],
  shoulder_press_core_sway: [23, 24],
  shoulder_press_uneven: [15, 16],
  bicep_curl_elbow_swing: [11, 13, 12, 14],
  bicep_curl_shoulder_raise: [11, 12, 0],
  bicep_curl_back_lean: [23, 24, 11, 12],
  bicep_curl_wrist_deviation: [15, 16, 19, 20],
  bicep_curl_asymmetry: [13, 14, 15, 16],
  hammer_curl_grip_rotation: [15, 16, 19, 20, 13, 14],
  hammer_curl_elbow_swing: [11, 13, 12, 14],
  hammer_curl_shoulder_shrug: [11, 12, 0],
  hammer_curl_back_lean: [23, 24, 11, 12],
  hammer_curl_asymmetry: [13, 14],
  lateral_raise_trap_shrug: [11, 12, 0],
  lateral_raise_trunk_lean: [23, 24, 11, 12],
  lateral_raise_elbow_bend: [13, 14],
  lateral_raise_wrist_drop: [15, 16, 13, 14],
  lateral_raise_over_raise: [11, 12, 13, 14],
  jumping_jack_arm_leg_desync: [11, 23, 12, 24, 13, 14],
  jumping_jack_stiff_knee: [25, 26, 27, 28],
  jumping_jack_trunk_lean: [23, 24, 11, 12],
  jumping_jack_asymmetry_arms: [11, 13, 12, 14],
  jumping_jack_asymmetry_legs: [23, 25, 27, 24, 26, 28],
  high_knees_low_drive: [23, 25, 24, 26],
  high_knees_trunk_forward: [11, 12, 23, 24],
  high_knees_no_arm_drive: [11, 13, 15, 12, 14, 16],
  high_knees_stiff_stance: [25, 27, 26, 28],
  high_knees_lateral_sway: [23, 24],
  high_knees_cadence_slow: [23, 24, 25, 26],
  high_knees_heel_landing: [27, 28, 29, 30],
}

export const getErrorJoints = (errors) => {
  if (!errors || errors.length === 0) return []
  const joints = []
  errors.forEach(({ key }) => {
    const mapped = ERROR_JOINT_MAP[key]
    if (mapped) joints.push(...mapped)
  })
  return [...new Set(joints)]
}
