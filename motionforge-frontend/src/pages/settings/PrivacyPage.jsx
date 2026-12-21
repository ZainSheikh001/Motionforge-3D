import { useEffect, useState } from 'react'
import { Shield, Camera, Download, AlertTriangle } from 'lucide-react'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import useAuthStore from '../../store/authStore'
import { toast } from '../../store/toastStore'
import { loadLeaderboardVisibility, setLeaderboardVisible } from '../../services/gamificationService'
import { downloadMyData } from '../../services/settingsService'
import { apiErrorMessage } from '../../utils/apiError'
import { SectionLabel } from '../../components/ui/Kit'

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

const Divider = () => <div className="h-px bg-white/[0.05]" />

const PrivacyPage = () => {
  const [twoFa,       setTwoFa]       = useState(false)
  const stored = useAuthStore((s) => s.user?.show_on_leaderboard)
  const [leaderboard, setLeaderboardState] = useState(stored ?? true)
  useEffect(() => {
    let alive = true
    loadLeaderboardVisibility().then((v) => { if (alive) setLeaderboardState(v) })
    return () => { alive = false }
  }, [])
  // the same users.show_on_leaderboard setting as the Leaderboard page (optimistic, rolled back on error)
  const setLeaderboard = async (show) => {
    setLeaderboardState(show)
    try {
      setLeaderboardState(await setLeaderboardVisible(show))
      toast({ kind: 'info', title: show ? "You're on the leaderboard" : "You're hidden from the leaderboard", ms: 3000 })
    } catch {
      setLeaderboardState(!show)
      toast({ kind: 'error', title: "Couldn't change your leaderboard setting", ms: 4000 })
    }
  }
  const [anonShare,   setAnonShare]   = useState(false)
  const [showModal,   setShowModal]   = useState(false)
  // Export My Data: idle → loading → done (file saved) | error
  const [exportState, setExportState] = useState({ status: 'idle', text: '' })
  const handleExport = async () => {
    setExportState({ status: 'loading', text: '' })
    try {
      const name = await downloadMyData()
      setExportState({ status: 'done', text: `Downloaded ${name}` })
    } catch (err) {
      setExportState({ status: 'error', text: apiErrorMessage(err, "Couldn't export your data. Check your connection and try again.") })
    }
  }

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-2xl mx-auto pb-12">

        <div className="pt-8 pb-6 md:pt-10">
          <SectionLabel>Settings</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Privacy & Security</h1>
        </div>

        {/* Security */}
        <Card className="mb-4 space-y-4">
          <h2 className="mf-display text-white text-3xl flex items-center gap-2">
            <Shield size={16} className="text-mf-lime" /> Security
          </h2>
          <Divider />
          <div className="space-y-4">
            <Input label="Current Password" type="password" placeholder="••••••••" />
            <Input label="New Password"     type="password" placeholder="••••••••" />
            <Input label="Confirm Password" type="password" placeholder="••••••••" />
            <Button>Update Password</Button>
          </div>
          <Divider />
          <Toggle value={twoFa} onChange={setTwoFa} label="Two-Factor Authentication" sub="Add extra security to your account" />
        </Card>

        {/* Data & privacy */}
        <Card className="mb-4 space-y-4">
          <h2 className="mf-display text-white text-3xl">Data & Privacy</h2>
          <Divider />
          <Toggle value={leaderboard} onChange={setLeaderboard} label="Leaderboard Visibility" sub="Others see your first name, last initial, level and XP" />
          <Divider />
          <Toggle value={anonShare} onChange={setAnonShare} label="Anonymous Data Sharing" sub="Share anonymised workout data to improve our AI models" />
          <Divider />
          <div className="bg-mf-lime/10 border border-mf-lime/30 rounded-2xl p-4 flex items-start gap-3">
            <Camera size={16} className="text-mf-lime shrink-0 mt-0.5" />
            <div>
              <p className="text-white text-sm font-medium mb-1">Your Camera Feed is Never Stored</p>
              <p className="text-white/80 text-xs leading-relaxed">
                All AI processing happens locally in your browser. No video data ever leaves your device. This is architecturally enforced, not just policy.
              </p>
            </div>
          </div>
        </Card>

        {/* Your data */}
        <Card className="space-y-4">
          <h2 className="mf-display text-white text-3xl">Your Data</h2>
          <Divider />
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-white text-sm font-medium">Export My Data</p>
              <p className="text-mf-muted text-xs mt-0.5">Download all your personal data as a JSON file</p>
              {exportState.text && (
                <p role="status" data-testid="export-status"
                  className={['text-xs mt-1.5', exportState.status === 'error' ? 'text-mf-danger' : 'text-mf-lime'].join(' ')}>
                  {exportState.text}
                </p>
              )}
            </div>
            <Button variant="outline" size="sm" onClick={handleExport} loading={exportState.status === 'loading'}>
              <Download size={13} /> Export
            </Button>
          </div>
          <Divider />
          <div className="bg-mf-danger/10 border border-mf-danger/35 rounded-2xl p-4">
            <div className="flex items-start gap-2 mb-3">
              <AlertTriangle size={16} className="text-mf-danger shrink-0 mt-0.5" />
              <div>
                <p className="text-mf-danger text-sm font-medium">Delete Account</p>
                <p className="text-mf-danger text-xs mt-0.5 leading-relaxed">
                  This action is permanent and cannot be undone. All your sessions, progress, and data will be deleted.
                </p>
              </div>
            </div>
            <Button variant="danger" size="sm" onClick={() => setShowModal(true)}>Delete Account</Button>
          </div>
        </Card>

        {/* Confirm modal */}
        {showModal && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center px-4">
            <div className="bg-white/[0.04] border border-white/10 rounded-2xl p-6 max-w-sm w-full">
              <AlertTriangle size={32} className="text-mf-danger mx-auto mb-3" />
              <h3 className="mf-display text-white text-3xl text-center mb-2">Are you sure?</h3>
              <p className="text-mf-muted text-sm text-center mb-6">
                This will permanently delete your account and all data.
              </p>
              <div className="flex gap-3">
                <Button variant="outline" fullWidth onClick={() => setShowModal(false)}>Cancel</Button>
                <Button variant="danger" fullWidth>Delete Forever</Button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

export default PrivacyPage
