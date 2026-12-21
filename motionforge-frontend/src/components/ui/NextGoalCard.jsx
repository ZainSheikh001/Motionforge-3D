import { Trophy } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import Card from './Card'
import ProgressBar from './ProgressBar'
import Badge from './Badge'
import Button from './Button'
import { Skeleton } from './DataStates'

/**
 * The user's next goal, from GET /gamification/me: `goal` = next_goal — ONE badge or challenge (or null when every
 * badge is earned), `message` = suggestion_message — its numbers match the bar. No defaults,
 * no sample data.
 */
const NextGoalCard = ({ goal, message, loading = false, onStartWorkout }) => {
  const navigate = useNavigate()
  const handleStart = () => (onStartWorkout ? onStartWorkout() : navigate('/workout/setup'))

  return (
    <Card tone="lime" data-testid="next-goal">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-mf-lime text-black flex items-center justify-center shrink-0">
            <Trophy size={19} />
          </div>
          <div>
            <p className="text-mf-lime text-[11px] font-semibold uppercase tracking-[0.18em] mb-1">Your Next Goal</p>
            {loading ? <Skeleton className="h-4 w-32" /> : (
              <h3 className="mf-display text-white text-3xl">{goal ? goal.name : 'All badges earned'}</h3>
            )}
          </div>
        </div>
        {goal && <Badge variant="lime">+{goal.xp_reward} XP</Badge>}
      </div>

      {loading ? <Skeleton className="h-4 w-full mb-4" /> : (
        <p className="text-white/80 text-sm mb-5 leading-relaxed" data-testid="next-goal-message">{message}</p>
      )}

      {goal && (
        <div className="mb-4">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs text-mf-muted uppercase tracking-wider">Progress</span>
            <span className="mf-display text-mf-lime text-xl">{Math.round(goal.progress_percent)}%</span>
          </div>
          <ProgressBar percentage={goal.progress_percent} height="h-2.5" />
        </div>
      )}

      <Button fullWidth arrow onClick={handleStart}>Start Workout to Progress</Button>
    </Card>
  )
}

export default NextGoalCard
