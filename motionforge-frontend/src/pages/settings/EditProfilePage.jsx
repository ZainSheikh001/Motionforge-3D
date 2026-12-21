import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { User, Lock, CheckCircle } from 'lucide-react'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import useProfileStore from '../../store/profileStore'
import useAuthStore from '../../store/authStore'
import { SectionLabel } from '../../components/ui/Kit'
import { apiErrorMessage } from '../../utils/apiError'
import NutritionHealthSection from '../../components/nutrition/NutritionHealthSection'
import { isEnabled } from '../../utils/features'

const FITNESS_LEVELS = [
  { key: 'beginner', label: 'Beginner' },
  { key: 'intermediate', label: 'Intermediate' },
  { key: 'advanced', label: 'Advanced' },
]

const EditProfilePage = () => {
  const navigate = useNavigate()
  const profileStore = useProfileStore()
  const { user } = useAuthStore()

  const [form, setForm] = useState({
    full_name: '',
    age: '',
    height_cm: '',
    weight_kg: '',
    injury_history: '',
    fitness_level: 'beginner',
  })
  const [loading, setLoading] = useState(false)
  const [fetchLoading, setFetchLoading] = useState(true)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    const load = async () => {
      setFetchLoading(true)
      const profile = profileStore.profile || await profileStore.fetchProfile()
      if (profile) {
        setForm({
          full_name: profile.full_name || '',
          age: profile.age != null ? String(profile.age) : '',
          height_cm: profile.height_cm != null ? String(profile.height_cm) : '',
          weight_kg: profile.weight_kg != null ? String(profile.weight_kg) : '',
          injury_history: profile.injury_history || '',
          fitness_level: profile.fitness_level || 'beginner',
        })
      }
      setFetchLoading(false)
    }
    load()
  }, [])

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    setSaved(false)
    setError('')
  }

  const handleSave = async () => {
    setError('')
    setSaved(false)

    const age = form.age ? parseInt(form.age, 10) : null
    const height = form.height_cm ? parseFloat(form.height_cm) : null
    const weight = form.weight_kg ? parseFloat(form.weight_kg) : null

    if (age !== null && (age < 10 || age > 100)) { setError('Age must be between 10 and 100'); return }
    if (height !== null && (height < 50 || height > 250)) { setError('Height must be between 50 and 250 cm'); return }
    if (weight !== null && (weight < 10 || weight > 300)) { setError('Weight must be between 10 and 300 kg'); return }

    setLoading(true)
    try {
      await profileStore.updateProfileData({
        full_name: form.full_name || null,
        age,
        height_cm: height,
        weight_kg: weight,
        injury_history: form.injury_history || null,
        fitness_level: form.fitness_level,
      })
      setSaved(true)
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to save changes.'))
    } finally {
      setLoading(false)
    }
  }

  if (fetchLoading) {
    return (
      <div>
        <div className="pt-16 flex items-center justify-center h-64">
          <div className="w-8 h-8 border-2 border-mf-lime border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    )
  }

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-2xl mx-auto pb-12">

        <div className="pt-8 pb-6 md:pt-10">
          <SectionLabel>Settings</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Edit Profile</h1>
        </div>

        {/* Avatar */}
        <Card className="mb-6 text-center">
          <div className="w-20 h-20 bg-mf-lime/10 rounded-full flex items-center justify-center mx-auto mb-3">
            <User size={36} className="text-mf-lime" />
          </div>
          <button className="text-mf-lime text-sm hover:text-mf-lime transition-colors mr-4">Change Photo</button>
          <button className="text-mf-danger text-sm hover:text-mf-danger transition-colors">Remove Photo</button>
        </Card>

        {error && (
          <div className="bg-mf-danger/10 border border-mf-danger/35 text-mf-danger text-sm rounded-2xl px-4 py-3 mb-4">
            {error}
          </div>
        )}
        {saved && (
          <div className="bg-mf-lime/10 border border-mf-lime/30 text-mf-lime text-sm rounded-2xl px-4 py-3 mb-4 flex items-center gap-2">
            <CheckCircle size={15} /> Profile saved successfully.
          </div>
        )}

        <Card className="space-y-5">
          <Input
            label="Full Name"
            value={form.full_name}
            onChange={set('full_name')}
            placeholder="Your full name"
          />

          {/* Email — read-only, from auth token */}
          <div>
            <label htmlFor="edit-email" className="block text-sm font-medium text-white/80 mb-1.5">Email</label>
            <div className="relative">
              <input
                id="edit-email"
                type="email"
                readOnly
                value={user?.email || ''}
                className="w-full h-12 bg-white/[0.05] border border-white/10 rounded-full px-5 text-mf-muted text-sm pr-9 cursor-not-allowed"
              />
              <Lock size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-mf-muted" />
            </div>
            <p className="text-xs text-mf-muted mt-1">Email cannot be changed here</p>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <Input label="Age" type="number" value={form.age} onChange={set('age')} placeholder="25" />
            <Input label="Height (cm)" type="number" value={form.height_cm} onChange={set('height_cm')} placeholder="175" />
            <Input label="Weight (kg)" type="number" value={form.weight_kg} onChange={set('weight_kg')} placeholder="70" />
          </div>

          <div>
            <label className="block text-sm font-medium text-white/80 mb-2">Fitness Level</label>
            <div className="grid grid-cols-3 gap-3">
              {FITNESS_LEVELS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => { setForm((f) => ({ ...f, fitness_level: key })); setSaved(false) }}
                  className={[
                    'h-11 rounded-full text-sm font-semibold border transition-all',
                    form.fitness_level === key
                      ? 'bg-mf-lime text-black border-mf-lime'
                      : 'bg-white/[0.04] text-mf-muted border-white/10 hover:border-white/20 hover:text-white',
                  ].join(' ')}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="edit-injury-history" className="block text-sm font-medium text-white/80 mb-1.5">Injury History</label>
            <textarea
              id="edit-injury-history"
              rows={3}
              value={form.injury_history}
              onChange={(e) => { setForm((f) => ({ ...f, injury_history: e.target.value })); setSaved(false) }}
              placeholder="Any previous injuries (optional)..."
              className="w-full bg-white/[0.05] border border-white/10 rounded-2xl px-4 py-3 text-sm text-white placeholder:text-mf-muted focus:outline-none focus:ring-4 focus:ring-mf-lime/20 focus:border-mf-lime resize-none transition-colors"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => navigate(-1)}>Cancel</Button>
            <Button type="button" fullWidth loading={loading} onClick={handleSave}>Save Changes</Button>
          </div>
        </Card>
        {isEnabled('nutritionLayer') && <NutritionHealthSection />}
      </main>
    </div>
  )
}

export default EditProfilePage
