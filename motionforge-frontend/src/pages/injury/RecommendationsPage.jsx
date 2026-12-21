import { Link } from 'react-router-dom'
import { Activity, Dumbbell, Gauge, Info, Repeat, ShieldCheck } from 'lucide-react'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import { SectionLabel } from '../../components/ui/Kit'
import { LoadError, Skeleton } from '../../components/ui/DataStates'
import useBodyCheck from '../../hooks/useBodyCheck'
import { EXERCISE_DISPLAY } from '../../utils/exerciseCatalog'
import { DISCLAIMER, LEVEL_COLORS, RECOMMENDATIONS, REGION_TITLE, reasonText } from '../../utils/injuryLibrary'
import { SOURCES, appAlternatives, saferAlternatives } from '../../utils/injuryAlternatives'
import { orList } from '../../utils/injuryLoadRules'

/** Recommendations per region (injury module, flag `injury`), sorted High → Low by the body check. One library
 *  file (utils/injuryLibrary.js): form cue, mobility drills, a safer SUPPORTED alternative, load advice. */
const RANK = { High: 3, Medium: 2, Low: 1 }

export default function RecommendationsPage() {
  const { loading, error, data, reload } = useBodyCheck()
  const order = ['knee', 'spine', 'shoulder'].sort((a, b) => {
    const ra = data?.regions?.[a], rb = data?.regions?.[b]
    return (RANK[rb?.level] ?? 0) - (RANK[ra?.level] ?? 0) || (rb?.score ?? 0) - (ra?.score ?? 0)
  })
  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto pb-12">
        <div className="pt-8 pb-6 md:pt-10">
          <SectionLabel>Joint Health</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Recommendations</h1>
          <p className="text-mf-muted mt-3">What to work on, highest form risk first</p>
        </div>
        {error && <LoadError onRetry={reload} what="your body check" />}
        {loading && <Skeleton className="h-80" />}
        {!loading && !error && (
          <div className="grid gap-6">
            {order.map((region) => {
              const rec = RECOMMENDATIONS[region]
              const r = data?.regions?.[region]
              const why = reasonText(r?.top_error)
              // round 2 #4 (2026-12-08): never offer an exercise that is itself paused; none left → the rest-day message
              const paused = data?.paused ?? {}
              const apps = appAlternatives(rec.alternatives, paused)
              const safer = saferAlternatives(region, paused)
              return (
                <Card key={region} data-testid={`rec-${region}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <h3 className="mf-display text-white text-3xl">{REGION_TITLE[region]}</h3>
                    <span className="text-sm font-semibold flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ background: LEVEL_COLORS[r?.level] ?? 'rgba(255,255,255,0.25)' }} />
                      <span className="text-white">{r?.level ?? 'No data yet'}</span>
                    </span>
                  </div>
                  {why && <p className="text-mf-muted text-sm mb-4">Why: {why}</p>}
                  <div className="grid md:grid-cols-2 gap-4">
                    <div className="flex gap-3"><Activity size={18} className="text-mf-lime shrink-0 mt-0.5" /><div><p className="text-white font-semibold">Form cue</p><p className="text-white/80 text-sm">{rec.cue}</p></div></div>
                    <div className="flex gap-3"><Repeat size={18} className="text-mf-lime shrink-0 mt-0.5" /><div><p className="text-white font-semibold">Mobility</p><ul className="text-white/80 text-sm list-disc pl-4">{rec.drills.map((d) => <li key={d}>{d}</li>)}</ul></div></div>
                    <div className="flex gap-3"><Dumbbell size={18} className="text-mf-lime shrink-0 mt-0.5" /><div><p className="text-white font-semibold">Safer alternative</p><p className="text-white/80 text-sm" data-testid={`app-alternatives-${region}`}>{apps.length
                      ? `${apps.map((e) => EXERCISE_DISPLAY[e] ?? e).join(', ')} (in the app, without loading this area)`
                      : rec.alternatives.length
                        ? 'The other exercises are paused today too: take a rest day, or use the easier moves below.'
                        : 'Every exercise in the app uses this area: rest it, or use the easier moves below.'}</p></div></div>
                    <div className="flex gap-3"><Gauge size={18} className="text-mf-lime shrink-0 mt-0.5" /><div><p className="text-white font-semibold">Load</p><p className="text-white/80 text-sm">{rec.load}</p></div></div>
                  </div>
                  {/* SRS FE-3: easier versions of the movement + the load reduction that applies, at Medium or High only */}
                  {(r?.level === 'Medium' || r?.level === 'High') && (
                    <div className="mt-5 rounded-2xl border border-white/10 px-4 py-4" data-testid={`safer-${region}`}>
                      <p className="text-white font-semibold flex items-center gap-2"><ShieldCheck size={16} className="text-mf-lime" /> Safer alternatives</p>
                      <p className="text-xs text-mf-muted mt-1" data-testid={`load-reduction-${region}`}>
                        {r.level === 'High'
                          ? 'Load: at High, the exercises that load this joint are paused until its form score drops below High. If you start one anyway, the app asks how it feels: Low or Medium gives a lighter session (2 fewer reps).'
                          : 'Load: at Medium, the exercises that load this joint get 2 fewer reps, and your Coach holds increases. At Start the app asks how it feels: Low gives the full plan today, High pauses it today.'}
                      </p>
                      {/* round 3 #5: the same choice Workout Setup offers — rest this area, or train what doesn't load it */}
                      {safer.restDay && <p className="text-sm text-white mt-3" data-testid={`safer-rest-${region}`}>The exercises you could track for this area are paused: take a rest day today for your {REGION_TITLE[region].toLowerCase()}{apps.length ? `, or train ${orList(apps.map((e) => EXERCISE_DISPLAY[e] ?? e))} (they don't load it)` : ''}, or do the easier moves below without tracking them.</p>}
                      <ul className="mt-3 space-y-2">
                        {safer.items.map((a) => (
                          <li key={a.name} className="text-sm text-white/90">
                            <span className="text-white font-medium">{a.name}</span>: {a.how}
                            {a.tracked && <> <Link to={`/workout/setup?exercise=${a.tracked}`} className="text-mf-lime underline">Track it as {EXERCISE_DISPLAY[a.tracked] ?? a.tracked}</Link></>}
                            <a href={SOURCES[a.source].url} target="_blank" rel="noreferrer" className="block text-[11px] text-mf-muted underline">{SOURCES[a.source].title}</a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </Card>
              )
            })}
            <Link to="/injury/analysis"><Button variant="secondary">Back to body check</Button></Link>
          </div>
        )}
        <p className="text-mf-muted text-xs mt-8 flex items-center gap-1.5"><Info size={12} /> {DISCLAIMER}</p>
      </main>
    </div>
  )
}
