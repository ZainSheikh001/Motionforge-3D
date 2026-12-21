import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowRight, Menu, X } from 'lucide-react'
import Logo from '../brand/Logo'

const NAV_SECTIONS = [
  ['home', 'Home'], ['how', 'How it Works'], ['modes', 'Modes'], ['features', 'Features'], ['faq', 'FAQ'],
]

/** Landing nav: the link of the section in view is lime-underlined. */
const LandingNav = () => {
  const [active, setActive] = useState('home')
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    if (typeof IntersectionObserver === 'undefined') return () => window.removeEventListener('scroll', onScroll)
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) setActive(e.target.id) })
    }, { rootMargin: '-45% 0px -50% 0px' })
    NAV_SECTIONS.forEach(([id]) => { const el = document.getElementById(id); if (el) io.observe(el) })
    return () => { window.removeEventListener('scroll', onScroll); io.disconnect() }
  }, [])

  return (
    <header className={['fixed inset-x-0 top-0 z-50 transition-all duration-300',
      scrolled || open ? 'bg-black/70 backdrop-blur-xl border-b border-white/[0.06]' : 'border-b border-transparent'].join(' ')}>
      <div className="max-w-7xl mx-auto h-[72px] px-5 sm:px-8 flex items-center justify-between gap-6">
        <a href="#home" aria-label="MotionForge home" className="mf-focus rounded-full"><Logo /></a>

        <nav className="hidden lg:flex items-center gap-8" aria-label="Sections">
          {NAV_SECTIONS.map(([id, label]) => (
            <a key={id} href={`#${id}`}
              className={['relative py-2 text-sm transition-colors mf-focus rounded', active === id ? 'text-mf-lime' : 'text-white/70 hover:text-white'].join(' ')}>
              {label}
              {active === id && <motion.span layoutId="nav-underline" className="absolute left-0 right-0 -bottom-0.5 h-[2px] rounded-full bg-mf-lime" />}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Link to="/register"
            className="group hidden sm:inline-flex h-11 items-center gap-3 pl-5 pr-1.5 rounded-full bg-mf-lime text-black font-display text-[17px] tracking-wide uppercase hover:shadow-glow-sm transition-all mf-focus">
            <span className="pt-[2px]">Start Training</span>
            <span className="w-8 h-8 rounded-full bg-black text-white flex items-center justify-center transition-transform duration-300 group-hover:-rotate-45">
              <ArrowRight size={15} strokeWidth={2.5} />
            </span>
          </Link>
          <button type="button" onClick={() => setOpen((v) => !v)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open}
            className="lg:hidden w-11 h-11 rounded-full glass flex items-center justify-center text-white mf-focus">
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <motion.nav initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
            className="lg:hidden px-5 pb-6 pt-2 flex flex-col" aria-label="Sections">
            {NAV_SECTIONS.map(([id, label]) => (
              <a key={id} href={`#${id}`} onClick={() => setOpen(false)}
                className={['mf-display text-3xl py-3 border-b border-white/[0.06]', active === id ? 'text-mf-lime' : 'text-white'].join(' ')}>{label}</a>
            ))}
            <div className="flex gap-3 mt-6">
              <Link to="/register" className="flex-1 h-12 rounded-full bg-mf-lime text-black font-display text-lg uppercase flex items-center justify-center">Start Training</Link>
              <Link to="/login" className="flex-1 h-12 rounded-full glass text-white font-display text-lg uppercase flex items-center justify-center">Log In</Link>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  )
}

export default LandingNav
