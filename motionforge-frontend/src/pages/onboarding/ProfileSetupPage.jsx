import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { User, CheckCircle } from 'lucide-react'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import Card from '../../components/ui/Card'
import useProfileStore from '../../store/profileStore'
import useAuthStore from '../../store/authStore'
import { updateOnboardingStep } from '../../services/api'
import { ONBOARDING_STEPS } from '../../utils/constants'
import { apiErrorMessage } from '../../utils/apiError'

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

const FITNESS_LEVELS = [
  { value: 'beginner',     label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced',     label: 'Advanced' },
]

const ProfileSetupPage = () => {
  const navigate = useNavigate()
  const profileStore = useProfileStore()
  const authStore = useAuthStore()

  const [form, setForm] = useState({ full_name: '', age: '', height: '', weight: '', injuryHistory: '' })
  const [fitnessLevel, setFitnessLevel] = useState('intermediate')
  const [errors, setErrors] = useState({})
  const [loading, setLoading] = useState(false)
  const [apiError, setApiError] = useState('')

  useEffect(() => {
    const prefill = async () => {
      const profile = await profileStore.fetchProfile()
      setForm({
        full_name:     profile?.full_name      || '',
        age:           profile?.age            != null ? String(profile.age) : '',
        height:        profile?.height_cm      != null ? String(profile.height_cm) : '',
        weight:        profile?.weight_kg      != null ? String(profile.weight_kg) : '',
        injuryHistory: profile?.injury_history || '',
      })
      if (profile?.fitness_level) setFitnessLevel(profile.fitness_level)
    }
    prefill()
  }, [])

  const set = (field) => (e) => {
    setForm((p) => ({ ...p, [field]: e.target.value }))
    setErrors((p) => ({ ...p, [field]: '' }))
  }

  const validate = () => {
    const errs = {}
    if (!form.age || isNaN(form.age) || +form.age < 10 || +form.age > 100) errs.age = 'Enter a valid age (10–100)'
    if (!form.height || isNaN(form.height) || +form.height < 50 || +form.height > 250) errs.height = 'Enter height in cm (50–250)'
    if (!form.weight || isNaN(form.weight) || +form.weight < 10 || +form.weight > 300) errs.weight = 'Enter weight in kg (10–300)'
    return errs
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setApiError('')
    const errs = validate()
    if (Object.keys(errs).length) { setErrors(errs); return }
    setLoading(true)
    try {
      await profileStore.saveProfile({
        full_name:     form.full_name || undefined,
        age:           parseInt(form.age),
        height_cm:     parseFloat(form.height),
        weight_kg:     parseFloat(form.weight),
        fitness_level: fitnessLevel,
        injury_history: form.injuryHistory || undefined,
      })
      await updateOnboardingStep(ONBOARDING_STEPS.PROFILE_DONE)
      authStore.updateOnboardingStep(ONBOARDING_STEPS.PROFILE_DONE)
      navigate('/onboarding/nutrition')                 // step 2: Workout only / Workout + Nutrition (then Mode, or not)
    } catch (err) {
      setApiError(apiErrorMessage(err, 'Failed to save profile. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mf-root relative min-h-screen bg-mf-bg flex flex-col items-center justify-center px-4 py-12">
      <div className="mf-blobs" aria-hidden="true"><span /></div>
      <div className="relative z-10 w-full max-w-lg">
        <div className="text-center mb-6">
          <div className="w-12 h-12 bg-mf-lime/10 rounded-xl flex items-center justify-center mx-auto mb-3">
            <User size={24} className="text-mf-lime" />
          </div>
          <p className="text-mf-lime text-[11px] font-semibold uppercase tracking-[0.18em]">Step 1 of 4 — Getting started</p>
        </div>

        <StepIndicator current={1} />

        <Card>
          <h2 className="mf-display text-white text-4xl mb-1">Personal Details</h2>
          <p className="text-mf-muted text-sm mb-6">
            Tell us about yourself to personalise your training experience
          </p>

          {apiError && (
            <div className="bg-mf-danger/10 border border-mf-danger/35 text-mf-danger text-sm rounded-2xl px-4 py-3 mb-4">
              {apiError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <Input
              label="Full Name"
              placeholder="Alex Johnson"
              value={form.full_name}
              onChange={set('full_name')}
            />

            <div className="grid grid-cols-3 gap-4">
              <Input
                label="Age"
                type="number"
                placeholder="25"
                value={form.age}
                onChange={set('age')}
                error={errors.age}
              />
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-mf-muted mb-2 ml-1">Height</label>
                <div className="relative">
                  <Input
                    type="number"
                    placeholder="175"
                    value={form.height}
                    onChange={set('height')}
                    error={errors.height}
                  />
                  <span className="absolute right-5 top-1/2 -translate-y-1/2 text-xs text-mf-muted pointer-events-none">cm</span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-mf-muted mb-2 ml-1">Weight</label>
                <div className="relative">
                  <Input
                    type="number"
                    placeholder="70"
                    value={form.weight}
                    onChange={set('weight')}
                    error={errors.weight}
                  />
                  <span className="absolute right-5 top-1/2 -translate-y-1/2 text-xs text-mf-muted pointer-events-none">kg</span>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-mf-muted mb-2 ml-1">Fitness Level</label>
              <div className="grid grid-cols-3 gap-3">
                {FITNESS_LEVELS.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setFitnessLevel(value)}
                    className={[
                      'h-11 rounded-full text-sm font-semibold transition-all border',
                      fitnessLevel === value
                        ? 'bg-mf-lime text-black border-mf-lime'
                        : 'bg-white/[0.04] text-mf-muted border-white/10 hover:border-white/20 hover:text-white',
                    ].join(' ')}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="profile-injury-history" className="block text-xs font-semibold uppercase tracking-wider text-mf-muted mb-2 ml-1">
                Injury History <span className="text-mf-muted font-normal">(optional)</span>
              </label>
              <textarea
                id="profile-injury-history"
                rows={3}
                placeholder="Describe any previous injuries or physical limitations..."
                value={form.injuryHistory}
                onChange={set('injuryHistory')}
                className="w-full bg-white/[0.04] border border-white/10 rounded-lg px-4 py-3 text-sm text-white placeholder:text-mf-muted focus:outline-none focus:border-mf-lime focus:ring-1 focus:ring-mf-lime resize-none transition-colors"
              />
            </div>

            <Button type="submit" fullWidth arrow loading={loading}>
              Save Profile &amp; Continue
            </Button>
          </form>
        </Card>
      </div>
    </div>
  )
}

export default ProfileSetupPage
