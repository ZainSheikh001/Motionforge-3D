import { tone } from '../../theme/tone'

// Lime bar on a faint track; fills from the left on mount (transform only, see .mf-fill).
// `color` may be an old palette class from utils — tone() maps it.
const ProgressBar = ({
  percentage = 0,
  color,
  showLabel = false,
  height = 'h-2',
  className = '',
}) => {
  const clamped = Math.min(100, Math.max(0, percentage))

  return (
    <div className={['flex items-center gap-3', className].join(' ')}>
      <div className={['flex-1 bg-white/[0.08] rounded-full overflow-hidden', height].join(' ')}>
        <div
          className={['mf-fill rounded-full transition-[width] duration-500', height, color ? tone(color) : 'bg-mf-lime'].join(' ')}
          style={{ width: `${clamped}%` }}
        />
      </div>
      {showLabel && (
        <span className="text-xs text-mf-muted w-9 text-right shrink-0 tabular-nums">{clamped}%</span>
      )}
    </div>
  )
}

export default ProgressBar
