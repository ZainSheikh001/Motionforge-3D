import { motion, useReducedMotion } from 'framer-motion'

// A front-view squat skeleton, drawn like the app's overlay (illustrative preview).
const P = {
  head: [60, 18], ls: [46, 40], rs: [74, 40], le: [38, 62], re: [82, 62], lw: [52, 70], rw: [68, 70],
  lh: [50, 82], rh: [70, 82], lk: [38, 106], rk: [82, 106], la: [42, 132], ra: [78, 132],
}
const BONES = [['ls', 'rs'], ['ls', 'le'], ['le', 'lw'], ['rs', 're'], ['re', 'rw'], ['ls', 'lh'], ['rs', 'rh'], ['lh', 'rh'],
  ['lh', 'lk'], ['lk', 'la'], ['rh', 'rk'], ['rk', 'ra']]

/** Glass card on the hero: a mini live-tracking preview. */
const LivePreviewCard = ({ className = '' }) => {
  const reduce = useReducedMotion()
  return (
    <div className={['glass rounded-3xl p-4 w-[240px]', className].join(' ')} aria-label="Live tracking preview">
      <div className="flex items-center justify-between mb-3">
        <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/80">
          <span className="relative flex w-2 h-2">
            {!reduce && <span className="absolute inset-0 rounded-full bg-mf-lime animate-ping opacity-60" />}
            <span className="relative w-2 h-2 rounded-full bg-mf-lime" />
          </span>
          Live tracking
        </span>
        <span className="text-[11px] text-mf-muted">Squat</span>
      </div>
      <div className="rounded-2xl bg-black/50 border border-white/[0.06] h-[150px] flex items-center justify-center">
        <motion.svg viewBox="0 0 120 145" className="h-[132px]" fill="none" aria-hidden="true"
          animate={reduce ? undefined : { y: [0, 4, 0] }} transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}>
          {BONES.map(([a, b]) => (
            <line key={a + b} x1={P[a][0]} y1={P[a][1]} x2={P[b][0]} y2={P[b][1]} stroke="#C8FF1A" strokeOpacity="0.85" strokeWidth="2.5" strokeLinecap="round" />
          ))}
          <line x1="60" y1="27" x2="60" y2="40" stroke="#C8FF1A" strokeOpacity="0.85" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx={P.head[0]} cy={P.head[1]} r="9" stroke="#C8FF1A" strokeWidth="2.2" />
          {Object.entries(P).filter(([k]) => k !== 'head').map(([k, [x, y]]) => (
            <circle key={k} cx={x} cy={y} r="3.2" fill="#C8FF1A" />
          ))}
        </motion.svg>
      </div>
      <div className="mt-3 flex items-end justify-between">
        <p className="mf-display text-white text-3xl leading-none">Rep 7/10</p>
        <p className="mf-display text-mf-lime text-3xl leading-none">Form 96%</p>
      </div>
      <div className="mt-3 h-1.5 rounded-full bg-white/10 overflow-hidden">
        <div className="h-full w-[70%] rounded-full bg-mf-lime" />
      </div>
    </div>
  )
}

export default LivePreviewCard
