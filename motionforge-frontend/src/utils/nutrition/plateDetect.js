// Plate detection (classical CV, no model): the plate under the food becomes the ruler.
//   1. edges: Sobel on a lightly blurred greyscale image (~320 px on the long side);
//   2. rays from the food's centre: on each ray, the strongest RADIAL edge beyond the food (the rim);
//   3. RANSAC circle on those rim points, then a least-squares ellipse (Halir–Flusser) on the inliers,
//      so tilted photos work (a tilted circle is an ellipse; its MAJOR axis is the true diameter);
//   4. checks: enough rim points spread around the plate, the food inside it, a plausible size.
// → { cx, cy, a, b, theta, inliers, coverage } in image pixels, or { fail: reason }.
// Then cm per pixel = plate diameter (user setting, default 26 cm) / (2a), and food areas are divided by
// b / a (tilt foreshortening). Pure functions: tested in Node and run on Nutrition5k (evaluation).
import { NUTRITION } from '../constants.js'

const P = NUTRITION.PLATE

/** RGBA (canvas ImageData) → greyscale Uint8Array. */
export function toGray(rgba, w, h) {
  const g = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) g[i] = (rgba[4 * i] * 299 + rgba[4 * i + 1] * 587 + rgba[4 * i + 2] * 114) / 1000
  return g
}

function blur3(g, w, h) {
  const o = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= w) continue
          s += g[yy * w + xx]; n++
        }
      }
      o[y * w + x] = s / n
    }
  }
  return o
}

function sobel(f, w, h) {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      gx[i] = (f[i - w + 1] + 2 * f[i + 1] + f[i + w + 1]) - (f[i - w - 1] + 2 * f[i - 1] + f[i + w - 1])
      gy[i] = (f[i + w - 1] + 2 * f[i + w] + f[i + w + 1]) - (f[i - w - 1] + 2 * f[i - w] + f[i - w + 1])
    }
  }
  return { gx, gy }
}

function circle3(p, q, r) {
  const ax = p[0], ay = p[1], bx = q[0], by = q[1], cx = r[0], cy = r[1]
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
  if (Math.abs(d) < 1e-9) return null
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d
  return { cx: ux, cy: uy, r: Math.hypot(ax - ux, ay - uy) }
}

// ── Halir–Flusser direct least-squares ellipse fit ──────────────────────────────────────────
function inv3(m) {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-12) return null
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det]
}
const mul3 = (x, y) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => x[3 * r] * y[c] + x[3 * r + 1] * y[3 + c] + x[3 * r + 2] * y[6 + c]))

/** Real eigenvalues of a 3×3 matrix (cubic), then each eigenvector by a cross product of two rows. */
function eig3(M) {
  const [a, b, c, d, e, f, g, h, i] = M
  const p2 = -(a + e + i)
  const p1 = a * e + a * i + e * i - b * d - c * g - f * h
  const p0 = -(a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g))
  // depressed cubic t^3 + pt + q (x = t - p2/3)
  const s = p2 / 3, p = p1 - p2 * p2 / 3, q = 2 * s * s * s - s * p1 + p0
  const roots = []
  const disc = (q * q) / 4 + (p * p * p) / 27
  if (disc > 0) {
    const u = Math.cbrt(-q / 2 + Math.sqrt(disc)), v = Math.cbrt(-q / 2 - Math.sqrt(disc))
    roots.push(u + v - s)
  } else {
    const r = Math.sqrt(-(p * p * p) / 27) || 1e-30, phi = Math.acos(Math.max(-1, Math.min(1, -q / (2 * r))))
    const m = 2 * Math.cbrt(r)
    for (let k = 0; k < 3; k++) roots.push(m * Math.cos((phi + 2 * Math.PI * k) / 3) - s)
  }
  return roots.map((L) => {
    const r0 = [a - L, b, c], r1 = [d, e - L, f], r2 = [g, h, i - L]
    const cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const cands = [cr(r0, r1), cr(r0, r2), cr(r1, r2)]
    return cands.sort((x, y) => Math.hypot(...y) - Math.hypot(...x))[0]
  })
}

export function fitEllipse(pts) {
  if (pts.length < 6) return null
  // scatter matrices on centred / scaled points (numerical stability)
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length
  const sc = Math.sqrt(pts.reduce((s, p) => s + (p[0] - mx) ** 2 + (p[1] - my) ** 2, 0) / pts.length) || 1
  const S1 = new Array(9).fill(0), S2 = new Array(9).fill(0), S3 = new Array(9).fill(0)
  for (const [px, py] of pts) {
    const x = (px - mx) / sc, y = (py - my) / sc
    const d1 = [x * x, x * y, y * y], d2 = [x, y, 1]
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { S1[3 * r + c] += d1[r] * d1[c]; S2[3 * r + c] += d1[r] * d2[c]; S3[3 * r + c] += d2[r] * d2[c] }
  }
  const S3i = inv3(S3)
  if (!S3i) return null
  const S2T = [S2[0], S2[3], S2[6], S2[1], S2[4], S2[7], S2[2], S2[5], S2[8]]
  const T = mul3(S3i, S2T).map((v) => -v)
  const M0 = mul3(S2, T).map((v, k) => S1[k] + v)
  // premultiply by inv(C1), C1 = [[0,0,2],[0,-1,0],[2,0,0]]
  const M = [M0[6] / 2, M0[7] / 2, M0[8] / 2, -M0[3], -M0[4], -M0[5], M0[0] / 2, M0[1] / 2, M0[2] / 2]
  const vecs = eig3(M)
  const a1 = vecs.find((v) => 4 * v[0] * v[2] - v[1] * v[1] > 0)
  if (!a1) return null
  const a2 = [T[0] * a1[0] + T[1] * a1[1] + T[2] * a1[2], T[3] * a1[0] + T[4] * a1[1] + T[5] * a1[2], T[6] * a1[0] + T[7] * a1[1] + T[8] * a1[2]]
  // conic A x² + B xy + C y² + D x + E y + F = 0 in the scaled frame → geometric parameters
  const [A, B, C] = a1, [D, E, F] = a2
  const den = B * B - 4 * A * C
  if (den >= 0) return null
  const x0 = (2 * C * D - B * E) / den, y0 = (2 * A * E - B * D) / den
  const num = 2 * (A * E * E + C * D * D - B * D * E + den * F)
  const root = Math.sqrt((A - C) ** 2 + B * B)
  const s1 = -Math.sqrt(Math.max(0, num * (A + C + root))) / den
  const s2 = -Math.sqrt(Math.max(0, num * (A + C - root))) / den
  if (!(s1 > 0 && s2 > 0)) return null
  let theta = B === 0 ? (A < C ? 0 : Math.PI / 2) : Math.atan2(C - A - root, B)
  let a = s1, b = s2
  if (b > a) { [a, b] = [b, a]; theta += Math.PI / 2 }
  return { cx: x0 * sc + mx, cy: y0 * sc + my, a: a * sc, b: b * sc, theta }
}

/** Normalised algebraic distance of a point to an ellipse (1 = on it). */
export function ellipseRadius(e, x, y) {
  const c = Math.cos(e.theta), s = Math.sin(e.theta)
  const dx = x - e.cx, dy = y - e.cy
  const u = dx * c + dy * s, v = -dx * s + dy * c
  return Math.sqrt((u / e.a) ** 2 + (v / e.b) ** 2)
}

function rng(seed) { let x = seed >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296) }

/**
 * @param gray  Uint8Array w×h (greyscale photo, ~320 px on the long side)
 * @param food  Uint8Array w×h (1 = detected food)
 */
export function detectPlate(gray, food, w, h) {
  let n = 0, sx = 0, sy = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (food[y * w + x]) { n++; sx += x; sy += y }
  if (n < P.MIN_FOOD_PX) return { fail: 'no_food' }
  const cx = sx / n, cy = sy / n
  const { gx, gy } = sobel(blur3(gray, w, h), w, h)
  const pts = []
  let rays = 0
  for (let k = 0; k < P.RAYS; k++) {
    const t = (2 * Math.PI * k) / P.RAYS, ux = Math.cos(t), uy = Math.sin(t)
    // outermost food pixel on this ray
    let rFood = 0, rMax = 0
    for (let r = 1; ; r++) {
      const x = Math.round(cx + ux * r), y = Math.round(cy + uy * r)
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) { rMax = r - 1; break }
      if (food[y * w + x]) rFood = r
    }
    let best = 0, bestR = -1
    for (let r = rFood + P.MARGIN_PX; r <= rMax; r++) {
      const x = Math.round(cx + ux * r), y = Math.round(cy + uy * r), i = y * w + x
      if (food[i]) continue
      const radial = Math.abs(gx[i] * ux + gy[i] * uy)
      if (radial > best) { best = radial; bestR = r }
    }
    if (bestR < 0 || best < P.EDGE_MIN) continue
    rays++
    pts.push([cx + ux * bestR, cy + uy * bestR, t])
  }
  if (pts.length < P.MIN_POINTS) return { fail: 'few_edges', points: pts.length }
  // RANSAC circle
  const rand = rng(12345)
  let bestIn = null
  for (let it = 0; it < P.RANSAC_ITERS; it++) {
    const s = [0, 1, 2].map(() => pts[Math.floor(rand() * pts.length)])
    const c = circle3(s[0], s[1], s[2])
    if (!c || c.r < P.MIN_RADIUS_FRAC * Math.min(w, h)) continue
    const inl = pts.filter((p) => Math.abs(Math.hypot(p[0] - c.cx, p[1] - c.cy) - c.r) <= P.INLIER_FRAC * c.r)
    if (!bestIn || inl.length > bestIn.length) bestIn = inl
  }
  if (!bestIn || bestIn.length < P.MIN_POINTS) return { fail: 'no_ring', points: pts.length }
  let e = fitEllipse(bestIn)
  if (!e || !(e.b / e.a >= P.MIN_AXIS_RATIO)) {
    const c = circle3(bestIn[0], bestIn[Math.floor(bestIn.length / 3)], bestIn[Math.floor((2 * bestIn.length) / 3)])
    if (!c) return { fail: 'no_fit' }
    e = { cx: c.cx, cy: c.cy, a: c.r, b: c.r, theta: 0 }
  }
  const inliers = pts.filter((p) => Math.abs(ellipseRadius(e, p[0], p[1]) - 1) <= P.INLIER_FRAC)
  // angular coverage of the inliers (largest gap), so a plate half out of frame still counts
  const ang = inliers.map((p) => p[2]).sort((x, y) => x - y)
  let gap = ang.length ? 2 * Math.PI - (ang[ang.length - 1] - ang[0]) : 2 * Math.PI
  for (let i = 1; i < ang.length; i++) gap = Math.max(gap, ang[i] - ang[i - 1])
  const coverage = (2 * Math.PI - gap) / (2 * Math.PI)
  let inside = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (food[y * w + x] && ellipseRadius(e, x, y) <= 1.02) inside++
  const res = { cx: e.cx, cy: e.cy, a: e.a, b: e.b, theta: e.theta, inliers: inliers.length, rays, coverage, foodInside: inside / n }
  if (inliers.length < P.MIN_POINTS || inliers.length / rays < P.MIN_INLIER_SHARE) return { fail: 'weak_ring', ...res }
  if (coverage < P.MIN_COVERAGE) return { fail: 'partial_ring', ...res }
  if (res.foodInside < P.MIN_FOOD_INSIDE) return { fail: 'food_outside', ...res }
  if (Math.PI * e.a * e.b < P.MIN_PLATE_TO_FOOD * n) return { fail: 'ring_is_food', ...res }
  if (e.a > P.MAX_RADIUS_FRAC * Math.max(w, h)) return { fail: 'too_big', ...res }
  return res
}

/** Rasterise food regions (160-grid masks in the 640 letterbox) onto a w×h image of the photo. */
export function foodMaskForImage(regions, lb, origW, origH, w, h, { input = 640, grid = 160 } = {}) {
  const m = new Uint8Array(w * h)
  const fx = origW / w, fy = origH / h, cell = input / grid
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const lx = (x + 0.5) * fx * lb.scale + lb.left, ly = (y + 0.5) * fy * lb.scale + lb.top
      const gx = Math.floor(lx / cell), gy = Math.floor(ly / cell)
      if (gx < 0 || gy < 0 || gx >= grid || gy >= grid) continue
      for (const r of regions) if (r.mask.data[gy * grid + gx]) { m[y * w + x] = 1; break }
    }
  }
  return m
}

/** cm per ORIGINAL photo pixel from the plate (found on a w-wide copy of an origW-wide photo):
 *  the user's plate size ÷ the plate's size across (round: major axis; square: narrowest width). */
export function cmPerPixelFromPlate(plate, plateCm, w, origW) {
  const acrossOrig = (plate.across ?? 2 * plate.a) * (origW / w)
  return plateCm / acrossOrig
}

// ── Region method (round AND square plates) ─────────────────────────────────────────────────
// 1. seeds: a thin band just outside the food; 2. grow over pixels with no strong edge and a brightness
// close to the band's median (a plate is a smooth surface); 3. reject a region that leaks into the frame;
// 4. size across: its outline fits an ellipse well → round plate: major axis (tilt = b / a);
//    otherwise square-ish: the narrowest width (the side a user would measure).
function convexHull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lo = [], hi = []
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q) }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q) }
  return lo.slice(0, -1).concat(hi.slice(0, -1))
}

export function detectPlateRegion(gray, food, w, h) {
  const R = P.REGION
  let n = 0
  for (let i = 0; i < w * h; i++) n += food[i]
  if (n < P.MIN_FOOD_PX) return { fail: 'no_food' }
  const f = blur3(gray, w, h)
  const { gx, gy } = sobel(f, w, h)
  // seed band: pixels within SEED_PX of the food, not food
  const dist = new Int16Array(w * h).fill(-1)
  const q = []
  for (let i = 0; i < w * h; i++) if (food[i]) { dist[i] = 0; q.push(i) }
  for (let k = 0; k < q.length; k++) {
    const i = q[k]
    if (dist[i] >= R.SEED_PX) continue
    const x = i % w, y = (i / w) | 0
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j >= 0 && dist[j] < 0) { dist[j] = dist[i] + 1; q.push(j) }
    }
  }
  const seeds = []
  for (let i = 0; i < w * h; i++) if (dist[i] >= 2 && dist[i] <= R.SEED_PX && !food[i]) seeds.push(i)
  if (seeds.length < 20) return { fail: 'no_seeds' }
  const vals = seeds.map((i) => f[i]).sort((a, b) => a - b)
  const med = vals[vals.length >> 1]
  const ok = (i) => Math.abs(f[i] - med) <= R.TOL && Math.hypot(gx[i], gy[i]) <= R.GRAD_MAX
  const inR = new Uint8Array(w * h)
  const st = []
  for (const i of seeds) if (ok(i)) { inR[i] = 1; st.push(i) }
  if (st.length < seeds.length * R.MIN_SEED_SHARE) return { fail: 'band_not_plate' }   // the food sits on no uniform surface
  while (st.length) {
    const i = st.pop(), x = i % w, y = (i / w) | 0
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j >= 0 && !inR[j] && !food[j] && ok(j)) { inR[j] = 1; st.push(j) }
    }
  }
  for (let i = 0; i < w * h; i++) if (food[i] || (dist[i] >= 0 && dist[i] < 2)) inR[i] = 1   // the plate holds the food
  let area = 0, border = 0, perim = 0
  const pts = []
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x
    if (!inR[i]) continue
    area++
    const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1 || !inR[i - 1] || !inR[i + 1] || !inR[i - w] || !inR[i + w]
    if (!edge) continue
    perim++
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border++
    pts.push([x, y])
  }
  const res = { area, foodShare: n / area, borderShare: border / Math.max(1, perim) }
  if (area > R.MAX_FRAME_SHARE * w * h) return { fail: 'leak', ...res }
  if (res.borderShare > R.MAX_BORDER_SHARE) return { fail: 'leak_border', ...res }
  if (area < P.MIN_PLATE_TO_FOOD * n) return { fail: 'ring_is_food', ...res }
  const hull = convexHull(pts)
  if (hull.length < 3) return { fail: 'no_fit', ...res }
  // caliper widths of the hull
  let wmin = Infinity, wmax = 0, amin = 0
  for (let k = 0; k < 90; k++) {
    const t = (Math.PI * k) / 90, c = Math.cos(t), s = Math.sin(t)
    let lo = Infinity, hi = -Infinity
    for (const [x, y] of hull) { const d = x * c + y * s; if (d < lo) lo = d; if (d > hi) hi = d }
    const wd = hi - lo
    if (wd < wmin) { wmin = wd; amin = t }
    if (wd > wmax) wmax = wd
  }
  // round or square: how well the outline (hull boundary, densely sampled) fits an ellipse
  const dense = []
  for (let k = 0; k < hull.length; k++) {
    const a = hull[k], b = hull[(k + 1) % hull.length], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2))
    for (let j = 0; j < m; j++) dense.push([a[0] + ((b[0] - a[0]) * j) / m, a[1] + ((b[1] - a[1]) * j) / m])
  }
  const e = fitEllipse(dense)
  const dev = e ? dense.map(([x, y]) => Math.abs(ellipseRadius(e, x, y) - 1)).sort((a, b) => a - b)[Math.floor(dense.length * 0.9)] : 1
  const round = e && dev <= R.ROUND_DEV && e.b / e.a >= P.MIN_AXIS_RATIO
  const out = { ...res, shape: round ? 'round' : 'square', fitDev: dev, wmin, wmax, theta: amin }
  if (round) return { ...out, across: 2 * e.a, tilt: e.b / e.a, cx: e.cx, cy: e.cy, a: e.a, b: e.b }
  return { ...out, across: wmin, tilt: 1 }
}

/** The plate ruler: the region method first (round + square plates), the rim-ring method as a fallback. */
export function findPlate(gray, food, w, h) {
  const r = detectPlateRegion(gray, food, w, h)
  if (!r.fail) return { method: 'region', ...r }
  const c = detectPlate(gray, food, w, h)
  if (!c.fail) return { method: 'ring', shape: 'round', across: 2 * c.a, tilt: c.b / c.a, ...c }
  return { fail: `${r.fail}/${c.fail}`, region: r, ring: c }
}
