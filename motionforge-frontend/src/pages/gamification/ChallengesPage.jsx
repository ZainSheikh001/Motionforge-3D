import { CheckCircle, Lock } from 'lucide-react'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import { LoadError, Skeleton } from '../../components/ui/DataStates'
import { ChallengeCard } from '../../components/gamification/GamificationParts'
import { useGamification } from '../../hooks/useGamification'
import { loadChallenges } from '../../services/gamificationService'
import { relativeTime } from '../../utils/sessionDisplay'
import { SectionLabel } from '../../components/ui/Kit'

/** This week's 3 challenges, the ones completed this month, and next week's preview. */
const ChallengesPage = () => {
  const { data, loading, error, retry } = useGamification((o) => loadChallenges(o), [])
  const active = data?.active ?? []
  const done = data?.completed_this_month ?? []
  const upcoming = data?.upcoming ?? []

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto pb-12">

        <div className="pt-8 pb-6 md:pt-10">
          <SectionLabel>Gamification</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Weekly Challenges</h1>
          <p className="text-mf-muted mt-3">Three new challenges every Monday. Finish them to earn XP</p>
        </div>

        {error && <LoadError what="your challenges" onRetry={retry} />}

        <div className="mb-8">
          <div className="flex items-center gap-2 mb-4">
            <h2 className="mf-display text-white text-3xl">Active Challenges</h2>
            {data && <Badge variant="success">{active.filter((c) => c.status !== 'completed').length} Active</Badge>}
          </div>
          {loading && !data ? (
            <div className="space-y-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36" />)}</div>
          ) : (
            <div className="space-y-4">
              {active.map((c) => <Card key={c.id}><ChallengeCard c={c} big /></Card>)}
            </div>
          )}
        </div>

        <div className="mb-8">
          <h2 className="mf-display text-white text-3xl mb-4">Completed This Month</h2>
          {data && done.length === 0 && <p className="text-mf-muted text-sm">None yet. Finish a challenge to see it here.</p>}
          <div className="space-y-3">
            {done.map((c) => (
              <Card key={c.id} padding="sm" className="opacity-80">
                <div className="flex items-center gap-3 px-1 py-1">
                  <div className="w-8 h-8 bg-mf-lime/10 rounded-lg flex items-center justify-center shrink-0">
                    <CheckCircle size={16} className="text-mf-lime" />
                  </div>
                  <p className="text-white/80 text-sm font-medium flex-1">{c.title}</p>
                  <Badge variant="success">+{c.xp_reward} XP</Badge>
                  <span className="text-xs text-mf-muted hidden sm:inline">{relativeTime(c.completed_at)}</span>
                </div>
              </Card>
            ))}
          </div>
        </div>

        <div>
          <h2 className="mf-display text-white text-3xl mb-4">Coming Next Week</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {upcoming.map((c) => (
              <Card key={c.key} className="opacity-70">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-7 h-7 bg-white/[0.08] rounded-lg flex items-center justify-center"><Lock size={13} className="text-mf-muted" /></div>
                  <h3 className="mf-display text-white text-xl">{c.title}</h3>
                </div>
                <p className="text-mf-muted text-xs mb-2">{c.description} · target {c.target}</p>
                <Badge variant="info">+{c.xp_reward} XP reward</Badge>
              </Card>
            ))}
          </div>
          {data && <p className="text-[11px] text-mf-muted mt-3">Preview based on your recent workouts. It may change if you train different exercises this week.</p>}
        </div>
      </main>
    </div>
  )
}

export default ChallengesPage
