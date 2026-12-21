// Synthetic MediaPipe-style landmarks from joint angles (forward kinematics), for unit
// tests and the scenario harness. Produces 33 world landmarks (metric, hip-centred,
// y down, like poseWorldLandmarks) and 33 image landmarks (orthographic projection),
// so tests exercise the app's real calculateAllAngles().
//
// Local body frame while building: x = person's right, y = up, z = person's front.
//
// pose = {
//   rootPitch   whole body rotated forward about the hips (90 = lying face down, −90 = face up)
//   torsoPitch  trunk forward lean relative to the legs (hip hinge)
//   sideBend    trunk lateral bend (+ toward the right)
//   twist       trunk rotation about its own axis
//   arms: { left|right: { flex, abd, elbow } }   shoulder flexion (+ forward / − behind),
//         abduction (+ outward), elbow bend (0 = straight, 150 = fully curled)
//   legs: { left|right: { hipFlex, abd, knee, heelLift, valgus } }  thigh forward from
//         vertical, thigh outward, knee bend (0 = straight), heel raised (m), knee caving in (m)
//   shrug       shoulders raised toward the ears (m)
// }
// opts = { yaw (0 = facing camera, 90 = side-on), mirror, noise (m), seed, vis: {idx: v} }

const DEG = Math.PI / 180
const v = (x, y, z) => ({ x, y, z })
const add = (a, b) => v(a.x + b.x, a.y + b.y, a.z + b.z)
const sub = (a, b) => v(a.x - b.x, a.y - b.y, a.z - b.z)
const mul = (a, s) => v(a.x * s, a.y * s, a.z * s)
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a, b) => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
const norm = (a) => Math.hypot(a.x, a.y, a.z)
const unit = (a) => mul(a, 1 / (norm(a) || 1))
/** Rodrigues rotation of vector p about unit axis k by angle a (radians). */
const rot = (p, k, a) => add(add(mul(p, Math.cos(a)), mul(cross(k, p), Math.sin(a))), mul(k, dot(k, p) * (1 - Math.cos(a))))

const SEG = { torso: 0.5, shoulderHalf: 0.18, hipHalf: 0.12, upperArm: 0.3, forearm: 0.26, thigh: 0.44, shank: 0.42 }

export const neutralPose = () => ({
  rootPitch: 0, torsoPitch: 0, sideBend: 0, twist: 0, shrug: 0,
  arms: { left: { flex: 0, abd: 8, elbow: 10 }, right: { flex: 0, abd: 8, elbow: 10 } },
  legs: { left: { hipFlex: 0, abd: 4, knee: 4, heelLift: 0 }, right: { hipFlex: 0, abd: 4, knee: 4, heelLift: 0 } },
})

function rng(seed) {
  let s = seed >>> 0 || 1
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}

export function buildLandmarks(pose, opts = {}) {
  const n = neutralPose()
  const p = { ...n, ...pose,
    arms: { left: { ...n.arms.left, ...(pose.arms?.left ?? {}) }, right: { ...n.arms.right, ...(pose.arms?.right ?? {}) } },
    legs: { left: { ...n.legs.left, ...(pose.legs?.left ?? {}) }, right: { ...n.legs.right, ...(pose.legs?.right ?? {}) } } }
  const X = v(1, 0, 0), Y = v(0, 1, 0), Z = v(0, 0, 1)
  const J = new Array(33)

  // Legs (relative to the pelvis, before the root rotation)
  for (const [side, sx] of [['left', -1], ['right', 1]]) {
    const leg = p.legs[side]
    const hip = v(sx * SEG.hipHalf, 0, 0)
    let thigh = rot(v(0, -1, 0), X, -leg.hipFlex * DEG)          // forward = toward +z
    thigh = rot(thigh, Z, sx * leg.abd * DEG)                   // outward
    let knee = add(hip, mul(thigh, SEG.thigh))
    const shank = rot(thigh, X, leg.knee * DEG)                  // knee bends: shin swings back
    const ankle = add(knee, mul(shank, SEG.shank))
    if (leg.valgus) knee = add(knee, v(-sx * leg.valgus, 0, 0))    // knee caves inward (m)
    const heel = add(ankle, v(0, -0.05 + leg.heelLift, -0.06))
    const toe = add(ankle, v(0, -0.07, 0.16))
    const [h, k, a, he, t] = side === 'left' ? [23, 25, 27, 29, 31] : [24, 26, 28, 30, 32]
    J[h] = hip; J[k] = knee; J[a] = ankle; J[he] = heel; J[t] = toe
  }

  // Torso frame: lean forward about x, bend sideways about the forward axis, twist about the trunk
  let T = rot(Y, X, p.torsoPitch * DEG), F = rot(Z, X, p.torsoPitch * DEG), Lx = X
  T = rot(T, F, -p.sideBend * DEG); Lx = rot(Lx, F, -p.sideBend * DEG)
  Lx = rot(Lx, T, p.twist * DEG); F = rot(F, T, p.twist * DEG)
  const sm = mul(T, SEG.torso)
  const shoulderUp = mul(T, p.shrug)
  J[11] = add(add(sm, mul(Lx, -SEG.shoulderHalf)), shoulderUp)
  J[12] = add(add(sm, mul(Lx, SEG.shoulderHalf)), shoulderUp)
  const head = add(sm, mul(T, 0.2))
  J[0] = add(head, mul(F, 0.1))
  J[7] = add(head, mul(Lx, -0.075)); J[8] = add(head, mul(Lx, 0.075))
  J[1] = J[2] = J[3] = add(add(head, mul(F, 0.08)), add(mul(Lx, -0.035), mul(T, 0.03)))
  J[4] = J[5] = J[6] = add(add(head, mul(F, 0.08)), add(mul(Lx, 0.035), mul(T, 0.03)))
  J[9] = add(add(head, mul(F, 0.08)), add(mul(Lx, -0.025), mul(T, -0.05)))
  J[10] = add(add(head, mul(F, 0.08)), add(mul(Lx, 0.025), mul(T, -0.05)))

  for (const [side, sx] of [['left', -1], ['right', 1]]) {
    const arm = p.arms[side]
    const sh = side === 'left' ? J[11] : J[12]
    let d = rot(mul(T, -1), Lx, -arm.flex * DEG)                 // + flex swings toward F
    d = rot(d, F, sx * arm.abd * DEG)                            // + abd swings outward
    const elbow = add(sh, mul(d, SEG.upperArm))
    let perp = sub(F, mul(d, dot(F, d)))
    if (norm(perp) < 1e-6) perp = sub(T, mul(d, dot(T, d)))
    // bendUp (shoulder press, 2026-12-05; optional, off for every other pose): the elbow bends toward the trunk's
    // up direction, so the forearm stands vertical under a pressed dumbbell
    if (arm.bendUp) {
      const up = sub(T, mul(d, dot(T, d)))
      if (norm(up) > 1e-3) perp = up
    }
    perp = unit(perp)
    const fore = add(mul(d, Math.cos(arm.elbow * DEG)), mul(perp, Math.sin(arm.elbow * DEG)))
    const wrist = add(elbow, mul(fore, SEG.forearm))
    const hand = add(wrist, mul(fore, 0.08))
    const [e, w, pk, ix, th] = side === 'left' ? [13, 15, 17, 19, 21] : [14, 16, 18, 20, 22]
    J[e] = elbow; J[w] = wrist; J[pk] = hand; J[ix] = hand; J[th] = hand
  }

  // Root rotation about the hips, then camera yaw, then MediaPipe axes (person facing the
  // camera: their right is image-left (−x), up is −y, their front is toward the camera (−z)).
  const rand = rng(opts.seed ?? 7)
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand())
  const world = J.map((q, i) => {
    let r = rot(q, X, p.rootPitch * DEG)
    r = rot(r, Y, (opts.yaw ?? 0) * DEG)
    let mp = v(-r.x, -r.y, -r.z)
    if (opts.noise) mp = add(mp, v(gauss() * opts.noise, gauss() * opts.noise, gauss() * opts.noise))
    return { ...mp, visibility: opts.vis?.[i] ?? 0.99, _i: i }
  })
  let worldOut = world
  if (opts.mirror) {
    // Camera mirroring: image flipped horizontally, so x negates and MediaPipe's
    // left/right labels land on the opposite anatomical side.
    const swap = (i) => [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31][i]
    worldOut = world.map((_, i) => { const q = world[swap(i)]; return { x: -q.x, y: q.y, z: q.z, visibility: q.visibility } })
  }
  worldOut = worldOut.map(({ x, y, z, visibility }) => ({ x, y, z, visibility }))
  const image = worldOut.map(({ x, y, z, visibility }) => ({ x: 0.5 + x * 0.35, y: 0.45 + y * 0.35, z: z * 0.35, visibility }))
  return { world: worldOut, image }
}
