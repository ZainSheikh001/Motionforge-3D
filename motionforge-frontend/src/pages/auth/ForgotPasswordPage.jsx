import { useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Mail, ArrowLeft, CheckCircle } from 'lucide-react'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import { forgotPassword } from '../../services/api'
import AuthShell from '../../components/layout/AuthShell'

const ForgotPasswordPage = () => {
  const containerRef = useRef(null)
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  const handleSubmit = async () => {
    setError('')
    const actualEmail = containerRef.current?.querySelector('[name="email"]')?.value || email
    setEmail(actualEmail)

    if (!actualEmail.trim()) { setError('Email is required'); return }
    if (!/\S+@\S+\.\S+/.test(actualEmail)) { setError('Enter a valid email'); return }

    setLoading(true)
    try {
      await forgotPassword(actualEmail)
      setSent(true)
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell title="Password recovery" subtitle="We'll email you a link to reset it.">
        {sent ? (
          <div className="bg-mf-lime/10 border border-mf-lime/30 rounded-3xl p-6 text-center">
            <CheckCircle size={40} className="text-mf-lime mx-auto mb-3" />
            <h2 className="mf-display text-white text-3xl mb-2">Check your inbox</h2>
            <p className="text-mf-muted text-sm leading-relaxed">
              If an account exists for <span className="text-white">{email}</span>, you'll receive a
              password reset link within a few minutes.
            </p>
            <p className="text-mf-muted text-xs mt-3">Check your spam folder if you don't see it.</p>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <h2 className="mf-display text-white text-2xl mb-1">Forgot your password?</h2>
              <p className="text-mf-muted text-sm">
                Enter your account email and we'll send you a link to reset your password.
              </p>
            </div>

            {error && (
              <div className="bg-mf-danger/10 border border-mf-danger/35 text-mf-danger text-sm rounded-2xl px-4 py-3 mb-4">
                {error}
              </div>
            )}

            <div ref={containerRef} className="space-y-4">
              <Input
                label="Email address"
                type="email"
                name="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError('') }}
                onKeyDown={(e) => { if (e.key === 'Enter') handleSubmit() }}
                rightIcon={<Mail size={15} />}
              />
              <Button type="button" fullWidth loading={loading} onClick={handleSubmit}>
                Send Reset Link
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

export default ForgotPasswordPage
