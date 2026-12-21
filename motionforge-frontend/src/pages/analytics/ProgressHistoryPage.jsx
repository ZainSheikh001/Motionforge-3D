import { athleteSummaryText } from '../../utils/athleteMetrics'
import { setLabel } from '../../utils/setTracker'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, Trash2 } from 'lucide-react'
import { SectionLabel } from '../../components/ui/Kit'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import { Skeleton, EmptyAnalytics, LoadError, ExerciseIcon, SyncMarker } from '../../components/ui/DataStates'
import { usePendingSessions } from '../../hooks/useAnalytics'
import { shownScore } from '../../utils/sessionScoring'
import useAnalyticsStore from '../../store/analyticsStore'
import { getSessions, deleteSession, outbox } from '../../services/sessionService'
import {
  SELECTABLE_EXERCISES, accuracyVariant, exerciseMeta, formatDuration, mergeSessions, outcomeText, sessionDate,
} from '../../utils/sessionDisplay'

const PAGE_SIZE = 20
const inputCls = 'h-10 bg-white/[0.05] border border-white/10 rounded-full px-4 text-sm text-white focus:outline-none focus:border-mf-lime focus:ring-4 focus:ring-mf-lime/20 [color-scheme:dark] [&>option]:bg-mf-surface'
const dayStartIso = (d) => (d ? new Date(`${d}T00:00:00`).toISOString() : null)
const dayEndIso = (d) => (d ? new Date(new Date(`${d}T00:00:00`).getTime() + 86_400_000).toISOString() : null)

/** In-page confirmation (no window.confirm). */
const ConfirmDelete = ({ row, busy, onCancel, onConfirm }) => (
  <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4" role="dialog" aria-modal="true">
    <Card className="max-w-sm w-full">
      <h3 className="mf-display text-white text-3xl mb-2">Delete this session?</h3>
      <p className="text-mf-muted text-sm mb-5">
        {exerciseMeta(row.exercise_type).name} · {sessionDate(row.started_at)}. Its reps and injury flags are removed too,
        and your analytics update. This can't be undone.
      </p>
      <div className="flex gap-3 justify-end">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
        <button onClick={onConfirm} disabled={busy}
          className="bg-mf-danger/15 border border-mf-danger/50 hover:bg-mf-danger/25 disabled:opacity-60 text-mf-danger font-display text-lg tracking-wide uppercase h-11 px-6 rounded-full mf-focus">
          {busy ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </Card>
  </div>
)

const ProgressHistoryPage = () => {
  const navigate = useNavigate()
  const pending = usePendingSessions()
  const version = useAnalyticsStore((s) => s.version)          // a save / delete elsewhere → reload
  const [exercise, setExercise] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [pages, setPages] = useState(1)
  const [nonce, setNonce] = useState(0)
  const [result, setResult] = useState({ key: null, items: [], total: 0, error: null })
  const [confirm, setConfirm] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const filters = useMemo(() => ({
    exercise: exercise || undefined, status: status || undefined, from: dayStartIso(from) ?? undefined, to: dayEndIso(to) ?? undefined,
  }), [exercise, status, from, to])
  const reqKey = JSON.stringify([filters, pages, nonce, version])

  useEffect(() => {
    let alive = true
    Promise.all(Array.from({ length: pages }, (_, i) => getSessions({ ...filters, page: i + 1, limit: PAGE_SIZE })))
      .then((res) => { if (alive) setResult({ key: reqKey, items: res.flatMap((r) => r.items), total: res[0]?.total ?? 0, error: null }) })
      .catch((error) => { if (alive) setResult((r) => ({ ...r, key: reqKey, error })) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqKey])
  const loading = result.key !== reqKey

  // records still in the outbox, filtered like the server rows
  const pendingShown = pending.filter((p) => {
    const r = p.record
    if (exercise && r.exercise_type !== exercise) return false
    if (from && r.started_at < dayStartIso(from)) return false
    if (to && r.started_at >= dayEndIso(to)) return false
    return true
  })
  const rows = mergeSessions(result.items, pendingShown).filter((r) => !status || r.status === status)
  const resetPaging = (fn) => (v) => { fn(v); setPages(1) }

  const doDelete = async () => {
    setDeleting(true)
    try {
      if (confirm.id) await deleteSession(confirm.id)
      else outbox.discard(confirm.client_session_id)       // never reached the server
      setConfirm(null)
      setNonce((n) => n + 1)
    } catch {
      setResult((r) => ({ ...r, error: new Error('delete failed') }))
      setConfirm(null)
    } finally {
      setDeleting(false)
    }
  }

  const noFilters = !exercise && !status && !from && !to
  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto pb-12">

        <div className="pt-8 pb-6 md:pt-10">
          <SectionLabel>Analytics</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Session History</h1>
          <p className="text-mf-muted mt-3">Review all your past workouts</p>
        </div>

        {/* Filter bar */}
        <div className="flex flex-wrap gap-3 mb-6">
          <select aria-label="Filter by exercise" value={exercise} onChange={(e) => resetPaging(setExercise)(e.target.value)} className={inputCls}>
            <option value="">All exercises</option>
            {SELECTABLE_EXERCISES.map((k) => <option key={k} value={k}>{exerciseMeta(k).name}</option>)}
          </select>
          <select aria-label="Filter by status" value={status} onChange={(e) => resetPaging(setStatus)(e.target.value)} className={inputCls}>
            <option value="">Completed + incomplete</option>
            <option value="completed">Completed</option>
            <option value="incomplete">Incomplete</option>
          </select>
          <input type="date" value={from} onChange={(e) => resetPaging(setFrom)(e.target.value)} className={inputCls} aria-label="From date" />
          <input type="date" value={to} onChange={(e) => resetPaging(setTo)(e.target.value)} className={inputCls} aria-label="To date" />
        </div>

        {result.error && <LoadError what="your sessions" onRetry={() => setNonce((n) => n + 1)} />}

        {/* Session list */}
        <div className="space-y-3 mf-stagger">
          {loading && rows.length === 0 && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}
          {rows.map((row) => {
            const m = exerciseMeta(row.exercise_type)
            const incomplete = row.status === 'incomplete'
            const open = () => navigate(row.id ? `/workout/summary?id=${row.id}` : `/workout/summary?cid=${row.client_session_id}`)
            return (
              <Card key={row.client_session_id ?? row.id} padding="sm" hover className={['rounded-2xl', incomplete ? 'opacity-60' : ''].join(' ')}>
                <div className="flex items-center gap-4 px-1 py-1">
                  <button onClick={open} className="flex items-center gap-4 flex-1 min-w-0 text-left mf-focus rounded-xl">
                    <ExerciseIcon exercise={row.exercise_type} />
                    <div className="flex-1 min-w-0">
                      <p className="text-white font-semibold text-sm flex items-center gap-2">
                        {m.name}{setLabel(row) && <span className="text-xs text-white/80 font-normal">· {setLabel(row)}</span>}{incomplete && <span className="text-[11px] text-mf-muted font-normal">{outcomeText(row)}</span>}
                        {row.sync && <SyncMarker state={row.sync} />}
                      </p>
                      <p className="text-mf-muted text-xs">{sessionDate(row.started_at)} · {formatDuration(row.duration_seconds)}{row.mode && ` · ${row.mode === 'athlete' ? 'Athlete' : row.mode === 'gym' ? 'Gym' : row.mode}`}</p>
                      {row.mode === 'athlete' && athleteSummaryText(row.athlete_metrics) && (
                        <p className="text-mf-lime/80 text-xs">{athleteSummaryText(row.athlete_metrics)}</p>
                      )}
                    </div>
                    <div className="text-right hidden sm:block shrink-0">
                      <p className="mf-display text-white text-2xl leading-none">{row.reps_valid} reps</p>
                      {row.reps_rejected > 0 && <p className="text-mf-muted text-xs">+{row.reps_rejected} not counted</p>}
                    </div>
                    {shownScore(row) != null
                      ? <Badge variant={accuracyVariant(shownScore(row))}>{Math.round(shownScore(row))}%</Badge>
                      : <span className="text-xs text-mf-muted shrink-0">No score</span>}
                    <ChevronRight size={14} className="text-mf-muted shrink-0" />
                  </button>
                  <button onClick={() => setConfirm(row)} aria-label="Delete session"
                    className="text-mf-muted hover:text-mf-danger w-8 h-8 flex items-center justify-center rounded-full hover:bg-mf-danger/10 shrink-0 mf-focus">
                    <Trash2 size={14} />
                  </button>
                </div>
              </Card>
            )
          })}
        </div>

        {!loading && result.items.length < result.total && (
          <div className="mt-6 text-center">
            <Button variant="secondary" arrow onClick={() => setPages((p) => p + 1)}>Load More</Button>
          </div>
        )}

        {!loading && !result.error && rows.length === 0 && (noFilters ? <EmptyAnalytics title="No sessions yet" text="Every workout you finish is listed here." /> : (
          <Card className="text-center py-12"><p className="text-mf-muted">No sessions found for the selected filter.</p></Card>
        ))}
      </main>
      {confirm && <ConfirmDelete row={confirm} busy={deleting} onCancel={() => setConfirm(null)} onConfirm={doDelete} />}
    </div>
  )
}

export default ProgressHistoryPage
