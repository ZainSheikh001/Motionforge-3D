/**
 * Presentation-layer colour map. Some utils/ modules (exerciseCatalog, accuracyScorer,
 * sessionDisplay) return Tailwind colour classes from the old palette; they are not edited, so
 * the UI passes those strings through tone() to get the lime / black equivalents.
 *
 *   tone('text-green-400 bg-green-900/40') → 'text-mf-lime bg-mf-lime/10'
 */
const FAMILY = {
  green: 'good', emerald: 'good', lime: 'good', teal: 'good',
  brand: 'brand', blue: 'brand', sky: 'brand', indigo: 'brand', cyan: 'brand', purple: 'brand', violet: 'brand', fuchsia: 'brand', pink: 'brand',
  amber: 'warn', yellow: 'warn', orange: 'warn', warning: 'warn',
  red: 'bad', rose: 'bad', danger: 'bad',
  success: 'good',
  slate: 'neutral', gray: 'neutral', zinc: 'neutral', muted: 'neutral',
}

// per role: text / solid bg / tinted bg / border
const ROLE = {
  good:    { text: 'text-mf-lime',    solid: 'bg-mf-lime',    tint: 'bg-mf-lime/10',    border: 'border-mf-lime/30' },
  brand:   { text: 'text-white',      solid: 'bg-white',      tint: 'bg-white/[0.06]',  border: 'border-white/15' },
  warn:    { text: 'text-white',      solid: 'bg-white',      tint: 'bg-white/[0.08]',  border: 'border-white/20' },   // orange is Athlete-only
  bad:     { text: 'text-mf-danger',  solid: 'bg-mf-danger',  tint: 'bg-mf-danger/10',  border: 'border-mf-danger/30' },
  neutral: { text: 'text-mf-muted',   solid: 'bg-white/20',   tint: 'bg-white/[0.05]',  border: 'border-white/10' },
}

const RX = /^((?:[a-z-]+:)*)(text|bg|border|ring)-([a-z]+)(?:-(\d{2,3}))?(?:\/(\d+))?$/

function mapOne(cls) {
  const m = cls.match(RX)
  if (!m) return cls
  const [, prefix, util, color, shade, alpha] = m
  const role = FAMILY[color]
  if (!role || color === 'white' || color === 'black') return cls
  const r = ROLE[role]
  const s = shade ? Number(shade) : 500
  let out
  if (util === 'text') out = r.text
  else if (util === 'bg') out = (s >= 800 || (alpha && Number(alpha) <= 40)) ? r.tint : r.solid
  else if (util === 'border') out = r.border
  else out = `ring-${r.text.slice(5)}`
  return prefix + out
}

export function tone(classes) {
  if (!classes) return classes
  return String(classes).split(/\s+/).filter(Boolean).map(mapOne).join(' ')
}
