import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ShieldCheck, TrendingDown, TrendingUp, Minus, Activity, Info } from 'lucide-react'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import { SectionLabel } from '../../components/ui/Kit'
import { Skeleton, LoadError } from '../../components/ui/DataStates'
import { loadRecentSessionDetails } from '../../services/insightsService'
import { buildInjuryReport } from '../../utils/injuryRiskReport'
import { INJURY_RECOMMENDATIONS, INJURY_DISCLAIMER } from '../../utils/injuryRecommendations'
import { INJURY_RISK_REPORT as R } from '../../utils/constants'
import { EXERCISE_DISPLAY } from '../../utils/exerciseCatalog'

const pct = (x) => `${Math.round(100 * x)}%`
const LEVEL_TEXT = { Low: 'text-mf-lime', Medium: 'text-white', High: 'text-mf-danger' }

/** Front-facing figure: knees, spine, shoulders / elbows coloured by their level. */
const BodyFigure = ({ regions }) => {
  const c = (r) => R.LEVEL_COLORS[regions?.[r]?.level ?? 'Low']
  const line = 'rgba(255,255,255,0.18)'
  return (
    <svg viewBox="0 0 160 300" className="w-44 h-auto" role="img" aria-label="Body regions coloured by injury risk">
      <circle cx="80" cy="26" r="16" fill="none" stroke={line} strokeWidth="3" />
      {/* arms */}
      <path d="M44 70 L30 120 L24 168" stroke={line} strokeWidth="6" fill="none" strokeLinecap="round" />
      <path d="M116 70 L130 120 L136 168" stroke={line} strokeWidth="6" fill="none" strokeLinecap="round" />
      {/* legs */}
      <path d="M64 150 L58 216 L56 284" stroke={line} strokeWidth="7" fill="none" strokeLinecap="round" />
      <path d="M96 150 L102 216 L104 284" stroke={line} strokeWidth="7" fill="none" strokeLinecap="round" />
      {/* spine / back */}
      <path d="M80 46 L80 150" stroke={c('spine')} strokeWidth="9" strokeLinecap="round" />
      <path d="M44 70 L116 70" stroke={line} strokeWidth="6" strokeLinecap="round" />
      <path d="M64 150 L96 150" stroke={line} strokeWidth="6" strokeLinecap="round" />
      {/* shoulders + elbows */}
      {[[44, 70], [116, 70], [30, 120], [130, 120]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="8" fill={c('shoulder')} />)}
      {/* knees */}
      {[[58, 216], [102, 216]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="10" fill={c('knee')} />)}
    </svg>
  )
}

/** Half-circle gauge: the worst region's share of faulty reps, with the Medium / High marks. */
const Gauge = ({ overall }) => {
  const max = 0.5                                             // the scale ends at 50 % of reps
  const v = Math.min(1, (overall?.share ?? 0) / max)
  const arc = (from, to) => {
    const p = (t) => [80 - 64 * Math.cos(Math.PI * t), 80 - 64 * Math.sin(Math.PI * t)]
    const [x1, y1] = p(from), [x2, y2] = p(to)
    return `M${x1} ${y1} A64 64 0 0 1 ${x2} ${y2}`
  }
  const m = R.MEDIUM_SHARE / max, h = R.HIGH_SHARE / max
  return (
    <svg viewBox="0 0 160 96" className="w-56 h-auto" role="img" aria-label={`Overall injury risk ${overall?.level}`}>
      <path d={arc(0, m)} stroke={R.LEVEL_COLORS.Low} strokeOpacity="0.35" strokeWidth="12" fill="none" />
      <path d={arc(m, h)} stroke={R.LEVEL_COLORS.Medium} strokeOpacity="0.35" strokeWidth="12" fill="none" />
      <path d={arc(h, 1)} stroke={R.LEVEL_COLORS.High} strokeOpacity="0.35" strokeWidth="12" fill="none" />
      {v > 0 && <path d={arc(0, Math.max(0.01, v))} stroke={R.LEVEL_COLORS[overall.level]} strokeWidth="12" fill="none" strokeLinecap="round" />}
    </svg>
  )
}

const TrendLine = ({ trend }) => {
  if (trend.dir === 'none') return <span className="text-mf-muted text-xs flex items-center gap-1"><Minus size={12} /> No data for a trend yet</span>
  const Icon = trend.dir === 'worse' ? TrendingUp : trend.dir === 'better' ? TrendingDown : Minus
  const cls = trend.dir === 'worse' ? 'text-mf-danger' : trend.dir === 'better' ? 'text-mf-lime' : 'text-white/80'
  const word = trend.dir === 'worse' ? 'Worse than' : trend.dir === 'better' ? 'Better than' : 'About the same as'
  return (
    <span className={['text-xs flex items-center gap-1', cls].join(' ')}>
      <Icon size={12} /> {word} the previous 7 days ({pct(trend.current)} vs {pct(trend.previous)} of reps)
    </span>
  )
}

const RegionCard = ({ r }) => (
  <Card>
    <div className="flex items-center justify-between mb-3">
      <h3 className="mf-display text-white text-3xl">{r.label}</h3>
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: R.LEVEL_COLORS[r.level] }} />
        <span className={LEVEL_TEXT[r.level]}>{r.level}</span>
      </span>
    </div>
    <p className="text-white text-2xl font-semibold">{r.count} <span className="text-mf-muted text-sm font-normal">reps with a fault · {pct(r.share)} of reps</span></p>
    <p className="text-white/80 text-sm mt-2">{r.topFault ? <>Most common: <span className="text-white">{r.topFault.label}</span> ({r.topFault.count}×)</> : 'No faults recorded in this region'}</p>
    <div className="mt-3"><TrendLine trend={r.trend} /></div>
  </Card>
)

const Footer = () => (
  <p className="text-mf-muted text-xs mt-8 flex items-center gap-1.5"><Info size={12} /> {INJURY_DISCLAIMER}</p>
)

const InjuryRiskPage = () => {
  const [state, setState] = useState({ loading: true, error: false, report: null })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    loadRecentSessionDetails()
      .then((sessions) => alive && setState({ loading: false, error: false, report: buildInjuryReport(sessions) }))
      .catch(() => alive && setState({ loading: false, error: true, report: null }))
    return () => { alive = false }
  }, [attempt])
  const load = useCallback(() => { setState({ loading: true, error: false, report: null }); setAttempt((n) => n + 1) }, [])
  const { loading, error, report } = state
  const worst = report?.overall ? report.regions[report.overall.region] : null

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto pb-12">
        <div className="pt-8 pb-6 md:pt-10">
          <SectionLabel>Injury</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Injury Risk</h1>
          <p className="text-mf-muted mt-3">Form faults from your saved workouts of the last {R.WINDOW_DAYS} days, by body region</p>
        </div>

        {error && <LoadError onRetry={load} what="your sessions" />}

        {loading && (
          <div className="grid lg:grid-cols-3 gap-6">
            <Skeleton className="h-80 lg:col-span-1" /><Skeleton className="h-80 lg:col-span-2" />
          </div>
        )}

        {!loading && !error && report?.empty && (
          <Card className="flex flex-col items-center text-center py-12 gap-4">
            <div className="w-14 h-14 bg-mf-lime text-black rounded-full flex items-center justify-center"><ShieldCheck size={26} /></div>
            <h3 className="mf-display text-white text-3xl">Complete a workout to see your injury risk</h3>
            <p className="text-mf-muted text-sm max-w-md">Your risk by body region appears here once you have saved a workout of at least {R.MIN_ACTIVE_S} seconds in the last {R.WINDOW_DAYS} days.</p>
            <Link to="/workout/setup"><Button arrow>Start Workout</Button></Link>
          </Card>
        )}

        {!loading && !error && report && !report.empty && (
          <>
            <div className="grid lg:grid-cols-3 gap-6 mb-6">
              <Card className="flex flex-col items-center">
                <h3 className="mf-display text-white text-3xl self-start mb-2">Body map</h3>
                <BodyFigure regions={report.regions} />
                <div className="flex gap-4 mt-4 text-xs text-mf-muted">
                  {['Low', 'Medium', 'High'].map((l) => (
                    <span key={l} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: R.LEVEL_COLORS[l] }} />{l}</span>
                  ))}
                </div>
              </Card>
              <Card className="lg:col-span-2 flex flex-col md:flex-row items-center gap-6">
                <div className="flex flex-col items-center">
                  <Gauge overall={report.overall} />
                  <p className={['mf-display text-5xl -mt-2', LEVEL_TEXT[report.overall.level]].join(' ')}>{report.overall.level}</p>
                  <p className="text-mf-muted text-xs">overall risk</p>
                </div>
                <div className="flex-1">
                  <SectionLabel>Overall</SectionLabel>
                  <p className="text-white text-lg mt-3">
                    {report.overall.level === 'Low'
                      ? 'No body region shows a repeated fault pattern.'
                      : <>Highest in <span className="text-white font-semibold">{worst.label}</span>: {pct(worst.share)} of your reps had a fault there{worst.topFault ? <> (mostly {worst.topFault.label.toLowerCase()})</> : null}.</>}
                  </p>
                  <p className="text-mf-muted text-sm mt-2">{report.reps} rep attempts checked. Levels: Medium from {pct(R.MEDIUM_SHARE)}, High from {pct(R.HIGH_SHARE)} of reps (at least {R.MIN_FAULT_REPS} reps).</p>
                </div>
              </Card>
            </div>

            <div className="grid md:grid-cols-3 gap-6 mb-8">
              {R.REGIONS.map((r) => <RegionCard key={r} r={report.regions[r]} />)}
            </div>

            <SectionLabel>Recommendations · {worst.label}</SectionLabel>
            <div className="grid md:grid-cols-2 gap-4 mt-4">
              {INJURY_RECOMMENDATIONS[worst.region].map((rec) => (
                <Card key={rec.title} padding="sm" className="flex gap-3">
                  <div className="w-9 h-9 rounded-full bg-mf-lime/10 text-mf-lime flex items-center justify-center shrink-0"><Activity size={16} /></div>
                  <div>
                    <p className="text-white font-semibold">{rec.title}</p>
                    <p className="text-mf-muted text-xs mb-1">{EXERCISE_DISPLAY[rec.exercise]}</p>
                    <p className="text-white/80 text-sm">{rec.text}</p>
                  </div>
                </Card>
              ))}
            </div>

            <p className="text-mf-muted text-sm mt-6">Based on {report.sessionsUsed} session{report.sessionsUsed === 1 ? '' : 's'} in the last {R.WINDOW_DAYS} days</p>
          </>
        )}
        <Footer />
      </main>
    </div>
  )
}

export default InjuryRiskPage
