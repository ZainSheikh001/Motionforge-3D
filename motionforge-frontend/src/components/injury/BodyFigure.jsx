import { LEVEL_COLORS } from '../../utils/injuryLibrary'

/** Front-facing figure (same drawing as the Injury Risk page): knees, spine, shoulders / elbows coloured by the body
 *  check level; grey when a region has no level yet (never shown as Low without data). */
export default function BodyFigure({ regions, className = 'w-44 h-auto' }) {
  const c = (r) => LEVEL_COLORS[regions?.[r]?.level] ?? 'rgba(255,255,255,0.25)'
  const line = 'rgba(255,255,255,0.18)'
  return (
    <svg viewBox="0 0 160 300" className={className} role="img" aria-label="Body regions coloured by form risk" data-testid="body-figure">
      <circle cx="80" cy="26" r="16" fill="none" stroke={line} strokeWidth="3" />
      <path d="M44 70 L30 120 L24 168" stroke={line} strokeWidth="6" fill="none" strokeLinecap="round" />
      <path d="M116 70 L130 120 L136 168" stroke={line} strokeWidth="6" fill="none" strokeLinecap="round" />
      <path d="M64 150 L58 216 L56 284" stroke={line} strokeWidth="7" fill="none" strokeLinecap="round" />
      <path d="M96 150 L102 216 L104 284" stroke={line} strokeWidth="7" fill="none" strokeLinecap="round" />
      <path d="M80 46 L80 150" stroke={c('spine')} strokeWidth="9" strokeLinecap="round" />
      <path d="M44 70 L116 70" stroke={line} strokeWidth="6" strokeLinecap="round" />
      <path d="M64 150 L96 150" stroke={line} strokeWidth="6" strokeLinecap="round" />
      {[[44, 70], [116, 70], [30, 120], [130, 120]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="8" fill={c('shoulder')} />)}
      {[[58, 216], [102, 216]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="10" fill={c('knee')} />)}
    </svg>
  )
}
