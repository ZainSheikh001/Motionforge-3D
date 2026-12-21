import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import NextGoalCard from '../../components/ui/NextGoalCard'
import { LoadError, Skeleton } from '../../components/ui/DataStates'
import { LevelCard, ChallengeCard, PeriodTabs, RankingList, RankingSkeleton } from '../../components/gamification/GamificationParts'
import { useGamification } from '../../hooks/useGamification'
import { loadGamification, loadLeaderboard } from '../../services/gamificationService'
import { rankingPreview } from '../../utils/gamificationDisplay'
import { GAMIFICATION } from '../../utils/constants'
import { SectionLabel } from '../../components/ui/Kit'
import HabitXpCard from '../../components/nutrition/HabitXpCard'
import { isEnabled } from '../../utils/features'

/** Level, next goal, this week's challenges and a ranking preview — all from the backend. */
const GamificationDashboardPage = () => {
  const [period, setPeriod] = useState('week')
  const me = useGamification((o) => loadGamification(o), [])
  const board = useGamification((o) => loadLeaderboard(period, { limit: GAMIFICATION.PREVIEW_ROWS }, o), [period])
  const g = me.data
  const preview = rankingPreview(board.data)
  const challenges = g?.active_challenges ?? []

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto pb-12">
        {isEnabled('nutritionLayer') && <HabitXpCard className="mt-6" />}

        <div className="pt-8 pb-6 md:pt-10">
          <SectionLabel>Gamification</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Gamification</h1>
          <p className="text-mf-muted mt-3">Level up your fitness journey</p>
        </div>

        {me.error && <LoadError what="your progress" onRetry={me.retry} />}

        <div className="mb-6"><LevelCard g={g} loading={me.loading && !g} /></div>

        <div className="mb-6">
          <NextGoalCard goal={g?.next_goal ?? null} message={g?.next_goal?.message ?? g?.suggestion_message} loading={me.loading && !g} />
        </div>

        {/* This week's challenges */}
        <Card className="mb-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="mf-display text-white text-3xl">Active Challenges</h3>
            {g && <Badge variant="success">{challenges.length} Active</Badge>}
          </div>
          {me.loading && !g ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-32" />)}</div>
          ) : challenges.length ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {challenges.map((c) => <ChallengeCard key={c.id} c={c} />)}
            </div>
          ) : (
            <p className="text-mf-muted text-sm">No challenges this week yet.</p>
          )}
          <Link to="/gamification/challenges" className="inline-flex items-center gap-1 text-xs text-mf-lime hover:text-mf-lime mt-4">
            All challenges <ArrowRight size={12} />
          </Link>
        </Card>

        {/* Ranking preview */}
        <Card>
          <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
            <h3 className="mf-display text-white text-3xl">Your Ranking</h3>
            <PeriodTabs value={period} onChange={setPeriod} />
          </div>
          {board.error && <LoadError what="the leaderboard" onRetry={board.retry} />}
          {board.loading && !board.data ? <RankingSkeleton /> : preview.rows.length ? (
            <RankingList rows={preview.rows} compact />
          ) : (
            <p className="text-mf-muted text-sm py-4 text-center">No one is ranked for this period yet. Be the first!</p>
          )}
          {preview.note === 'hidden' && <p className="text-xs text-mf-muted mt-3">You're hidden from the leaderboard.</p>}
          {preview.note === 'not_ranked' && <p className="text-xs text-mf-muted mt-3">You're not ranked for this period yet. Complete a workout to join.</p>}
          <Link to="/gamification/leaderboard" className="block mt-4">
            <Button variant="outline" fullWidth>View Full Leaderboard <ArrowRight size={14} /></Button>
          </Link>
        </Card>
      </main>
    </div>
  )
}

export default GamificationDashboardPage
