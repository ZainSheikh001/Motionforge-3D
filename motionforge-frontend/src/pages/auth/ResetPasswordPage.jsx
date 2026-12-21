import { useState, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle, AlertTriangle } from 'lucide-react'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import { resetPassword } from '../../services/api'
import AuthShell from '../../components/layout/AuthShell'
import { apiErrorMessage } from '../../utils/apiError'
import { passwordTooLong } from '../../utils/passwordRules'
import { PASSWORD_RULES } from '../../utils/constants'

const ResetPasswordPage = () => {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token')
  const containerRef = useRef(null)

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  if (!token) {
    return (
      <AuthShell title="Invalid reset link">
        <div className="text-center">
          <AlertTriangle size={48} className="text-white mx-auto mb-4" />
          <p className="text-mf-muted text-sm mb-6">
            This link is missing a token. Please request a new password reset.
          </p>
          <Link to="/forgot-password">
            <Button type="button" fullWidth>Request New Link</Button>
          </Link>
        </div>
      </AuthShell>
    )
  }

  const handleReset = async () => {
    setError('')
    const actualPassword = containerRef.current?.querySelector('[name="password"]')?.value || password
    const actualConfirm = containerRef.current?.querySelector('[name="confirm"]')?.value || confirm

    if (!actualPassword) { setError('Password is required'); return }
    if (actualPassword.length < PASSWORD_RULES.MIN_LENGTH) { setError(`Password must be at least ${PASSWORD_RULES.MIN_LENGTH} characters`); return }
    if (passwordTooLong(actualPassword)) { setError(PASSWORD_RULES.TOO_LONG); return }
    if (actualPassword !== actualConfirm) { setError('Passwords do not match'); return }

    setLoading(true)
    try {
      await resetPassword(token, actualPassword)
      setDone(true)
    } catch (err) {
      setError(apiErrorMessage(err, 'This link has expired. Please request a new one.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell title="Set new password" subtitle={`Choose a strong password of at least ${PASSWORD_RULES.MIN_LENGTH} characters.`}>
        {done ? (
          <div className="bg-mf-lime/10 border border-mf-lime/30 rounded-3xl p-6 text-center">
            <CheckCircle size={40} className="text-mf-lime mx-auto mb-3" />
            <h2 className="mf-display text-white text-3xl mb-2">Password updated!</h2>
            <p className="text-mf-muted text-sm mb-5">
              Your password has been reset successfully. You can now log in with your new password.
            </p>
            <Button type="button" fullWidth onClick={() => navigate('/login')}>
              Go to Login
            </Button>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <h2 className="mf-display text-white text-2xl mb-1">Create new password</h2>
              <p className="text-mf-muted text-sm">Choose a strong password of at least {PASSWORD_RULES.MIN_LENGTH} characters.</p>
            </div>

            {error && (
              <div className="bg-mf-danger/10 border border-mf-danger/35 text-mf-danger text-sm rounded-2xl px-4 py-3 mb-4">
                {error}
              </div>
            )}

            <div ref={containerRef} className="space-y-4">
              <Input
                label="New password"
                type="password"
                name="password"
                autoComplete="new-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError('') }}
                onKeyDown={(e) => { if (e.key === 'Enter') handleReset() }}
              />
              <Input
                label="Confirm new password"
                type="password"
                name="confirm"
                autoComplete="new-password"
                placeholder="••••••••"
                value={confirm}
                onChange={(e) => { setConfirm(e.target.value); setError('') }}
                onKeyDown={(e) => { if (e.key === 'Enter') handleReset() }}
              />
              <Button type="button" fullWidth loading={loading} onClick={handleReset}>
                Reset Password
              </Button>
            </div>
          </>
        )}

        <div className="mt-8 text-center">
          <Link
            to="/login"
            className="inline-flex items-center gap-2 text-sm text-mf-muted hover:text-white transition-colors"
          >
            <ArrowLeft size={14} /> Back to Login
          </Link>
        </div>
    </AuthShell>
  )
}

export default ResetPasswordPage
