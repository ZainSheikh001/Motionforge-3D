import { Link } from 'react-router-dom'
import { Activity, Dumbbell, Play, RefreshCw, CloudOff, AlertTriangle } from 'lucide-react'
import Card from './Card'
import Button from './Button'
import { exerciseMeta } from '../../utils/sessionDisplay'

/** Grey placeholder block while data loads. */
export const Skeleton = ({ className = '' }) => (
  <div className={['animate-pulse bg-white/[0.06] rounded-lg', className].join(' ')} />
)

/** No completed sessions yet — never fake data. */
export const EmptyAnalytics = ({ title = 'No workouts yet', text = 'Your stats, charts and progress appear here after your first session.' }) => (
  <Card className="flex flex-col items-center text-center py-10 gap-4">
    <div className="w-14 h-14 bg-mf-lime text-black rounded-full flex items-center justify-center">
      <Play size={24} className="ml-1" />
    </div>
    <div>
      <h3 className="mf-display text-white text-3xl mb-1">{title}</h3>
      <p className="text-mf-muted text-sm max-w-sm">{text}</p>
    </div>
    <Link to="/workout/setup"><Button arrow>Start your first workout</Button></Link>
  </Card>
)

/** Analytics request failed — local (pending) sessions are still shown by the page. */
export const LoadError = ({ onRetry, what = 'analytics' }) => (
  <div className="flex items-center justify-between gap-3 bg-mf-danger/10 border border-mf-danger/30 rounded-2xl px-4 py-3 mb-6">
    <span className="text-mf-danger text-sm flex items-center gap-2"><AlertTriangle size={15} /> Couldn't load {what}.</span>
    <button onClick={onRetry} className="text-xs text-white flex items-center gap-1.5 glass hover:border-mf-lime/40 px-3 py-1.5 rounded-full mf-focus">
      <RefreshCw size={12} /> Retry
    </button>
  </div>
)

/** Exercise tile: one lime style for every exercise (orange is reserved for Athlete). */
export const ExerciseIcon = ({ exercise, size = 'md' }) => {
  const m = exerciseMeta(exercise)
  const Icon = m.icon === 'activity' ? Activity : Dumbbell
  const box = size === 'sm' ? 'w-8 h-8 rounded-full' : 'w-11 h-11 rounded-full'
  return (
    <div className={['flex items-center justify-center shrink-0 border border-white/10', box, 'bg-mf-lime/10 text-mf-lime'].join(' ')}>
      <Icon size={size === 'sm' ? 14 : 17} />
    </div>
  )
}

/** "Syncing" marker for a session that's still in the outbox. */
export const SyncMarker = ({ state }) => (
  <span
    title={state === 'failed' ? "Couldn't be saved to your account — kept on this device" : 'Saved on this device — syncing'}
    className={['inline-flex items-center gap-1 text-[11px]', state === 'failed' ? 'text-mf-danger' : 'text-white/70'].join(' ')}
  >
    <CloudOff size={11} /> {state === 'failed' ? 'not saved' : 'syncing'}
  </span>
)
