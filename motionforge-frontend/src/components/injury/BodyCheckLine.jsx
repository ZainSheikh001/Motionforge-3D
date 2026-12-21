import { Link } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { isEnabled } from '../../utils/features'
import { sessionJoints } from '../../utils/injuryTracker'
import { LEVEL_COLORS, REGION_TITLE, reasonText } from '../../utils/injuryLibrary'
import { causeText } from '../../utils/injuryLoadRules'

/** The joints of ONE session (live reps or the saved record): only those its exercise loads, with the body map's own
 *  score and thresholds (joint scope, 2026-12-06). */
export function JointChips({ joints, testid }) {
  return (
    <span className="inline-flex flex-wrap gap-2" data-testid={testid}>
      {joints.map((j) => (
        <span key={j.region} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] text-xs text-white">
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: LEVEL_COLORS[j.level] }} />
          {REGION_TITLE[j.region]} <span style={{ color: LEVEL_COLORS[j.level] }}>{j.level}</span> <span className="text-mf-muted">{Math.round(j.score)}</span>
        </span>
      ))}
    </span>
  )
}

/** Session Summary: "This session: Knee Medium 34 · Back Low 3 (knee caved in on 5 of 24 squat reps)" — from the saved
 *  record only, the exercise's joints only (the same numbers the body map shows for this session). */
export function SessionBodyCheckLine({ record }) {
  if (!isEnabled('injury')) return null
  const j = sessionJoints(record)
  if (!j?.joints.length) return null
  const w = j.worst
  const why = w.level !== 'Low' && w.top ? reasonText({ ...w.top, period: null }) : null
  return (
    <div className="text-sm text-white/90 flex flex-wrap items-center gap-2 mb-6" data-testid="summary-body-check">
      <ShieldCheck size={16} style={{ color: LEVEL_COLORS[w.level] }} />
      <span className="text-mf-muted">This session:</span>
      <JointChips joints={j.joints} testid="summary-joints" />
      {why && <span className="text-white/80">({why})</span>}
    </div>
  )
}

/** Dashboard line, only at Medium or High: "Body check: Knee Medium · knee caved in on 9 of 30 squat reps this week". */
export function DashboardBodyCheckLine({ summary }) {
  if (!isEnabled('injury') || !summary) return null
  const level = summary.overall?.level
  if (level !== 'Medium' && level !== 'High') return null
  // #5 (2026-12-07): the joint the overall level comes from (its form score), as on Joint Health
  const region = summary.overall?.source?.region
    ?? ['knee', 'spine', 'shoulder'].find((r) => summary.regions?.[r]?.level === level) ?? summary.overall.region
  const label = region ? REGION_TITLE[region] : 'Overall'
  const why = region ? reasonText(summary.regions[region].top_error) || causeText(summary.regions[region]) : null
  return (
    <Link to="/injury/analysis" data-testid="dashboard-body-check"
      className="glass glass-hover rounded-3xl px-5 py-3 mb-6 flex items-center gap-3 text-sm text-white mf-focus">
      <ShieldCheck size={18} style={{ color: LEVEL_COLORS[level] }} />
      <span>Body check: {label} <span style={{ color: LEVEL_COLORS[level] }}>{level}</span>{why ? ` · ${why}` : ''}</span>
    </Link>
  )
}
