import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarRange, Check, X, ChevronDown, Scale, UtensilsCrossed, Flame, Dumbbell, ArrowRight, RotateCw, Stethoscope } from 'lucide-react'
import { Skeleton } from '../ui/DataStates'
import {
  VERDICT_TONE, workoutLine, workoutTone, planLine, foodLine, burnLine, weightText, weekRange, summaryTiles, tipText,
  historyRows, pastAnswerText, monthTiles, answerLabel, acceptedText,
} from '../../utils/weeklyReport'

const TONE_TEXT = { good: 'text-mf-lime', near: 'text-white', warn: 'text-mf-amber', muted: 'text-mf-muted' }
const TONE_DOT = { good: 'bg-mf-lime', near: 'bg-white', warn: 'bg-mf-amber', muted: 'bg-white/25' }
const DOCTOR = 'Check with your doctor before training harder.'

const Retry = ({ error, onRetry }) => (
  <div className="rounded-2xl px-4 py-3 bg-white/[0.03] border border-white/[0.06]" role="alert" data-testid="weekly-report-error">
    <p className="text-sm text-white">{error}</p>
    <button type="button" onClick={onRetry} className="mt-2 inline-flex items-center gap-1.5 border border-white/15 text-white text-xs px-3 py-1.5 rounded-full mf-focus">
      <RotateCw size={12} /> Retry</button>
  </div>
)

const Progress = ({ label, done, needed }) => (
  <div>
    <div className="flex justify-between text-xs text-mf-muted"><span>{label}</span><span className="text-white">{done} / {needed}</span></div>
    <div className="h-1.5 rounded-full bg-white/10 mt-1 overflow-hidden"><div className="h-full bg-mf-lime" style={{ width: `${Math.min(100, (done / needed) * 100)}%` }} /></div>
  </div>
)

/** Week 1 · building your baseline: no verdict, no change. */
export const Baseline = ({ r }) => (
  <div className="rounded-2xl px-4 py-4 bg-white/[0.03] border border-white/[0.06] space-y-3" data-testid="weekly-baseline">
    <p className="text-white font-semibold">{r.title}</p>
    <p className="text-sm text-mf-muted">Your first weekly report comes after your first full week. Until then the coach is learning your starting point: no verdict, no changes.</p>
    <Progress label="Weigh-ins" done={r.weigh_ins.done} needed={r.weigh_ins.needed} />
    {r.meal_days && <Progress label="Days of meals logged" done={r.meal_days.done} needed={r.meal_days.needed} />}
    <p className="text-xs text-mf-muted">Workouts so far: <span className="text-white">{r.workouts}</span> on {r.workout_days} day{r.workout_days === 1 ? '' : 's'}</p>
  </div>
)

/** The coach card: transition, the ONE suggestion and its buttons. */
export function CoachCard({ r, busy, onAnswer }) {
  const s = r.suggestion
  const done = r.decision
  const past = pastAnswerText(r)
  const tips = (s.tips ?? []).filter((t) => t !== DOCTOR)
  const doctor = (s.tips ?? []).includes(DOCTOR)
  return (
    <div className={['rounded-2xl px-4 py-4', s.kind === 'change' && !done && !past ? 'glass-lime' : 'bg-white/[0.03] border border-white/[0.06]'].join(' ')} data-testid={`weekly-suggestion-${s.outcome}`}>
      <p className="text-sm text-white/90">{r.transition.last}</p>
      <p className="text-sm text-white/90 mt-1">{r.transition.cause}</p>
      <p className="text-[11px] uppercase tracking-wider text-mf-muted mt-3">{past ? 'The coach suggested for the week after:' : r.transition.lead}</p>
      <p className="text-white font-semibold mt-1">{s.title}</p>
      <p className="text-sm text-white mt-1" data-testid="weekly-suggestion-text">{s.text}</p>
      {tips.length > 0 && (
        <ul className="mt-2 space-y-1">{tips.map((t) => <li key={t} className="text-sm text-white/85">· {tipText(t)}</li>)}</ul>
      )}
      {doctor && <p className="mt-2 text-sm text-white flex items-center gap-2" data-testid="weekly-doctor"><Stethoscope size={15} className="text-mf-lime shrink-0" /> {DOCTOR}</p>}
      <div className="flex flex-wrap items-center gap-2 mt-3">
        {past ? (
          <span className="text-xs text-mf-muted" data-testid="weekly-past-answer">{past}</span>
        ) : done ? (
          <span className="text-xs text-mf-muted" data-testid="weekly-decision">
            {done === 'accepted' ? acceptedText(s) : done === 'kept' ? 'You kept your plan.' : 'Got it.'}</span>
        ) : s.kind === 'change' ? (<>
          <button type="button" disabled={!!busy} onClick={() => onAnswer('accept')} data-testid="weekly-accept"
            className="inline-flex items-center gap-1 bg-mf-lime text-black text-xs font-semibold px-3 py-1.5 rounded-full disabled:opacity-50 mf-focus"><Check size={12} strokeWidth={3} /> Accept</button>
          <button type="button" disabled={!!busy} onClick={() => onAnswer('keep')} data-testid="weekly-keep"
            className="inline-flex items-center gap-1 border border-white/15 text-white text-xs px-3 py-1.5 rounded-full disabled:opacity-50 mf-focus"><X size={12} /> Keep my plan</button>
        </>) : (
          <button type="button" disabled={!!busy} onClick={() => onAnswer('got_it')} data-testid="weekly-got-it"
            className="inline-flex items-center gap-1 bg-mf-lime text-black text-xs font-semibold px-3 py-1.5 rounded-full disabled:opacity-50 mf-focus"><Check size={12} strokeWidth={3} /> Got it</button>
        )}
        {!past && (s.tips ?? []).some((t) => t.includes('Settings')) && <Link to="/settings" className="text-xs text-mf-lime underline">Change your days in Settings</Link>}
      </div>
    </div>
  )
}

const Verdict = ({ r, open, onToggle }) => {
  const tone = VERDICT_TONE[r.verdict.status]
  return (
    <div className="rounded-2xl px-4 py-4 bg-white/[0.03] border border-white/[0.06]" data-testid={`weekly-verdict-${r.verdict.status}`}>
      <p className="text-[11px] uppercase tracking-wider text-mf-muted">Verdict</p>
      <p className={['mf-display text-3xl mt-1', TONE_TEXT[tone]].join(' ')}>{r.verdict.label}</p>
      <p className="text-sm text-white mt-1">{r.verdict.reason}</p>
      <button type="button" onClick={onToggle} aria-expanded={open} className="mt-2 inline-flex items-center gap-1 text-xs text-mf-muted hover:text-white mf-focus">
        How the coach decided <ChevronDown size={14} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} /></button>
      {open && <ul className="mt-2 space-y-1">{r.verdict.how.map((h) => <li key={h} className="text-xs text-white/80">· {h}</li>)}</ul>}
    </div>
  )
}

const Tile = ({ t }) => (
  <div className="rounded-2xl px-3 py-3 bg-white/[0.03] border border-white/[0.06]" data-testid={`weekly-tile-${t.key}`}>
    <p className="text-[11px] uppercase tracking-wider text-mf-muted">{t.label}</p>
    <p className="mf-display text-2xl text-white mt-1">{t.value}</p>
    <p className="text-[11px] text-mf-muted">{t.sub}</p>
  </div>
)

function dayCells({ d, nutrition }) {
  const food = foodLine(d)
  const wt = workoutTone(d)
  return {
    workout: (
      <div>
        <p className={['text-sm', TONE_TEXT[wt] === 'text-mf-muted' ? 'text-mf-muted' : 'text-white'].join(' ')}>
          <span className={['inline-block w-2 h-2 rounded-full mr-2 align-middle', TONE_DOT[wt]].join(' ')} />{workoutLine(d)}</p>
        {d.kind === 'training' && <p className="text-[11px] text-mf-muted mt-0.5">{d.day_name ? `${d.day_name} · ` : ''}{planLine(d)}</p>}
        {d.kind === 'training' && d.extra_text && <p className="text-[11px] text-mf-muted">+ free sets: {d.extra_text}</p>}
        {d.joint_text && <p className="text-[11px] text-mf-amber mt-0.5" data-testid="weekly-day-joint">{d.joint_text}</p>}
      </div>
    ),
    burn: <span className="text-sm text-white/90">{burnLine(d)}</span>,
    food: nutrition ? (food ? <span className={['text-sm', TONE_TEXT[food.tone]].join(' ')}>{food.text}{food.label ? ` · ${food.label}` : ''}</span> : <span className="text-sm text-mf-muted">–</span>) : null,
    weight: <span className={['text-sm', d.weight == null ? 'text-mf-muted' : 'text-white'].join(' ')}>{weightText(d.weight)}</span>,
  }
}

/** Mon–Sun: a table on desktop, one card per day on mobile. */
export function DayTable({ r }) {
  const food = r.nutrition && r.totals?.targets_on
  const head = ['Day', 'Workout', 'Burned / planned', ...(food ? ['Eaten / target'] : []), 'Weight']
  return (
    <div data-testid="weekly-days">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr>{head.map((h) => <th key={h} className="text-[11px] uppercase tracking-wider text-mf-muted font-normal pb-2 pr-3">{h}</th>)}</tr></thead>
          <tbody>
            {r.days.map((d) => {
              const c = dayCells({ d, nutrition: food })
              return (
                <tr key={d.date} className="border-t border-white/[0.06] align-top" data-testid={`weekly-day-${d.weekday}`}>
                  <td className="py-2 pr-3 text-sm text-white font-semibold">{d.weekday}<span className="block text-[11px] text-mf-muted font-normal">{d.date.slice(8)}/{d.date.slice(5, 7)}</span></td>
                  <td className="py-2 pr-3">{c.workout}</td>
                  <td className="py-2 pr-3">{c.burn}</td>
                  {food && <td className="py-2 pr-3">{c.food}</td>}
                  <td className="py-2">{c.weight}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="md:hidden space-y-2">
        {r.days.map((d) => {
          const c = dayCells({ d, nutrition: food })
          return (
            <div key={d.date} className="rounded-2xl px-3 py-3 bg-white/[0.03] border border-white/[0.06]">
              <p className="text-sm text-white font-semibold mb-1">{d.weekday} <span className="text-mf-muted font-normal text-xs">{d.date.slice(8)}/{d.date.slice(5, 7)}</span></p>
              {c.workout}
              <div className="grid grid-cols-3 gap-2 mt-2">
                <div><p className="text-[10px] uppercase text-mf-muted flex items-center gap-1"><Flame size={10} /> Burn</p>{c.burn}</div>
                {food && <div><p className="text-[10px] uppercase text-mf-muted flex items-center gap-1"><UtensilsCrossed size={10} /> Food</p>{c.food}</div>}
                <div><p className="text-[10px] uppercase text-mf-muted flex items-center gap-1"><Scale size={10} /> Weight</p>{c.weight}</div>
              </div>
            </div>
          )
        })}
      </div>
      <p className="text-[11px] text-mf-muted mt-2">Weight is judged on the 7-day average, not single days.</p>
    </div>
  )
}

/** The full report (page). label = "Month 2 · Week 1" (history). */
export function WeeklyReportView({ state, label }) {
  const { report: r, loading, error, busy, retry, answer } = state
  const [open, setOpen] = useState(false)
  if (!r && loading) return <Skeleton className="h-64" />
  if (!r) return <Retry error={error || 'No report yet.'} onRetry={retry} />
  if (r.kind === 'baseline') return <Baseline r={r} />
  return (
    <div className="space-y-4" data-testid="weekly-report">
      <div>
        {label && <p className="text-[11px] uppercase tracking-wider text-mf-lime" data-testid="weekly-report-label">{label}</p>}
        <h1 className="mf-display text-4xl text-white">Your week, day by day</h1>
        <p className="text-sm text-white/90">{weekRange(r.week)}</p>
        {r.rebuilt && <p className="text-xs text-mf-muted mt-0.5" data-testid="weekly-rebuilt">Rebuilt from your saved workouts, meals and weigh-ins: you didn’t open this report that week.</p>}
        <p className="text-xs text-mf-muted mt-0.5">{r.setup}</p>
      </div>
      {error && <Retry error={error} onRetry={retry} />}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{summaryTiles(r).map((t) => <Tile key={t.key} t={t} />)}</div>
      <section className="glass rounded-3xl p-4 sm:p-5"><DayTable r={r} /></section>
      <div className="grid md:grid-cols-2 gap-4">
        <Verdict r={r} open={open} onToggle={() => setOpen((v) => !v)} />
        <div className="rounded-2xl px-4 py-4 bg-white/[0.03] border border-white/[0.06]">
          <p className="text-[11px] uppercase tracking-wider text-mf-muted">What this means</p>
          <p className="text-sm text-white mt-1">{r.meaning}</p>
        </div>
      </div>
      <CoachCard r={r} busy={busy} onAnswer={answer} />
    </div>
  )
}

/** The history picker: Month N · Week 1–4 · the month's report. sel = { kind: 'week', start } | { kind: 'month', n }. */
export function ReportPicker({ index, sel, onSelect }) {
  const rows = historyRows(index)
  if (!rows.length) return null
  const chip = (active, disabled) => ['inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border mf-focus',
    active ? 'bg-mf-lime text-black border-mf-lime font-semibold' : disabled ? 'border-white/[0.06] text-white/30 cursor-not-allowed' : 'border-white/15 text-white hover:border-white/40'].join(' ')
  return (
    <nav className="glass rounded-3xl p-4 space-y-3" aria-label="Report history" data-testid="report-picker">
      {rows.map((row) => (
        <div key={row.n} className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] uppercase tracking-wider text-mf-muted w-16 shrink-0">{row.label}</span>
          {row.weeks.map((w) => {
            const active = sel?.kind === 'week' && sel.start === w.start
            return (
              <button key={w.k} type="button" disabled={w.upcoming} aria-pressed={active} onClick={() => onSelect({ kind: 'week', start: w.start })}
                title={w.upcoming ? 'This week hasn’t finished yet' : undefined} className={chip(active, w.upcoming)} data-testid={`pick-m${row.n}-w${w.k}`}>
                {w.verdict && !active && <span className={['w-1.5 h-1.5 rounded-full', TONE_DOT[VERDICT_TONE[w.verdict.status]]].join(' ')} aria-hidden />}
                {w.label}{w.latest ? ' · latest' : ''}
              </button>
            )
          })}
          <button type="button" aria-pressed={sel?.kind === 'month' && sel.n === row.n} onClick={() => onSelect({ kind: 'month', n: row.n })}
            className={chip(sel?.kind === 'month' && sel.n === row.n, false)} data-testid={`pick-month-${row.n}`}>
            <CalendarRange size={12} /> {row.monthLabel}</button>
        </div>
      ))}
    </nav>
  )
}

/** The monthly report: a summary of the month's weeks and a verdict. Never a change. */
export function MonthlyReportView({ m, loading, error, retry }) {
  const [open, setOpen] = useState(false)
  if (!m && loading) return <Skeleton className="h-64" />
  if (!m) return <Retry error={error || 'No monthly report yet.'} onRetry={retry} />
  const tone = VERDICT_TONE[m.verdict.status]
  const nut = m.nutrition && m.totals.targets_on
  return (
    <div className="space-y-4" data-testid="monthly-report">
      <div>
        <p className="text-[11px] uppercase tracking-wider text-mf-lime">{m.complete ? `Month ${m.n} · 4 weeks` : `Month ${m.n} · ${m.weeks_done} of ${m.weeks_total} weeks so far`}</p>
        <h1 className="mf-display text-4xl text-white">Your month</h1>
        <p className="text-sm text-white/90">{weekRange({ start: m.start, end: m.end })}</p>
        <p className="text-xs text-mf-muted mt-0.5">{m.setup}</p>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{monthTiles(m).map((t) => <Tile key={t.key} t={t} />)}</div>
      <div className="rounded-2xl px-4 py-4 bg-white/[0.03] border border-white/[0.06]" data-testid={`monthly-verdict-${m.verdict.status}`}>
        <p className="text-[11px] uppercase tracking-wider text-mf-muted">The month</p>
        <p className={['mf-display text-3xl mt-1', TONE_TEXT[tone]].join(' ')}>{m.verdict.label}</p>
        <p className="text-sm text-white mt-1">{m.verdict.reason}</p>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-2 inline-flex items-center gap-1 text-xs text-mf-muted hover:text-white mf-focus">
          How the coach decided <ChevronDown size={14} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} /></button>
        {open && <ul className="mt-2 space-y-1">{m.verdict.how.map((h) => <li key={h} className="text-xs text-white/80">· {h}</li>)}</ul>}
      </div>
      <section className="glass rounded-3xl p-4 sm:p-5 overflow-x-auto">
        <p className="text-white font-semibold mb-3">Week by week</p>
        <table className="w-full text-sm min-w-[640px]" data-testid="monthly-weeks">
          <thead><tr className="text-left text-[11px] uppercase tracking-wider text-mf-muted">
            <th className="py-1.5 pr-3 font-normal">Week</th><th className="pr-3 font-normal">Verdict</th><th className="pr-3 font-normal">Adherence</th>
            <th className="pr-3 font-normal">Days</th>{m.nutrition && <th className="pr-3 font-normal">Avg weight</th>}
            {nut && <th className="pr-3 font-normal">Food</th>}<th className="pr-3 font-normal">Suggestion</th><th className="font-normal">Your answer</th>
          </tr></thead>
          <tbody>{m.weeks.map((w) => (
            <tr key={w.n} className="border-t border-white/[0.06] align-top">
              <td className="py-2 pr-3 text-white whitespace-nowrap">Week {w.week_in_month}<span className="block text-[11px] text-mf-muted">{weekRange({ start: w.start, end: w.end })}</span></td>
              <td className={['py-2 pr-3', TONE_TEXT[VERDICT_TONE[w.verdict.status]]].join(' ')}>{w.verdict.label}</td>
              <td className="py-2 pr-3 text-white">{w.adherence == null ? '–' : `${w.adherence}%`}</td>
              <td className="py-2 pr-3 text-white">{w.days_done ?? 0} / {w.days_planned ?? 0}</td>
              {m.nutrition && <td className="py-2 pr-3 text-white">{w.avg_kg == null ? '–' : `${Number(w.avg_kg).toFixed(1)} kg`}<span className="block text-[11px] text-mf-muted">{w.weigh_ins ?? 0} weigh-ins</span></td>}
              {nut && <td className="py-2 pr-3 text-white">{w.food_logged ? `${w.food_on} / ${w.food_logged}` : '–'}</td>}
              <td className="py-2 pr-3 text-white">{w.suggestion.change ?? w.suggestion.title}</td>
              <td className="py-2 text-mf-muted">{answerLabel(w.decision)}{w.rebuilt ? ' · rebuilt' : ''}</td>
            </tr>
          ))}</tbody>
        </table>
      </section>
      <p className="text-xs text-mf-muted" data-testid="monthly-note">{m.note}</p>
      {error && <Retry error={error} onRetry={retry} />}
    </div>
  )
}

/** My Plan: the verdict, the suggestion and a link to the full report. */
export function WeeklyReportCard({ state }) {
  const { report: r, loading, error, busy, retry, answer } = state
  return (
    <section className="glass rounded-3xl p-5 sm:p-6 mb-6" aria-label="Weekly report" data-testid="weekly-report-card">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <p className="text-white font-semibold flex items-center gap-2"><CalendarRange size={16} className="text-mf-lime" /> Weekly report</p>
          <p className="text-xs text-mf-muted mt-1">{r?.kind === 'report' ? weekRange(r.week) : 'Once a week the coach looks at last week, day by day, and suggests one thing.'}</p>
        </div>
        {r?.kind === 'report' && <Link to="/weekly-report" className="inline-flex items-center gap-1 text-xs text-mf-lime mf-focus" data-testid="weekly-open">Full report · all weeks <ArrowRight size={12} /></Link>}
      </div>
      {!r && loading && <Skeleton className="h-28" />}
      {!r && !loading && <Retry error={error || 'No report yet.'} onRetry={retry} />}
      {r?.kind === 'baseline' && <Baseline r={r} />}
      {r?.kind === 'report' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className={['mf-display text-2xl', TONE_TEXT[VERDICT_TONE[r.verdict.status]]].join(' ')} data-testid={`weekly-verdict-${r.verdict.status}`}>{r.verdict.label}</span>
            <span className="text-sm text-white/90">{r.verdict.reason}</span>
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-mf-muted">
            <span className="flex items-center gap-1"><Dumbbell size={12} /> Adherence {r.totals.adherence ?? '–'}%</span>
            <span className="flex items-center gap-1"><Flame size={12} /> Burn {r.totals.burn ?? '–'}%</span>
            {r.nutrition && r.totals.targets_on && <span className="flex items-center gap-1"><UtensilsCrossed size={12} /> Food {r.totals.food_on}/{r.totals.food_logged} days</span>}
            {r.nutrition && <span className="flex items-center gap-1"><Scale size={12} /> {r.totals.weigh_ins} weigh-ins</span>}
          </div>
          <CoachCard r={r} busy={busy} onAnswer={answer} />
          {error && <Retry error={error} onRetry={retry} />}
        </div>
      )}
    </section>
  )
}
