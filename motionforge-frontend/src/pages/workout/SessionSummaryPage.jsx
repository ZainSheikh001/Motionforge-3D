import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import LoadingSpinner from '../../components/ui/LoadingSpinner'
import SessionSummaryContent from '../../components/workout/SessionSummaryContent'
import useProfileStore from '../../store/profileStore'
import {
  getLocalWorkoutPrefs,
  getTodayScheduleFromLocalPlan,
  deriveCompletionEntry,
  mergeCompletionEntry, withSessionTarget, prefsFromProfile,
  getExerciseEntry,
  getDateForWeekdayIdx,
  getSimulatedDay,
} from '../../utils/workoutPlanGenerator'
import { recordToPlanInput, isCompleted } from '../../utils/sessionRecord'
import { summaryView } from '../../utils/sessionScoring'
import { exerciseMeta } from '../../utils/sessionDisplay'
import { getLastRecord, getSession, outbox, flushOutbox } from '../../services/sessionService'
import { useServerAthleteMetrics } from '../../store/athleteResultStore'
import { writeSessionSpec } from '../../utils/setTracker'
import { usePendingSessions } from '../../hooks/useAnalytics'
import { useSessionEvents } from '../../hooks/useGamification'
import { summaryXp } from '../../utils/gamificationDisplay'
import { SYNC } from '../../utils/constants'

/**
 * Renders ONE session record — the same object saved to the backend and aggregated by the
 * dashboard / analytics. Source order: navigation state (right after End Workout) → the outbox
 * (?cid, not synced yet) → GET /sessions/{id} (?id) → the last record on this device.
 * No values are computed here; utils/sessionScoring.summaryView formats the record.
 */
const SessionSummaryPage = () => {
  const profile = useProfileStore((s) => s.profile)
  const location = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const pending = usePendingSessions()

  const fromWorkout = location.state?.record ?? null
  const serverId = params.get('id')
  const clientId = params.get('cid')
  const [fetched, setFetched] = useState({ id: null, record: null, error: null })
  useEffect(() => {
    if (!serverId || fromWorkout) return
    let alive = true
    getSession(serverId)
      .then((record) => { if (alive) setFetched({ id: serverId, record, error: null }) })
      .catch((error) => { if (alive) setFetched({ id: serverId, record: null, error }) })
    return () => { alive = false }
  }, [serverId, fromWorkout])

  const localRecord = useMemo(() => {
    if (fromWorkout) return fromWorkout
    if (clientId) {
      const queued = outbox.get(clientId)?.record
      if (queued) return queued
      const last = getLastRecord()
      if (last?.client_session_id === clientId) return last
    }
    if (serverId) return fetched.id === serverId ? fetched.record : null
    return clientId ? null : getLastRecord()
  }, [fromWorkout, serverId, clientId, fetched])
  // Athlete stats as the server saved them (it decides the 60-s challenge personal best)
  const serverAthlete = useServerAthleteMetrics(localRecord?.client_session_id)
  const record = useMemo(() => (localRecord && serverAthlete ? { ...localRecord, athlete_metrics: serverAthlete } : localRecord),
    [localRecord, serverAthlete])
  const loading = !!serverId && !fromWorkout && !record && fetched.id !== serverId

  const mode = profile?.preferred_mode ?? 'gym'
  // round 3 #6: recomputed when the profile arrives — a cold deep link (/workout/summary?id=…) used to keep the
  // "no plan" schedule computed before the profile was loaded (mode alone didn't change)
  const today = useMemo(() => getTodayScheduleFromLocalPlan(mode, prefsFromProfile(profile) ?? getLocalWorkoutPrefs()), [mode, profile])
  // Today's plan progress = valid reps summed over today's COMPLETED sessions of this exercise
  // (keyed by session, so re-rendering or re-opening never double counts). A re-opened older
  // session shows its own numbers only.
  const planDate = getDateForWeekdayIdx(getSimulatedDay())
  const planEntry = useMemo(() => {
    if (!record) return null
    const input = { ...recordToPlanInput(record), client_session_id: record.client_session_id,
      // custom sets / the 60-s challenge never count toward the plan
      completed: isCompleted(record) && record.source !== 'custom' && record.source !== 'challenge',
      targetReached: record.target_reached === true, setNumber: record.set_number ?? null, setsTotal: record.target?.sets ?? null }
    // round 2 #2: the bar's reps total = the target this session ran (today's lowered one), not the plan's
    return withSessionTarget(fromWorkout
      ? mergeCompletionEntry(getExerciseEntry(planDate, record.exercise_type), input, today)
      : deriveCompletionEntry(input, today), record)
  }, [record, today, fromWorkout, planDate])

  // (plan completion itself is rebuilt from saved sessions — hooks/usePlanCompletion — so this
  //  page no longer writes it; the outbox copy counts until the session syncs)

  const view = useMemo(() => (record ? summaryView(record) : null), [record])
  const syncItem = record && pending.find((p) => p.client_session_id === record.client_session_id)
  const syncState = syncItem ? (syncItem.status === 'failed' ? 'failed' : 'pending') : null
  // still waiting while online: nudge the outbox, so the XP appears here as soon as the save
  // lands — in place, no reload (a send already in flight is never repeated)
  useEffect(() => {
    if (syncState !== 'pending') return undefined
    const id = window.setInterval(() => { if (navigator.onLine) flushOutbox() }, SYNC.SUMMARY_FLUSH_MS)
    return () => window.clearInterval(id)
  }, [syncState])
  // what the backend awarded: on the server record (GET) or remembered from the save response
  const storedEvents = useSessionEvents(record?.client_session_id)
  const xp = summaryXp({ eligible: !!view?.xp.eligible, events: record?.gamification_events ?? storedEvents, syncState })

  if (loading) return (<div><LoadingSpinner message="Loading session…" /></div>)
  // "Start Set N": the next set of the same exercise / source / target / group — a new session
  const startSet = (setNumber) => {
    if (!record?.target || !['plan', 'custom'].includes(record.source)) return
    localStorage.setItem('mf_exercise', record.exercise_type)
    localStorage.setItem('mf_session_mode', record.mode)
    writeSessionSpec(localStorage, { source: record.source, target: record.target, set_number: setNumber, group_id: record.group_id })
    navigate('/workout/live')
  }

  if (!record) {
    return (
      <div>
        <main className="pt-24 px-4 max-w-md mx-auto text-center">
          <Card className="py-10">
            <p className="mf-display text-white text-3xl mb-2">{fetched.error ? "Couldn't load this session" : 'No session to show'}</p>
            <p className="text-mf-muted text-sm mb-6">{fetched.error ? 'Check your connection and try again.' : 'Finish a workout to see its summary here.'}</p>
            <Link to="/analytics/history"><Button variant="secondary" arrow>Session history</Button></Link>
          </Card>
        </main>
      </div>
    )
  }

  return (
    <div>
      <SessionSummaryContent record={record} view={view} exerciseName={exerciseMeta(record.exercise_type).name}
        planEntry={planEntry} syncState={syncState} xp={xp} onStartSet={startSet} weightKg={profile?.weight_kg ?? null} />
    </div>
  )
}

export default SessionSummaryPage
