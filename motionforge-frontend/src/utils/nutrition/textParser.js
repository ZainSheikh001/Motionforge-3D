// Text logging: "2 roti, 1 plate biryani, half bowl daal chana, 200 g rice, chai" → foods + grams.
// Matched against the catalogue's names, ids and aliases (longest match wins) and each food's
// servings. Quantity words in English and Roman Urdu (ek, do, teen, aadha, …). A unit the food has no
// serving for falls back to the default serving (and says so); grams / ml are taken as weight
// (ml at 1 g / ml, as in the servings table). Unknown text is returned, never guessed.
import { allFoods, defaultServing } from './catalog.js'

const NUMBER_WORDS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  half: 0.5, quarter: 0.25, ek: 1, do: 2, teen: 3, char: 4, chaar: 4, panch: 5, paanch: 5, aadha: 0.5, adha: 0.5,
  aadhi: 0.5, adhi: 0.5, dhai: 2.5, dedh: 1.5, double: 2,
}
// unit words → the servings unit they mean ('' = the food's default serving)
const UNIT_WORDS = {
  plate: 'plate', plates: 'plate', bowl: 'bowl', bowls: 'bowl', katori: 'bowl', pyala: 'bowl', pyali: 'cup',
  cup: 'cup', cups: 'cup', glass: 'glass', glasses: 'glass', piece: 'piece', pieces: 'piece', pc: 'piece', pcs: 'piece',
  slice: 'slice', slices: 'slice', egg: 'egg', eggs: 'egg', serving: 'serving', servings: 'serving', portion: 'serving',
  can: 'can', bottle: 'bottle_500ml', tsp: 'tsp', tbsp: 'tbsp', spoon: 'tbsp', chamach: 'tbsp',
  g: 'g', gm: 'g', gms: 'g', gram: 'g', grams: 'g', kg: 'kg', ml: 'ml',
}
const FILLER = new Set(['of', 'and', 'with', 'x', 'small', 'medium', 'normal', 'big', 'large', 'full', 'ki', 'ka', 'ke', 'aur'])
const SIZE_WORDS = { small: 0.7, chhota: 0.7, choti: 0.7, large: 1.4, big: 1.4, bara: 1.4, bari: 1.4 }

const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}.\s/]/gu, ' ').replace(/\s+/g, ' ').trim()

// every name a food is known by, longest first (so "chicken karahi" beats "chicken")
const NAMES = (() => {
  const out = []
  for (const f of allFoods()) {
    const names = new Set([f.name, f.id.replace(/_/g, ' '), ...(f.aliases || [])].map(norm).filter(Boolean))
    for (const n of names) out.push({ name: n, food: f })
  }
  // common spellings that are not in the table's aliases
  const extra = { chai: 'tea', chawal: 'plain_rice', rice: 'plain_rice', daal: 'daal_masoor', dal: 'daal_masoor', anda: 'boiled_egg', egg: 'boiled_egg', chapati: 'roti', biryani: 'chicken_biryani', dahi: 'yogurt_raita' }
  for (const [n, id] of Object.entries(extra)) {
    const f = allFoods().find((x) => x.id === id)
    if (f && !out.some((o) => o.name === n)) out.push({ name: n, food: f })
  }
  return out.sort((a, b) => b.name.length - a.name.length)
})()

function parseQty(tokens) {
  // leading number or fraction or number word(s): "2", "1.5", "1/2", "half", "do"
  let qty = null, used = 0
  const t = tokens[0]
  if (t != null) {
    if (/^\d+(\.\d+)?$/.test(t)) { qty = parseFloat(t); used = 1 }
    else if (/^\d+\/\d+$/.test(t)) { const [a, b] = t.split('/').map(Number); if (b) { qty = a / b; used = 1 } }
    else if (/^\d+(\.\d+)?(g|gm|gms|kg|ml)$/.test(t)) { const m = t.match(/^(\d+(?:\.\d+)?)(\D+)$/); return { qty: parseFloat(m[1]), used: 1, unit: UNIT_WORDS[m[2]] } }
    else if (NUMBER_WORDS[t] != null) { qty = NUMBER_WORDS[t]; used = 1 }
  }
  return { qty, used }
}

/** Parse one part ("1 plate biryani") → { food, qty, unit, grams, size, note } | { unmatched } */
export function parsePart(raw) {
  const text = norm(raw)
  if (!text) return null
  let tokens = text.split(' ')
  const q = parseQty(tokens)
  let qty = q.qty ?? 1
  let unit = q.unit ?? null
  tokens = tokens.slice(q.used)
  let size = 1
  // unit / size words before the food name
  while (tokens.length) {
    const t = tokens[0]
    if (!unit && UNIT_WORDS[t]) { unit = UNIT_WORDS[t]; tokens.shift(); continue }
    if (SIZE_WORDS[t]) { size = SIZE_WORDS[t]; tokens.shift(); continue }
    if (FILLER.has(t)) { tokens.shift(); continue }
    break
  }
  let rest = tokens.join(' ')
  // trailing "x2" / "2x" / "(2)"
  const tail = rest.match(/\s(?:x\s?)?(\d+(?:\.\d+)?)\s?x?$/)
  if (tail && q.qty == null) { qty = parseFloat(tail[1]); rest = rest.slice(0, tail.index) }
  const hit = NAMES.find((n) => rest === n.name || rest.startsWith(n.name + ' ') || rest.endsWith(' ' + n.name) || rest.includes(' ' + n.name + ' '))
  if (!hit) return { unmatched: raw.trim() }
  const food = hit.food
  // a unit word AFTER the food ("biryani 1 plate", "rice 200g")
  const after = rest.replace(hit.name, ' ').trim().split(' ').filter(Boolean)
  for (const t of after) {
    const m = t.match(/^(\d+(?:\.\d+)?)(g|gm|gms|kg|ml)$/)
    if (m) { qty = parseFloat(m[1]); unit = UNIT_WORDS[m[2]] }
    else if (/^\d+(\.\d+)?$/.test(t)) qty = parseFloat(t)
    else if (!unit && UNIT_WORDS[t]) unit = UNIT_WORDS[t]
    else if (SIZE_WORDS[t]) size = SIZE_WORDS[t]
  }
  let grams, note = null, servingUnit
  if (unit === 'g' || unit === 'ml') { grams = qty; servingUnit = unit }
  else if (unit === 'kg') { grams = qty * 1000; servingUnit = 'g' }
  else {
    const s = (unit && food.servings.find((x) => x.unit === unit)) || defaultServing(food)
    if (unit && s && s.unit !== unit) note = `no "${unit}" serving for ${food.name}: used 1 ${s.unit}`
    grams = qty * (s?.grams ?? 0)
    servingUnit = s?.unit
  }
  grams = Math.round(grams * size * 10) / 10
  return { food, qty, unit: servingUnit, size, grams, note, text: raw.trim() }
}

/** Split on commas, "and", "aur", "+", new lines and ";" → { items, unmatched } */
export function parseMealText(input) {
  const parts = String(input || '').split(/,|;|\n|\+|\band\b|\baur\b|\bwith\b/i).map((s) => s.trim()).filter(Boolean)
  const items = [], unmatched = []
  for (const p of parts) {
    const r = parsePart(p)
    if (!r) continue
    if (r.unmatched) unmatched.push(r.unmatched)
    else if (r.grams > 0) items.push(r)
  }
  return { items, unmatched }
}
