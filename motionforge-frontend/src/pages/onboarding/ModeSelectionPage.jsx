import { useState, useEffect } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Dumbbell, Activity, ArrowRight, CheckCircle, Shield, MessageCircle, Building2 } from 'lucide-react'
import Button from '../../components/ui/Button'
import useProfileStore from '../../store/profileStore'
import useAuthStore from '../../store/authStore'
import { updateOnboardingStep } from '../../services/api'
import { ONBOARDING_STEPS } from '../../utils/constants'
import Logo from '../../components/brand/Logo'
import { usePreferences } from '../../services/preferencesService'
import { modePageRedirect } from '../../utils/nutrition/onboardingFlow'
import { isEnabled } from '../../utils/features'

const steps = ['Profile', 'Use', 'Mode', 'Preferences']

const StepIndicator = ({ current }) => (
  <div className="flex items-center justify-center gap-3 mb-8">
    {steps.map((label, i) => {
      const idx = i + 1
      const done = idx < current
      const active = idx === current
      return (
        <div key={label} className="flex items-center gap-3">
          <div className="flex flex-col items-center gap-1">
            <div className={[
              'w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold border-2 transition-colors',
              done   ? 'bg-mf-lime border-mf-lime text-black'
              : active ? 'border-mf-lime text-mf-lime bg-mf-lime/10'
              :          'border-white/10 text-mf-muted bg-white/[0.05]',
            ].join(' ')}>
              {done ? <CheckCircle size={14} /> : idx}
            </div>
            <span className={['text-xs', active ? 'text-white' : 'text-mf-muted'].join(' ')}>{label}</span>
          </div>
          {i < steps.length - 1 && (
            <div className={['h-px w-12 mb-5 transition-colors', done ? 'bg-mf-lime' : 'bg-white/[0.08]'].join(' ')} />
          )}
        </div>
      )
    })}
  </div>
)

const modes = [
  {
    key: 'gym',
    icon: Building2,
    title: 'Gym Training',
    subtitle: 'Gym Mode',
    description: 'Strength and control with dumbbells: controlled reps, more sets.',
    features: [
      'Squat, dumbbell curl, shoulder press, side bend and push-up',
      'Strength plan: upper / lower & core days, fewer reps, longer rest',
      'Summary focused on form and control',
    ],
  },
  {
    key: 'athlete',
    icon: Dumbbell,
    title: 'Athletic Performance',
    subtitle: 'Athlete Mode',
    description: 'Bodyweight performance and conditioning: more reps, short rest, endurance.',
    features: [
      'Push-up, squat, shoulder press and side bend',
      'Conditioning plan: more reps, short rest',
      'Athlete stats: reps per minute, consistency, fatigue check and a 60-second max-reps challenge',
    ],
  },
]

const ModeSelectionPage = () => {
  const navigate = useNavigate()
  const profileStore = useProfileStore()
  const authStore = useAuthStore()
  const [selected, setSelected] = useState('athlete')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const { nutrition_enabled: nutritionOn } = usePreferences()
  // the Mode step is for Workout-only users; a Workout + Nutrition user who lands here goes on (mode = Gym)
  const skipTo = isEnabled('nutritionLayer') ? modePageRedirect({ nutritionOn }) : null

  useEffect(() => {
    const mode = profileStore.profile?.preferred_mode
    // only the modes offered on this page (Posture is not offered here)
    if (modes.some((m) => m.key === mode)) setSelected(mode)
  }, [profileStore.profile])

  const handleContinue = async () => {
    setLoading(true)
    setError('')
    try {
      await profileStore.saveMode(selected)
      await updateOnboardingStep(ONBOARDING_STEPS.MODE_DONE)
      authStore.updateOnboardingStep(ONBOARDING_STEPS.MODE_DONE)
      navigate('/onboarding/preferences')
    } catch {
      setError('Failed to save. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  if (skipTo) return <Navigate to={skipTo} replace />

  return (
    <div className="mf-root relative min-h-screen bg-mf-bg flex">
      <div className="mf-blobs" aria-hidden="true"><span /></div>
      <div className="relative z-10 hidden lg:flex flex-col justify-between w-2/5 border-r border-white/10 p-12">
        <Logo size="lg" />
        <div className="space-y-6">
          <div>
            <h2 className="mf-display text-white text-7xl mb-4">
              Select your<br /><span className="text-mf-lime">training path</span>
            </h2>
            <p className="text-mf-muted text-sm">
              Your mode shapes your plan: which exercises, how many reps and sets, and how long you rest.
            </p>
          </div>
          <ul className="space-y-4">
            {[
              { icon: Activity,      text: '3D pose analysis at 30 FPS' },
              { icon: Shield,        text: 'Plan volume and rest set per mode' },
              { icon: CheckCircle,   text: 'Personalised corrections' },
              { icon: MessageCircle, text: 'Switch modes any time in Settings' },
            ].map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-white/80 text-sm">
                <div className="w-9 h-9 bg-mf-lime/10 border border-mf-lime/30 rounded-full flex items-center justify-center shrink-0">
                  <Icon size={14} className="text-mf-lime" />
                </div>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-mf-muted">© {new Date().getFullYear()} MotionForge 3D · COMSATS University</p>
      </div>

      <div className="relative z-10 flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-lg">
          <div className="text-center mb-2">
            <p className="text-mf-lime text-[11px] font-semibold uppercase tracking-[0.18em]">Step 3 of 4</p>
          </div>

          <StepIndicator current={3} />

          <div className="mb-6">
            <h2 className="mf-display text-white text-4xl mb-1">Choose Training Mode</h2>
            <p className="text-mf-muted text-sm">Select the training mode that best fits your fitness goals</p>
          </div>

          {error && (
            <div className="bg-mf-danger/10 border border-mf-danger/35 text-mf-danger text-sm rounded-2xl px-4 py-3 mb-4">
              {error}
            </div>
          )}

          <div className="space-y-4 mb-6">
            {modes.map(({ key, icon: Icon, title, subtitle, description, features }) => {
              const isSelected = selected === key
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelected(key)}
                  className={[
                    'w-full text-left rounded-3xl p-5 border transition-all duration-300 mf-focus',
                    isSelected ? 'glass-lime border-mf-lime/70 shadow-[0_0_36px_-10px_rgba(200,255,26,0.55)]' : 'glass hover:border-mf-lime/40',
                  ].join(' ')}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-4">
                      <div className={['w-12 h-12 rounded-full flex items-center justify-center shrink-0', isSelected ? 'bg-mf-lime text-black' : 'bg-mf-lime/10 border border-mf-lime/25 text-mf-lime'].join(' ')}>
                        <Icon size={20} />
                      </div>
                      <div>
                        <p className="text-xs text-mf-muted mb-0.5">{subtitle}</p>
                        <h3 className="mf-display text-white text-3xl mb-1">{title}</h3>
                        <p className="text-mf-muted text-sm leading-relaxed mb-3">{description}</p>
                        <ul className="space-y-1">
                          {features.map((f) => (
                            <li key={f} className="flex items-center gap-2 text-xs text-mf-muted">
                              <CheckCircle size={11} className="text-mf-lime shrink-0" /> {f}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                    <ArrowRight size={18} className={isSelected ? 'text-mf-lime' : 'text-mf-muted'} />
                  </div>
                </button>
              )
            })}
          </div>

          <Button fullWidth arrow loading={loading} onClick={handleContinue}>
            Continue to Preferences
          </Button>
        </div>
      </div>
    </div>
  )
}

export default ModeSelectionPage
