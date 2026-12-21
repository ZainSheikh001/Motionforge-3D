import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence, MotionConfig } from 'framer-motion'
import { Menu, X, User, Settings, LogOut, LifeBuoy, ArrowRight } from 'lucide-react'
import useAuthStore from '../../store/authStore'
import useProfileStore from '../../store/profileStore'
import { visibleNav } from './navConfig'
import { showModeUi } from '../../utils/nutrition/onboardingFlow'
import { usePreferences } from '../../services/preferencesService'
import { MODES } from '../../utils/constants'
import Logo from '../brand/Logo'
import { EASE } from '../../theme/motion'

// A nav item is active on its own path and everything below it (/analytics/history → Analytics)
const BASE = { '/workout/setup': '/workout/', '/injury/analysis': '/injury/' }
const isActivePath = (pathname, to) => pathname === to || pathname.startsWith((BASE[to] ?? `${to}/`))

const MODE_BADGE = {
  [MODES.GYM]: { label: 'Gym', cls: 'bg-mf-lime/15 text-mf-lime border-mf-lime/35' },
  [MODES.ATHLETE]: { label: 'Athlete', cls: 'bg-mf-athlete/15 text-mf-athlete border-mf-athlete/40' },
  [MODES.POSTURE]: { label: 'Posture', cls: 'bg-white/[0.06] text-white border-white/15' },
}

/** The user's training mode, straight from the profile (updates when the mode changes). */
const ModeBadge = ({ mode }) => {
  const b = MODE_BADGE[mode]
  if (!b) return null
  return (
    <span data-testid="mode-badge" data-mode={mode}
      className={['inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-semibold uppercase tracking-wider', b.cls].join(' ')}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" />{b.label} mode
    </span>
  )
}

const NavItems = ({ pathname, onNavigate }) => {
  const { nutrition_enabled: nutritionOn } = usePreferences()
  return (
  <nav className="flex flex-col gap-1" aria-label="Main">
    {visibleNav(nutritionOn).map(({ label, to, icon: Icon }) => {
      const active = isActivePath(pathname, to)
      return (
        <NavLink key={to} to={to} onClick={onNavigate} aria-current={active ? 'page' : undefined}
          className={['relative flex items-center gap-3 h-10 shrink-0 pl-4 pr-3 rounded-2xl text-sm font-medium transition-colors mf-focus',
            active ? 'bg-mf-lime/10 text-white' : 'text-mf-muted hover:text-white hover:bg-white/[0.04]'].join(' ')}>
          {active && <motion.span layoutId={onNavigate ? 'nav-bar-m' : 'nav-bar'} className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-mf-lime" />}
          <Icon size={18} className={active ? 'text-mf-lime' : ''} />
          {label}
        </NavLink>
      )
    })}
  </nav>
  )
}

const SecondaryItems = ({ onNavigate, onLogout }) => {
  const item = 'flex items-center gap-3 h-9 shrink-0 px-4 rounded-2xl text-sm text-mf-muted hover:text-white hover:bg-white/[0.04] transition-colors mf-focus'
  return (
    <div className="flex flex-col gap-0.5">
      <Link to="/settings/profile" onClick={onNavigate} className={item}><User size={16} /> Profile</Link>
      <Link to="/settings" onClick={onNavigate} className={item}><Settings size={16} /> Settings</Link>
      <Link to="/support" onClick={onNavigate} className={item}><LifeBuoy size={16} /> Help</Link>
      <button type="button" onClick={onLogout} className={[item, 'hover:text-mf-danger text-left'].join(' ')}><LogOut size={16} /> Log out</button>
    </div>
  )
}

const StartCta = ({ onNavigate }) => (
  <Link to="/workout/setup" onClick={onNavigate}
    className="group flex h-12 items-center justify-between pl-5 pr-1.5 rounded-full bg-mf-lime text-black font-display text-lg tracking-wide uppercase hover:bg-mf-lime-hover hover:shadow-glow-sm transition-all mf-focus">
    <span className="pt-[2px]">Start Workout</span>
    <span className="w-9 h-9 rounded-full bg-black text-white flex items-center justify-center transition-transform duration-300 group-hover:-rotate-45">
      <ArrowRight size={16} strokeWidth={2.5} />
    </span>
  </Link>
)

/**
 * Signed-in app frame: glass sidebar (lg+), glass header with the mode badge and account menu,
 * a drawer on smaller screens, and the black background with lime blobs. Renders `children`
 * or the nested route (<Outlet />). Landing, auth, onboarding and Live Workout don't use it.
 */
const AppShell = ({ children }) => {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuthStore()
  const profile = useProfileStore((s) => s.profile)
  const { nutrition_enabled: nutritionOn } = usePreferences()   // Workout + Nutrition: no mode badge
  const fetchProfile = useProfileStore((s) => s.fetchProfile)
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState(false)

  // The header shows the real profile mode: load the profile once if this device has none yet
  useEffect(() => { if (!profile) fetchProfile() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const initials = profile?.full_name
    ? profile.full_name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
    : (user?.email?.[0] ?? 'M').toUpperCase()
  const name = profile?.full_name || user?.email?.split('@')[0] || 'Athlete'
  const handleLogout = () => { logout(); navigate('/login') }

  return (
    <MotionConfig reducedMotion="user">
      <div className="mf-root relative min-h-screen bg-mf-bg text-white">
        <div className="mf-blobs" aria-hidden="true"><span /></div>
        <span aria-hidden="true" className="mf-watermark fixed right-[-2vw] bottom-[-3vw] text-[16vw] z-0">Form</span>

        {/* Sidebar (lg+) */}
        <aside className="hidden lg:block fixed inset-y-0 left-0 w-[264px] p-4 z-40">
          {/* fits a 1080p window; on shorter screens the panel scrolls instead of cutting off the bottom links */}
          <div className="glass h-full rounded-3xl flex flex-col p-4 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
            <Link to="/dashboard" className="shrink-0 px-2 pt-1 pb-4 mf-focus rounded-full" aria-label="MotionForge dashboard"><Logo /></Link>
            <NavItems pathname={pathname} />
            <div className="mt-auto pt-4 space-y-3 shrink-0">
              <StartCta />
              <div className="border-t border-white/[0.08] pt-2"><SecondaryItems onLogout={handleLogout} /></div>
            </div>
          </div>
        </aside>

        <div className="relative z-10 lg:pl-[264px]">
          {/* Header */}
          <header className="sticky top-0 z-30 h-16 lg:h-[72px] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 bg-black/50 backdrop-blur-xl border-b border-white/[0.06]">
            <div className="flex items-center gap-3 min-w-0">
              <button type="button" onClick={() => setDrawer(true)} aria-label="Open menu" aria-expanded={drawer}
                className="lg:hidden w-10 h-10 rounded-full glass flex items-center justify-center mf-focus"><Menu size={18} /></button>
              <Link to="/dashboard" className="lg:hidden mf-focus rounded-full" aria-label="MotionForge dashboard"><Logo size="sm" /></Link>
              <p className="hidden lg:block text-sm text-mf-muted truncate">Welcome back, <span className="text-white font-medium">{name}</span></p>
            </div>
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline-flex"><ModeBadge mode={showModeUi(nutritionOn) ? profile?.preferred_mode : null} /></span>
              <div className="relative">
                <button type="button" onClick={() => setMenu((v) => !v)} aria-label="Account menu" aria-expanded={menu}
                  className="w-10 h-10 rounded-full bg-mf-lime text-black font-display text-lg flex items-center justify-center hover:shadow-glow-sm transition-shadow mf-focus">
                  <span className="pt-[2px]">{initials}</span>
                </button>
                <AnimatePresence>
                  {menu && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setMenu(false)} />
                      <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}
                        className="absolute right-0 top-12 z-50 w-60 rounded-3xl p-2 bg-mf-surface/95 backdrop-blur-xl border border-white/10 shadow-2xl">
                        <div className="px-3 py-3 border-b border-white/[0.08] mb-1">
                          <p className="text-sm font-medium truncate">{name}</p>
                          <p className="text-xs text-mf-muted truncate">{user?.email}</p>
                          <div className="sm:hidden mt-2"><ModeBadge mode={showModeUi(nutritionOn) ? profile?.preferred_mode : null} /></div>
                        </div>
                        <SecondaryItems onNavigate={() => setMenu(false)} onLogout={handleLogout} />
                      </motion.div>
                    </>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </header>

          <motion.div key={pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE }}>
            {children ?? <Outlet />}
          </motion.div>
        </div>

        {/* Drawer (below lg) */}
        <AnimatePresence>
          {drawer && (
            <div className="lg:hidden fixed inset-0 z-50">
              <motion.div className="absolute inset-0 bg-black/70" onClick={() => setDrawer(false)}
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
              <motion.aside role="dialog" aria-modal="true" aria-label="Menu"
                className="absolute inset-y-0 left-0 w-[86%] max-w-[320px] p-3"
                initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={{ duration: 0.32, ease: EASE }}>
                <div className="h-full rounded-3xl bg-mf-surface/95 backdrop-blur-xl border border-white/10 flex flex-col p-4 overflow-y-auto">
                  <div className="flex items-center justify-between px-2 pt-1 pb-5">
                    <Logo size="sm" />
                    <button type="button" onClick={() => setDrawer(false)} aria-label="Close menu"
                      className="w-10 h-10 rounded-full glass flex items-center justify-center mf-focus"><X size={18} /></button>
                  </div>
                  <div className="px-2 pb-4"><ModeBadge mode={showModeUi(nutritionOn) ? profile?.preferred_mode : null} /></div>
                  <NavItems pathname={pathname} onNavigate={() => setDrawer(false)} />
                  <div className="mt-auto pt-6 space-y-4">
                    <StartCta onNavigate={() => setDrawer(false)} />
                    <div className="border-t border-white/[0.08] pt-3"><SecondaryItems onNavigate={() => setDrawer(false)} onLogout={handleLogout} /></div>
                  </div>
                </div>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  )
}

export default AppShell
