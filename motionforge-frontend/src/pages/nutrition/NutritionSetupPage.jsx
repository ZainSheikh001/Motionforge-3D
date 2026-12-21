import { useNavigate } from 'react-router-dom'
import { SectionLabel } from '../../components/ui/Kit'
import NutritionQuestions from '../../components/nutrition/NutritionQuestions'

/** Switch nutrition on later (from Profile): the same questions as onboarding step 4 — goal + activity → food →
 *  health check. Nothing about routines or workout times. */
const NutritionSetupPage = () => {
  const navigate = useNavigate()
  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-2xl mx-auto pb-12">
        <div className="pt-8 pb-5 md:pt-10">
          <SectionLabel>Nutrition</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-6xl">Set up nutrition</h1>
        </div>
        <NutritionQuestions onDone={() => navigate('/nutrition')} onCancel={() => navigate('/settings/profile')} />
      </main>
    </div>
  )
}

export default NutritionSetupPage
