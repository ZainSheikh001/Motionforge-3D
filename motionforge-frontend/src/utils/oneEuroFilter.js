/**
 * One Euro filter (Casiez et al., CHI 2012): smooths a noisy signal with little lag on fast
 * motion and strong smoothing when it's still — the cutoff frequency rises with speed.
 * Used on the values the movement validator judges, instead of a fixed moving average
 * (which lags most exactly when the user moves into a bad position).
 *
 *   const f = createOneEuroFilter({ minCutoff: 1.0, beta: 0.02, dCutoff: 1.0 })
 *   const y = f(x, tMs)
 *
 * `scale` multiplies the derivative before the speed term, so fields in small units
 * (ratios, torso lengths) react like degrees do. A gap longer than `resetAfterMs` restarts it.
 */
const alpha = (cutoffHz, dtS) => {
  const tau = 1 / (2 * Math.PI * cutoffHz)
  return 1 / (1 + tau / dtS)
}

export function createOneEuroFilter({ minCutoff = 1.0, beta = 0.02, dCutoff = 1.0, scale = 1, resetAfterMs = 500 } = {}) {
  let x = null, dx = 0, tPrev = null
  return function filter(value, tMs) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return value
    // first sample, time going backwards, or a gap (body out of frame): restart from the
    // new value instead of dragging the stale one forward
    if (x == null || tPrev == null || tMs <= tPrev || tMs - tPrev > resetAfterMs) { x = value; dx = 0; tPrev = tMs; return value }
    const dt = (tMs - tPrev) / 1000
    tPrev = tMs
    const rawDx = (value - x) / dt
    dx += alpha(dCutoff, dt) * (rawDx - dx)
    const cutoff = minCutoff + beta * Math.abs(dx * scale)
    x += alpha(cutoff, dt) * (value - x)
    return x
  }
}
