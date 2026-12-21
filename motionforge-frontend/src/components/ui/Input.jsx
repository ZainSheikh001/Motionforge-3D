import { useId, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

const Input = ({
  label,
  error,
  type = 'text',
  placeholder,
  value,
  onChange,
  disabled = false,
  rightIcon,
  className = '',
  id,
  ...rest
}) => {
  const [showPassword, setShowPassword] = useState(false)
  // the label is tied to the field (screen readers announce it; clicking it focuses the field);
  // without a visible label the placeholder becomes the accessible name (QA D-10)
  const autoId = useId()
  const inputId = id ?? `in-${autoId}`
  const errorId = error ? `${inputId}-err` : undefined
  const isPassword = type === 'password'
  const inputType = isPassword ? (showPassword ? 'text' : 'password') : type

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-semibold uppercase tracking-wider text-mf-muted mb-2 ml-1">
          {label}
        </label>
      )}
      <div className="relative">
        <input
          id={inputId}
          aria-label={label ? undefined : rest['aria-label'] ?? placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
          type={inputType}
          placeholder={placeholder}
          value={value}
          onChange={onChange}
          disabled={disabled}
          className={[
            'w-full h-12 bg-white/[0.05] backdrop-blur-md border rounded-full px-5 text-sm text-white placeholder:text-mf-muted/80 focus:outline-none focus:ring-4 transition-all duration-200',
            error
              ? 'border-mf-danger focus:border-mf-danger focus:ring-mf-danger/20'
              : 'border-white/10 hover:border-white/20 focus:border-mf-lime focus:ring-mf-lime/20',
            disabled ? 'opacity-50 cursor-not-allowed' : '',
            (isPassword || rightIcon) ? 'pr-12' : '',
            className,
          ].join(' ')}
          {...rest}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
            className="absolute right-4 top-1/2 -translate-y-1/2 text-mf-muted hover:text-mf-lime transition-colors"
            tabIndex={-1}
          >
            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        )}
        {!isPassword && rightIcon && (
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-mf-muted">
            {rightIcon}
          </span>
        )}
      </div>
      {error && (
        <p id={errorId} className="mt-1.5 ml-1 text-xs text-mf-danger">{error}</p>
      )}
    </div>
  )
}

export default Input
