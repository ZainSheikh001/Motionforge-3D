import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle, UtensilsCrossed } from 'lucide-react'
import NutritionQuestions from '../../components/nutrition/NutritionQuestions'
import useAuthStore from '../../store/authStore'
import useProfileStore from '../../store/profileStore'
import { updateOnboardingStep } from '../../services/api'
import { getOnboardingStep } from '../../utils/onboardingManager'
import { afterChoice, onboardingSteps } from '../../utils/nutrition/onboardingFlow'
import { toast } from '../../store/toastStore'
import { ONBOARDING_STEPS } from '../../utils/constants'

const StepIndicator = ({ steps, current }) => (
  <div className="flex items-center justify-center gap-3 mb-8">
    {steps.map((label, i) => {
      const done = i < current
      const active = i === current
      return (
        <div key={label} className="flex items-center gap-3">
          <div className="flex flex-col items-center gap-1">
            <div className={['w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold border-2',
              done ? 'bg-mf-lime border-mf-lime text-black' : active ? 'border-mf-lime text-mf-lime bg-mf-lime/10' : 'border-white/10 text-mf-muted bg-white/[0.05]'].join(' ')}>
              {done ? <CheckCircle size={14} /> : i + 1}
            </div>
            <span className={['text-xs', active ? 'text-white' : 'text-mf-muted'].join(' ')}>{label}</span>
          </div>
          {i < steps.length - 1 && <div className={['h-px w-12 mb-5', done ? 'bg-mf-lime' : 'bg-white/[0.08]'].join(' ')} />}
        </div>
      )
    })}
  </div>
)

/**
 * Onboarding step 2: "How do you want to use MotionForge?" (docs/nutrition_simple_2_plan.md, item 3).
 *   Workout only → the Mode step (Gym / Athlete) → Preferences.
 *   Workout + Nutrition → goal / food / health check here → Preferences; the Mode step is skipped and the mode is set
 *   to Gym through the existing PATCH /profile/me/mode.
 * Someone part-way through the old order (step mode_done) finishes onboarding here instead.
 */
const NutritionChoicePage = () => {
  const navigate = useNavigate()
  const authStore = useAuthStore()
  const saveMode = useProfileStore((s) => s.saveMode)
  const [arrivedAt] = useState(() => getOnboardingStep())
  const legacy = arrivedAt === ONBOARDING_STEPS.MODE_DONE

  async function done(nutritionOn) {
    const next = afterChoice({ step: arrivedAt, nutritionOn })
    try {
      if (next.setMode) await saveMode(next.setMode)
      if (next.markStep) {
        await updateOnboardingStep(next.markStep)
        authStore.updateOnboardingStep(next.markStep)
      }
      navigate(next.path)
    } catch {
      toast({ kind: 'error', title: 'Could not save', text: 'Check your connection and try again.' })
    }
  }

  return (
    <div className="mf-root relative min-h-screen bg-mf-bg flex flex-col items-center justify-center px-4 py-12">
      <div className="mf-blobs" aria-hidden="true"><span /></div>
      <div className="relative z-10 w-full max-w-lg">
        <div className="text-center mb-6">
          <div className="w-12 h-12 bg-mf-lime/10 rounded-xl flex items-center justify-center mx-auto mb-3">
            <UtensilsCrossed size={24} className="text-mf-lime" />
          </div>
          <p className="text-mf-lime text-[11px] font-semibold uppercase tracking-[0.18em]">{legacy ? 'Last step' : 'Step 2'}</p>
        </div>
        <StepIndicator steps={legacy ? ['Profile', 'Mode', 'Preferences', 'Use'] : onboardingSteps(false)} current={legacy ? 3 : 1} />
        <NutritionQuestions askMode onDone={done} />
      </div>
    </div>
  )
}

export default NutritionChoicePage
