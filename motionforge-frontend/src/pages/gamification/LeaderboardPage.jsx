import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EyeOff, FlaskConical } from 'lucide-react'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import { LoadError } from '../../components/ui/DataStates'
import { PeriodTabs, RankingList, RankingSkeleton } from '../../components/gamification/GamificationParts'
import { useGamification } from '../../hooks/useGamification'
import { loadLeaderboard, setLeaderboardVisible } from '../../services/gamificationService'
import { toast } from '../../store/toastStore'
import useAuthStore from '../../store/authStore'
import { fmtXp, leaderboardRows, periodXpLabel, rankCardText } from '../../utils/gamificationDisplay'
import { GAMIFICATION } from '../../utils/constants'
import { SectionLabel } from '../../components/ui/Kit'

const PAGE = GAMIFICATION.LEADERBOARD_PAGE
const EMPTY_TEXT = { week: 'No one is ranked this week yet. Be the first!', month: 'No one is ranked this month yet. Be the first!', all: 'No one is ranked yet. Be the first!' }

/** Rankings by period XP (from the XP ledger). Rank card, your row and the Gamification page
 *  all come from the same response, so they always agree. */
const LeaderboardPage = () => {
  const [period, setPeriod] = useState('week')
  const [pages, setPages] = useState(1)
  const stored = useAuthStore((s) => s.user?.show_on_leaderboard)
  const [pendingVisible, setPendingVisible] = useState(null)    // optimistic, only while saving
  const [saving, setSaving] = useState(false)

  const board = useGamification(
    (o) => Promise.all(Array.from({ length: pages }, (_, i) => loadLeaderboard(period, { limit: PAGE, offset: i * PAGE }, o)))
      .then((res) => ({ ...res[0], rows: res.flatMap((r) => r.rows), has_more: res.at(-1).has_more })),
    [period, pages])
  const data = board.data
  const me = data?.me
  const rows = data ? leaderboardRows(data.rows, me) : []
  const changeTab = (p) => { setPeriod(p); setPages(1) }
  // ONE source: the switch and the rank card both follow this response's me.hidden (the stored
  // users.show_on_leaderboard) — they can never disagree ("#1 of 1" with the switch off)
  const visible = pendingVisible ?? (me ? !me.hidden : stored ?? true)

  const toggle = async (show) => {
    setPendingVisible(show)              // optimistic
    setSaving(true)
    try {
      const v = await setLeaderboardVisible(show)
      await loadLeaderboard(period, { limit: PAGE, offset: 0 }, { force: true })   // fresh card before letting go
      toast({ kind: 'info', title: v ? "You're on the leaderboard" : "You're hidden from the leaderboard", text: v ? 'Others can see your rank' : 'Others no longer see you', ms: 3000 })
    } catch {
      // rollback: the stored setting (me.hidden) shows again
      toast({ kind: 'error', title: "Couldn't change your leaderboard setting", text: 'Check your connection and try again', ms: 4000 })
    } finally {
      setPendingVisible(null)
      setSaving(false)
    }
  }

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-3xl mx-auto pb-12">

        <div className="pt-8 pb-6 md:pt-10">
          <SectionLabel>Gamification</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Leaderboard</h1>
          <p className="text-mf-muted mt-3">Ranked by XP earned in the period (weeks start Monday, Pakistan time)</p>
        </div>

        {data?.demo && (
          <div className="mb-4 flex items-center gap-2 text-xs text-white bg-white/[0.06] border border-white/15 rounded-full px-4 py-2">
            <FlaskConical size={13} /> Demo leaderboard: demo accounts only. Real users never see these.
          </div>
        )}

        {/* Your rank card — same response as the list */}
        <Card tone="lime" className="mb-6 border-mf-lime/30" data-testid="rank-card">
          {!me ? <RankingSkeleton n={1} /> : me.hidden ? (
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-3">
                <EyeOff size={20} className="text-mf-muted" />
                <p className="text-white/80 text-sm">{rankCardText(me, period)}</p>
              </div>
              <Button size="sm" onClick={() => toggle(true)} loading={saving}>Show me</Button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-mf-muted uppercase tracking-wider mb-1">Your Current Rank</p>
                <p className="mf-display text-7xl text-mf-lime leading-none" data-testid="my-rank">{me.rank != null ? `#${me.rank}` : '—'}</p>
                <p className="text-mf-muted text-sm mt-1">{rankCardText(me, period)}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-mf-muted uppercase tracking-wider mb-1">{periodXpLabel(period)}</p>
                <p className="mf-display text-5xl text-mf-lime" data-testid="my-xp">{fmtXp(me.xp)}</p>
                <p className="text-xs text-mf-muted">Level {me.level}</p>
              </div>
            </div>
          )}
        </Card>

        <div className="mb-4"><PeriodTabs value={period} onChange={changeTab} full /></div>

        {board.error && <LoadError what="the leaderboard" onRetry={board.retry} />}

        <Card padding="sm" className="mb-6">
          {board.loading && !data ? <RankingSkeleton n={8} /> : rows.length ? (
            <RankingList rows={rows} showTrend />
          ) : (
            <div className="text-center py-10">
              <p className="text-mf-muted text-sm mb-4">{EMPTY_TEXT[period]}</p>
              <Link to="/workout/setup"><Button>Start Workout</Button></Link>
            </div>
          )}
          {data?.has_more && (
            <div className="text-center pt-3 pb-1">
              <Button variant="outline" size="sm" onClick={() => setPages((p) => p + 1)} loading={board.loading}>Show more</Button>
            </div>
          )}
        </Card>

        {/* Visibility — users.show_on_leaderboard, same setting as Settings → Privacy */}
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-white font-medium text-sm">Show on leaderboard</p>
              <p className="text-mf-muted text-xs mt-0.5">
                {visible ? 'Others see your first name, last initial, level and XP' : 'Your profile is hidden from other users'}
              </p>
            </div>
            <button onClick={() => toggle(!visible)} disabled={saving} role="switch" aria-checked={visible}
              className={['relative w-11 h-6 rounded-full transition-colors duration-200 disabled:opacity-60', visible ? 'bg-mf-lime' : 'bg-white/[0.08]'].join(' ')}>
              <span className={['absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform duration-200', visible ? 'translate-x-5' : 'translate-x-0'].join(' ')} />
            </button>
          </div>
        </Card>
      </main>
    </div>
  )
}

export default LeaderboardPage
