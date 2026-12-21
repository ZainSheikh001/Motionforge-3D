import { PersonStanding } from 'lucide-react'

/** Figure icon + "MOTIONFORGE" wordmark. */
const Logo = ({ size = 'md', className = '' }) => {
  const text = size === 'lg' ? 'text-3xl' : size === 'sm' ? 'text-xl' : 'text-2xl'
  const icon = size === 'lg' ? 22 : size === 'sm' ? 15 : 18
  const box = size === 'lg' ? 'w-10 h-10' : size === 'sm' ? 'w-7 h-7' : 'w-8 h-8'
  return (
    <span className={['inline-flex items-center gap-2', className].join(' ')}>
      <span className={['rounded-full bg-mf-lime text-black flex items-center justify-center shrink-0', box].join(' ')}>
        <PersonStanding size={icon} strokeWidth={2.4} />
      </span>
      <span className={['mf-display text-white tracking-wide pt-[3px]', text].join(' ')}>MotionForge</span>
    </span>
  )
}

export default Logo
