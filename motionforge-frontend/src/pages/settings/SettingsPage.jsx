import { useState, useRef, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Pencil, CheckCircle, AlertTriangle } from 'lucide-react'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import useAuthStore from '../../store/authStore'
import useProfileStore from '../../store/profileStore'
import { changePassword, deleteAccount } from '../../services/api'
import { MODE_LABELS, PASSWORD_RULES } from '../../utils/constants'
import { SectionLabel } from '../../components/ui/Kit'
import { apiErrorMessage } from '../../utils/apiError'
import { passwordTooLong } from '../../utils/passwordRules'
import { usePreferences } from '../../services/preferencesService'
import { showModeUi } from '../../utils/nutrition/onboardingFlow'
import { prefsFromProfile, trainingDaysOf, trainingDaysText } from '../../utils/workoutPlanGenerator'

const Toggle = ({ value, onChange, label, sub }) => (
  <div className="flex items-center justify-between">
    <div>
      <p className="text-white text-sm font-medium">{label}</p>
      {sub && <p className="text-mf-muted text-xs mt-0.5">{sub}</p>}
    </div>
    <button
      onClick={() => onChange(!value)}
      className={['relative w-11 h-6 rounded-full transition-colors duration-200 shrink-0', value ? 'bg-mf-lime' : 'bg-white/[0.08]'].join(' ')}
    >
      <span className={['absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform duration-200', value ? 'translate-x-5' : 'translate-x-0'].join(' ')} />
    </button>
  </div>
)

// options: [{ value, label }]

const Divider = () => <div className="h-px bg-white/[0.05]" />

const getStrength = (pw) => {
  if (!pw) return null
  if (pw.length < PASSWORD_RULES.MIN_LENGTH) return { label: 'Weak', color: 'bg-mf-danger', width: 'w-1/3' }
  if (pw.length < 10 || !/\d/.test(pw)) return { label: 'Medium', color: 'bg-white/[0.08]', width: 'w-2/3' }
  return { label: 'Strong', color: 'bg-mf-lime', width: 'w-full' }
}

const GOAL_LABELS = {
  strength: 'Build Strength', muscle: 'Build Muscle',
  weight: 'Lose Weight',      active: 'Stay Active',
  stamina: 'Improve Stamina', calories: 'Burn Calories', agility: 'Improve Agility',
}
const FITNESS_LABELS = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' }

const SettingsPage = () => {
  const { nutrition_enabled: nutritionOn } = usePreferences()
  const navigate = useNavigate()
  const { logout } = useAuthStore()
  const profileStore = useProfileStore()

  const [voice,      setVoice]      = useState(false)
  const [autoDetect, setAutoDetect] = useState(true)
  const [show3D,     setShow3D]     = useState(true)

  // Load profile on mount
  useEffect(() => {
    if (!profileStore.profile) profileStore.fetchProfile()
  }, [])

  // Change password
  const pwRef = useRef(null)
  const [pwOpen,    setPwOpen]    = useState(false)
  const [pwForm, setPwForm]     = useState({ current: '', newPw: '', confirm: '' })
  const [pwLoading, setPwLoading] = useState(false)
  const [pwError,   setPwError]   = useState('')
  const [pwSuccess, setPwSuccess] = useState(false)
  const strength = getStrength(pwForm.newPw)

  const setPw = (field) => (e) => {
    setPwForm((p) => ({ ...p, [field]: e.target.value }))
    setPwError('')
    setPwSuccess(false)
  }

  const handleChangePassword = async () => {
    setPwError('')
    setPwSuccess(false)

    const current = pwRef.current?.querySelector('[name="current"]')?.value || pwForm.current
    const newPw   = pwRef.current?.querySelector('[name="newPw"]')?.value   || pwForm.newPw
    const confirm = pwRef.current?.querySelector('[name="confirm"]')?.value  || pwForm.confirm

    if (!current)            { setPwError('Current password is required'); return }
    if (!newPw)              { setPwError('New password is required'); return }
    if (newPw.length < PASSWORD_RULES.MIN_LENGTH) { setPwError(`New password must be at least ${PASSWORD_RULES.MIN_LENGTH} characters`); return }
    if (passwordTooLong(newPw)) { setPwError(PASSWORD_RULES.TOO_LONG); return }
    if (newPw !== confirm)   { setPwError('New passwords do not match'); return }
    if (newPw === current)   { setPwError('New password must be different from current password'); return }

    setPwLoading(true)
    try {
      await changePassword(current, newPw)
      setPwForm({ current: '', newPw: '', confirm: '' })
      setPwSuccess(true)
    } catch (err) {
      setPwError(apiErrorMessage(err, 'Failed to change password.'))
    } finally {
      setPwLoading(false)
    }
  }

  // Delete account
  const [deleteStep,    setDeleteStep]    = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [deleteError,   setDeleteError]   = useState('')

  const handleDeleteAccount = async () => {
    if (deleteConfirm !== 'DELETE') {
      setDeleteError('Type DELETE (all caps) to confirm')
      return
    }
    setDeleteLoading(true)
    setDeleteError('')
    try {
      await deleteAccount()
      logout()
      navigate('/login')
    } catch (err) {
      setDeleteError(apiErrorMessage(err, 'Failed to delete account.'))
      setDeleteLoading(false)
    }
  }

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-2xl mx-auto pb-12">

        <div className="pt-8 pb-6 md:pt-10">
          <SectionLabel>Settings</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Settings</h1>
        </div>

        {/* Training preferences */}
        <Card className="mb-4 space-y-5">
          {/* Header with single edit button */}
          <div className="flex items-center justify-between">
            <h2 className="mf-display text-white text-3xl">Training Preferences</h2>
            <Link to="/onboarding/profile">
              <button className="text-mf-muted hover:text-mf-lime transition-colors" title="Edit preferences">
                <Pencil size={14} />
              </button>
            </Link>
          </div>
          <Divider />

          {/* Training Mode: Workout-only users (Workout + Nutrition users don't choose a mode) */}
          {showModeUi(nutritionOn) && <>
          <div>
            <p className="text-xs text-mf-muted uppercase tracking-wider mb-0.5">Training Mode</p>
            <p className="text-white font-medium">
              {MODE_LABELS[profileStore.profile?.preferred_mode] || 'Not set'}
            </p>
          </div>
          <Divider />

          </>}
          {/* Fitness Level */}
          <div>
            <p className="text-xs text-mf-muted uppercase tracking-wider mb-0.5">Fitness Level</p>
            <p className="text-white font-medium">
              {FITNESS_LABELS[profileStore.profile?.fitness_level] || 'Not set'}
            </p>
          </div>
          <Divider />

          {/* Workout Goal */}
          <div>
            <p className="text-xs text-mf-muted uppercase tracking-wider mb-0.5">Workout Goal</p>
            <p className="text-white font-medium">
              {GOAL_LABELS[profileStore.profile?.workout_goal] || 'Not set'}
            </p>
          </div>
          <Divider />

          {/* Workout days (the user's own; the others are rest days) */}
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-xs text-mf-muted uppercase tracking-wider mb-0.5">Workout Days</p>
              <p className="text-white font-medium" data-testid="settings-workout-days">
                {profileStore.profile?.days_per_week
                  ? `${trainingDaysText(trainingDaysOf(prefsFromProfile(profileStore.profile)))} (${profileStore.profile.days_per_week} a week)`
                  : 'Not set'}
              </p>
            </div>
            <Link to="/onboarding/preferences" className="text-mf-lime text-sm underline shrink-0">Change</Link>
          </div>
        </Card>

        {/* AI settings */}
        <Card className="mb-4 space-y-4">
          <h2 className="mf-display text-white text-3xl">AI Settings</h2>
          <Divider />
          <Toggle value={voice}      onChange={setVoice}      label="Voice Feedback"        sub="Hear corrections spoken aloud" />
          <Divider />
          <Toggle value={autoDetect} onChange={setAutoDetect} label="Auto-detect Exercise"  sub="Automatically identify your exercise" />
          <Divider />
          <Toggle value={show3D}     onChange={setShow3D}     label="Show 3D Skeleton Panel" sub="Display rotatable 3D skeleton view" />
        </Card>

        {/* Appearance */}
        <Card className="mb-4 space-y-4">
          <h2 className="mf-display text-white text-3xl">Appearance</h2>
          <Divider />
          <div className="flex items-center justify-between">
            <div>
              <p className="text-white text-sm font-medium">Theme</p>
              <p className="text-mf-muted text-xs mt-0.5">Black and neon lime · More themes coming soon</p>
            </div>
            <span className="text-xs bg-mf-lime/10 border border-mf-lime/30 text-mf-lime px-3 py-1.5 rounded-full">Dark · Lime</span>
          </div>
        </Card>

        {/* Security — change password */}
        <Card className="mb-4 space-y-4">
          <h2 className="mf-display text-white text-3xl">Security</h2>
          <Divider />

          {!pwOpen ? (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-white text-sm font-medium">Change Password</p>
                <p className="text-mf-muted text-xs mt-0.5">Update your account password</p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => { setPwOpen(true); setPwError(''); setPwSuccess(false) }}>
                Change
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              {pwSuccess && (
                <div className="bg-mf-lime/10 border border-mf-lime/30 text-mf-lime text-sm rounded-2xl px-4 py-3 flex items-center gap-2">
                  <CheckCircle size={15} /> Password changed successfully.
                </div>
              )}
              {pwError && (
                <div className="bg-mf-danger/10 border border-mf-danger/35 text-mf-danger text-sm rounded-2xl px-4 py-3">
                  {pwError}
                </div>
              )}

              <div ref={pwRef} className="space-y-4">
                <Input
                  label="Current password"
                  type="password"
                  name="current"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={pwForm.current}
                  onChange={setPw('current')}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleChangePassword() }}
                />
                <div>
                  <Input
                    label="New password"
                    type="password"
                    name="newPw"
                    autoComplete="new-password"
                    placeholder="••••••••"
                    value={pwForm.newPw}
                    onChange={setPw('newPw')}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleChangePassword() }}
                  />
                  {strength && (
                    <div className="mt-2">
                      <div className="h-1.5 bg-white/[0.08] rounded-full overflow-hidden">
                        <div className={['h-full rounded-full transition-all duration-300', strength.color, strength.width].join(' ')} />
                      </div>
                      <p className={['text-xs mt-1', strength.label === 'Weak' ? 'text-mf-danger' : strength.label === 'Medium' ? 'text-white' : 'text-mf-lime'].join(' ')}>
                        {strength.label} password
                      </p>
                    </div>
                  )}
                </div>
                <Input
                  label="Confirm new password"
                  type="password"
                  name="confirm"
                  autoComplete="new-password"
                  placeholder="••••••••"
                  value={pwForm.confirm}
                  onChange={setPw('confirm')}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleChangePassword() }}
                />
                <div className="flex gap-3">
                  <Button type="button" variant="outline" onClick={() => { setPwOpen(false); setPwForm({ current: '', newPw: '', confirm: '' }); setPwError(''); setPwSuccess(false) }}>
                    Cancel
                  </Button>
                  <Button type="button" fullWidth loading={pwLoading} onClick={handleChangePassword}>
                    Update Password
                  </Button>
                </div>
              </div>
            </div>
          )}
        </Card>

        {/* Danger zone — delete account */}
        <Card className="mb-6 border border-mf-danger/35 space-y-4">
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} className="text-mf-danger" />
            <h2 className="mf-display text-mf-danger text-3xl">Danger Zone</h2>
          </div>
          <Divider />

          {!deleteStep ? (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-white text-sm font-medium">Delete Account</p>
                <p className="text-mf-muted text-xs mt-0.5">Permanently delete your account and all data. This cannot be undone.</p>
              </div>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => { setDeleteStep(true); setDeleteError('') }}
              >
                Delete
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-white/80">
                This will permanently delete your account, profile, all workout sessions, and progress data.
                <span className="text-mf-danger font-medium"> This cannot be undone.</span>
              </p>
              <p className="text-sm text-mf-muted">
                Type <span className="text-white font-mono font-semibold">DELETE</span> to confirm:
              </p>
              <Input
                placeholder="DELETE"
                value={deleteConfirm}
                onChange={(e) => { setDeleteConfirm(e.target.value); setDeleteError('') }}
                onKeyDown={(e) => { if (e.key === 'Enter') handleDeleteAccount() }}
              />
              {deleteError && (
                <p className="text-xs text-mf-danger">{deleteError}</p>
              )}
              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => { setDeleteStep(false); setDeleteConfirm(''); setDeleteError('') }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  fullWidth
                  loading={deleteLoading}
                  onClick={handleDeleteAccount}
                >
                  Permanently Delete Account
                </Button>
              </div>
            </div>
          )}
        </Card>

      </main>
    </div>
  )
}

export default SettingsPage
