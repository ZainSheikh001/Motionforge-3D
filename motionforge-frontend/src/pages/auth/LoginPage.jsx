import { useState, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import useAuthStore from '../../store/authStore'
import { loginUser } from '../../services/api'
import AuthShell from '../../components/layout/AuthShell'
import { apiErrorMessage } from '../../utils/apiError'


const LoginPage = () => {
  const navigate = useNavigate()
  const { login } = useAuthStore()
  const formRef = useRef(null)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [loading, setLoading] = useState(false)
  const [apiError, setApiError] = useState('')

  const handleLogin = async () => {
    setErrors({})

    const container = formRef.current
    const actualEmail = container?.querySelector('[name="email"]')?.value || email
    const actualPassword = container?.querySelector('[name="password"]')?.value || password

    // Sync React state with actual field values
    setEmail(actualEmail)
    setPassword(actualPassword)

    const errs = {}
    if (!actualEmail.trim()) errs.email = 'Email is required'
    else if (!/\S+@\S+\.\S+/.test(actualEmail)) errs.email = 'Enter a valid email'
    if (!actualPassword) errs.password = 'Password is required'
    if (Object.keys(errs).length) { setErrors(errs); return }

    setLoading(true)
    try {
      const res = await loginUser(actualEmail, actualPassword)
      const { access_token, user } = res.data
      const redirectPath = login(user, access_token)
      navigate(redirectPath)
    } catch (err) {
      setPassword('')
      setApiError(apiErrorMessage(err, 'Invalid email or password.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell title="Welcome back" subtitle="Log in to continue your training.">
          {/* Form */}
          {apiError && (
            <div className="bg-mf-danger/10 border border-mf-danger/35 text-mf-danger text-sm rounded-2xl px-4 py-3 mb-4">
              {apiError}
            </div>
          )}

          <div ref={formRef} className="space-y-4">
            <Input
              label="Email address"
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setErrors((p) => ({ ...p, email: '' })); setApiError('') }}
              onKeyDown={(e) => { if (e.key === 'Enter') handleLogin() }}
              error={errors.email}
            />
            <Input
              label="Password"
              type="password"
              name="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => { setPassword(e.target.value); setErrors((p) => ({ ...p, password: '' })); setApiError('') }}
              onKeyDown={(e) => { if (e.key === 'Enter') handleLogin() }}
              error={errors.password}
            />

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" className="w-4 h-4 rounded accent-[#C8FF1A]" />
                <span className="text-sm text-mf-muted">Remember me</span>
              </label>
              <Link to="/forgot-password" className="text-sm text-mf-lime hover:underline underline-offset-2 transition-colors">
                Forgot password?
              </Link>
            </div>

            <div className="pt-1">
              <Button type="button" fullWidth arrow loading={loading} onClick={handleLogin}>
                Login
              </Button>
            </div>
          </div>

          <p className="text-center text-xs text-mf-muted mt-6">
            Don't have an account?{' '}
            <Link to="/register" className="text-mf-lime hover:underline underline-offset-2 transition-colors">
              Sign up free
            </Link>
          </p>
    </AuthShell>
  )
}

export default LoginPage
