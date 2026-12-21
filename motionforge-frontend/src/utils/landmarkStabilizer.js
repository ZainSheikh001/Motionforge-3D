/**
 * Per-joint landmark robustness, applied to MediaPipe's output before any angle is computed
 * (LiveWorkoutPage). MediaPipe's own smoothLandmarks stays on; this handles what it doesn't:
 *   - a landmark with low visibility, or one that jumps implausibly far in one frame (the
 *     elbow going behind the body in a row, a far-side joint side-on at floor level), keeps
 *     its last good position for up to HOLD_MS instead of using the jump
 *   - after that it is UNRELIABLE: visibility 0, so the validator treats it as missing (no
 *     counting or judging from it); a visible landmark that stays at its new place is
 *     re-anchored there (the body really moved)
 *   - below LOW_FPS, positions are smoothed more (One Euro), never less
 *   unreliableMs(joints, t): how long those joints have been unreliable (left/right pairs:
 *   both sides) — the page asks the user to move into view after KEY_UNRELIABLE_MS.
 *
 *   const st = createLandmarkStabilizer()
 *   const { image, world } = st.process(results.poseLandmarks, results.poseWorldLandmarks, tMs, fps)
 */
import { createOneEuroFilter } from './oneEuroFilter'
import { LANDMARK_STABILITY as L } from './constants'

const PAIR = { 11: 12, 12: 11, 13: 14, 14: 13, 15: 16, 16: 15, 23: 24, 24: 23, 25: 26, 26: 25, 27: 28, 28: 27 }
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

export function createLandmarkStabilizer() {
  let last = [], lastWorld = [], goodT = [], badSince = [], filters = [], lastT = null, torso = null

  function reset() { last = []; lastWorld = []; goodT = []; badSince = []; filters = []; torso = null }

  function smooth(i, p, t, world) {
    const k = world ? `w${i}` : `i${i}`
    const f = (filters[k] ??= ['x', 'y', 'z'].map(() => createOneEuroFilter(L.LOW_FPS_FILTER)))
    return { ...p, x: f[0](p.x, t), y: f[1](p.y, t), z: f[2](p.z ?? 0, t) }
  }

  function process(image, world, t, fps = 0) {
    if (!image) return { image, world }
    if (lastT != null && t - lastT > L.RESET_GAP_MS) reset()
    const dt = lastT == null ? 33 : Math.max(1, t - lastT)
    lastT = t
    // body scale: shoulder-mid → hip-mid distance (image units), from the last good frame
    const mid = (a, b) => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null)
    const sh = mid(image[11], image[12]), hp = mid(image[23], image[24])
    const torsoNow = sh && hp ? dist2(sh, hp) : null
    if (torsoNow && torsoNow > 0.02) torso = torso == null ? torsoNow : torso + 0.1 * (torsoNow - torso)
    const maxStep = Math.max(L.MIN_JUMP_TORSO, (L.MAX_SPEED_TORSO_PER_S * dt) / 1000) * (torso ?? 0.25)
    const lowFps = fps > 0 && fps < L.LOW_FPS

    const outI = new Array(image.length), outW = world ? new Array(world.length) : null
    for (let i = 0; i < image.length; i++) {
      const cur = image[i]
      const visible = (cur?.visibility ?? 1) >= L.VIS_MIN
      const jumped = visible && last[i] && dist2(cur, last[i]) > maxStep
      if (visible && !jumped) {
        last[i] = cur; lastWorld[i] = world?.[i]; goodT[i] = t; badSince[i] = null
        outI[i] = lowFps ? smooth(i, cur, t, false) : cur
        if (outW) outW[i] = lowFps && world[i] ? smooth(i, world[i], t, true) : world[i]
        continue
      }
      badSince[i] ??= t
      if (last[i] && t - goodT[i] <= L.HOLD_MS) {
        // hold the last good position (visibility kept: usable for this short gap)
        outI[i] = last[i]
        if (outW) outW[i] = lastWorld[i] ?? world[i]
        continue
      }
      if (jumped) {
        // visible and still there after the hold: the body really moved — re-anchor
        last[i] = cur; lastWorld[i] = world?.[i]; goodT[i] = t; badSince[i] = null
        outI[i] = cur
        if (outW) outW[i] = world[i]
        continue
      }
      // unreliable: never judged or counted from
      outI[i] = { ...cur, visibility: 0 }
      if (outW) outW[i] = world[i] ? { ...world[i], visibility: 0 } : world[i]
    }
    return { image: outI, world: outW }
  }

  /** ms the given joints have been unreliable (a left/right pair only when both are). */
  function unreliableMs(joints, t) {
    let worst = 0
    const done = new Set()
    for (const j of joints) {
      if (done.has(j)) continue
      const group = PAIR[j] != null && joints.includes(PAIR[j]) ? [j, PAIR[j]] : [j]
      for (const g of group) done.add(g)
      const ms = Math.min(...group.map((g) => (badSince[g] == null ? 0 : t - badSince[g])))
      worst = Math.max(worst, ms)
    }
    return worst
  }

  return { process, unreliableMs, reset }
}
