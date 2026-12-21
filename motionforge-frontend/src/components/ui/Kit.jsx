/**
 * Redesign building blocks: SectionLabel, SectionTitle, StatCard, Tabs, Modal, Accordion,
 * Watermark, CountUp, Reveal. Presentation only — no data, no logic beyond UI state.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence, useInView, animate, useReducedMotion } from 'framer-motion'
import { Plus, X } from 'lucide-react'
import { EASE } from '../../theme/motion'

/** Small lime caps label above a big title. */
export const SectionLabel = ({ children, className = '' }) => (
  <p className={['text-mf-lime text-xs font-semibold uppercase tracking-[0.18em]', className].join(' ')}>{children}</p>
)

/** Big Bebas title. */
export const SectionTitle = ({ as: Tag = 'h2', children, className = '' }) => (
  <Tag className={['mf-display text-white text-5xl sm:text-6xl lg:text-7xl', className].join(' ')}>{children}</Tag>
)

/** Big number + label + lime icon. `value` is rendered as given (no invented numbers). */
export const StatCard = ({ icon: Icon, label, value, sub, className = '' }) => (
  <div className={['glass glass-hover rounded-3xl p-6', className].join(' ')}>
    {Icon && (
      <span className="w-10 h-10 rounded-full bg-mf-lime/10 border border-mf-lime/25 text-mf-lime flex items-center justify-center mb-5">
        <Icon size={18} />
      </span>
    )}
    <p className="mf-display text-white text-5xl">{value}</p>
    <p className="mt-2 text-xs font-semibold uppercase tracking-wider text-mf-muted">{label}</p>
    {sub && <p className="mt-1 text-xs text-mf-muted">{sub}</p>}
  </div>
)

/** Pill tabs; the lime indicator slides to the active tab. items: [{ value, label }] */
export const Tabs = ({ items, value, onChange, className = '', size = 'md' }) => {
  const id = useId()
  const pad = size === 'sm' ? 'h-8 px-3.5 text-xs' : 'h-10 px-5 text-sm'
  return (
    <div role="tablist" className={['glass inline-flex items-center gap-1 rounded-full p-1', className].join(' ')}>
      {items.map((it) => {
        const active = it.value === value
        return (
          <button key={it.label} role="tab" aria-selected={active} type="button" onClick={() => onChange(it.value)}
            className={['relative rounded-full font-semibold transition-colors mf-focus', pad, active ? 'text-black' : 'text-mf-muted hover:text-white'].join(' ')}>
            {active && (
              <motion.span layoutId={`tab-${id}`} className="absolute inset-0 rounded-full bg-mf-lime"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }} />
            )}
            <span className="relative">{it.label}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Glass modal, centred on the screen: rendered into document.body (a transformed parent — Reveal / motion cards —
 *  would otherwise make `fixed` relative to that parent, off-centre). */
export const Modal = ({ open, onClose, title, children, className = '' }) => typeof document === 'undefined' ? null : createPortal(
  <AnimatePresence>
    {open && (
      <motion.div className="fixed inset-0 z-[70] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
        <div className="absolute inset-0 bg-black/70" onClick={onClose} />
        <motion.div role="dialog" aria-modal="true" aria-label={title}
          className={['glass relative w-full max-w-lg rounded-3xl p-6 sm:p-8 text-white', className].join(' ')}
          initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }}
          transition={{ duration: 0.3, ease: EASE }}>
          <div className="flex items-start justify-between gap-4 mb-5">
            {title && <h3 className="mf-display text-3xl">{title}</h3>}
            <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full glass flex items-center justify-center text-mf-muted hover:text-white mf-focus">
              <X size={16} />
            </button>
          </div>
          {children}
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>,
  document.body,
)

/** Dark rows with a "+" in a circle. items: [{ q, a }] */
export const Accordion = ({ items, className = '' }) => {
  const [open, setOpen] = useState(0)
  const id = useId()
  return (
    <div className={['space-y-3', className].join(' ')}>
      {items.map((it, i) => {
        const isOpen = open === i
        return (
          <div key={it.q} className={['rounded-3xl border transition-colors', isOpen ? 'bg-mf-surface border-mf-lime/30' : 'bg-mf-surface/70 border-white/[0.08]'].join(' ')}>
            <button type="button" onClick={() => setOpen(isOpen ? -1 : i)} aria-expanded={isOpen} aria-controls={`${id}-${i}`}
              className="w-full flex items-center justify-between gap-4 text-left px-6 py-5 mf-focus rounded-3xl">
              <span className="mf-display text-white text-xl sm:text-2xl">{it.q}</span>
              <span className={['shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-all duration-300',
                isOpen ? 'bg-mf-lime text-black rotate-45' : 'bg-white/[0.06] text-white'].join(' ')}>
                <Plus size={16} />
              </span>
            </button>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div id={`${id}-${i}`} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.35, ease: EASE }} className="overflow-hidden">
                  <p className="px-6 pb-6 text-mf-muted leading-relaxed max-w-3xl">{it.a}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )
      })}
    </div>
  )
}

/** Huge faint word behind a section, drifting slowly sideways. */
export const Watermark = ({ children, className = '', drift = 60 }) => {
  const reduce = useReducedMotion()
  return (
    <motion.span aria-hidden="true" className={['mf-watermark absolute', className].join(' ')}
      animate={reduce ? undefined : { x: [0, -drift, 0] }}
      transition={{ duration: 30, repeat: Infinity, ease: 'easeInOut' }}>
      {children}
    </motion.span>
  )
}

/** Counts up to `to` once it scrolls into view. */
export const CountUp = ({ to, duration = 1.4, className = '' }) => {
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, margin: '-10% 0px' })
  const reduce = useReducedMotion()
  const [n, setN] = useState(reduce ? to : 0)
  useEffect(() => {
    if (!inView || reduce) return undefined
    const c = animate(0, to, { duration, ease: EASE, onUpdate: (v) => setN(Math.round(v)) })
    return () => c.stop()
  }, [inView, to, duration, reduce])
  return <span ref={ref} className={className}>{reduce ? to : n}</span>
}

/** Fades up once on scroll. */
export const Reveal = ({ children, delay = 0, y = 24, className = '', as = 'div' }) => {
  const M = motion[as] ?? motion.div
  return (
    <M className={className} initial={{ opacity: 0, y }} whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-12% 0px' }} transition={{ duration: 0.8, ease: EASE, delay }}>
      {children}
    </M>
  )
}

/** The lime bottom edge, drawn in left → right when it scrolls into view. Put inside a relative,
 *  rounded-b-[48px] section. */
export const GlowEdge = ({ position = 'bottom' }) => (
  <motion.span aria-hidden="true" className={['pointer-events-none absolute inset-0', position === 'bottom' ? 'edge-bottom' : 'edge-top'].join(' ')}
    style={{ background: 'transparent' }}
    initial={{ clipPath: 'inset(0 100% 0 0)' }} whileInView={{ clipPath: 'inset(0 0% 0 0)' }}
    viewport={{ once: true }} transition={{ duration: 1.4, ease: EASE }} />
)
