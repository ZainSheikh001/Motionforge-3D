// lime / success = good · athlete = orange (Athlete only) · danger = bad · warning = in-between (white) · info / purple = neutral glass
const variants = {
  lime:    'bg-mf-lime text-black',
  success: 'bg-mf-lime/15 text-mf-lime border border-mf-lime/30',
  athlete: 'bg-mf-athlete/15 text-mf-athlete border border-mf-athlete/35',
  danger:  'bg-mf-danger/15 text-mf-danger border border-mf-danger/30',
  warning: 'bg-white/[0.08] text-white border border-white/20',
  info:    'bg-white/[0.06] text-white border border-white/10',
  purple:  'bg-white/[0.06] text-white border border-white/10',
}

const Badge = ({ variant = 'info', children, className = '' }) => {
  return (
    <span
      className={[
        'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold leading-none',
        variants[variant] || variants.info,
        className,
      ].join(' ')}
    >
      {children}
    </span>
  )
}

export default Badge
