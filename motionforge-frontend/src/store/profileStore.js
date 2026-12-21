import { create } from 'zustand'
import {
  getProfile, createProfile, updateProfile,
  updateMode, updatePreferences, saveWorkoutPlanToBackend,
} from '../services/api'
import { apiErrorMessage } from '../utils/apiError'
import { prefsFromProfile } from '../utils/workoutPlanGenerator'

const PROFILE_KEY = 'motionforge_profile'

const loadStoredProfile = () => {
  try {
    const raw = localStorage.getItem(PROFILE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

const useProfileStore = create((set) => ({
  profile: loadStoredProfile(),
  isLoading: false,
  error: null,

  fetchProfile: async () => {
    set({ isLoading: true, error: null })
    try {
      const res = await getProfile()
      const profile = res.data
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
      // the server's plan inputs replace any older local copy (a new device / browser)
      if (profile?.workout_goal && profile?.days_per_week) {
        localStorage.setItem('motionforge_workout_prefs', JSON.stringify(prefsFromProfile(profile)))
      }
      set({ profile, isLoading: false })
      return profile
    } catch (err) {
      set({ error: apiErrorMessage(err, 'Failed to load profile'), isLoading: false })
      return null
    }
  },

  saveProfile: async (data) => {
    set({ isLoading: true, error: null })
    try {
      const res = await createProfile(data)
      const profile = res.data
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
      set({ profile, isLoading: false })
      return profile
    } catch (err) {
      set({ error: apiErrorMessage(err, 'Failed to save profile'), isLoading: false })
      throw err
    }
  },

  updateProfileData: async (data) => {
    set({ isLoading: true, error: null })
    try {
      const res = await updateProfile(data)
      const profile = res.data
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
      set({ profile, isLoading: false })
      return profile
    } catch (err) {
      set({ error: apiErrorMessage(err, 'Failed to update profile'), isLoading: false })
      throw err
    }
  },

  saveMode: async (preferred_mode) => {
    set({ isLoading: true, error: null })
    try {
      const res = await updateMode(preferred_mode)
      const profile = res.data
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
      set({ profile, isLoading: false })
      return profile
    } catch (err) {
      set({ error: apiErrorMessage(err, 'Failed to save mode'), isLoading: false })
      throw err
    }
  },

  savePreferences: async (workout_goal, days_per_week, fitness_level) => {
    set({ isLoading: true, error: null })
    try {
      const res = await updatePreferences(workout_goal, days_per_week, fitness_level)
      const profile = res.data
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
      // Keep workout_prefs in sync so plan pages read fresh data
      const prefs = prefsFromProfile(profile)
      localStorage.setItem('motionforge_workout_prefs', JSON.stringify(prefs))
      set({ profile, isLoading: false })
      return profile
    } catch (err) {
      set({ error: apiErrorMessage(err, 'Failed to save preferences'), isLoading: false })
      throw err
    }
  },

  saveWorkoutPreferences: async (fitness_level, workout_goal, days_per_week, training_days) => {
    set({ isLoading: true, error: null })
    try {
      const res = await updatePreferences(workout_goal, days_per_week, fitness_level, training_days)
      const profile = res.data
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
      // Sync localStorage so plan pages work immediately without refetch
      const prefs = prefsFromProfile(profile)
      localStorage.setItem('motionforge_workout_prefs', JSON.stringify(prefs))
      set({ profile, isLoading: false })
      return profile
    } catch (err) {
      // Non-fatal fallback — save to localStorage only
      const prefs = { fitness_level, workout_goal, days_per_week, training_days }
      localStorage.setItem('motionforge_workout_prefs', JSON.stringify(prefs))
      set({ isLoading: false })
    }
  },

  saveWorkoutPlan: async (workout_plan) => {
    set({ isLoading: true, error: null })
    try {
      const res = await saveWorkoutPlanToBackend(workout_plan)
      const profile = res.data
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
      set({ profile, isLoading: false })
      return profile
    } catch (err) {
      set({ error: apiErrorMessage(err, 'Failed to save workout plan'), isLoading: false })
      throw err
    }
  },

  clearProfile: () => {
    localStorage.removeItem(PROFILE_KEY)
    set({ profile: null, error: null })
  },

  setError: (error) => set({ error }),
  clearError: () => set({ error: null }),
}))

export default useProfileStore
