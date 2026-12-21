import { useMemo } from 'react'

/**
 * One-shot confetti burst (CSS transform / opacity only, ~2.4 s, pointer-events none). Used only
 * for real celebration moments: all sets done, level up. Hidden for prefers-reduced-motion.
 */
const COLORS = ['#C8FF1A', '#FFFFFF', '#B4F000', '#9A9A9A']

// deterministic pieces (no Math.random in render): a small LCG seeded by the count
function makePieces(pieces) {
  let seed = 1234567 + pieces
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  return Array.from({ length: pieces }, (_, i) => ({
      left: rnd() * 100,
      delay: rnd() * 0.6,
      dur: 1.8 + rnd() * 1.2,
      drift: (rnd() - 0.5) * 220,
      spin: (rnd() - 0.5) * 900,
      w: 6 + rnd() * 6,
      h: 8 + rnd() * 10,
      color: COLORS[i % COLORS.length],
      round: rnd() > 0.7,
    }))
}

const Confetti = ({ pieces = 70 }) => {
  const bits = useMemo(() => makePieces(pieces), [pieces])
  return (
    <div aria-hidden="true" className="mf-confetti pointer-events-none fixed inset-0 z-[80] overflow-hidden" data-testid="confetti">
      {bits.map((b, i) => (
        <span key={i} style={{
          left: `${b.left}%`, width: b.w, height: b.h, background: b.color,
          borderRadius: b.round ? 9999 : 2,
          animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s`,
          '--drift': `${b.drift}px`, '--spin': `${b.spin}deg`,
        }} />
      ))}
    </div>
  )
}

export default Confetti
