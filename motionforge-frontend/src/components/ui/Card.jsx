const paddings = {
  sm: 'p-4',
  md: 'p-6',
  lg: 'p-8',
}

// Glass card. `tone="lime"` = faint lime tint; `hover` = lift + lime border on hover.
const Card = ({ children, className = '', padding = 'md', tone, hover = false, ...rest }) => {
  return (
    <div
      {...rest}
      className={[
        tone === 'lime' ? 'glass-lime' : 'glass',
        'rounded-3xl text-white',
        hover ? 'glass-hover' : '',
        paddings[padding] || paddings.md,
        className,
      ].join(' ')}
    >
      {children}
    </div>
  )
}

export default Card
