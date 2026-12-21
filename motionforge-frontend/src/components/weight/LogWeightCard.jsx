import { useCallback, useEffect, useState } from 'react'
import { Scale, Check, Sunrise } from 'lucide-react'
import { loadWeights, logWeight, onJourneyChanged } from '../../services/journeyService'
import { localDateStr } from '../../utils/workoutPlanGenerator'
import { parseKg, lastBefore, needsConfirm, showReminder } from '../../utils/weightLog'
import { WEIGHT_LOG } from '../../utils/constants'
import { toast } from '../../store/toastStore'

const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return localDateStr(d) }

/**
 * "Log today's weight" (weekly report, 2026-12-09) — Dashboard (everyone) and Journey (Workout + Nutrition).
 * One value a day (saving again replaces it); works offline (the weight outbox). A value more than 2 kg from the last
 * log asks "Is this right?" before saving. Mon / Wed / Fri mornings: the weigh-in reminder until today is logged.
 */
export default function LogWeightCard({ className = 'mb-6' }) {
  const today = localDateStr()
  const [logs, setLogs] = useState(null)
  const [error, setError] = useState(false)
  const [value, setValue] = useState('')
  const [confirm, setConfirm] = useState(null)        // { kg, last } waiting for "Is this right?"
  const [saving, setSaving] = useState(false)

  const refresh = useCallback(() => {
    loadWeights(daysAgo(WEIGHT_LOG.LOOKBACK_DAYS)).then((r) => { setLogs(r.items); setError(false) }).catch(() => setError(true))
  }, [])
  useEffect(() => { refresh() }, [refresh])
  useEffect(() => onJourneyChanged(refresh), [refresh])

  const todayLog = logs?.find((w) => w.date === today) ?? null
  const last = lastBefore(logs, today)
  const reminder = logs != null && showReminder(new Date(), !!todayLog)

  async function save(kg) {
    setSaving(true)
    try {
      const r = await logWeight(today, kg)
      setConfirm(null)
      setValue('')
      toast(r.synced ? { title: todayLog ? 'Today\'s weight replaced' : 'Weight saved' }
        : { title: 'Weight saved on this device', text: 'It will sync when you are back online.' })
    } catch {
      toast({ kind: 'error', title: 'Could not save your weight', text: 'Check your connection and try again.' })
    } finally { setSaving(false) }
  }

  function submit(e) {
    e.preventDefault()
    const kg = parseKg(value)
    if (kg == null) { toast({ kind: 'error', title: `Enter a weight between ${WEIGHT_LOG.MIN_KG} and ${WEIGHT_LOG.MAX_KG} kg` }); return }
    if (needsConfirm(kg, last)) { setConfirm({ kg, last }); return }
    save(kg)
  }

  return (
    <section className={['glass rounded-3xl p-5', className].join(' ')} aria-label="Log today's weight" data-testid="log-weight-card">
      {reminder && (
        <p className="text-sm text-white flex items-center gap-2 mb-3" data-testid="weigh-in-reminder">
          <Sunrise size={16} className="text-mf-lime shrink-0" /> Weigh-in day - log your weight before breakfast</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-white font-semibold flex items-center gap-2"><Scale size={16} className="text-mf-lime" /> Log today's weight</p>
          <p className="text-xs text-mf-muted mt-1" data-testid="weight-today">
            {error && !logs ? 'Your weigh-ins need a connection.' : todayLog ? <>Today: <span className="text-white">{todayLog.kg} kg</span>{todayLog.syncing ? ' (syncing)' : ''} · saving again replaces it</>
              : last ? `Last: ${last.kg} kg on ${new Date(`${last.date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : 'Weigh in on Monday, Wednesday and Friday mornings.'}
          </p>
        </div>
        {!confirm && (
          <form onSubmit={submit} className="flex items-center gap-2">
            <input type="number" inputMode="decimal" step="0.1" min={WEIGHT_LOG.MIN_KG} max={WEIGHT_LOG.MAX_KG} value={value}
              onChange={(e) => setValue(e.target.value)} placeholder="kg" aria-label="Weight in kg"
              className="w-24 h-9 rounded-full bg-white/[0.04] border border-white/10 px-4 text-white text-sm" data-testid="weight-input" />
            <button type="submit" disabled={saving || !value} className="h-9 px-4 rounded-full bg-mf-lime text-black text-sm font-semibold disabled:opacity-50 mf-focus" data-testid="weight-save">
              {todayLog ? 'Replace' : 'Log'}</button>
          </form>
        )}
      </div>
      {confirm && (
        <div className="mt-3 rounded-2xl px-4 py-3 bg-white/[0.04] border border-white/10" role="alertdialog" aria-label="Is this right?" data-testid="weight-confirm">
          <p className="text-sm text-white font-semibold">Is this right?</p>
          <p className="text-xs text-mf-muted mt-1">{confirm.kg} kg is {Math.abs(confirm.kg - confirm.last.kg).toFixed(1)} kg {confirm.kg > confirm.last.kg ? 'more' : 'less'} than your last log ({confirm.last.kg} kg).</p>
          <div className="flex gap-2 mt-2">
            <button type="button" disabled={saving} onClick={() => save(confirm.kg)} data-testid="weight-confirm-yes"
              className="inline-flex items-center gap-1 bg-mf-lime text-black text-xs font-semibold px-3 py-1.5 rounded-full disabled:opacity-50 mf-focus"><Check size={12} strokeWidth={3} /> Yes, save</button>
            <button type="button" onClick={() => setConfirm(null)} data-testid="weight-confirm-edit"
              className="inline-flex items-center border border-white/15 text-white text-xs px-3 py-1.5 rounded-full mf-focus">Edit</button>
          </div>
        </div>
      )}
    </section>
  )
}
