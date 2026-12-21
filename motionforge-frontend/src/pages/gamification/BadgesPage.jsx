import { useState } from 'react'
import { LoadError, Skeleton } from '../../components/ui/DataStates'
import { BadgeCard } from '../../components/gamification/GamificationParts'
import { useGamification } from '../../hooks/useGamification'
import { loadGamification } from '../../services/gamificationService'
import { SectionLabel } from '../../components/ui/Kit'

const FILTER_TABS = ['All', 'Earned', 'Locked']

/** All 9 badges from GET /gamification/me — earned with their date, locked with progress. */
const BadgesPage = () => {
  const [filter, setFilter] = useState('All')
  const { data: g, loading, error, retry } = useGamification((o) => loadGamification(o), [])
  const badges = g?.badges ?? []
  const earned = badges.filter((b) => b.earned)
  const locked = badges.filter((b) => !b.earned)
  const showEarned = filter !== 'Locked'
  const showLocked = filter !== 'Earned'

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto pb-12">

        <div className="pt-8 pb-6 md:pt-10 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <SectionLabel>Gamification</SectionLabel>
            <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Achievements & Badges</h1>
            <p className="text-mf-muted mt-3" data-testid="badge-count">
              {g ? `${earned.length} Earned · ${locked.length} Locked` : ' '}
            </p>
          </div>
          <div className="glass flex rounded-full p-1 gap-1 self-start">
            {FILTER_TABS.map((t) => (
              <button key={t} onClick={() => setFilter(t)}
                className={['px-4 py-2 rounded-full text-sm font-semibold transition-colors', filter === t ? 'bg-mf-lime text-black' : 'text-mf-muted hover:text-white'].join(' ')}>
                {t}
              </button>
            ))}
          </div>
        </div>

        {error && <LoadError what="your badges" onRetry={retry} />}
        {loading && !g && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-48" />)}</div>
        )}

        {g && showEarned && (
          <div className="mb-8">
            <h2 className="mf-display text-white text-3xl mb-4 flex items-center gap-2">
              <span className="w-1.5 h-4 bg-mf-lime rounded-full" /> Earned Badges
            </h2>
            {earned.length ? (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{earned.map((b) => <BadgeCard key={b.key} b={b} />)}</div>
            ) : (
              <p className="text-mf-muted text-sm">No badges yet. Complete your first workout to earn First Session.</p>
            )}
          </div>
        )}

        {g && showLocked && locked.length > 0 && (
          <div>
            <h2 className="mf-display text-white text-3xl mb-4 flex items-center gap-2">
              <span className="w-1.5 h-4 bg-white/[0.12] rounded-full" /> Locked Badges
            </h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{locked.map((b) => <BadgeCard key={b.key} b={b} />)}</div>
          </div>
        )}
      </main>
    </div>
  )
}

export default BadgesPage
