import { Link } from 'react-router-dom'
import useAuthStore from '../../store/authStore'
import AppShell from './AppShell'
import Logo from '../brand/Logo'

/** Public pages (Help, About): inside the app shell when signed in, otherwise a minimal header. */
const PublicOrShell = ({ children }) => {
  const { isAuthenticated } = useAuthStore()
  if (isAuthenticated) return <AppShell>{children}</AppShell>
  return (
    <div className="mf-root relative min-h-screen bg-mf-bg text-white">
      <div className="mf-blobs" aria-hidden="true"><span /></div>
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-8 flex items-center justify-between bg-black/50 backdrop-blur-xl border-b border-white/[0.06]">
        <Link to="/" aria-label="MotionForge home" className="mf-focus rounded-full"><Logo size="sm" /></Link>
        <div className="flex items-center gap-2">
          <Link to="/login" className="h-10 px-5 rounded-full glass text-sm flex items-center mf-focus">Log in</Link>
          <Link to="/register" className="h-10 px-5 rounded-full bg-mf-lime text-black font-display text-base uppercase tracking-wide flex items-center mf-focus"><span className="pt-[2px]">Get started</span></Link>
        </div>
      </header>
      <div className="relative z-10">{children}</div>
    </div>
  )
}

export default PublicOrShell
