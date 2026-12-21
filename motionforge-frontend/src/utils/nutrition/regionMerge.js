// Merge detector regions that are really ONE dish, before the portion step, so a dish's calories are
// never counted twice. The detector sometimes splits one plate of food into two regions (desi test:
// 64 regions for 52 annotated dishes — ml-pipeline/food/reports/phase3_report.md).
//
// Two regions merge when
//   1. DUPLICATE: ≥ DUPLICATE_OVERLAP of the smaller mask lies inside the other — the same object
//      detected twice (any names, countable foods too: that is one piece, not two);
//   2. SAME DISH: same top-1 name AND they share a border (≥ SAME_DISH_CONTACT of the smaller region's
//      edge touches the other) or overlap — a dish split in two. Two plates that only touch at the rim
//      stay separate, and so do small touching pieces (the larger region must cover ≥ SAME_DISH_MIN_AREA
//      of the frame);
//   3. SAME GROUP: same food group (e.g. two meat curries) AND ≥ GROUP_OVERLAP of the smaller mask overlaps.
// Rules 2 and 3 never apply to countable foods (roti, samosa, kabab, egg, fruit …): separate pieces
// stay separate. Thresholds were set on the Roboflow validation split only (not the desi test).
// Merging is transitive (A~B, B~C → one item). Pure functions; no DOM, no model.
//
// region = {
//   box: [x0, y0, x1, y1]             detector box, any pixel space shared by all regions
//   mask?: { w, h, data: Uint8Array }  0/1 mask on a common grid (the detector's 160×160 proto grid)
//   score: number                      detector confidence
//   top: [{ cls, p }, …]               classifier choices, best first (top-3)
// }
// info(cls) → { group, category }      category: 'countable' | 'heaped' | 'drink'
import { NUTRITION } from '../constants.js'

const M = NUTRITION.MERGE

export function maskArea(mask) {
  let n = 0
  for (let i = 0; i < mask.data.length; i++) n += mask.data[i] ? 1 : 0
  return n
}

export function maskIntersection(a, b) {
  let n = 0
  for (let i = 0; i < a.data.length; i++) n += a.data[i] && b.data[i] ? 1 : 0
  return n
}

/** True if any cell of `a` is within `r` cells (Chebyshev) of a cell of `b`. */
export function masksTouch(a, b, r = M.TOUCH_CELLS) {
  const { w, h } = a
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!a.data[y * w + x]) continue
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx
          if (xx >= 0 && xx < w && b.data[yy * w + xx]) return true
        }
      }
    }
  }
  return false
}

/** Share of `a`'s edge cells (mask cells with a 4-neighbour outside the mask) within `r` cells of `b`. */
export function maskContact(a, b, r = M.TOUCH_CELLS) {
  const { w, h } = a
  let edge = 0, touching = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!a.data[i]) continue
      const isEdge = x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
        !a.data[i - 1] || !a.data[i + 1] || !a.data[i - w] || !a.data[i + w]
      if (!isEdge) continue
      edge++
      let near = false
      for (let dy = -r; dy <= r && !near; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx
          if (xx >= 0 && xx < w && b.data[yy * w + xx]) { near = true; break }
        }
      }
      if (near) touching++
    }
  }
  return edge ? touching / edge : 0
}

function overlapShare(a, b) {
  if (a.mask && b.mask) {
    return maskIntersection(a.mask, b.mask) / Math.max(1, Math.min(maskArea(a.mask), maskArea(b.mask)))
  }
  const ix = Math.max(0, Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]))
  const iy = Math.max(0, Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]))
  return (ix * iy) / Math.max(1, Math.min(areaOf(a), areaOf(b)))
}

export function boxesTouch(a, b, pad = M.TOUCH_BOX_PX) {
  return a[0] - pad <= b[2] && b[0] - pad <= a[2] && a[1] - pad <= b[3] && b[1] - pad <= a[3]
}

const top1 = (r) => (r.top && r.top.length ? r.top[0].cls : null)
// share of the frame covered by the region (mask grid), or null without a mask
const areaFrac = (r) => (r.mask ? maskArea(r.mask) / (r.mask.w * r.mask.h) : null)
const areaOf = (r) => (r.mask ? maskArea(r.mask) : Math.max(0, r.box[2] - r.box[0]) * Math.max(0, r.box[3] - r.box[1]))

/** Why (or why not) two regions merge — the rule in one place. */
export function shouldMerge(a, b, info) {
  const touching = a.mask && b.mask ? masksTouch(a.mask, b.mask) : boxesTouch(a.box, b.box)
  if (!touching) return { merge: false, why: 'apart' }
  const share = overlapShare(a, b)
  if (share >= M.DUPLICATE_OVERLAP) return { merge: true, why: 'duplicate' }
  const ca = top1(a), cb = top1(b)
  if (!ca || !cb) return { merge: false, why: 'no_name' }
  const ia = info(ca) || {}, ib = info(cb) || {}
  if (ia.category === 'countable' || ib.category === 'countable') return { merge: false, why: 'countable' }
  if (ca === cb) {
    const big = Math.max(areaFrac(a), areaFrac(b))
    if (big !== null && big < M.SAME_DISH_MIN_AREA) return { merge: false, why: 'small_pieces' }
    if (share > 0) return { merge: true, why: 'same_dish' }
    // contact measured from the smaller region (a small piece pressed against a big one)
    const [s, l] = areaOf(a) <= areaOf(b) ? [a, b] : [b, a]
    const contact = s.mask && l.mask ? maskContact(s.mask, l.mask) : 1
    if (contact >= M.SAME_DISH_CONTACT) return { merge: true, why: 'same_dish' }
    return { merge: false, why: 'same_dish_only_touching' }
  }
  if (ia.group && ia.group === ib.group) {
    if (share >= M.GROUP_OVERLAP) return { merge: true, why: 'same_group_overlap' }
    return { merge: false, why: 'same_group_little_overlap' }
  }
  return { merge: false, why: 'different_dish' }
}

function combine(members) {
  const areas = members.map(areaOf)
  const total = areas.reduce((s, x) => s + x, 0) || 1
  const box = [
    Math.min(...members.map((r) => r.box[0])), Math.min(...members.map((r) => r.box[1])),
    Math.max(...members.map((r) => r.box[2])), Math.max(...members.map((r) => r.box[3])),
  ]
  let mask
  if (members.every((r) => r.mask)) {
    const { w, h } = members[0].mask
    const data = new Uint8Array(w * h)
    for (const r of members) for (let i = 0; i < data.length; i++) if (r.mask.data[i]) data[i] = 1
    mask = { w, h, data }
  }
  // area-weighted dish probabilities over every name any member proposed
  const p = new Map()
  members.forEach((r, k) => (r.top || []).forEach(({ cls, p: q }) => p.set(cls, (p.get(cls) || 0) + (q * areas[k]) / total)))
  const top = [...p.entries()].map(([cls, q]) => ({ cls, p: q })).sort((x, y) => y.p - x.p).slice(0, 3)
  return { box, mask, score: Math.max(...members.map((r) => r.score)), top, merged_from: members.length }
}

/**
 * Merge regions of the same dish. Returns { items, merges } where items keep their original order
 * (by first member) and merges lists [i, j, why] pairs that were joined (for logging / tests).
 */
export function mergeRegions(regions, info) {
  const n = regions.length
  const parent = Array.from({ length: n }, (_, i) => i)
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const merges = []
  // 1. duplicates, strongest first: a weaker region lying inside a kept one is absorbed by THAT region
  //    only (no chaining through it, so a weak duplicate can't pull in a real neighbouring piece)
  const order = [...regions.keys()].sort((a, b) => regions[b].score - regions[a].score)
  const kept = []
  for (const i of order) {
    const host = kept.find((k) => overlapShare(regions[k], regions[i]) >= M.DUPLICATE_OVERLAP)
    if (host === undefined) kept.push(i)
    else { parent[i] = host; merges.push([host, i, 'duplicate']) }
  }
  // 2. one dish split in two (rules 2–3) among the kept regions, transitive
  kept.sort((a, b) => a - b)
  for (let x = 0; x < kept.length; x++) {
    for (let y = x + 1; y < kept.length; y++) {
      const i = kept[x], j = kept[y]
      const d = shouldMerge(regions[i], regions[j], info)
      if (d.merge) {
        merges.push([i, j, d.why])
        parent[find(j)] = find(i)
      }
    }
  }
  const groups = new Map()
  for (let i = 0; i < n; i++) {
    const r = find(i)
    if (!groups.has(r)) groups.set(r, [])
    groups.get(r).push(regions[i])
  }
  const items = [...groups.values()].map((g) => (g.length === 1 ? { ...g[0], merged_from: 1 } : combine(g)))
  return { items, merges }
}
