// The dish classifier head (Phase 2): L2-normalised image embedding → linear layer (W · x + b) →
// softmax → top-3. W / b / classes come from classifier_{clip,siglip}.json (format mf-food-linear-v1).
export function l2normalize(v) {
  let s = 0
  for (let i = 0; i < v.length; i++) s += v[i] * v[i]
  const n = Math.sqrt(s) || 1
  const out = new Float32Array(v.length)
  for (let i = 0; i < v.length; i++) out[i] = v[i] / n
  return out
}

export function classify(head, embedding, k = 3) {
  const x = l2normalize(embedding)
  const z = head.W.map((row, c) => {
    let s = head.b[c]
    for (let i = 0; i < x.length; i++) s += row[i] * x[i]
    return s
  })
  const m = Math.max(...z)
  const e = z.map((v) => Math.exp(v - m))
  const sum = e.reduce((a, b) => a + b, 0)
  return e.map((v, c) => ({ cls: head.classes[c], p: v / sum })).sort((a, b) => b.p - a.p).slice(0, k)
}
