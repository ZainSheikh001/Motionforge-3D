import { Trophy, Star, Award, Info, AlertTriangle, X } from 'lucide-react'
import useToastStore from '../../store/toastStore'

const KIND = {
  level: { Icon: Trophy, color: 'text-mf-lime', border: 'border-mf-lime/40' },
  badge: { Icon: Award, color: 'text-mf-lime', border: 'border-mf-lime/30' },
  challenge: { Icon: Star, color: 'text-mf-lime', border: 'border-mf-lime/30' },
  info: { Icon: Info, color: 'text-white', border: 'border-white/10' },
  error: { Icon: AlertTriangle, color: 'text-mf-danger', border: 'border-mf-danger/40' },
}

/** In-app toasts (bottom-right). Mounted once in App. */
const Toaster = () => {
  const toasts = useToastStore((s) => s.toasts)
  const dismiss = useToastStore((s) => s.dismiss)
  if (!toasts.length) return null
  return (
    <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-[60] flex flex-col gap-2 sm:w-80" role="status" aria-live="polite">
      {toasts.map((t) => {
        const k = KIND[t.kind] ?? KIND.info
        return (
          <div key={t.id} className={['glass border rounded-2xl px-4 py-3 shadow-lg flex items-start gap-3 page-enter', k.border].join(' ')}>
            <k.Icon size={18} className={['shrink-0 mt-0.5', k.color].join(' ')} />
            <div className="flex-1 min-w-0">
              <p className="text-white text-sm font-semibold">{t.title}</p>
              {t.text && <p className="text-mf-muted text-xs mt-0.5">{t.text}</p>}
            </div>
            <button onClick={() => dismiss(t.id)} className="text-mf-muted hover:text-white" aria-label="Dismiss"><X size={14} /></button>
          </div>
        )
      })}
    </div>
  )
}

export default Toaster
