import { useEffect, useState, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Activity, Target, Flame, Trophy,
  Play, BarChart2, ShieldAlert, Users, MessageCircle,
  ArrowRight, Coffee, Calendar, CheckCircle2, AlertTriangle, Check,
} from 'lucide-react'
import { SectionLabel } from '../../components/ui/Kit'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import { Skeleton, EmptyAnalytics, LoadError, ExerciseIcon, SyncMarker } from '../../components/ui/DataStates'
import { useAnalytics, usePendingSessions } from '../../hooks/useAnalytics'
import { loadOverview } from '../../services/analyticsService'
import { shownScore } from '../../utils/sessionScoring'
import { loadGamification } from '../../services/gamificationService'
import { useGamification } from '../../hooks/useGamification'
import NextGoalCard from '../../components/ui/NextGoalCard'
import { usePlanCompletion } from '../../hooks/usePlanCompletion'
import { isEnabled } from '../../utils/features'
import useBodyCheck from '../../hooks/useBodyCheck'
import { DashboardBodyCheckLine } from '../../components/injury/BodyCheckLine'
import { fmtXp } from '../../utils/gamificationDisplay'
import { accuracyVariant, exerciseMeta, mergeSessions, outcomeText, relativeTime } from '../../utils/sessionDisplay'
import useAuthStore from '../../store/authStore'
import useProfileStore from '../../store/profileStore'
import { dayPlannedKcal } from '../../utils/plannedCalories'
import {
  getLocalWorkoutPrefs,
  getTodayScheduleFromLocalPlan, prefsFromProfile,
  todayVolumeText,
  getDateForWeekdayIdx,
  localDateStr,
  getSimulatedDay,
  getPlanWeek,
  consumeWeekAdvancedFlag,
  TOTAL_PLAN_WEEKS,
  planExerciseName,
} from '../../utils/workoutPlanGenerator'
import { movedTo, readLoadNotes, withMoved, todayRow } from '../../utils/injuryLoadRules'
import PausedChip, { LighterChip } from '../../components/injury/PausedChip'
import LogWeightCard from '../../components/weight/LogWeightCard'
import { weeklyReport } from '../../services/journeyService'

const StatCard = ({ icon: Icon, label, value, sub, subColor = 'text-mf-lime', loading, onRetry, to }) => {
  const card = (
  <Card hover className={to && !onRetry ? 'h-full cursor-pointer' : ''}>
    <div className="flex items-start justify-between mb-5">
      <div className="w-11 h-11 rounded-full bg-mf-lime/10 border border-mf-lime/25 flex items-center justify-center">
        <Icon size={18} className="text-mf-lime" />
      </div>
    </div>
    {loading ? (
      <><Skeleton className="h-10 w-24 mb-3" /><Skeleton className="h-3 w-28" /></>
    ) : (
      <>
        <p className="mf-display text-white text-5xl mb-2">{value}</p>
        <p className="text-mf-muted text-[11px] font-semibold uppercase tracking-wider mb-1">{label}</p>
        <p className={['text-xs', subColor].join(' ')}>{sub}</p>
        {onRetry && (
          <button onClick={onRetry} className="mt-3 text-xs text-white glass hover:border-mf-lime/40 px-3 py-1 rounded-full mf-focus" data-testid="retry">
            Retry
          </button>
        )}
      </>
    )}
  </Card>
  )
  // KPI cards open their page (QA D-8). A real link: focusable with Tab, opens with Enter.
  // Not while a Retry button is shown (a button can't sit inside a link).
  if (!to || onRetry) return card
  return (
    <Link to={to} aria-label={`${label}: ${value}. Open details`} data-testid={`kpi-${label}`} className="block h-full rounded-3xl mf-focus">
      {card}
    </Link>
  )
}

/** One row of Recent Sessions — opens that session's summary. */
const RecentRow = ({ row, onOpen }) => {
  const m = exerciseMeta(row.exercise_type)
  const incomplete = row.status === 'incomplete'
  return (
    <button onClick={() => onOpen(row)} className={['w-full flex items-center justify-between gap-3 py-3 px-3 text-left rounded-2xl border border-transparent hover:border-white/10 hover:bg-white/[0.04] transition-colors mf-focus', incomplete ? 'opacity-60' : ''].join(' ')}>
      <div className="flex items-center gap-3 min-w-0">
        <ExerciseIcon exercise={row.exercise_type} size="sm" />
        <div className="min-w-0">
          <p className="text-white text-sm font-semibold truncate">{m.name}</p>
          <p className="text-mf-muted text-xs flex items-center gap-2">
            <span>{row.reps_valid} reps · {relativeTime(row.started_at)}{incomplete ? ` · ${outcomeText(row)}` : ''}</span>
            {row.sync && <SyncMarker state={row.sync} />}
          </p>
        </div>
      </div>
      {shownScore(row) != null
        ? <Badge variant={accuracyVariant(shownScore(row))}>{Math.round(shownScore(row))}%</Badge>
        : <span className="text-xs text-mf-muted shrink-0" data-testid="no-score">No score</span>}
    </button>
  )
}

const QuickLinkCard = ({ icon: Icon, label, to }) => (
  <Link to={to} className="mf-focus rounded-3xl">
    <Card hover padding="sm" className="cursor-pointer group">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-mf-lime/10 border border-mf-lime/25 flex items-center justify-center">
            <Icon size={16} className="text-mf-lime" />
          </div>
          <span className="mf-display text-white text-xl pt-[2px]">{label}</span>
        </div>
        <span className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-white transition-all duration-300 group-hover:bg-mf-lime group-hover:text-black group-hover:-rotate-45">
          <ArrowRight size={14} />
        </span>
      </div>
    </Card>
  </Link>
)

// Per-exercise status row inside Today's Workout card
const ExerciseRow = ({ ex, entry, volume, onStart, note = null, load = null, paused = {} }) => {
  // simple Joint Health (2026-12-09): the SCORE level's effect, as on Workout Setup (injuryLoadRules.todayRow):
  // "Paused · knee High" / "Lighter · shoulder Medium" + the reason line
  const injury = load && (load.action === 'paused'
    ? <PausedChip exercise={ex.key} paused={paused} />
    : load.reason && <><LighterChip exercise={ex.key} load={load} /><p className={['text-[11px] mt-0.5', load.scoreLevel === 'High' ? 'text-mf-danger' : 'text-white/70'].join(' ')} data-testid={`today-load-${ex.key}`}>{load.reason}</p></>)
  const tag = <>{note && <p className="text-[11px] text-white/70 mt-0.5" data-testid={`today-note-${ex.key}`}>{note}</p>}{injury}</>
  if (entry?.status === 'full') {
    return (
      <div className="flex items-center justify-between bg-mf-lime/[0.07] border border-mf-lime/25 rounded-2xl px-4 py-3">
        <div>
          <p className="text-white font-semibold text-sm flex items-center gap-1.5">
            <CheckCircle2 size={14} className="text-mf-lime" /> {ex.name}
          </p>
          <p className="text-mf-muted text-xs mt-0.5">{entry.reps_done} reps · {entry.accuracy}% accuracy</p>
          {tag}
        </div>
        <span className="text-black text-xs font-semibold bg-mf-lime px-3 py-1 rounded-full flex items-center gap-1"><Check size={12} strokeWidth={3} /> Done</span>
      </div>
    )
  }

  if (entry?.status === 'partial') {
    const pct = Math.round((entry.reps_done / entry.reps_target) * 100)
    return (
      <div className="flex items-center justify-between bg-white/[0.04] border border-white/10 rounded-2xl px-4 py-3 gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-white font-semibold text-sm flex items-center gap-1.5">
            <AlertTriangle size={12} className="text-white/70 shrink-0" /> {ex.name}
          </p>
          <p className="text-mf-muted text-xs mt-0.5">
            {entry.sets_total != null ? `${entry.sets_done} / ${entry.sets_total} sets` : `${entry.reps_done}/${entry.reps_target} reps · ${pct}% done`}
          </p>
          {tag}
          <div className="h-1 bg-white/[0.08] rounded-full overflow-hidden mt-1.5">
            <div className="mf-fill h-full bg-mf-lime rounded-full" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <button
          onClick={() => onStart(ex.key)}
          className="flex items-center gap-1.5 bg-white text-black text-xs font-semibold px-3.5 py-1.5 rounded-full hover:bg-mf-lime transition-colors shrink-0 mf-focus"
        >
          <Play size={11} /> Resume
        </button>
      </div>
    )
  }

  // Not started
  return (
    <div className="flex items-center justify-between bg-white/[0.04] border border-white/[0.06] rounded-2xl px-4 py-3">
      <div>
        <p className="text-white font-semibold text-sm">{ex.name}</p>
        <p className="text-mf-muted text-xs mt-0.5" data-testid={`today-volume-${ex.key}`}>
          {todayVolumeText(load, volume)} · {volume?.duration}
        </p>
        {tag}
      </div>
      <button
        onClick={() => onStart(ex.key)}
        className="flex items-center gap-1.5 bg-mf-lime hover:bg-mf-lime-hover text-black text-xs font-semibold px-3.5 py-1.5 rounded-full transition-colors mf-focus"
      >
        <Play size={11} /> Start
      </button>
    </div>
  )
}

const TodayWorkoutCard = ({ mode, body = null }) => {
  const navigate = useNavigate()
  // the saved profile's plan settings (E2E 2026-12-06: computed once at first render, a fresh login showed "Set up plan"
  // until the profile loaded — on a rest day it never recovered)
  const profile  = useProfileStore((s) => s.profile)
  const prefs    = useMemo(() => prefsFromProfile(profile) || getLocalWorkoutPrefs(), [profile])
  const dateStr  = getDateForWeekdayIdx(getSimulatedDay())
  // safer versions ("Track it as") are noted; exercises moved by an older app version still show as moved
  const loadNotes = useMemo(() => readLoadNotes(), [])
  const today    = useMemo(() => withMoved(getTodayScheduleFromLocalPlan(mode, prefs), movedTo(loadNotes, dateStr),
    Object.fromEntries(movedTo(loadNotes, dateStr).map((k) => [k, planExerciseName(k)]))), [mode, prefs, loadNotes, dateStr])
  const injuryOn = isEnabled('injury') && mode !== 'posture'
  const bodyRegions = body?.data?.regions ?? {}
  const bodyPaused = body?.data?.paused ?? {}
  const loadFor = (ex) => (injuryOn && body?.data ? todayRow({ exercise: ex.key, volume: ex.volume ?? today?.volume ?? null,
    regions: bodyRegions, paused: bodyPaused, today: localDateStr(), notes: loadNotes }) : null)
  const noteFor = (ex) => {
    const swap = Object.values(loadNotes.swaps ?? {}).find((w) => w.date === dateStr && w.from === ex.key)
    return swap ? `Safer version: ${planExerciseName(swap.to)}` : ex.moved ? 'Moved from yesterday' : null
  }
  // progress from today's real saved sessions only (hooks/usePlanCompletion)
  const { map } = usePlanCompletion(mode)
  // SRS E: today's planned total, a preview (the Session Summary shows each session's actual estimate)
  const weightKg = useProfileStore((s) => s.profile?.weight_kg ?? null)
  const todayKcal = today && !today.isRest ? dayPlannedKcal(today.exercises, weightKg) : null

  const exEntries = useMemo(
    () => (today?.exercises ?? []).map((ex) => ({ ex, entry: map[dateStr]?.[ex.key] ?? null })),
    [dateStr, today, map]
  )

  const allDone    = exEntries.length > 0 && exEntries.every((e) => e.entry?.status === 'full')
  const headerColor = allDone ? 'text-mf-lime' : exEntries.some((e) => e.entry) ? 'text-white' : 'text-mf-lime'
  const headerLabel = allDone ? "Today's Workout — All Done"
    : exEntries.some((e) => e.entry)   ? "Today's Workout — In Progress"
    : "Today's Workout"

  // ── No plan set up yet ───────────────────────────────────────────────────
  if (!prefs) {
    return (
      <Card className="flex flex-col items-center justify-center text-center py-10 gap-4">
        <div className="w-16 h-16 bg-mf-lime text-black rounded-full flex items-center justify-center">
          <Play size={28} className="ml-1" />
        </div>
        <div>
          <h3 className="mf-display text-white text-4xl mb-1">Ready to train?</h3>
          <p className="text-mf-muted text-sm">Complete your plan setup to see today's workout here.</p>
        </div>
        <Link to="/workout-plan"><Button size="lg" arrow>Set Up Plan</Button></Link>
      </Card>
    )
  }

  // ── Rest day ─────────────────────────────────────────────────────────────
  if (today?.isRest) {
    return (
      <Card className="flex flex-col items-center justify-center text-center py-10 gap-4">
        <div className="w-16 h-16 bg-white/[0.06] border border-white/10 rounded-full flex items-center justify-center">
          <Coffee size={26} className="text-white" />
        </div>
        <div>
          <h3 className="mf-display text-white text-4xl mb-1">Rest Day</h3>
          <p className="text-mf-muted text-sm max-w-xs">Recovery is where the gains happen. Hydrate, stretch lightly, and come back stronger tomorrow.</p>
        </div>
        <Link to="/workout-plan" className="text-mf-lime text-sm hover:underline flex items-center gap-1">
          View full plan <ArrowRight size={13} />
        </Link>
      </Card>
    )
  }

  // ── All exercises — each with its own status row ──────────────────────────
  return (
    <Card className="flex flex-col py-6 gap-4">
      <div className="flex items-center gap-2 px-1">
        <Calendar size={15} className={headerColor} />
        <span className={['text-[11px] font-semibold uppercase tracking-[0.16em]', headerColor].join(' ')}>
          {headerLabel}
        </span>
        {today?.dayName && <span className="text-xs text-mf-muted">· {today.dayName}</span>}
        {todayKcal != null && <span className="text-xs text-mf-muted ml-auto" data-testid="today-plan-kcal">Today's plan ≈ {todayKcal} kcal (estimate)</span>}
      </div>

      <div className="space-y-2">
        {exEntries.map(({ ex, entry }) => (
          <ExerciseRow
            key={ex.key}
            ex={ex}
            entry={entry}
            volume={ex.volume ?? today?.volume}
            note={noteFor(ex)}
            load={loadFor(ex)}
            paused={bodyPaused}
            onStart={(key) => navigate(`/workout/setup?exercise=${key}`)}
          />
        ))}
      </div>

      <div className="flex items-center justify-between px-1 mt-1">
        {allDone ? (
          <Link to="/analytics" className="text-mf-lime text-xs hover:underline flex items-center gap-1">
            View Analytics <ArrowRight size={12} />
          </Link>
        ) : (
          <span className="text-xs text-mf-muted">
            {exEntries.filter((e) => e.entry?.status === 'full').length}/{exEntries.length} exercises done
          </span>
        )}
        <Link to="/workout-plan" className="text-mf-muted text-xs hover:text-white flex items-center gap-1">
          Full plan <ArrowRight size={12} />
        </Link>
      </div>
    </Card>
  )
}

const DashboardPage = () => {
  const { user } = useAuthStore()
  const profileStore = useProfileStore()
  const [isLoading, setIsLoading]   = useState(false)
  const [weekNumber, setWeekNumber] = useState(() => getPlanWeek())
  const [celebration, setCelebration] = useState(null)
  const bodyCheck = useBodyCheck()              // injury module: nothing is fetched while the `injury` flag is off

  useEffect(() => {
    const load = async () => {
      setIsLoading(true)
      try { await profileStore.fetchProfile() } catch { /* ignore */ }
      finally { setIsLoading(false) }
    }
    load()
  }, [])

  // Check week unlock on dashboard load
  useEffect(() => {
    const prefs = getLocalWorkoutPrefs()
    if (!prefs) return
    // (the week unlocks in usePlanCompletion, from real sessions)
    const flag = consumeWeekAdvancedFlag()
    if (flag) {
      setWeekNumber(flag.to)
      setCelebration(flag)
    }
  }, [])

  const profile       = profileStore.profile
  const displayName   = profile?.full_name || user?.email?.split('@')[0] || 'Athlete'
  const preferredMode = profile?.preferred_mode ?? 'gym'

  const navigate = useNavigate()
  const gam = useGamification((o) => loadGamification(o), [])
  const g = gam.data
  const overview = useAnalytics((opts) => loadOverview(opts), [])
  const pending = usePendingSessions()
  const ov = overview.data
  const recent = mergeSessions(ov?.recent_sessions ?? [], pending, 5)
  const isNew = !overview.loading && !overview.error && (ov?.total_sessions ?? 0) === 0 && recent.length === 0
  const openSession = (row) => navigate(row.id ? `/workout/summary?id=${row.id}` : `/workout/summary?cid=${row.client_session_id}`)
  const accDelta = ov?.avg_accuracy_delta

  // the weekly report is created the first time the app is opened on / after Monday (saved once a week)
  useEffect(() => { if (isEnabled('journey')) weeklyReport().catch(() => {}) }, [])

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div>

      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto pb-16">
        {/* Week unlock celebration */}
        {celebration && (
          <div className="mt-6 glass-lime rounded-3xl px-5 py-4 flex items-center gap-4">
            <div className="w-11 h-11 bg-mf-lime rounded-full flex items-center justify-center shrink-0 text-xl">🎉</div>
            <div className="flex-1">
              <p className="mf-display text-white text-2xl">Week {celebration.from} Complete!</p>
              <p className="text-white/80 text-sm">All days fully done. Week {celebration.to} of {TOTAL_PLAN_WEEKS} is now unlocked with higher volume.</p>
            </div>
            <button onClick={() => setCelebration(null)} className="text-mf-muted hover:text-white text-xs px-3 py-1.5 rounded-full border border-white/15 mf-focus">Dismiss</button>
          </div>
        )}
        <div className="pt-8 pb-8 md:pt-10">
          <SectionLabel>Dashboard</SectionLabel>
          <div className="mt-3 flex items-end gap-4 flex-wrap">
            <h1 className="mf-display text-white text-5xl md:text-7xl">
              {greeting}, {displayName}
            </h1>
            {weekNumber > 1 && (
              <span className="mb-2 bg-mf-lime/10 border border-mf-lime/35 text-mf-lime text-xs font-semibold px-3 py-1.5 rounded-full">
                Week {weekNumber} of {TOTAL_PLAN_WEEKS}
              </span>
            )}
          </div>
          <p className="text-mf-muted mt-3">Ready to train smarter today?</p>
        </div>

        {overview.error && <LoadError onRetry={overview.retry} />}

        <div className="mf-stagger grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <StatCard icon={Activity} label="Total Sessions" to="/analytics/history" loading={overview.loading && !ov}
            value={ov?.total_sessions ?? '—'}
            sub={ov ? `${ov.sessions_text}${pending.length ? ` · ${pending.length} syncing` : ''}` : '—'}
            subColor={ov?.sessions_this_week ? 'text-mf-lime' : 'text-mf-muted'} />
          <StatCard icon={Target} label="Avg Accuracy (30 days)" to="/analytics" loading={overview.loading && !ov}
            value={ov?.avg_accuracy != null ? `${ov.avg_accuracy}%` : '—'}
            sub={ov?.avg_accuracy_text ?? '—'}
            subColor={accDelta == null ? 'text-mf-muted' : accDelta >= 0 ? 'text-mf-lime' : 'text-white'} />
          <StatCard icon={Flame} label="Current Streak" to="/analytics" loading={overview.loading && !ov}
            value={ov ? `${ov.current_streak_days} ${ov.current_streak_days === 1 ? 'day' : 'days'}` : '—'}
            sub={ov ? `Personal best: ${ov.best_streak_days}` : '—'} subColor="text-mf-muted" />
          <StatCard icon={Trophy} label="Current Level" to="/gamification" loading={gam.loading && !g}
            value={g ? `Level ${g.level}` : '—'}
            sub={g ? `${g.level_title} · ${fmtXp(g.xp_points)} XP` : gam.error ? "Couldn't load your level" : '—'} subColor="text-mf-muted"
            onRetry={!g && gam.error && !gam.loading ? gam.retry : null} />
        </div>

        {g && !isNew && (
          <div className="mb-6"><NextGoalCard goal={g.next_goal} message={g.next_goal?.message ?? g.suggestion_message} /></div>
        )}

        {/* injury module: a Body check line only at Medium or High */}
        <DashboardBodyCheckLine summary={bodyCheck.data} />

        {/* weekly report (2026-12-09): weigh-ins for everyone, with the Mon / Wed / Fri morning reminder */}
        {isEnabled('journey') && <LogWeightCard />}

        {isNew && (
          <div className="mb-6">
            <EmptyAnalytics title="Start your first workout" text="Your sessions, accuracy and streak will show up here as soon as you finish one." />
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-4 mb-6">
          {/* Today's Workout */}
          <TodayWorkoutCard mode={preferredMode} body={bodyCheck} />

          {/* Recent Sessions */}
          <Card padding="sm">
            <div className="flex items-center justify-between px-3 pt-2 pb-3">
              <h3 className="mf-display text-white text-3xl">Recent Sessions</h3>
              <Link to="/analytics/history" className="text-xs font-semibold uppercase tracking-wider text-mf-lime hover:underline">View all</Link>
            </div>
            <div className="space-y-1">
              {overview.loading && !ov && recent.length === 0 && [0, 1, 2].map((i) => (
                <div key={i} className="py-3 px-2"><Skeleton className="h-9 w-full" /></div>
              ))}
              {recent.map((row) => <RecentRow key={row.client_session_id ?? row.id} row={row} onOpen={openSession} />)}
              {!overview.loading && recent.length === 0 && (
                <p className="text-mf-muted text-sm px-2 py-6 text-center">No sessions yet — your workouts will appear here.</p>
              )}
            </div>
          </Card>
        </div>

        <div>
          <SectionLabel className="mb-4">Quick Access</SectionLabel>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <QuickLinkCard icon={BarChart2}    label="Analytics"   to="/analytics" />
            {isEnabled('injury') && <QuickLinkCard icon={ShieldAlert}  label="Joint Health" to="/injury/analysis" />}
            <QuickLinkCard icon={Users}        label="Leaderboard" to="/gamification/leaderboard" />
            {isEnabled('chatbot') && <QuickLinkCard icon={MessageCircle} label="AI Chatbot"  to="/chatbot" />}
          </div>
        </div>
      </main>
    </div>
  )
}

export default DashboardPage
