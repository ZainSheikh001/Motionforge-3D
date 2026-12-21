import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Utensils, Clock } from 'lucide-react'
import { Modal } from '../ui/Kit'
import Button from '../ui/Button'
import { fuelText } from '../../utils/nutrition/fuelCheck'
import { usePreferences } from '../../services/preferencesService'
import useProfileStore from '../../store/profileStore'
import { getLocalWorkoutPrefs, getTodayScheduleFromLocalPlan, prefsFromProfile } from '../../utils/workoutPlanGenerator'

/** The fuel-check sheet. Every state can start the workout at once; nothing is required. */
export const FuelCheckSheet = ({ fuel, open, onClose, onStart }) => {
  const navigate = useNavigate()
  if (!fuel) return null
  const t = fuelText(fuel)
  // portalled to <body>: a transformed page container would otherwise trap the fixed-position sheet off-screen
  return createPortal(
    <Modal open={open} onClose={onClose} title={t.title}>
      <div data-testid={`fuel-sheet-${fuel.state}`}>
        <p className="text-sm text-white/90">{t.text}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {fuel.state === 'just_ate' ? <>
            <Button onClick={onStart} arrow>Start anyway</Button>
            <Button variant="secondary" onClick={onClose}>OK, later</Button>
          </> : <>
            <Button variant="secondary" onClick={() => navigate('/nutrition/log')}><Utensils size={14} className="mr-1.5" /> Add</Button>
            <Button onClick={onStart} arrow>Skip and start</Button>
          </>}
        </div>
        <p className="text-[11px] text-mf-muted mt-4">A suggestion only: the workout never waits for it.</p>
      </div>
    </Modal>,
    document.body,
  )
}

/** The quiet line on Workout Setup (the "normal" state shows only this). */
export const FuelNote = ({ fuel }) => {
  if (!fuel) return null
  const t = fuelText(fuel)
  return <p className="text-xs text-mf-muted flex items-center gap-1.5" data-testid={`fuel-note-${fuel.state}`}><Utensils size={12} /> {fuel.state === 'normal' ? t.text : t.title}</p>
}

/** "Your workout window: 18:00–18:30" (in-app only; no push notifications). */
export const WorkoutWindowNote = ({ className = '' }) => {
  const p = usePreferences()
  const profile = useProfileStore((s) => s.profile)
  const w = p.nutrition_enabled ? p.workout_window : null
  if (!w) return null
  const planPrefs = prefsFromProfile(profile) || getLocalWorkoutPrefs()
  const today = planPrefs ? getTodayScheduleFromLocalPlan(profile?.preferred_mode || 'gym', planPrefs) : null
  if (today?.isRest) return null                  // only on the plan's workout days (a level change moves them)
  return (
    <div className={['glass rounded-3xl px-5 py-3 flex items-center gap-3 text-sm text-white', className].join(' ')} data-testid="workout-window-note">
      <Clock size={16} className="text-mf-lime shrink-0" /> Your workout window today: <span className="mf-display text-xl text-mf-lime">{w.start}–{w.end}</span>
    </div>
  )
}
