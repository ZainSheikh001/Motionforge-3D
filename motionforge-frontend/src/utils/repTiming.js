/**
 * Real per-rep time (2026-12-08) — a measurement on top of the engine's rep events. It reads only what the
 * validator already decides every frame (each unit's stage: resting at the start pose or in a rep) plus the frame's
 * raw mover angle (calculateAllAngles) and its real timestamp (performance.now() at the pose result; for a video
 * file that clock follows the clip's playback). Nothing here changes what counts as a rep, its errors or its score.
 *
 * Why: the engine's durationMs runs from leaving the start band to re-entering it (a press: elbow above 110° and
 * back). The part of the rep inside the band (a press's bottom, ~90°–110° and back) was cut off — a steady 3 s press
 * read ~1.9 s ("Fast") — and where the band edge fell in each rep moved the time by a few tenths of a second.
 *
 * A rep runs from the turnaround at the start pose before it to the turnaround at the start pose after it:
 *   turnaround = the frames around the most start-ward value of that rest, within a margin of it (the smaller of
 *     MOVEMENT.TURNAROUND_DEG and TURNAROUND_FRACTION × the rep's range — the engine's own turnaround constants),
 *     found by scanning back from the moment the next rep leaves the band (and forward from the moment the rep
 *     returned), so drift elsewhere in a long rest (the resting arm while the other one presses) doesn't count
 *   the movement stops there: arriving at speed v, a smooth turnaround needs 2·margin / v to stop (constant
 *     deceleration over the margin), so the rep ends at arrival + that (and the next one starts that long before it
 *     leaves). Time spent there beyond it is a pause between reps — it belongs to neither rep, however long it is.
 *     No pause → both reps share one boundary: the middle of the band return and the next band leave (both on the
 *     steep part of the movement, so a frame's noise hardly moves them; no time lost or counted twice).
 *   up = start → arriving at the top turnaround, down = leaving it → end (a hold at the top in neither)
 * Same rule for every exercise. Raw angles are de-spiked (centred 3-frame median) and averaged over ± SMOOTH_MS.
 * Accuracy ≈ one frame interval (stored per rep as step_ms).
 */
import { MOVEMENT as M } from './constants'
import { MOVEMENT_SPECS } from './movementSpecs'

const isNum = (x) => typeof x === 'number' && Number.isFinite(x)
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null }
const IN_REP = new Set(['moving', 'bottom'])
const MAX_HIST = 900               // frames kept per rest / rep (30 s at 30 fps): older rest frames don't matter

const SMOOTH_MS = 100              // DESIGN CHOICE: ± half-width of the centred average (landmark noise of a few degrees)

/** The q values de-spiked (centred 3-frame median), then a centred average over ± SMOOTH_MS (whole frames, ≥ 1):
 *  landmark jitter of a few degrees would otherwise break a still turnaround into pieces. Centred → no time shift. */
function smooth(h) {
  const d = h.map((x, i) => (i === 0 || i === h.length - 1 ? x.q : median([h[i - 1].q, x.q, h[i + 1].q])))
  const dt = h.length > 1 ? median(h.slice(1).map((x, i) => x.t - h[i].t)) : null
  const k = isNum(dt) && dt > 0 ? Math.max(1, Math.round(SMOOTH_MS / dt)) : 1
  return d.map((_, i) => {
    let s = 0, n = 0
    for (let j = Math.max(0, i - k); j <= Math.min(d.length - 1, i + k); j++) { s += d[j]; n++ }
    return s / n
  })
}

/** The turnaround window in a run of frames whose smaller q = nearer the turnaround.
 *  fromEnd: scan back from the last frame (the rest before a rep); else forward from the first (the rest after).
 *  → { a, b (times of the first / last frame within the margin), moved (left it again in the scanned direction),
 *      arrive (stopped: a + 2·margin / entry speed), depart (b − 2·margin / exit speed); both capped at the middle } */
function window(h, margin, fromEnd) {
  if (!h.length) return null
  const s = smooth(h)
  const idx = fromEnd ? [...s.keys()].reverse() : [...s.keys()]
  let m = Infinity, stop = null
  for (const i of idx) {
    if (s[i] < m) m = s[i]
    if (s[i] > m + margin) { stop = i; break }
  }
  const inWin = idx.filter((i) => (stop == null || (fromEnd ? i > stop : i < stop)) && s[i] <= m + margin)
  if (!inWin.length) return null
  const first = Math.min(...inWin), last = Math.max(...inWin)
  const a = h[first].t, b = h[last].t, mid = (a + b) / 2
  // speed (q per ms) over ± SMOOTH_MS just outside the window; none → stop time unknown → the middle
  const speed = (i, j) => (j >= 0 && j < h.length && h[j].t !== h[i].t ? (s[j] - s[i]) / Math.abs(h[j].t - h[i].t) : null)
  const reach = (i, step) => {
    let j = i
    while (j + step >= 0 && j + step < h.length && Math.abs(h[j + step].t - h[i].t) <= SMOOTH_MS) j += step
    return j === i ? i + step : j
  }
  const vIn = speed(first, reach(first, -1)), vOut = speed(last, reach(last, 1))
  const arrive = vIn > 0 ? Math.min(a + (2 * margin) / vIn, mid) : mid
  const depart = vOut > 0 ? Math.max(b - (2 * margin) / vOut, mid) : mid
  return { a, b, mid, arrive, depart, moved: stop != null }
}
/** Stopped there for more than about one frame beyond what turning around needs. */
const paused = (w, step) => w.depart - w.arrive > (step ?? 0)

export function createRepTimer(exerciseType) {
  const spec = MOVEMENT_SPECS[exerciseType]
  const dir = spec?.mover?.direction === 'decrease' ? -1 : 1
  const field = spec?.mover?.field ?? null
  const minRom = spec?.mover?.minRom ?? M.TURNAROUND_DEG / M.TURNAROUND_FRACTION
  const marginFor = (rom) => Math.min(M.TURNAROUND_DEG, M.TURNAROUND_FRACTION * (isNum(rom) && rom > 0 ? rom : minRom))
  const sides = {}
  const steps = []
  let lastT = null

  const side = (s) => (sides[s] ??= { stage: null, rest: [], cur: null, waiting: null, lastRom: null, segs: [] })
  // the raw mover angle of this unit: the validator's unit value is One-Euro filtered, which lags most at slow
  // turnarounds (~0.3 s); the stages still come from the engine
  const rawOf = (angles, name) => {
    if (!angles || !field) return null
    const v = angles[field.replace('{s}', name === 'body' ? 'left' : name)]
    return isNum(v) ? v : null
  }

  /** The waiting rep's end from the rest after it. leaveT = the next rep left the band now (null: not yet / session
   *  end). A pause → it ends on arriving. No pause → the rest is the turnaround between two reps: the boundary is the
   *  middle of the band return and the next band leave (both on the steep part of the movement, so a frame's noise
   *  hardly moves them; the next rep starts at the same boundary, so no time is lost or counted twice).
   *  → the next rep's start when it is decided here, else null */
  function tryEnd(st, leaveT, final) {
    const seg = st.waiting
    if (!seg) return null
    const step = median(steps)
    const w = window(st.rest, marginFor(seg.rom), false)
    let end = null, next = null
    const bk = leaveT != null ? window(st.rest, marginFor(seg.rom), true) : null
    if (bk && w) {
      const same = bk.a <= w.b                    // one turnaround (else it moved in between, e.g. a reset)
      const arrive = w.arrive, depart = same ? Math.max(bk.depart, arrive) : bk.depart
      if (same && depart - arrive <= (step ?? 0)) { end = (seg.returnT + leaveT) / 2; next = end }
      else { end = arrive; next = depart }
    } else if (leaveT != null) { end = (seg.returnT + leaveT) / 2; next = end }
    else if (w && w.b - w.a >= 2 * (w.arrive - w.a) && paused(w, step)) end = w.arrive   // stopped: known now
    else if (final) end = w ? w.arrive : seg.returnT
    else return null                              // still turning around: wait
    seg.endT = Math.max(end, seg.returnT)
    seg.done = true
    st.waiting = null
    return next
  }

  /** Every frame: o.units from the validator, t = the frame's timestamp (ms), angles = calculateAllAngles(). */
  function onFrame(units, t, angles = null) {
    if (lastT != null && t > lastT) { steps.push(t - lastT); if (steps.length > 300) steps.shift() }
    lastT = t
    for (const [name, u] of Object.entries(units ?? {})) {
      if (!u || !u.stage) continue
      const st = side(name)
      const prev = st.stage
      st.stage = u.stage
      if (u.stage === 'missing') {
        // the body left the frame mid-rep: that rep can't be timed
        if (st.cur) { st.cur.lost = true; st.cur = null }
        continue
      }
      const raw = rawOf(angles, name) ?? (isNum(u.value) ? u.value : null)
      if (raw == null) continue
      const q = dir * raw                  // larger = further into the rep
      if (IN_REP.has(u.stage)) {
        if (!IN_REP.has(prev)) {
          // left the start band: decided once it reaches the working end (a wobble out of the band and back stays
          // part of the rest, so it can't split a pause)
          st.cur = { side: name, bandT: t, startT: null, restQ: null, rep: [], top: null, returnT: null, endT: null, done: false, rom: null, committed: false }
        }
        if (st.cur) {
          st.cur.rep.push({ t, q: -q })
          if (st.cur.rep.length > MAX_HIST) st.cur.rep.shift()
          if (!st.cur.committed && u.stage === 'bottom') {
            // a real rep: the rest before it is over — it ends the waiting rep and starts this one
            const g = st.cur
            const shared = tryEnd(st, g.bandT, true)
            const w = shared == null ? window(st.rest, marginFor(st.lastRom), true) : null
            g.startT = shared ?? (w ? w.depart : g.bandT)
            g.restQ = st.rest.length ? Math.min(...st.rest.map((x) => x.q)) : null
            g.committed = true
            st.segs.push(g)
            if (st.segs.length > 50) st.segs.shift()
            st.rest = []
          }
        }
      } else {
        if (IN_REP.has(prev) && st.cur && !st.cur.committed) {
          // a wobble: back to the rest it came from
          for (const x of st.cur.rep) st.rest.push({ t: x.t, q: -x.q })
          st.cur = null
        }
        if (IN_REP.has(prev) && st.cur) {
          // back at the start band: the rep's top turnaround and range are known; its end comes from this rest
          const g = st.cur
          const topQ = -Math.min(...g.rep.map((x) => x.q))
          g.rom = isNum(g.restQ) ? topQ - g.restQ : null
          if (isNum(g.rom)) st.lastRom = g.rom
          g.top = window(g.rep, marginFor(g.rom), false)
          g.returnT = t
          g.rep = []
          st.waiting = g
          st.cur = null
          st.rest = []
        }
        st.rest.push({ t, q })
        if (st.rest.length > MAX_HIST) st.rest.shift()
        if (st.waiting) tryEnd(st, null, false)
      }
    }
  }

  /** The segment(s) of a rep event: by side and the moment it left the start band (event.startT). */
  function segmentsFor(e) {
    const pick = (s, t0) => {
      let best = null
      for (const g of sides[s]?.segs ?? []) {
        if (g.lost || Math.abs(g.bandT - t0) > M.MERGE_WINDOW_MS) continue
        if (!best || Math.abs(g.bandT - t0) < Math.abs(best.bandT - t0)) best = g
      }
      return best
    }
    if (e.side === 'both') return ['left', 'right'].map((s) => pick(s, e.startT)).filter(Boolean)
    const g = pick(e.side, e.startT)
    return g ? [g] : []
  }

  /** { time_ms, up_ms, down_ms, step_ms } once every segment of the rep is finished, else null. */
  function timeOf(segs) {
    if (!segs.length || segs.some((g) => !g.done)) return null
    const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
    const total = mean(segs.map((g) => g.endT - g.startT))
    const tops = segs.filter((g) => g.top)
    const topIn = (g) => g.top.arrive
    const topOut = (g) => g.top.depart
    const up = tops.length ? mean(tops.map((g) => topIn(g) - g.startT)) : null
    const down = tops.length ? mean(tops.map((g) => g.endT - topOut(g))) : null
    const step = median(steps)
    return {
      time_ms: Math.max(0, Math.round(total)),
      ...(isNum(up) ? { up_ms: Math.max(0, Math.round(up)) } : {}),
      ...(isNum(down) ? { down_ms: Math.max(0, Math.round(down)) } : {}),
      ...(isNum(step) ? { step_ms: Math.round(step) } : {}),
    }
  }

  /** Session end: every rep still waiting for its rest gets its end now. */
  function finish() {
    for (const st of Object.values(sides)) tryEnd(st, null, true)
  }

  return { onFrame, segmentsFor, timeOf, finish }
}
