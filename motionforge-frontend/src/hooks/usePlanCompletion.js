import { useEffect, useMemo } from 'react'
import { useAnalytics, usePendingSessions } from './useAnalytics'
import { loadWeekSessions } from '../services/analyticsService'
import { buildCompletionMap } from '../utils/planCompletion'
import { pendingToRow } from '../utils/sessionDisplay'
import { readLoadNotes } from '../utils/injuryLoadRules'
import {
  currentWeekDates, getLocalWorkoutPrefs, getPlanWeekStartedAt, replaceCompletionMap, checkAndAdvancePlanWeek, trainingDaysOf,
} from '../utils/workoutPlanGenerator'

/**
 * This week's plan completion — built ONLY from real saved sessions: the server's completed
 * sessions of this week plus completed records still in the outbox. Today's Workout, My Plan
 * and Plan Adherence all read it. The localStorage completion map is rewritten from it (stale
 * entries from simulated-day testing or the old "Mark done" button are dropped), and the
 * plan week unlocks from it.
 *   const { map, loading, prefs } = usePlanCompletion(mode, prefs?)
 * `prefs` (the saved profile's plan inputs) wins; otherwise the cached ones.
 */
export function usePlanCompletion(mode, prefsIn = null) {
  const key = prefsIn ? `${prefsIn.fitness_level}|${prefsIn.workout_goal}|${prefsIn.days_per_week}|${prefsIn.training_days ?? ''}` : ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const prefs = useMemo(() => prefsIn ?? getLocalWorkoutPrefs(), [key])
  const pending = usePendingSessions()
  const week = useAnalytics((o) => loadWeekSessions(o), [])
  const map = useMemo(() => {
    const rows = [...(week.data?.items ?? []), ...pending.map(pendingToRow)]
    return buildCompletionMap(rows, { mode, prefs, weekDates: currentWeekDates(), since: getPlanWeekStartedAt(), notes: readLoadNotes() })
  }, [week.data, pending, mode, prefs])
  useEffect(() => {
    if (week.loading && !week.data) return          // don't wipe the cache before data arrives
    replaceCompletionMap(map)
    if (prefs) checkAndAdvancePlanWeek(trainingDaysOf(prefs).length, map)
  }, [map, week.loading, week.data, prefs])
  return { map, loading: week.loading && !week.data, error: week.error, prefs }
}
