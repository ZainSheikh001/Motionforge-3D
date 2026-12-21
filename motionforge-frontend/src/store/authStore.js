import { create } from 'zustand'
import { setOnboardingStep, clearOnboarding, getRedirectPath } from '../utils/onboardingManager'

const TOKEN_KEY = 'motionforge_token'
const USER_KEY  = 'motionforge_user'

const loadStoredUser = () => {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

const useAuthStore = create((set) => ({
  user:            loadStoredUser(),
  token:           localStorage.getItem(TOKEN_KEY) || null,
  isAuthenticated: !!localStorage.getItem(TOKEN_KEY),

  login: (userData, token) => {
    localStorage.setItem(TOKEN_KEY, token)
    localStorage.setItem(USER_KEY, JSON.stringify(userData))
    const step = userData.onboarding_step || 'not_started'
    setOnboardingStep(step)
    set({ user: userData, token, isAuthenticated: true })
    return getRedirectPath(step)
  },

  logout: () => {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    localStorage.removeItem('motionforge_profile')
    clearOnboarding()
    set({ user: null, token: null, isAuthenticated: false })
  },

  setUser: (userData) => {
    localStorage.setItem(USER_KEY, JSON.stringify(userData))
    set({ user: userData })
  },

  updateOnboardingStep: (step) => {
    setOnboardingStep(step)
    set((state) => ({
      user: state.user ? { ...state.user, onboarding_step: step } : state.user,
    }))
    const raw = localStorage.getItem(USER_KEY)
    if (raw) {
      try {
        const u = JSON.parse(raw)
        localStorage.setItem(USER_KEY, JSON.stringify({ ...u, onboarding_step: step }))
      } catch {
        // ignore
      }
    }
  },

  resetForNewUser: () => {
    clearOnboarding()
    set((state) => ({
      user: state.user ? { ...state.user, onboarding_step: 'not_started' } : state.user,
    }))
  },
}))

export default useAuthStore
