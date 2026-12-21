import { useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  Trophy, Clock, Repeat2, Zap, ShieldCheck, AlertTriangle, CheckCircle, BarChart2, Dumbbell,
  Target, TrendingUp, CloudOff, Camera, RotateCcw, ArrowLeftRight, Lightbulb, Timer, Award, Star, XCircle, Flame,
} from 'lucide-react'
import Card from '../ui/Card'
import Badge from '../ui/Badge'
import Button from '../ui/Button'
import ProgressBar from '../ui/ProgressBar'
import Confetti from '../ui/Confetti'
import { parseTime } from '../../utils/sessionDisplay'
import { isEnabled } from '../../utils/features'
import { setSummary } from '../../utils/setTracker'
import { tone } from '../../theme/tone'
import AthleteStatsCard from './AthleteStatsCard'
import RepSpeedCard from './RepSpeedCard'
import { sessionSpeed } from '../../utils/repSpeed'
import SetResultCard from './SetResultCard'
import { SessionBodyCheckLine } from '../injury/BodyCheckLine'
import { sessionJoints } from '../../utils/injuryTracker'
import { REGION_TITLE } from '../../utils/injuryLibrary'
import { summaryCalories } from '../../utils/calories'

/**
 * Presentational session summary — renders a session record's view model
 * (utils/sessionScoring.summaryView) and what the backend awarded for it (`xp`, from
 * utils/gamificationDisplay.summaryXp over the save response's gamification_events).
 * No numbers are computed here.
 */
const riskLabel = (level) => ({
  Low: { color: 'text-mf-lime', bg: 'bg-mf-lime/10' },
  Medium: { color: 'text-white', bg: 'bg-white/[0.08]' },
  High: { color: 'text-mf-danger', bg: 'bg-mf-danger/10' },
}[level] ?? { color: 'text-mf-muted', bg: 'bg-white/[0.05]' })
/** Joint scope (2026-12-06): the card shows this session's worst joint the exercise loads — the body map's own score and
 *  thresholds, from the saved record (never another joint, never wrong-exercise time). */
function thisSession(record) {
  const w = sessionJoints(record)?.worst
  return w ? { text: `${REGION_TITLE[w.region]} ${w.level}`, sub: `score ${Math.round(w.score)} · ${w.level === 'Low' ? 'no repeated form risk' : 'form risk'}`, ...riskLabel(w.level) }
    : { text: '—', sub: null, ...riskLabel(null) }
}

const HEAD_ICON = {
  trophy: { Icon: Trophy, box: 'bg-mf-lime text-black', color: '' },
  warn: { Icon: AlertTriangle, box: 'bg-white/[0.06] border border-white/15', color: 'text-white' },
  camera: { Icon: Camera, box: 'bg-white/[0.06] border border-white/15', color: 'text-mf-muted' },
  clock: { Icon: Timer, box: 'bg-white/[0.06] border border-white/15', color: 'text-mf-muted' },
  check: { Icon: CheckCircle, box: 'bg-white/[0.06] border border-white/15', color: 'text-white' },
}

/** The score counts up once on mount; server render / first paint already show the real value. */
const ScoreText = ({ text }) => {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const m = /^(\d+)(.*)$/.exec(String(text))
    const el = ref.current
    if (!m || !el || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return undefined
    const to = Number(m[1]), t0 = performance.now(), dur = 1100
    let raf = 0
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur)
      el.textContent = `${Math.round(to * (1 - Math.pow(1 - k, 3)))}${m[2]}`
      if (k < 1) raf = requestAnimationFrame(step)
    }
    el.textContent = `0${m[2]}`
    raf = requestAnimationFrame(step)
    return () => { cancelAnimationFrame(raf); el.textContent = String(text) }
  }, [text])
  return <span ref={ref}>{text}</span>
}

const StatCard = ({ icon: Icon, label, value, sub, iconCls = 'bg-mf-lime/10 border border-mf-lime/25 text-mf-lime' }) => (
  <Card hover className="flex flex-col gap-1">
    <div className={['w-10 h-10 rounded-full flex items-center justify-center mb-3', iconCls].join(' ')}>
      <Icon size={17} />
    </div>
    <p className="mf-display text-white text-4xl leading-none" data-testid={`stat-${label}`}>{value}</p>
    <p className="text-mf-muted text-[11px] font-semibold uppercase tracking-wider mt-1">{label}</p>
    {sub && <p className="text-mf-muted text-[11px] leading-tight">{sub}</p>}
  </Card>
)

const fmtSec = (s) => (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} s` : ''}`.trim() : `${s} s`)

const XP_STAT = {
  awarded: (x) => ({ value: `+${x.total}`, sub: 'this session' }),
  pending: () => ({ value: '—', sub: 'added when synced' }),
  failed: () => ({ value: '0', sub: 'not saved' }),
  not_eligible: () => ({ value: '0', sub: 'no valid reps' }),
  unavailable: () => ({ value: '0', sub: 'none awarded' }),
}

/** "Base 50 + Reps 40 + Perfect set 20" → rows (display of the backend's own breakdown text). */
const xpRows = (text) => String(text ?? '').replace(/\s*\(daily XP cap reached\)$/, '').split(' + ')
  .map((part) => /^(.*?)\s+(\d[\d,]*)$/.exec(part.trim())).filter(Boolean).map((m) => ({ label: m[1], value: m[2] }))

const SessionSummaryContent = ({ record, view, exerciseName, planEntry, syncState, xp, onStartSet, weightKg }) => {
  // SRS FE-1: completed sessions only; no weight saved → 70 kg, and the line says so
  const burn = summaryCalories(record, weightKg ?? null)
  const xpStat = (XP_STAT[xp.state] ?? XP_STAT.unavailable)(xp)
  const head = HEAD_ICON[view.icon] ?? HEAD_ICON.warn
  const rl = thisSession(record)
  // E2E 2026-12-06: a session that was mostly another movement isn't judged as this exercise — no form cues / form tips
  // from it (only the "different movement" tip); sessionScoring (frozen) still builds the full lists
  const otherMovement = record.outcome === 'wrong_exercise'
  const advice = otherMovement ? view.advice.filter((t) => /different movement|pick the exercise/i.test(t)) : view.advice
  const dateStr = parseTime(record.started_at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  // confetti only for real celebration moments: every set of the target done, or a level-up
  const allSetsDone = setSummary(record)?.kind === 'done'
  const celebrateBig = allSetsDone || !!xp.levelUp
  const rows = xp.state === 'awarded' ? xpRows(xp.text) : []
  const capped = /daily XP cap reached/.test(xp.text ?? '')
  return (
    <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto pb-16" data-outcome={view.outcome}>
      {celebrateBig && <Confetti />}

      {/* Hero result — reflects what actually happened */}
      <section className="relative mt-6 mb-6 rounded-[32px] overflow-hidden glass-lime p-6 sm:p-10" data-celebrate={view.celebrate ? 'true' : 'false'}>
        <span aria-hidden="true" className="mf-watermark absolute -right-6 -bottom-8 text-[9rem] sm:text-[13rem]">Result</span>
        <div className="relative grid md:grid-cols-[1.3fr_1fr] gap-8 items-center">
          <div>
            <div className="flex items-center gap-3 mb-5">
              <div className={['w-12 h-12 rounded-full flex items-center justify-center shrink-0', head.box].join(' ')} data-testid="head-icon" data-icon={view.icon}>
                <head.Icon size={22} className={head.color} />
              </div>
              <p className="text-mf-muted text-sm">{dateStr} · {exerciseName}</p>
            </div>
            <h1 className="mf-display text-white text-5xl sm:text-6xl">{view.headline}</h1>
            <p className="text-white/80 text-sm mt-3 max-w-md">{view.sub}</p>
            {syncState && (
              <p className={['text-xs mt-3 inline-flex items-center gap-1.5', syncState === 'failed' ? 'text-mf-danger' : 'text-white/70'].join(' ')}>
                <CloudOff size={12} /> {syncState === 'failed' ? "Couldn't be saved — it stays on this device" : 'Saved on this device — syncing when online'}
              </p>
            )}
            <div className="mt-6 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-2 rounded-full bg-mf-lime text-black px-4 py-2 text-sm font-semibold">
                <CheckCircle size={15} /> {view.reps.valid} valid
              </span>
              <span className="inline-flex items-center gap-2 rounded-full bg-white/[0.06] border border-white/15 text-white px-4 py-2 text-sm font-semibold">
                <XCircle size={15} className="text-mf-muted" /> {view.reps.notCounted} not counted
              </span>
            </div>
          </div>

          {/* Score */}
          <div className="text-center md:text-right">
            <p className="text-mf-lime text-[11px] font-semibold uppercase tracking-[0.18em] mb-2">Overall Form Score</p>
            <div className={['mf-display leading-none', view.score.value == null ? 'text-6xl text-mf-muted' : 'text-8xl sm:text-9xl text-white'].join(' ')} data-testid="score"><ScoreText text={view.score.text} /></div>
            {view.score.value != null && <p className={['mf-display text-3xl mt-2', tone(view.score.color)].join(' ')}>{view.score.label}</p>}
            {view.score.note && <p className="text-mf-muted text-xs mt-2">{view.score.note}</p>}
            <p className="text-mf-muted text-[11px] mt-3">Mean over all {view.reps.attempts} rep {view.reps.attempts === 1 ? 'attempt' : 'attempts'}, counted or not</p>
          </div>
        </div>
      </section>

      {/* Plan completion — valid reps only */}
      {planEntry && (
        <Card className={['mb-6 flex items-center gap-4', planEntry.status === 'full' ? 'border-mf-lime/35' : 'border-white/15'].join(' ')}>
          <div className={['w-12 h-12 rounded-full flex items-center justify-center shrink-0', planEntry.status === 'full' ? 'bg-mf-lime text-black' : 'bg-white/[0.06] text-white'].join(' ')}>
            {planEntry.status === 'full' ? <CheckCircle size={22} /> : <AlertTriangle size={20} />}
          </div>
          <div className="flex-1 min-w-0">
            <p className={['mf-display text-2xl', planEntry.status === 'full' ? 'text-mf-lime' : 'text-white'].join(' ')}>
              {planEntry.status === 'full' ? "Today's plan completed" : 'Partial completion'}
            </p>
            <p className="text-mf-muted text-xs mt-0.5" data-testid="plan-line">
              {planEntry.reps_done} / {planEntry.reps_target} valid reps · {view.score.value == null ? 'no score' : `${view.score.text} form score`}
            </p>
          </div>
          <Badge variant={planEntry.status === 'full' ? 'lime' : 'warning'} className="shrink-0">
            {planEntry.status === 'full' ? 'Done' : `${Math.round((planEntry.reps_done / planEntry.reps_target) * 100)}%`}
          </Badge>
        </Card>
      )}

      {/* one set = one session: this set's result and the next set (plan / custom only) */}
      <SetResultCard record={record} onStartSet={onStartSet} />

      {/* Stats row */}
      <div className={['mf-stagger grid grid-cols-2 gap-4 mb-6', isEnabled('injury') ? 'sm:grid-cols-4' : 'sm:grid-cols-3'].join(' ')}>
        <StatCard icon={Repeat2} label="Valid Reps" value={view.reps.valid}
          sub={view.reps.notCounted ? `Not counted: ${view.reps.notCounted}` : null} />
        <StatCard icon={Clock} label="Active Time" value={fmtSec(view.duration.active)} sub={`of ${fmtSec(view.duration.total)} total`} />
        <StatCard icon={Zap} label="XP Earned" value={xpStat.value} sub={xpStat.sub} iconCls="bg-mf-lime text-black" />
        {isEnabled('injury') && <StatCard icon={ShieldCheck} label="This session" value={rl.text} sub={rl.sub} iconCls={[rl.bg, rl.color].join(' ')} />}
      </div>

      {/* injury module: "Body check: Knee Medium (knee caved in on 5 of 24 squat reps)" — from this record only */}
      <SessionBodyCheckLine record={record} />

      {/* SRS FE-1: calories burned, an estimate from the exercise, valid reps (pace), active time and body weight */}
      {burn && (
        <div className="glass rounded-3xl px-5 py-4 mb-6 flex items-start gap-3" data-testid="summary-calories">
          <Flame size={18} className="text-mf-lime shrink-0 mt-0.5" />
          <div>
            <p className="text-white font-semibold">{burn.text}</p>
            <p className="text-xs text-mf-muted mt-0.5">{burn.note} MET {burn.met} (2024 Compendium of Physical Activities).</p>
          </div>
        </div>
      )}

      {/* Athlete mode only: performance stats (Gym summaries stay form / control focused) */}
      {record?.mode === 'athlete' && record?.athlete_metrics && <AthleteStatsCard metrics={record.athlete_metrics} syncing={syncState === 'pending' || syncState === 'failed'} />}

      {/* every mode with reps: how fast the valid reps were (utils/repSpeed, from the record's rep times) */}
      <RepSpeedCard speed={sessionSpeed(record)} />

      {/* What happened: not-counted reasons, errors, different movement */}
      {(view.reps.notCounted > 0 || view.errors.length > 0 || view.mismatch) && (
        <Card className="mb-6">
          <h3 className="mf-display text-white text-3xl mb-4 flex items-center gap-2">
            <AlertTriangle size={18} className="text-mf-lime" /> What the coach saw
          </h3>
          <div className="grid md:grid-cols-2 gap-6 text-sm">
            <div className="space-y-2">
              <p className="text-mf-muted">
                {view.reps.valid} counted · <span className="text-white">{view.reps.notCounted} not counted</span>
              </p>
              {view.reps.reasons.length > 0 && (
                <ul className="space-y-1.5" data-testid="reasons">
                  {view.reps.reasons.map((r) => (
                    <li key={r.reason} className="flex justify-between text-xs rounded-xl bg-white/[0.04] border border-white/[0.06] px-3 py-2">
                      <span className="text-white first-letter:uppercase">{r.label}</span>
                      <span className="text-mf-muted">×{r.count}</span>
                    </li>
                  ))}
                </ul>
              )}
              {view.mismatch && (
                <p className="text-xs text-mf-danger pt-1" data-testid="mismatch">
                  Different movement detected: {view.mismatch.seconds} s{view.mismatch.detectedAs ? ` (detected as ${view.mismatch.detectedAs})` : ''}
                </p>
              )}
            </div>
            <div>
              <p className="text-mf-muted text-[11px] font-semibold uppercase tracking-wider mb-2">Errors this session</p>
              {otherMovement ? <p className="text-mf-muted text-xs" data-testid="errors-other-movement">Not judged: most of this session was a different movement</p>
                : view.errors.length === 0 ? <p className="text-mf-muted text-xs">No form cues fired</p> : (
                <ul className="space-y-1.5" data-testid="errors">
                  {view.errors.map((e) => (
                    <li key={e.key} className="flex justify-between text-xs rounded-xl bg-white/[0.04] border border-white/[0.06] px-3 py-2">
                      <span className="text-white">{e.label}</span><span className="text-mf-muted">×{e.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Advice */}
      {advice.length > 0 && (
        <Card className="mb-6">
          <h3 className="mf-display text-white text-3xl mb-4 flex items-center gap-2"><Lightbulb size={18} className="text-mf-lime" /> Tips for next time</h3>
          <ul className="space-y-2 text-sm text-white/85" data-testid="advice">
            {advice.map((t) => <li key={t} className="flex gap-2"><span className="text-mf-lime">•</span><span>{t}</span></li>)}
          </ul>
        </Card>
      )}

      <div className="grid md:grid-cols-2 gap-6 mb-6">
        {/* Rep completion vs plan */}
        <Card>
          <h3 className="mf-display text-white text-3xl mb-5 flex items-center gap-2"><Target size={18} className="text-mf-lime" /> Reps vs Plan Target</h3>
          {planEntry ? (
            <div className="space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-mf-muted">Valid reps</span>
                <span className="mf-display text-white text-2xl">{planEntry.reps_done} / {planEntry.reps_target}</span>
              </div>
              <ProgressBar percentage={Math.min(100, Math.round((planEntry.reps_done / planEntry.reps_target) * 100))} showLabel height="h-2.5"
                color={planEntry.status === 'full' ? 'bg-mf-lime' : 'bg-white/60'} />
              <p className="text-xs text-mf-muted flex items-center gap-1.5">
                {planEntry.status === 'full'
                  ? <><CheckCircle size={13} className="text-mf-lime" /> You hit your rep target for today</>
                  : <><AlertTriangle size={13} className="text-white/70" /> {Math.max(0, planEntry.reps_target - planEntry.reps_done)} more valid reps needed for full completion</>}
              </p>
            </div>
          ) : (
            <div className="text-center py-4">
              <TrendingUp size={24} className="text-mf-muted mx-auto mb-2" />
              <p className="text-mf-muted text-sm">No matching plan exercise for today</p>
              <p className="text-xs text-mf-muted mt-1">Check your workout plan for today's schedule</p>
            </div>
          )}
        </Card>

        {/* XP — what the backend awarded (completed sessions only) */}
        <Card data-testid="xp-card" data-xp-state={xp.state}>
          <h3 className="mf-display text-white text-3xl mb-5 flex items-center gap-2"><Zap size={18} className="text-mf-lime" /> XP &amp; Progress</h3>
          {xp.levelUp && (
            <div className="bg-mf-lime text-black rounded-2xl p-4 mb-3 flex items-center gap-3" data-testid="level-up">
              <Trophy size={20} className="shrink-0" />
              <div>
                <p className="mf-display text-2xl leading-none">Level up! 🎉 You reached Level {xp.levelUp.level}</p>
                <p className="text-xs text-black/70 mt-1">{xp.levelUp.title}</p>
              </div>
            </div>
          )}
          <div className="rounded-2xl p-4 mb-3 bg-white/[0.04] border border-white/[0.08]">
            <div className="flex items-center justify-between mb-1">
              <span className="text-mf-muted text-sm">XP Earned</span>
              <span className="mf-display text-mf-lime text-3xl" data-testid="xp">{xp.headline}</span>
            </div>
            {rows.length > 0 ? (
              <ul className="mt-3 space-y-1.5" aria-label={xp.text}>
                {rows.map((r) => (
                  <li key={r.label} className="flex justify-between text-xs">
                    <span className="text-white/80">{r.label}</span><span className="text-white font-semibold tabular-nums">+{r.value}</span>
                  </li>
                ))}
                {capped && <li className="text-[11px] text-mf-muted pt-1">Daily XP cap reached</li>}
              </ul>
            ) : <p className="text-xs text-mf-muted">{xp.text}</p>}
          </div>
          <div className="space-y-2">
            {(xp.badges ?? []).map((b) => (
              <div key={b.key} className="bg-mf-lime/[0.07] border border-mf-lime/25 rounded-2xl p-3 flex items-center gap-3" data-testid="badge">
                <div className="w-9 h-9 bg-mf-lime text-black rounded-full flex items-center justify-center shrink-0"><Award size={16} /></div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-mf-lime font-semibold">New badge: {b.name}</p>
                  <p className="text-xs text-mf-muted">{b.description}</p>
                </div>
                <span className="text-xs text-white font-semibold shrink-0">+{b.xp_reward} XP</span>
              </div>
            ))}
            {(xp.challenges ?? []).map((c) => (
              <div key={c.key} className="bg-white/[0.04] border border-white/[0.08] rounded-2xl p-3 flex items-center gap-3" data-testid="challenge-done">
                <div className="w-9 h-9 bg-white/[0.08] rounded-full flex items-center justify-center shrink-0"><Star size={16} className="text-mf-lime" /></div>
                <p className="text-xs text-white font-semibold flex-1">Challenge complete: {c.title}</p>
                <span className="text-xs text-white font-semibold shrink-0">+{c.xp_reward} XP</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Actions */}
      <div className="flex flex-col sm:flex-row gap-3">
        {view.actions.includes('switch') && (
          <Link to="/workout/setup" className="flex-1"><Button fullWidth variant="secondary" size="lg"><ArrowLeftRight size={16} /> Switch exercise</Button></Link>
        )}
        {view.actions.includes('retry') && (
          <Link to={`/workout/setup?exercise=${record.exercise_type}`} className="flex-1"><Button fullWidth size="lg"><RotateCcw size={16} /> Try again</Button></Link>
        )}
        {!view.actions.length && (
          <>
            <Link to="/analytics" className="flex-1"><Button fullWidth variant="secondary" size="lg"><BarChart2 size={16} /> View Full Analytics</Button></Link>
            <Link to="/workout/setup" className="flex-1"><Button fullWidth size="lg"><Dumbbell size={16} /> Start New Session</Button></Link>
          </>
        )}
      </div>
    </main>
  )
}

export default SessionSummaryContent
