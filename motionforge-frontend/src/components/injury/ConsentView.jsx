import { ShieldCheck } from 'lucide-react'
import Button from '../ui/Button'
import { DISCLAIMER } from '../../utils/injuryLibrary'

/** The one-time consent before the first Start check-in (D1): what is stored, why, export, delete. */
export default function ConsentView({ onAccept, onSkip, busy, error }) {
  return (
    <div className="space-y-4 text-sm text-white/90" data-testid="consent">
      <p className="flex gap-2 text-white"><ShieldCheck size={18} className="text-mf-lime shrink-0 mt-0.5" /> Before your first check-in</p>
      <ul className="list-disc pl-5 space-y-1.5">
        <li><b>What is stored:</b> the joint, how it feels today (Low, Medium or High) and the date.</li>
        <li><b>Why:</b> to adjust your plan safely. An answer at another level resets that joint’s risk score to the start of that level.</li>
        <li><b>Export:</b> it is in Privacy → Export my data.</li>
        <li><b>Delete:</b> deleting your account deletes it. Check-ins older than 12 months are deleted automatically.</li>
        <li>No video or photos are ever stored.</li>
      </ul>
      {error && <p className="text-mf-danger">Couldn’t save your choice. Check your connection and try again.</p>}
      <div className="flex gap-3">
        <Button onClick={onAccept} disabled={busy} arrow>{busy ? 'Saving…' : 'I agree'}</Button>
        <Button variant="secondary" onClick={onSkip}>Not now</Button>
      </div>
      <p className="text-mf-muted text-xs">{DISCLAIMER}</p>
    </div>
  )
}
