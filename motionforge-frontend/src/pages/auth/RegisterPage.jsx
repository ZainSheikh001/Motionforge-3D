import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import useAuthStore from '../../store/authStore'
import { registerUser } from '../../services/api'
import { clearOnboarding, setOnboardingStep } from '../../utils/onboardingManager'
import { ONBOARDING_STEPS, PASSWORD_RULES } from '../../utils/constants'
import AuthShell from '../../components/layout/AuthShell'
import { apiErrorMessage } from '../../utils/apiError'
import { passwordTooLong } from '../../utils/passwordRules'

const getStrength = (pw) => {
  if (!pw) return null
  if (pw.length < PASSWORD_RULES.MIN_LENGTH) return { label: 'Weak', color: 'bg-mf-danger', width: 'w-1/3' }
  if (pw.length < 10 || !/\d/.test(pw)) return { label: 'Medium', color: 'bg-white/[0.08]', width: 'w-2/3' }
  return { label: 'Strong', color: 'bg-mf-lime', width: 'w-full' }
}

const RegisterPage = () => {
  const navigate = useNavigate()
  const { login } = useAuthStore()
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' })
  const [agreed, setAgreed] = useState(false)
  const [errors, setErrors] = useState({})
  const [loading, setLoading] = useState(false)
  const [apiError, setApiError] = useState('')

  const strength = getStrength(form.password)

  const set = (field) => (e) => {
    setForm((p) => ({ ...p, [field]: e.target.value }))
    setErrors((p) => ({ ...p, [field]: '' }))
  }

  const validate = () => {
    const errs = {}
    if (!form.name.trim()) errs.name = 'Full name is required'
    if (!form.email.trim()) errs.email = 'Email is required'
    else if (!/\S+@\S+\.\S+/.test(form.email)) errs.email = 'Enter a valid email'
    if (!form.password) errs.password = 'Password is required'
    else if (form.password.length < PASSWORD_RULES.MIN_LENGTH) errs.password = `Password must be at least ${PASSWORD_RULES.MIN_LENGTH} characters`
    else if (passwordTooLong(form.password)) errs.password = PASSWORD_RULES.TOO_LONG
    if (form.confirm !== form.password) errs.confirm = 'Passwords do not match'
    if (!agreed) errs.terms = 'You must accept the terms'
    return errs
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setApiError('')
    const errs = validate()
    if (Object.keys(errs).length) { setErrors(errs); return }
    setLoading(true)
    try {
      const res = await registerUser(form.email, form.password, form.name)
      const { access_token, user } = res.data
      clearOnboarding()
      setOnboardingStep(ONBOARDING_STEPS.NOT_STARTED)
      login(user, access_token)
      navigate('/onboarding/profile')
    } catch (err) {
      setApiError(apiErrorMessage(err, 'Registration failed. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell title="Create account" subtitle="Real-time form feedback, joint health and optional nutrition tracking." side={{ heading: ['Join the smarter', 'way to train.'] }}>
          {apiError && (
            <div className="bg-mf-danger/10 border border-mf-danger/35 text-mf-danger text-sm rounded-2xl px-4 py-3 mb-4">
              {apiError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Full Name"
              placeholder="Alex Johnson"
              value={form.name}
              onChange={set('name')}
              error={errors.name}
            />
            <Input
              label="Email address"
              type="email"
              placeholder="you@example.com"
              value={form.email}
              onChange={set('email')}
              error={errors.email}
            />

            {/* Password + strength */}
            <div>
              <Input
                label="Password"
                type="password"
                placeholder="Create a strong password"
                value={form.password}
                onChange={set('password')}
                error={errors.password}
              />
              {strength && (
                <div className="mt-2">
                  <div className="h-1.5 bg-white/[0.08] rounded-full overflow-hidden">
                    <div className={['h-full rounded-full transition-all duration-300', strength.color, strength.width].join(' ')} />
                  </div>
                  <p className={['text-xs mt-1', strength.label === 'Weak' ? 'text-mf-danger' : strength.label === 'Medium' ? 'text-white' : 'text-mf-lime'].join(' ')}>
                    {strength.label} password
                  </p>
                </div>
              )}
            </div>

            <Input
              label="Confirm Password"
              type="password"
              placeholder="Repeat your password"
              value={form.confirm}
              onChange={set('confirm')}
              error={errors.confirm}
            />

            {/* Terms */}
            <div>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => { setAgreed(e.target.checked); setErrors((p) => ({ ...p, terms: '' })) }}
                  className="mt-0.5 w-4 h-4 accent-[#C8FF1A]"
                />
                <span className="text-sm text-mf-muted leading-relaxed">
                  I agree to the{' '}
                  <span className="text-mf-lime cursor-pointer hover:underline underline-offset-2">Terms of Service</span>
                  {' '}and{' '}
                  <span className="text-mf-lime cursor-pointer hover:underline underline-offset-2">Privacy Policy</span>
                </span>
              </label>
              {errors.terms && <p className="text-xs text-mf-danger mt-1">{errors.terms}</p>}
            </div>

            <Button type="submit" fullWidth arrow loading={loading} className="mt-2">
              Create Account
            </Button>
          </form>

          <p className="text-center text-xs text-mf-muted mt-6">
            Already have an account?{' '}
            <Link to="/login" className="text-mf-lime hover:underline underline-offset-2 transition-colors">
              Login
            </Link>
          </p>
    </AuthShell>
  )
}

export default RegisterPage
