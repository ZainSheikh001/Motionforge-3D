import { Link } from 'react-router-dom'
import { Activity, Repeat2, Lock, Trophy } from 'lucide-react'
import Logo from '../brand/Logo'

// Real, shipped features only (injury / chatbot are behind feature flags)
const POINTS = [
  { icon: Activity, text: 'Real-time 3D form feedback on every rep' },
  { icon: Repeat2, text: 'Only full, controlled reps are counted' },
  { icon: Lock, text: 'Your camera feed never leaves the browser' },
  { icon: Trophy, text: 'XP, levels, badges and weekly challenges' },
]

/**
 * Login / Register / password pages: full-screen photo, glass form card. `children` is the
 * page's own form (unchanged); `title` / `subtitle` head the card.
 */
const AuthShell = ({ title, subtitle, children, side = { heading: ['Train smarter.', 'Every rep counts.'] } }) => (
  <div className="mf-root relative min-h-screen bg-black text-white overflow-hidden">
    <img src="/landing/hero.webp" alt="" aria-hidden="true"
      className="absolute inset-0 w-full h-full object-cover object-[65%_center] brightness-[1.2]" />
    <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-black via-black/75 to-black/40" />
    <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/50" />

    <div className="relative z-10 min-h-screen max-w-7xl mx-auto px-5 sm:px-8 py-6 flex flex-col">
      <Link to="/" className="self-start mf-focus rounded-full" aria-label="MotionForge home"><Logo /></Link>

      <div className="flex-1 grid lg:grid-cols-[1.1fr_1fr] gap-10 items-center py-10">
        <div className="hidden lg:block">
          <h2 className="mf-display text-white text-7xl xl:text-8xl">
            {side.heading[0]}<br /><span className="text-mf-lime">{side.heading[1]}</span>
          </h2>
          <ul className="mt-10 space-y-4">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-white/85 text-sm">
                <span className="w-9 h-9 rounded-full bg-mf-lime/10 border border-mf-lime/30 text-mf-lime flex items-center justify-center shrink-0"><Icon size={16} /></span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <div className="w-full max-w-md mx-auto lg:ml-auto">
          <div className="glass rounded-[32px] p-7 sm:p-9">
            <div className="mb-7">
              <h1 className="mf-display text-white text-5xl">{title}</h1>
              {subtitle && <p className="text-mf-muted text-sm mt-2">{subtitle}</p>}
            </div>
            {children}
          </div>
        </div>
      </div>

      <p className="text-xs text-white/50">© {new Date().getFullYear()} MotionForge 3D · Final Year Project, COMSATS University Islamabad</p>
    </div>
  </div>
)

export default AuthShell
