/**
 * Presentational gamification pieces — render backend data, compute nothing.
 * Shared by the Gamification, Badges, Challenges, Leaderboard and Dashboard pages.
 */
import { Zap, Flame, Star, Medal, Calendar, Lock, Shield, TrendingUp, TrendingDown, Minus, Target, Layers, Trophy, Clock } from 'lucide-react'
import { useId } from 'react'
import { motion } from 'framer-motion'
import Card from '../ui/Card'
import Badge from '../ui/Badge'
import ProgressBar from '../ui/ProgressBar'
import { Skeleton } from '../ui/DataStates'
import {
  PERIOD_TABS, badgeProgressLabel, earnedLabel, endsInLabel, fmtXp, levelProgressLabel, toNextLevelLabel,
} from '../../utils/gamificationDisplay'

const BADGE_ICONS = { star: Star, medal: Medal, calendar: Calendar, shield: Shield, flame: Flame, trending: TrendingUp, zap: Zap, target: Target, layers: Layers }
// Podium ranks: medal icons (no emoji) — 1 lime, 2 white, 3 muted
const RANK_TONE = { 1: 'bg-mf-lime text-black', 2: 'bg-white text-black', 3: 'bg-white/20 text-white' }

/** Level, title, progress within the level, XP total, day streak. */
export const LevelCard = ({ g, loading }) => (
  <Card tone="lime" padding="lg" className="relative overflow-hidden" data-testid="level-card">
    <span aria-hidden="true" className="mf-watermark absolute -right-4 -bottom-10 text-[10rem] sm:text-[14rem]">Level</span>
    <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-6">
      <div className="w-full sm:w-96">
        <p className="text-[11px] font-semibold text-mf-lime uppercase tracking-[0.18em] mb-2">Your Level</p>
        {loading || !g ? (
          <><Skeleton className="h-20 w-24 mb-2" /><Skeleton className="h-4 w-32 mb-4" /><Skeleton className="h-2.5 w-full" /></>
        ) : (
          <>
            <div className="flex items-end gap-4">
              <p className="mf-display text-[7rem] text-mf-lime leading-[0.8]" data-testid="level">{g.level}</p>
              <p className="mf-display text-white text-3xl pb-1" data-testid="level-title">{g.level_title}</p>
            </div>
            <div className="mt-5">
              <div className="flex justify-between gap-4 text-xs text-mf-muted mb-2">
                <span>Level {g.level}</span><span className="text-white" data-testid="level-progress">{levelProgressLabel(g)}</span>
              </div>
              <ProgressBar percentage={g.level_progress_percent} height="h-3" />
              <p className="text-xs text-mf-muted mt-2">{toNextLevelLabel(g)}</p>
            </div>
          </>
        )}
      </div>
      <div className="flex sm:flex-col gap-3">
        <div className="bg-black/40 border border-white/10 rounded-2xl px-6 py-4 text-center flex-1 sm:flex-none sm:w-40">
          <Zap size={18} className="text-mf-lime mx-auto mb-1" />
          <p className="mf-display text-white text-4xl" data-testid="xp-total">{g ? fmtXp(g.xp_points) : '—'}</p>
          <p className="text-[11px] uppercase tracking-wider text-mf-muted">XP Points</p>
        </div>
        <div className="bg-black/40 border border-white/10 rounded-2xl px-6 py-4 text-center flex-1 sm:flex-none sm:w-40">
          <Flame size={18} className="text-mf-lime mx-auto mb-1" />
          <p className="mf-display text-white text-4xl" data-testid="streak">{g ? g.current_streak : '—'}</p>
          <p className="text-[11px] uppercase tracking-wider text-mf-muted">Day Streak</p>
        </div>
      </div>
    </div>
  </Card>
)

/** One weekly challenge. `big` = Challenges page layout. */
export const ChallengeCard = ({ c, big = false, now }) => (
  <div className={big ? '' : ['rounded-2xl p-4 border', c.status === 'completed' ? 'bg-mf-lime/[0.07] border-mf-lime/30' : 'bg-white/[0.04] border-white/10'].join(' ')} data-testid="challenge">
    <div className="flex items-start justify-between gap-3 mb-2">
      <h4 className={['mf-display text-white', big ? 'text-3xl' : 'text-xl'].join(' ')}>{c.title}</h4>
      <Badge variant={c.status === 'completed' ? 'lime' : 'success'}>{c.status === 'completed' ? 'Done · ' : ''}+{c.xp_reward} XP</Badge>
    </div>
    <p className={['text-mf-muted mb-3', big ? 'text-sm' : 'text-xs'].join(' ')}>{c.description}</p>
    <ProgressBar percentage={c.progress_percent} height={big ? 'h-2.5' : 'h-2'} color={c.status === 'completed' ? 'bg-mf-lime' : undefined} />
    <div className="flex items-center justify-between mt-2 text-xs gap-2">
      <span className="text-white/80">{c.hint}</span>
      <span className="text-mf-muted shrink-0">{c.progress}/{c.target} · {Math.round(c.progress_percent)}%</span>
    </div>
    {big && c.status !== 'completed' && (
      <div className="flex items-center gap-1 mt-3 text-xs text-mf-muted"><Clock size={11} /> {endsInLabel(c.ends_at, now)}</div>
    )}
  </div>
)

export const PeriodTabs = ({ value, onChange, full = false }) => {
  const id = useId()
  return (
    <div className={['glass flex rounded-full p-1 gap-1', full ? 'w-full' : ''].join(' ')} role="tablist">
      {PERIOD_TABS.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)}
          className={['relative rounded-full font-semibold transition-colors mf-focus', full ? 'flex-1 h-10 text-sm' : 'h-8 px-3.5 text-xs',
            value === t.key ? 'text-black' : 'text-mf-muted hover:text-white'].join(' ')}>
          {value === t.key && <motion.span layoutId={`period-${id}`} className="absolute inset-0 rounded-full bg-mf-lime" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
          <span className="relative">{t.label}</span>
        </button>
      ))}
    </div>
  )
}

const TrendIcon = ({ trend }) => {
  if (trend === 'up') return <TrendingUp size={13} className="text-mf-lime" aria-label="up" />
  if (trend === 'down') return <TrendingDown size={13} className="text-mf-danger" aria-label="down" />
  if (trend === 'new') return <span className="text-[10px] text-mf-lime font-medium">new</span>
  return <Minus size={13} className="text-mf-muted" aria-label="same" />
}

/** Ranked rows (+ "…" gap rows). Your row is highlighted and tagged "(You)" — never a literal "You". */
export const RankingList = ({ rows, showTrend = false, compact = false }) => (
  <div className={compact ? 'space-y-1' : 'divide-y divide-white/10'} data-testid="ranking">
    {rows.map((r, i) => r.gap ? (
      <div key={`gap-${i}`} className="text-center text-mf-muted text-sm py-1 select-none" aria-hidden>…</div>
    ) : (
      <div key={`${r.rank}-${r.display_name}-${i}`} data-testid={r.is_you ? 'you-row' : 'rank-row'} className={[
        'flex items-center gap-3 px-3', compact ? 'py-2.5 rounded-2xl' : 'py-3.5',
        r.is_you ? 'bg-mf-lime/[0.08] border border-mf-lime/45 rounded-2xl' : compact ? 'hover:bg-white/[0.04] border border-transparent' : '',
      ].join(' ')}>
        <span className="w-8 flex justify-center shrink-0">
          {RANK_TONE[r.rank]
            ? <span className={['w-7 h-7 rounded-full inline-flex items-center justify-center', RANK_TONE[r.rank]].join(' ')} aria-label={`Rank ${r.rank}`}><Medal size={14} strokeWidth={2.2} /></span>
            : <span className="mf-display text-mf-muted text-lg">{r.rank}</span>}
        </span>
        <div className="w-9 h-9 rounded-full bg-white/[0.08] border border-white/10 flex items-center justify-center text-xs font-bold text-white shrink-0">{r.initials}</div>
        <div className="flex-1 min-w-0">
          <p className={['text-sm font-medium truncate', r.is_you ? 'text-mf-lime' : 'text-white'].join(' ')}>
            {r.display_name}{r.is_you && <span className="text-xs font-normal"> (You)</span>}
          </p>
          <p className="text-xs text-mf-muted">Level {r.level}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {showTrend && <TrendIcon trend={r.trend} />}
          <p className="mf-display text-white text-xl">{fmtXp(r.xp)} XP</p>
        </div>
      </div>
    ))}
  </div>
)

export const RankingSkeleton = ({ n = 5 }) => (
  <div className="space-y-2">{Array.from({ length: n }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
)

/** A badge — earned (date) or locked (progress). */
export const BadgeCard = ({ b, now }) => {
  const Icon = BADGE_ICONS[b.icon] ?? Trophy
  return (
    <Card hover={b.earned} className={['text-center py-7 relative', b.earned ? 'border-mf-lime/30' : ''].join(' ')} data-testid={b.earned ? 'badge-earned' : 'badge-locked'}>
      <div className={b.earned ? '' : 'opacity-50'}>
        <div className={['w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 relative', b.earned ? 'bg-mf-lime text-black shadow-glow-sm' : 'bg-white/[0.06] border border-white/10 text-mf-muted'].join(' ')}>
          <Icon size={26} />
          {!b.earned && (
            <div className="absolute -top-1 -right-1 w-6 h-6 bg-black border border-white/15 rounded-full flex items-center justify-center"><Lock size={11} className="text-mf-muted" /></div>
          )}
        </div>
        <h3 className="mf-display text-white text-2xl mb-1">{b.name}</h3>
        <p className="text-mf-muted text-xs mb-3 leading-relaxed">{b.description}</p>
      </div>
      {b.earned ? (
        <>
          <Badge variant="lime">Earned · +{b.xp_reward} XP</Badge>
          <p className="text-xs text-mf-muted mt-2">{earnedLabel(b.earned_at, now)}</p>
        </>
      ) : (
        <div className="px-2">
          <ProgressBar percentage={b.progress_percent} height="h-1.5" />
          <p className="text-xs text-mf-muted mt-1.5">{badgeProgressLabel(b)} · +{b.xp_reward} XP</p>
        </div>
      )}
    </Card>
  )
}
