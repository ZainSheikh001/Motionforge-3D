import { useEffect, useState } from 'react'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/DataStates'
import { loadNotificationSettings, saveNotificationSettings } from '../../services/settingsService'
import { toast } from '../../store/toastStore'
import { SectionLabel } from '../../components/ui/Kit'

const Toggle = ({ value, onChange, label, sub }) => (
  <div className="flex items-center justify-between">
    <div>
      <p className="text-white text-sm font-medium">{label}</p>
      {sub && <p className="text-mf-muted text-xs mt-0.5">{sub}</p>}
    </div>
    <button
      onClick={() => onChange(!value)} role="switch" aria-checked={value}
      className={['relative w-11 h-6 rounded-full transition-colors duration-200 shrink-0', value ? 'bg-mf-lime' : 'bg-white/[0.08]'].join(' ')}
    >
      <span className={['absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform duration-200', value ? 'translate-x-5' : 'translate-x-0'].join(' ')} />
    </button>
  </div>
)

const Divider = () => <div className="h-px bg-white/[0.05]" />

/** Saved to users.notifications_settings (PUT /users/me/notifications). The achievement
 *  toggles decide which in-app toasts appear after a workout syncs. No push notifications. */
const NotificationsPage = () => {
  const [s, setS] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    let alive = true
    loadNotificationSettings().then((v) => { if (alive) setS(v) })
    return () => { alive = false }
  }, [])
  const set = (k) => (v) => setS((x) => ({ ...x, [k]: v }))

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      setS(await saveNotificationSettings(s))
      toast({ kind: 'info', title: 'Notification preferences saved', ms: 2500 })
    } catch {
      setError("Couldn't save your preferences. Check your connection and try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-2xl mx-auto pb-12">

        <div className="pt-8 pb-6 md:pt-10">
          <SectionLabel>Settings</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Notifications</h1>
          <p className="text-mf-muted mt-3">Control what alerts you receive</p>
        </div>

        {!s ? (
          <div className="space-y-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40" />)}</div>
        ) : (
          <>
            <Card className="mb-4 space-y-4">
              <h2 className="mf-display text-white text-3xl">Workout Reminders</h2>
              <Divider />
              <div>
                <Toggle value={s.daily_reminder} onChange={set('daily_reminder')} label="Daily Reminder" sub="Remind me to workout" />
                {s.daily_reminder && (
                  <div className="mt-3 flex items-center gap-3">
                    <label className="text-xs text-mf-muted" htmlFor="reminder-time">Time</label>
                    <input id="reminder-time" type="time" value={s.reminder_time} onChange={(e) => set('reminder_time')(e.target.value)}
                      className="h-10 bg-white/[0.05] border border-white/10 rounded-full px-4 text-sm text-white [color-scheme:dark] focus:outline-none focus:border-mf-lime focus:ring-4 focus:ring-mf-lime/20" />
                  </div>
                )}
              </div>
              <Divider />
              <Toggle value={s.rest_day_reminder} onChange={set('rest_day_reminder')} label="Rest Day Reminder" sub="Remind me on rest days" />
            </Card>

            <Card className="mb-4 space-y-4">
              <h2 className="mf-display text-white text-3xl">Achievement Alerts</h2>
              <p className="text-mf-muted text-xs -mt-2">Shown in the app after a workout is saved</p>
              <Divider />
              <Toggle value={s.badge_unlocked} onChange={set('badge_unlocked')} label="Badge Unlocked" />
              <Divider />
              <Toggle value={s.level_up} onChange={set('level_up')} label="Level Up" />
              <Divider />
              <Toggle value={s.challenge_completed} onChange={set('challenge_completed')} label="Challenge Completed" />
              <Divider />
              <Toggle value={s.weekly_summary} onChange={set('weekly_summary')} label="Weekly Summary" />
            </Card>

            <Card className="mb-6 space-y-4">
              <h2 className="mf-display text-white text-3xl">Email Notifications</h2>
              <Divider />
              <Toggle value={s.email_weekly_report} onChange={set('email_weekly_report')} label="Weekly Progress Report" />
              <Divider />
              <Toggle value={s.email_monthly_summary} onChange={set('email_monthly_summary')} label="Monthly Summary" />
              <Divider />
              <Toggle value={s.email_tips} onChange={set('email_tips')} label="Tips and Tricks" />
            </Card>

            {error && <p className="text-mf-danger text-sm mb-3">{error}</p>}
            <Button fullWidth size="lg" onClick={save} loading={saving}>Save Preferences</Button>
          </>
        )}
      </main>
    </div>
  )
}

export default NotificationsPage
