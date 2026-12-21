// YOLOv8-seg post-processing in plain JS (the food detector, Phase 3), matching Ultralytics 8.3.40:
//   output0 [1, 4 + nc + 32, N]: cx, cy, w, h (640 px), class scores (already sigmoid), mask coefficients
//   output1 [1, 32, 160, 160]  : mask prototypes
// → regions { cls, score, box [x0,y0,x1,y1] (640 letterbox px), mask { w:160, h:160, data } }.
// Confidence filter, per-class NMS (IoU), mask = coefficients · prototypes > 0 (= sigmoid > 0.5),
// cropped to the box. Pure: tensors in, regions out (tested in Node with synthetic tensors).
import { NUTRITION } from '../constants.js'

const D = NUTRITION.DETECTOR

/** Letterbox geometry for a photo of w × h (Ultralytics LetterBox: centred, pad 114). */
export function letterbox(w, h, size = D.INPUT) {
  const scale = Math.min(size / w, size / h)
  const nw = Math.round(w * scale), nh = Math.round(h * scale)
  const dw = (size - nw) / 2, dh = (size - nh) / 2
  return { scale, nw, nh, left: Math.round(dw - 0.1) || 0, top: Math.round(dh - 0.1) || 0 }   // || 0: no -0
}

function iou(a, b) {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]))
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
  const inter = ix * iy
  const u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
  return u > 0 ? inter / u : 0
}

/**
 * @param out0 Float32Array of shape [C, N] (batch 1, row-major: C rows of N anchors)
 * @param out1 Float32Array of shape [32, G, G]
 */
export function decode(out0, C, N, out1, { nc = D.CLASSES.length, conf = D.CONF, iouThr = D.IOU, grid = D.MASK_GRID, size = D.INPUT, maxDet = 300 } = {}) {
  const nm = C - 4 - nc
  const cand = []
  for (let j = 0; j < N; j++) {
    let best = -1, cls = -1
    for (let c = 0; c < nc; c++) {
      const s = out0[(4 + c) * N + j]
      if (s > best) { best = s; cls = c }
    }
    if (best <= conf) continue
    const cx = out0[j], cy = out0[N + j], w = out0[2 * N + j], h = out0[3 * N + j]
    cand.push({ j, cls, score: best, box: [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2] })
  }
  cand.sort((a, b) => b.score - a.score)
  const kept = []
  for (const c of cand) {
    if (kept.length >= maxDet) break
    if (kept.some((k) => k.cls === c.cls && iou(k.box, c.box) > iouThr)) continue
    kept.push(c)
  }
  const G = grid, r = G / size
  return kept.map((k) => {
    const coef = new Float32Array(nm)
    for (let m = 0; m < nm; m++) coef[m] = out0[(4 + nc + m) * N + k.j]
    const data = new Uint8Array(G * G)
    const x0 = Math.max(0, Math.floor(k.box[0] * r)), y0 = Math.max(0, Math.floor(k.box[1] * r))
    const x1 = Math.min(G, Math.ceil(k.box[2] * r)), y1 = Math.min(G, Math.ceil(k.box[3] * r))
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        // cell centre inside the box (Ultralytics crop_mask keeps r >= x1 & r < x2 on the grid)
        if (x < k.box[0] * r || x >= k.box[2] * r || y < k.box[1] * r || y >= k.box[3] * r) continue
        let v = 0
        const p = y * G + x
        for (let m = 0; m < nm; m++) v += coef[m] * out1[m * G * G + p]
        if (v > 0) data[p] = 1
      }
    }
    return { cls: D.CLASSES[k.cls] ?? String(k.cls), score: k.score, box: k.box.map((v) => Math.round(v * 10) / 10), mask: { w: G, h: G, data } }
  })
}

/** Box from 640-letterbox px to original-photo px. */
export function toOriginal(box, lb) {
  return [(box[0] - lb.left) / lb.scale, (box[1] - lb.top) / lb.scale, (box[2] - lb.left) / lb.scale, (box[3] - lb.top) / lb.scale]
}
