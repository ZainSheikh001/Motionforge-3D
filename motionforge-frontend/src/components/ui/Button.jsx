import { ArrowRight } from 'lucide-react'

// primary = lime pill (black text) · secondary = glass pill · danger · outline · ghost.
// `arrow` adds the black circle with a white arrow at the right end (primary / secondary).
const variants = {
  primary:   'bg-mf-lime text-black hover:bg-mf-lime-hover hover:shadow-glow-sm',
  secondary: 'glass text-white hover:border-mf-lime/40',
  danger:    'bg-mf-danger text-black hover:brightness-110',
  outline:   'border border-white/20 text-white hover:border-mf-lime hover:text-mf-lime',
  ghost:     'text-mf-muted hover:text-white',
}

const sizes = {
  sm: { pad: 'h-9 px-4 text-[15px]', arrowPad: 'h-9 pl-4 pr-1 text-[15px]', circle: 'w-7 h-7', icon: 13 },
  md: { pad: 'h-11 px-6 text-[17px]', arrowPad: 'h-11 pl-6 pr-1.5 text-[17px]', circle: 'w-8 h-8', icon: 15 },
  lg: { pad: 'h-14 px-8 text-xl', arrowPad: 'h-14 pl-8 pr-2 text-xl', circle: 'w-10 h-10', icon: 18 },
}

const Button = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  fullWidth = false,
  arrow = false,
  onClick,
  type = 'button',
  children,
  className = '',
}) => {
  const isDisabled = disabled || loading
  const s = sizes[size] || sizes.md
  const withArrow = arrow && (variant === 'primary' || variant === 'secondary')

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={isDisabled}
      className={[
        'group inline-flex items-center justify-center gap-2 rounded-full font-display uppercase tracking-wide leading-none transition-all duration-300 ease-mf mf-focus',
        variants[variant] || variants.primary,
        withArrow ? `${s.arrowPad} justify-between gap-4` : s.pad,
        fullWidth ? 'w-full' : '',
        isDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer active:scale-[0.98]',
        className,
      ].join(' ')}
    >
      {loading && (
        <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
      )}
      <span className="inline-flex items-center gap-2 pt-[2px]">{children}</span>
      {withArrow && (
        <span className={['shrink-0 rounded-full flex items-center justify-center transition-transform duration-300 ease-mf group-hover:-rotate-45',
          variant === 'primary' ? 'bg-black text-white' : 'bg-mf-lime text-black', s.circle].join(' ')}>
          <ArrowRight size={s.icon} strokeWidth={2.5} />
        </span>
      )}
    </button>
  )
}

export default Button
