import axios from 'axios'
import { SYNC, GAMIFICATION } from '../utils/constants'
import { isEnabled } from '../utils/features'

const TOKEN_KEY = 'motionforge_token'
const USER_KEY  = 'motionforge_user'

const api = axios.create({
  baseURL: import.meta.env?.VITE_API_URL || 'http://localhost:8000/api/v1',   // (?. — tests import pages under Node)
  headers: { 'Content-Type': 'application/json' },
  timeout: 10000,
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY)
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isAuthEndpoint = error.config?.url?.includes('/auth/')
    if (error.response?.status === 401 && !isAuthEndpoint) {
      localStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem(USER_KEY)
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

// AUTH
export const registerUser = (email, password, full_name) =>
  api.post('/auth/register', { email, password, full_name })

export const loginUser = (email, password) =>
  api.post('/auth/login', { email, password })

export const logoutUser = () =>
  api.post('/auth/logout')

export const forgotPassword = (email) =>
  api.post('/auth/forgot-password', { email })

export const resetPassword = (token, new_password) =>
  api.post('/auth/reset-password', { token, new_password })

export const changePassword = (current, newPass) =>
  api.put('/auth/change-password', {
    current_password: current,
    new_password: newPass
  })

export const updateOnboardingStep = (step) =>
  api.put('/auth/onboarding-step', { step })

export const getAuthMe = () =>
  api.get('/auth/me')

// PROFILE
export const getProfile = () =>
  api.get('/profile/me')

export const createProfile = (data) =>
  api.post('/profile/me', data)

export const updateProfile = (data) =>
  api.put('/profile/me', data)

export const updateMode = (preferred_mode) =>
  api.patch('/profile/me/mode', { preferred_mode })

// training_days (optional): the weekdays the user trains, 0 = Sun … 6 = Sat (1–6 days); days_per_week = how many
export const updatePreferences = (workout_goal, days_per_week, fitness_level, training_days) =>
  api.patch('/profile/me/preferences', { workout_goal, days_per_week, fitness_level, training_days })

export const saveWorkoutPlanToBackend = (workout_plan) =>
  api.patch('/profile/me/workout-plan', { workout_plan })

// SESSIONS
// The app saves a workout with ONE call (services/sessionService.js): the whole session record,
// idempotent on record.client_session_id — a retry returns the same session.
export const completeSession = (record) =>
  api.post('/sessions/complete', record, { timeout: SYNC.SAVE_TIMEOUT_MS })

export const startSession = (mode) =>
  api.post('/sessions/start', { mode })

export const endSession = (sessionId, data) =>
  api.put(`/sessions/${sessionId}/end`, data)

/** params: { page, limit, exercise, from, to, status } */
export const getSessions = (params = {}) =>
  api.get('/sessions', { params: { page: 1, limit: 20, ...params } })

/** Which set of today's target to run next (one set = one session) — from saved sessions.
 *  params: { exercise, source: 'plan' | 'custom', sets, reps, tz } */
export const getSetProgress = (params) =>
  api.get('/sessions/set-progress', { params })

/** Best "Max reps in 60 s" score for an exercise, computed by the server from saved sessions. */
export const getChallengeBest = (exercise) =>
  api.get('/sessions/personal-best', { params: { exercise } })

export const getSession = (sessionId) =>
  api.get(`/sessions/${sessionId}`)

export const deleteSession = (sessionId) =>
  api.delete(`/sessions/${sessionId}`)

// SETS
export const createSet = (sessionId, data) =>
  api.post(`/sessions/${sessionId}/sets`, data)

export const getSets = (sessionId) =>
  api.get(`/sessions/${sessionId}/sets`)

// REPS
export const saveRepsBatch = (setId, reps) =>
  api.post(`/sets/${setId}/reps/batch`, { reps })

export const getReps = (setId) =>
  api.get(`/sets/${setId}/reps`)

// INJURY FLAGS
export const createInjuryFlag = (sessionId, data) =>
  api.post(`/sessions/${sessionId}/injury-flags`, data)

export const getSessionInjuryFlags = (sessionId) =>
  api.get(`/sessions/${sessionId}/injury-flags`)

export const getUserInjuryFlags = () =>
  api.get('/users/me/injury-flags')

// ANALYTICS — every call takes { tz } (IANA zone) so buckets follow the user's local calendar
export const getAnalyticsOverview = (params = {}) =>
  api.get('/analytics/overview', { params })

/** params: { period: 'day' | 'week' | 'month', tz } */
export const getAnalyticsProgress = (params = {}) =>
  api.get('/analytics/progress', { params: { period: 'week', ...params } })

/** SRS FE-2: calories burned per bucket, same params as /progress */
export const getAnalyticsCalories = (params = {}) =>
  api.get('/analytics/calories', { params: { period: 'week', ...params } })

/** params: { period?, exercise?, tz } */
export const getAnalyticsErrors = (params = {}) =>
  api.get('/analytics/errors', { params })

/** params: { period?, tz } */
export const getAnalyticsExercises = (params = {}) =>
  api.get('/analytics/exercises', { params })

/** params: { exercise?, weeks = 8, tz } */
export const getAnalyticsKeyMetrics = (params = {}) =>
  api.get('/analytics/key-metrics', { params: { weeks: 8, ...params } })

// GAMIFICATION — everything is computed by the backend; the app only renders it
/** params: { tz } */
export const getGamificationProfile = (params = {}) =>
  api.get('/gamification/me', { params, timeout: GAMIFICATION.ME_TIMEOUT_MS })

/** params: { tz } → { active, completed_this_month, upcoming } */
export const getGamificationChallenges = (params = {}) =>
  api.get('/gamification/challenges', { params })

/** params: { period: 'week' | 'month' | 'all', limit, offset } */
export const getLeaderboard = (params = {}) =>
  api.get('/gamification/leaderboard', { params: { period: 'week', ...params } })

export const setLeaderboardVisibility = (show) =>
  api.put('/users/me/leaderboard', { show })

// CHATBOT
// the assistant answers through Claude on the team's server (about 10-20 s, longer when it is busy)
export const sendChatMessage = (message, tz) =>
  api.post('/chatbot/message', { message, ...(tz ? { tz } : {}) }, { timeout: 170000 })

export const getChatHistory = (tz) =>
  api.get('/chatbot/history', { params: tz ? { tz } : {}, timeout: 30000 })

export const clearChatHistory = () =>
  api.delete('/chatbot/history')

// USERS
export const getMe = () =>
  api.get('/users/me')

export const deleteAccount = () =>
  api.delete('/users/me')

export const exportData = () =>
  api.get('/users/me/export')

export const updateNotifications = (settings) =>
  api.put('/users/me/notifications', settings)

// NUTRITION (meal records only — photos never leave the browser)
export const saveMeal = (record) =>
  api.post('/meals', record, { timeout: SYNC.SAVE_TIMEOUT_MS })

export const getMeals = (params = {}) =>
  api.get('/meals', { params })

export const getMealDay = (date) =>
  api.get('/meals/daily', { params: { date } })

export const getMealDays = (from, to) =>
  api.get('/meals/days', { params: { from, to } })

export const updateMeal = (id, data) =>
  api.put(`/meals/${id}`, data)

export const deleteMeal = (id) =>
  api.delete(`/meals/${id}`)

export const sendFoodFeedback = (events) =>
  api.post('/nutrition/feedback', { events })

export const getNutritionSettings = () =>
  api.get('/nutrition/settings')

export const putNutritionSettings = (data) =>
  api.put('/nutrition/settings', data)

// TARGETS · JOURNEY · ADAPTIVE COACH (migration 018)
export const getNutritionProfile = () =>
  api.get('/nutrition/profile')

export const putNutritionProfile = (data, tz) =>
  api.put('/nutrition/profile', data, { params: { tz } })

export const getNutritionTargets = (tz) =>
  api.get('/nutrition/targets', { params: { tz }, timeout: SYNC.SLOW_TIMEOUT_MS })

export const getHealthScreening = () =>
  api.get('/nutrition/screening')

export const putHealthScreening = (data) =>
  api.put('/nutrition/screening', data)

export const getWeights = (params = {}) =>
  api.get('/weights', { params })

export const putWeight = (date, kg) =>
  api.put(`/weights/${date}`, { kg })

export const deleteWeight = (date) =>
  api.delete(`/weights/${date}`)

export const getJourney = (params = {}) =>
  api.get('/nutrition/journey', { params, timeout: SYNC.SLOW_TIMEOUT_MS })

// injury module (I4): the `injury` flag goes with the request; off → the Coach behaves exactly as before
const injuryFlag = () => (isEnabled('injury') ? { injury: true } : {})

export const coachReview = (plan, tz) =>
  api.post('/coach/review', { plan, tz, ...injuryFlag() }, { timeout: SYNC.SLOW_TIMEOUT_MS })

export const getCoachAdjustments = () =>
  api.get('/coach/adjustments')

export const coachDecide = (id, action, tz) =>
  api.post(`/coach/adjustments/${id}/${action}`, { tz })

export const coachReset = () =>
  api.post('/coach/adjustments/reset')

// PREFERENCES (Checkpoint 6a, migration 020): nutrition layer, set-up, routine, workout window, coaching style
export const getPreferences = () =>
  api.get('/preferences')

export const putPreferences = (data) =>
  api.put('/preferences', data)

export const previewWorkoutWindow = (routine) =>
  api.post('/preferences/workout-window', routine)

// WEEKLY LEVELS + HABIT XP (Checkpoint 6b, migration 021)
export const coachWeeklyReview = (plan, tz) =>
  api.post('/coach/weekly-review', { plan, tz, ...injuryFlag() }, { timeout: SYNC.SLOW_TIMEOUT_MS })

// The deep weekly report (2026-12-09, everyone): last Mon–Sun day by day, a verdict and ONE suggestion
export const coachWeeklyReport = (tz) =>
  api.post('/coach/weekly-report', { tz }, { timeout: SYNC.SLOW_TIMEOUT_MS })

export const coachWeeklyReportDecide = (action, tz) =>
  api.post('/coach/weekly-report/decide', { action, tz }, { timeout: SYNC.SLOW_TIMEOUT_MS })

export const coachWeeklyReports = (tz) =>
  api.get('/coach/weekly-reports', { params: { tz }, timeout: SYNC.SLOW_TIMEOUT_MS })

export const coachWeeklyReportWeek = (start, tz) =>
  api.get('/coach/weekly-reports/week', { params: { start, tz }, timeout: SYNC.SLOW_TIMEOUT_MS })

export const coachMonthlyReport = (n, tz) =>
  api.get('/coach/weekly-reports/month', { params: { n, tz }, timeout: SYNC.SLOW_TIMEOUT_MS })

export const coachWeeklyAnswer = (answer, tz) =>
  api.post('/coach/weekly-review/answer', { answer, tz }, { timeout: SYNC.SLOW_TIMEOUT_MS })

export const habitsSync = () =>
  api.post('/habits/sync')

// MEAL PLANS (Checkpoint 6c, migration 022)
export const getMealPlan = (tz) =>
  api.get('/meal-plan', { params: { tz }, timeout: SYNC.SLOW_TIMEOUT_MS })

export const mealPlanSwap = (slot, tz) =>
  api.post('/meal-plan/swap', { slot, tz }, { timeout: SYNC.SLOW_TIMEOUT_MS })

export const mealPlanChoose = (slot, template_id, tz) =>
  api.post('/meal-plan/choose', { slot, template_id, tz }, { timeout: SYNC.SLOW_TIMEOUT_MS })

export const mealPlanHide = (template_id, tz) =>
  api.post('/meal-plan/hide', { template_id, tz }, { timeout: SYNC.SLOW_TIMEOUT_MS })

export const mealPlanNext = (tz) =>
  api.get('/meal-plan/next', { params: { tz }, timeout: SYNC.SLOW_TIMEOUT_MS })

// the show-only plan: 7 days Mon–Sun, read-only, deterministic from user + date (docs/nutrition_simple_2_plan.md item 1)
export const getMealPlanWeek = (tz, start) =>
  api.get('/meal-plan/week', { params: { tz, ...(start ? { start } : {}) }, timeout: SYNC.SLOW_TIMEOUT_MS })

// FOOD PHOTO API (food-claude-server/, Claude Code): its own base URL + token header (VITE_FOOD_API_URL / _TOKEN in
// .env.local, gitignored). Only the photo and the plate size are sent; the response is food ids + portions + nutrients.
const foodApi = axios.create({ baseURL: import.meta.env?.VITE_FOOD_API_URL || 'http://127.0.0.1:8787', timeout: 180_000 })
export const analyzeMealPhoto = (file, plateCm = 26) => {
  const form = new FormData()
  form.append('image', file)
  form.append('plate_cm', String(plateCm))
  return foodApi.post('/analyze', form, { headers: { Authorization: `Bearer ${import.meta.env?.VITE_FOOD_API_TOKEN || ''}` } })
}

export default api

// INJURY MODULE (Part A/B, migration 023): body check summary + pain check-ins (shown only behind the `injury` flag)
export const getInjurySummary = (tz) =>
  api.get('/injury/summary', { params: { tz }, timeout: SYNC.SLOW_TIMEOUT_MS })

export const savePainCheckin = (data, tz) =>
  api.post('/injury/pain-checkins', data, { params: { tz } })

export const getPainCheckins = (days, tz) =>
  api.get('/injury/pain-checkins', { params: { days, tz } })

export const getInjuryConsent = () =>
  api.get('/injury/consent')

export const giveInjuryConsent = () =>
  api.post('/injury/consent')
