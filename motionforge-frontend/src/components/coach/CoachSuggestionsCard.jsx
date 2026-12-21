import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bot, ChevronRight } from 'lucide-react'
import useProfileStore from '../../store/profileStore'
import { getLocalWorkoutPrefs, prefsFromProfile } from '../../utils/workoutPlanGenerator'
import { coachPlan, reviewPlan } from '../../services/journeyService'

/** AI Coach page: only "N suggestions waiting" → My Plan, where they're approved / rejected next to
 *  their exercise. Hidden when nothing is waiting or the Coach can't run (offline, posture mode). */
const CoachSuggestionsCard = () => {
  const profile = useProfileStore((s) => s.profile)
  const [waiting, setWaiting] = useState(null)
  const mode = profile?.preferred_mode || 'gym'
  const prefs = prefsFromProfile(profile) || getLocalWorkoutPrefs()

  useEffect(() => {
    if (mode === 'posture' || !prefs) return undefined
    let alive = true
    reviewPlan(coachPlan(mode, prefs)).then((s) => { if (alive) setWaiting(s.waiting) }).catch(() => {})
    return () => { alive = false }
  }, [mode, prefs?.fitness_level, prefs?.workout_goal]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!waiting) return null
  return (
    <Link to="/workout-plan" data-testid="coach-waiting"
      className="glass-lime rounded-3xl px-5 py-4 mb-5 flex items-center gap-3 mf-focus hover:brightness-110 transition">
      <span className="w-10 h-10 rounded-full bg-mf-lime text-black flex items-center justify-center shrink-0"><Bot size={18} /></span>
      <span className="flex-1">
        <span className="block text-white font-semibold">{waiting} plan {waiting === 1 ? 'suggestion' : 'suggestions'} waiting</span>
        <span className="block text-xs text-white/70">Review {waiting === 1 ? 'it' : 'them'} in My Plan: nothing changes until you approve.</span>
      </span>
      <ChevronRight size={18} className="text-white" />
    </Link>
  )
}

export default CoachSuggestionsCard
