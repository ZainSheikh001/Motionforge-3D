import { Link } from 'react-router-dom'
import { Camera, HeartPulse, Info, ListChecks, Minus, PauseCircle, ShieldCheck, TrendingDown, TrendingUp, UtensilsCrossed } from 'lucide-react'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import { SectionLabel } from '../../components/ui/Kit'
import { LoadError, Skeleton } from '../../components/ui/DataStates'
import BodyFigure from '../../components/injury/BodyFigure'
import useBodyCheck from '../../hooks/useBodyCheck'
import { REGION_VIEWS } from '../../utils/injuryTracker'
import { DISCLAIMER, LEVEL_COLORS, REGION_TITLE, exerciseWord, reasonText, safeAlternatives } from '../../utils/injuryLibrary'
import { VISIBLE_EXERCISES } from '../../utils/exerciseCatalog'
import { RECOVERY_NOTE, recoveryTipsFor } from '../../utils/recoveryTips'
import { basedOnText, orList, overallSourceText, pauseWhy, planEffectText, resetText } from '../../utils/injuryLoadRules'

/**
 * Body check (injury module, flag `injury`): the 14-day summary from the backend (saved sessions only). Simple Joint
 * Health (2026-12-09): no manual check-in here — each joint's level comes from its form score, and one line says what
 * it does to the plan; the only check-in is the Start pop-up (Workout Setup). Real data only: a region without a level
 * shows "No data yet", never an invented number.
 */
const REGIONS = ['knee', 'spine', 'shoulder']
// bug fix 2026-12-02: only regions the user's sessions covered are shown; never a region by default. `covered` comes
// from the tracker (app/injury/tracker.covers, utils/injuryTracker.covers).
const isShown = (reg) => !!reg && reg.covered !== false
const shownRegions = (regions) => Object.fromEntries(Object.entries(regions).map(([r, v]) => [r, isShown(v) ? v : { ...v, level: null }]))
const firstRegions = (ls) => (ls?.covered ?? REGIONS.filter((r) => ls?.regions?.[r]?.score != null))
const REGION_VIEW_TEXT = Object.fromEntries(Object.entries(REGION_VIEWS).map(([ex, rs]) => [ex, Object.fromEntries(Object.entries(rs).map(([r, v]) => [r, `${v.join(' or ')} view needed`]))]))
const LEVEL_TEXT = { Low: 'text-mf-lime', Medium: 'text-white', High: 'text-mf-danger' }

const Trend = ({ trend }) => {
  if (!trend) return <span className="text-mf-muted text-xs flex items-center gap-1"><Minus size={12} /> Not enough sessions for a trend yet</span>
  const Icon = trend.dir === 'worse' ? TrendingUp : trend.dir === 'better' ? TrendingDown : Minus
  const cls = trend.dir === 'worse' ? 'text-mf-danger' : trend.dir === 'better' ? 'text-mf-lime' : 'text-white/80'
  const word = trend.dir === 'worse' ? 'Rising' : trend.dir === 'better' ? 'Falling' : 'Steady'
  return <span className={['text-xs flex items-center gap-1', cls].join(' ')}><Icon size={12} /> {word} (newer vs older sessions, {trend.change > 0 ? '+' : ''}{trend.change} points)</span>
}

const viewText = (nc) => `${nc.views.join(' or ')} view needed`
const PlanEffect = ({ region, level }) => {
  const alts = level === 'High' ? safeAlternatives({ [region]: {} }).map(exerciseWord) : []
  return (
    <p className="text-white text-sm mt-3 pt-3 border-t border-white/10 flex gap-2" data-testid={`plan-effect-${region}`}>
      <ListChecks size={16} className={['shrink-0 mt-0.5', level === 'High' ? 'text-mf-danger' : level === 'Medium' ? 'text-white' : 'text-mf-lime'].join(' ')} />
      <span>Plan · {planEffectText(region, level, VISIBLE_EXERCISES)}{alts.length ? `, try ${orList(alts)}` : ''}</span>
    </p>
  )
}

const RegionCard = ({ region, r }) => {
  const why = reasonText(r.top_error)
  const notChecked = r.not_checked?.all && !r.level
  return (
    <Card data-testid={`region-${region}`}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="mf-display text-white text-3xl">{REGION_TITLE[region]}</h3>
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: LEVEL_COLORS[r.level] ?? 'rgba(255,255,255,0.25)' }} />
          <span className={LEVEL_TEXT[r.level] ?? 'text-mf-muted'}>{r.level ?? (notChecked ? 'Not checked' : 'No data yet')}</span>
        </span>
      </div>
      {notChecked && <p className="text-white text-sm mb-2 flex gap-2" data-testid={`not-checked-${region}`}><Camera size={16} className="text-mf-muted shrink-0 mt-0.5" /> {REGION_TITLE[region]} not checked: {viewText(r.not_checked)}</p>}
      {r.not_checked && !r.not_checked.all && <p className="text-mf-muted text-xs mb-2">{r.not_checked.sessions} session{r.not_checked.sessions === 1 ? '' : 's'} not counted here ({viewText(r.not_checked)})</p>}
      {r.score != null && <p className="text-white text-2xl font-semibold">{r.score} <span className="text-mf-muted text-sm font-normal">form risk score (0–100)</span></p>}
      {r.reset && <p className="text-white/80 text-sm mt-1" data-testid={`reset-${region}`}>{resetText(r.reset)}</p>}
      {!notChecked && <p className="text-white/80 text-sm mt-2">{why ? <>Top: <span className="text-white">{why.charAt(0).toUpperCase() + why.slice(1)}</span></> : r.reset ? 'No workout for this joint since then' : 'No form fault recorded in this region'}</p>}
      {r.flags > 0 && <p className="text-white/80 text-sm mt-1">{r.flags} × the same fault on reps in a row</p>}
      <div className="mt-3"><Trend trend={r.trend} /></div>
      {/* simple Joint Health (2026-12-09): what this joint's level does to the plan */}
      {r.level && <PlanEffect region={region} level={r.level} />}
    </Card>
  )
}

const RecoveryTips = ({ regions }) => {
  const tips = REGIONS.filter((r) => isShown(regions[r])).flatMap((r) => recoveryTipsFor(r, regions[r]))
  if (!tips.length) return null
  return (
    <Card className="mb-6" data-testid="recovery-tips">
      <h3 className="mf-display text-white text-3xl mb-4">Recovery tips</h3>
      <div className="grid md:grid-cols-2 gap-4">
        {tips.map((t) => (
          <div key={t.title} className="rounded-2xl border border-mf-danger/30 bg-white/[0.03] p-4 space-y-3" data-testid={`recovery-${t.title.toLowerCase()}`}>
            <p className="text-white font-semibold">{t.title}</p>
            <p className="text-white/80 text-sm flex gap-2"><HeartPulse size={16} className="text-mf-danger shrink-0 mt-0.5" /><span>{t.description}</span></p>
            <p className="text-white/80 text-sm flex gap-2"><UtensilsCrossed size={16} className="text-mf-lime shrink-0 mt-0.5" /><span><span className="text-white">Meal: </span>{t.meal}</span></p>
          </div>
        ))}
      </div>
      <p className="text-mf-muted text-sm mt-4" data-testid="recovery-note">{RECOVERY_NOTE}</p>
    </Card>
  )
}

export default function InjuryAnalysisPage() {
  const { loading, error, data, reload } = useBodyCheck()
  const empty = data && data.status === 'not_enough_data' && !REGIONS.some((r) => data.regions[r].level)
  const paused = data?.paused ?? {}

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto pb-12">
        <div className="pt-8 pb-6 md:pt-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <SectionLabel>Joint Health</SectionLabel>
            <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Joint Health</h1>
            <p className="text-mf-muted mt-3">Form risk by joint from your saved workouts, and what it does to your plan</p>
          </div>
        </div>

        {error && <LoadError onRetry={reload} what="your body check" />}
        {loading && <div className="grid lg:grid-cols-3 gap-6"><Skeleton className="h-80" /><Skeleton className="h-80 lg:col-span-2" /></div>}

        {!loading && !error && data && (
          <>
            {Object.keys(paused).length > 0 && (
              <Card className="mb-6 space-y-2" data-testid="paused">
                {Object.entries(paused).map(([k, p]) => (
                  <p key={k} className="flex gap-2 text-white text-sm">
                    <PauseCircle size={18} className="text-mf-danger shrink-0" />
                    Paused: {p.exercises.map(exerciseWord).join(', ')} ({REGION_TITLE[k] ?? k}): {pauseWhy({ ...p, key: k })}.
                  </p>
                ))}
                <p className="pl-7 text-sm"><Link to="/injury/recommendations" className="text-mf-lime underline">Safer options meanwhile</Link></p>
              </Card>
            )}

            {empty && data.latest_session ? (
              <Card className="flex flex-col gap-3" data-testid="first-session">
                <SectionLabel>Your first session</SectionLabel>
                {/* only the regions this session covered (bug fix 2026-12-02: a curl never shows the knee) */}
                <p className="mf-display text-white text-4xl" data-testid="first-session-regions">
                  {firstRegions(data.latest_session).length
                    ? firstRegions(data.latest_session).map((r, i) => <span key={r}>{i > 0 && <span className="text-mf-muted"> · </span>}{REGION_TITLE[r]} <span style={{ color: LEVEL_COLORS[data.latest_session.regions[r].level] }}>{data.latest_session.regions[r].level}</span></span>)
                    : 'Not enough data yet'}
                </p>
                {data.latest_session.top_error && data.latest_session.level !== 'Low' && <p className="text-white">{(() => { const t = reasonText(data.latest_session.top_error); return t.charAt(0).toUpperCase() + t.slice(1) })()}</p>}
                {REGIONS.filter((r) => data.latest_session.regions[r].loads && !data.latest_session.regions[r].checked).map((r) => <p key={r} className="text-mf-muted text-sm">{REGION_TITLE[r]} not checked in that session: {(REGION_VIEW_TEXT[data.latest_session.exercise]?.[r]) ?? 'another camera view needed'}</p>)}
                <p className="text-mf-muted text-sm">This is one session only. Complete 1 more workout to see your 14-day body check.</p>
                <Link to="/workout/setup"><Button arrow>Start Workout</Button></Link>
              </Card>
            ) : empty ? (
              <Card className="flex flex-col items-center text-center py-12 gap-4" data-testid="empty">
                <div className="w-14 h-14 bg-mf-lime text-black rounded-full flex items-center justify-center"><ShieldCheck size={26} /></div>
                <h3 className="mf-display text-white text-3xl">Complete 2 workouts to see your body check</h3>
                <p className="text-mf-muted text-sm max-w-md">Your form risk by body region appears after 2 saved workouts (at least 20 seconds each) in the last 14 days.</p>
                <Link to="/workout/setup"><Button arrow>Start Workout</Button></Link>
              </Card>
            ) : (
              <>
                <div className="grid lg:grid-cols-3 gap-6 mb-6">
                  <Card className="flex flex-col items-center">
                    <h3 className="mf-display text-white text-3xl self-start mb-2">Body map</h3>
                    <BodyFigure regions={shownRegions(data.regions)} />
                    <div className="flex gap-4 mt-4 text-xs text-mf-muted">
                      {['Low', 'Medium', 'High'].map((l) => (
                        <span key={l} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: LEVEL_COLORS[l] }} />{l}</span>
                      ))}
                    </div>
                  </Card>
                  <Card className="lg:col-span-2 flex flex-col justify-center gap-3" data-testid="overall">
                    <SectionLabel>Overall</SectionLabel>
                    <p className={['mf-display text-6xl', LEVEL_TEXT[data.overall.level] ?? 'text-mf-muted'].join(' ')}>{data.overall.level ?? 'No data yet'}</p>
                    <p className="text-white text-lg" data-testid="overall-source">
                      {overallSourceText(data)
                        ? <>From <span className="font-semibold">{overallSourceText(data)}</span>.</>
                        : (REGIONS.some((r) => data.regions[r].not_checked?.all) ? 'No repeated form risk in the regions that were checked.' : 'No body region shows a repeated form risk.')}
                      {REGIONS.filter((r) => data.regions[r].not_checked?.all).map((r) => <span key={r} className="block text-sm text-mf-muted mt-1">{REGION_TITLE[r]} not checked: {viewText(data.regions[r].not_checked)}.</span>)}
                    </p>
                    <Trend trend={data.overall.trend} />
                    <p className="text-mf-muted text-sm" data-testid="based-on">{basedOnText(data)}</p>
                  </Card>
                </div>
                <div className="grid md:grid-cols-3 gap-6 mb-4">
                  {REGIONS.filter((r) => isShown(data.regions[r])).map((r) => <RegionCard key={r} region={r} r={data.regions[r]} />)}
                </div>
                <RecoveryTips regions={data.regions} />
                {REGIONS.some((r) => !isShown(data.regions[r])) && (
                  <p className="text-mf-muted text-sm mb-8" data-testid="regions-no-data">
                    Not enough data yet: {REGIONS.filter((r) => !isShown(data.regions[r])).map((r) => REGION_TITLE[r]).join(', ')} (none of your workouts in the last 14 days used {REGIONS.filter((r) => !isShown(data.regions[r])).length === 1 ? 'it' : 'them'}).
                  </p>
                )}
                <Link to="/injury/recommendations"><Button arrow>See recommendations</Button></Link>
              </>
            )}
          </>
        )}
        <p className="text-mf-muted text-xs mt-8 flex items-center gap-1.5"><Info size={12} /> {DISCLAIMER}</p>
      </main>
    </div>
  )
}
