// QA Part D-B — virtual camera: re-film a recorded movement (MediaPipe 3-D world landmarks)
// from another viewpoint, producing the image + world landmarks the app receives live.
// Tests the engine's GEOMETRY / RULES at each angle; it does NOT test MediaPipe's detection at
// that angle (a real camera there may track worse than these projected landmarks).
//
//   const frames = reFilm(worldFrames, { yaw: 45, height: 'waist', distance: 2, dropout: 0.05, seed: 1 })
//
// worldFrames: [{ t, world: [33 × {x,y,z,visibility}] | null }]   (MediaPipe world: metres,
//   hip-centred, x right, y DOWN, z away from the camera)

const W = 640, H = 480, VFOV = 60
const F = H / (2 * Math.tan((VFOV / 2) * Math.PI / 180))       // focal length in pixels
const HEIGHT_M = { waist: 0, floor: -0.9, high: 1.0 }           // camera height relative to the hips
const LIMBS = { left: [11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31], right: [12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32] }

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) }
function gauss(r) { const u = Math.max(1e-9, r()), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) }

/** Yaw that turns the person to face the camera (shoulder line along x, nose towards −z). */
export function facingYaw(worldFrames) {
  let sx = 0, sz = 0, nz = 0, n = 0
  for (const f of worldFrames) {
    if (!f.world) continue
    const ls = f.world[11], rs = f.world[12], no = f.world[0]
    sx += rs.x - ls.x; sz += rs.z - ls.z
    nz += no.z - (ls.z + rs.z) / 2
    if (++n >= 30) break
  }
  if (!n) return 0
  // rotating by atan2(sz, sx) puts the shoulder line on the x axis; + 180° makes the person
  // FACE the camera (their left shoulder on image right, as MediaPipe labels it). Checked on
  // subject 003: front clips → ≈ 0°, diagonal ≈ −40°, side ≈ ±80–95° before this correction.
  return Math.atan2(sz, sx) + Math.PI
}

function rotY(p, a) { const c = Math.cos(a), s = Math.sin(a); return { x: c * p.x + s * p.z, y: p.y, z: -s * p.x + c * p.z } }
function rotX(p, a) { const c = Math.cos(a), s = Math.sin(a); return { x: p.x, y: c * p.y - s * p.z, z: s * p.y + c * p.z } }

function inPoly(pt, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/**
 * Re-film one clip. yaw (deg): 0 front, 90 side, 180 back — relative to the person facing the
 * camera; height: 'waist' | 'floor' | 'high'; distance (m); dropout: share of landmarks lost per
 * frame; jitter: image noise (normalised units) and world noise (m).
 */
export function reFilm(worldFrames, { yaw = 0, height = 'waist', distance = 2, dropout = 0, jitterImg = 0.002, jitterWorld = 0.005, seed = 1 } = {}) {
  const r = rng(seed)
  const base = facingYaw(worldFrames)
  const a = base + (yaw * Math.PI) / 180
  const h = HEIGHT_M[height] ?? 0
  const pitch = Math.atan2(h, distance)                          // camera looks at the hips
  return worldFrames.map((f) => {
    if (!f.world) return { t: f.t, image: null, world: null }
    // world as the camera sees it (MediaPipe world axes follow the camera)
    const cam = f.world.map((p) => rotX(rotY(p, a), -pitch))
    // camera space: hips at depth `distance` along the optical axis
    const pts = cam.map((p) => ({ x: p.x, y: p.y, z: p.z + Math.hypot(distance, h) }))
    const proj = pts.map((p) => ({ x: (F * p.x) / p.z / W + 0.5, y: (F * p.y) / p.z / H + 0.5 }))
    const torso = [proj[11], proj[12], proj[24], proj[23]]
    const cx = torso.reduce((s, q) => s + q.x, 0) / 4, cy = torso.reduce((s, q) => s + q.y, 0) / 4
    const torsoBig = torso.map((q) => ({ x: cx + (q.x - cx) * 1.2, y: cy + (q.y - cy) * 1.2 }))
    const torsoDepth = (pts[11].z + pts[12].z + pts[23].z + pts[24].z) / 4
    const farSide = pts[11].z > pts[12].z ? 'left' : 'right'
    const sideOn = Math.abs(Math.sin(a - base)) > 0.85       // within ~30° of a pure side view
    const facingAway = pts[0].z > (pts[11].z + pts[12].z) / 2
    const image = [], world = []
    for (let j = 0; j < 33; j++) {
      let vis = f.world[j].visibility ?? 1
      const ip = proj[j]
      if (ip.x < 0 || ip.x > 1 || ip.y < 0 || ip.y > 1) vis = Math.min(vis, 0.05)          // out of frame
      else {
        if (j >= 13 && j !== 23 && j !== 24 && pts[j].z > torsoDepth + 0.05 && inPoly(ip, torsoBig)) vis *= 0.2   // arm / leg behind the torso
        if (sideOn && LIMBS[farSide].includes(j)) vis *= 0.4                                 // far-side limb
        if (facingAway && j <= 10) vis *= 0.3                                                // face not seen
      }
      let ix = ip.x + jitterImg * gauss(r), iy = ip.y + jitterImg * gauss(r)
      let wp = { x: cam[j].x + jitterWorld * gauss(r), y: cam[j].y + jitterWorld * gauss(r), z: cam[j].z + jitterWorld * gauss(r) }
      if (dropout > 0 && r() < dropout) {                                                   // landmark lost this frame
        vis = 0.05
        ix += 0.05 * gauss(r); iy += 0.05 * gauss(r)
        wp = { x: wp.x + 0.08 * gauss(r), y: wp.y + 0.08 * gauss(r), z: wp.z + 0.08 * gauss(r) }
      }
      const zi = ((pts[j].z - torsoDepth) * F) / pts[j].z / W
      image.push({ x: ix, y: iy, z: zi, visibility: vis })
      world.push({ ...wp, visibility: vis })
    }
    return { t: f.t, image, world }
  })
}
