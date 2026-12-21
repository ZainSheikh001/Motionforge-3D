import { useEffect, lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import AuthRoute from './components/layout/AuthRoute'
import ProtectedRoute from './components/layout/ProtectedRoute'
import ScrollToTop from './components/layout/ScrollToTop'
import AppShell from './components/layout/AppShell'
import PublicOrShell from './components/layout/PublicOrShell'
import useAuthStore from './store/authStore'
import { getAuthMe } from './services/api'

// Auth pages
// The landing page carries framer-motion and its photos: loaded on its own chunk
const LandingPage = lazy(() => import('./pages/auth/LandingPage'))
import LoginPage from './pages/auth/LoginPage'
import RegisterPage from './pages/auth/RegisterPage'
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage'
import ResetPasswordPage from './pages/auth/ResetPasswordPage'

// Onboarding pages
import ProfileSetupPage from './pages/onboarding/ProfileSetupPage'
import ModeSelectionPage from './pages/onboarding/ModeSelectionPage'
import PreferencesPage from './pages/onboarding/PreferencesPage'
import WorkoutPlanPage from './pages/onboarding/WorkoutPlanPage'
import NutritionChoicePage from './pages/onboarding/NutritionChoicePage'

// Dashboard
import DashboardPage from './pages/dashboard/DashboardPage'

// Workout pages
import WorkoutSetupPage from './pages/workout/WorkoutSetupPage'
import LiveWorkoutPage from './pages/workout/LiveWorkoutPage'
import SessionSummaryPage from './pages/workout/SessionSummaryPage'

// Analytics pages
import PerformanceDashboardPage from './pages/analytics/PerformanceDashboardPage'
import DetailedAnalyticsPage from './pages/analytics/DetailedAnalyticsPage'
import ProgressHistoryPage from './pages/analytics/ProgressHistoryPage'

// Injury pages
import InjuryAnalysisPage from './pages/injury/InjuryAnalysisPage'
import RecommendationsPage from './pages/injury/RecommendationsPage'

// Gamification pages
import GamificationDashboardPage from './pages/gamification/GamificationDashboardPage'
import BadgesPage from './pages/gamification/BadgesPage'
import LeaderboardPage from './pages/gamification/LeaderboardPage'
import ChallengesPage from './pages/gamification/ChallengesPage'

// Chatbot
import ChatbotPage from './pages/chatbot/ChatbotPage'
import InjuryRiskPage from './pages/injury/InjuryRiskPage'
import CoachPage from './pages/coach/CoachPage'
import WeeklyReportPage from './pages/coach/WeeklyReportPage'
import NutritionPage from './pages/nutrition/NutritionPage'
import JourneyPage from './pages/journey/JourneyPage'
import NutritionSetupPage from './pages/nutrition/NutritionSetupPage'
import { loadPreferences } from './services/preferencesService'
// the photo page carries the food models' code (onnxruntime-web, Transformers.js): its own chunk
const LogMealPage = lazy(() => import('./pages/nutrition/LogMealPage'))

// Settings pages
import EditProfilePage from './pages/settings/EditProfilePage'
import SettingsPage from './pages/settings/SettingsPage'
import PrivacyPage from './pages/settings/PrivacyPage'
import SubscriptionPage from './pages/settings/SubscriptionPage'
import NotificationsPage from './pages/settings/NotificationsPage'

// System pages
import { initSessionSync } from './services/sessionService'
import { initMealSync } from './services/mealService'
import { initJourneySync } from './services/journeyService'
import Toaster from './components/ui/Toaster'
import { isEnabled } from './utils/features'
import { initCheckinSync } from './services/injuryService'
import ErrorPage from './pages/system/ErrorPage'
import HelpPage from './pages/system/HelpPage'
import AboutPage from './pages/system/AboutPage'

function App() {
  const { isAuthenticated } = useAuthStore()

  // Silently validate the stored token on startup.
  // If the backend rejects it (401), api.js interceptor clears it automatically.
  // This prevents stale tokens from keeping users "authenticated" indefinitely.
  useEffect(() => {
    if (isAuthenticated) {
      getAuthMe().catch(() => {
        // 401 is handled by api.js interceptor (clears token + redirects /login).
        // Any other error (network) we ignore — don't log out on flaky connection.
      })
    }
  }, [])

  // Workouts saved offline: send them now and whenever the connection comes back
  useEffect(() => {
    if (isAuthenticated) initSessionSync()
    if (isAuthenticated && isEnabled('nutrition')) initMealSync()
    if (isAuthenticated && isEnabled('journey')) initJourneySync()
    if (isAuthenticated && isEnabled('nutritionLayer')) loadPreferences().catch(() => {})
    if (isAuthenticated && isEnabled('injury')) initCheckinSync()          // injury module: pain check-in outbox (C3)
  }, [isAuthenticated])

  return (
    <BrowserRouter>
      <ScrollToTop />
      <Toaster />
      <Routes>
        {/* Public auth routes — redirect to dashboard if already logged in */}
        <Route path="/" element={<AuthRoute><Suspense fallback={<div className="min-h-screen bg-mf-bg" />}><LandingPage /></Suspense></AuthRoute>} />
        <Route path="/login" element={<AuthRoute><LoginPage /></AuthRoute>} />
        <Route path="/register" element={<AuthRoute><RegisterPage /></AuthRoute>} />
        <Route path="/forgot-password" element={<AuthRoute><ForgotPasswordPage /></AuthRoute>} />
        <Route path="/reset-password" element={<AuthRoute><ResetPasswordPage /></AuthRoute>} />

        {/* Protected routes — redirect to /login if not authenticated */}
        <Route path="/onboarding/profile" element={<ProtectedRoute><ProfileSetupPage /></ProtectedRoute>} />
        <Route path="/onboarding/mode" element={<ProtectedRoute><ModeSelectionPage /></ProtectedRoute>} />
        <Route path="/onboarding/preferences"   element={<ProtectedRoute><PreferencesPage /></ProtectedRoute>} />
        <Route path="/onboarding/nutrition" element={<ProtectedRoute>{isEnabled('nutritionLayer') ? <NutritionChoicePage /> : <Navigate to="/onboarding/workout-plan" replace />}</ProtectedRoute>} />
        <Route path="/onboarding/workout-plan" element={<ProtectedRoute><WorkoutPlanPage /></ProtectedRoute>} />
        {/* Live Workout: full screen, no app shell */}
        <Route path="/workout/live" element={<ProtectedRoute><LiveWorkoutPage /></ProtectedRoute>} />

        {/* The signed-in app: sidebar + header (components/layout/AppShell) */}
        <Route element={<ProtectedRoute><AppShell /></ProtectedRoute>}>
          <Route path="/workout-plan"            element={<WorkoutPlanPage />} />

          <Route path="/dashboard" element={<DashboardPage />} />

          <Route path="/workout/setup" element={<WorkoutSetupPage />} />
          <Route path="/workout/summary" element={<SessionSummaryPage />} />

          <Route path="/analytics" element={<PerformanceDashboardPage />} />
          <Route path="/analytics/detailed" element={<DetailedAnalyticsPage />} />
          <Route path="/analytics/history" element={<ProgressHistoryPage />} />

          {/* feature-flagged (utils/features.js): off → redirect to the Dashboard */}
          {/* injury module (flag `injury`): /injury → the body check; flag off → the existing Injury Risk page (injuryRisk) */}
          <Route path="/injury" element={isEnabled('injury') ? <Navigate to="/injury/analysis" replace /> : isEnabled('injuryRisk') ? <InjuryRiskPage /> : <Navigate to="/dashboard" replace />} />
          <Route path="/injury/analysis" element={isEnabled('injury') ? <InjuryAnalysisPage /> : <Navigate to="/dashboard" replace />} />
          <Route path="/injury/recommendations" element={isEnabled('injury') ? <RecommendationsPage /> : <Navigate to="/dashboard" replace />} />
          <Route path="/injury/*" element={<Navigate to={isEnabled('injury') ? '/injury/analysis' : '/dashboard'} replace />} />

          <Route path="/gamification" element={<GamificationDashboardPage />} />
          <Route path="/gamification/badges" element={<BadgesPage />} />
          <Route path="/gamification/leaderboard" element={<LeaderboardPage />} />
          <Route path="/gamification/challenges" element={<ChallengesPage />} />

          <Route path="/chatbot" element={isEnabled('chatbot') ? <ChatbotPage /> : <Navigate to="/dashboard" replace />} />
          <Route path="/coach" element={isEnabled('coach') ? <CoachPage /> : <Navigate to="/dashboard" replace />} />
          <Route path="/weekly-report" element={isEnabled('journey') ? <WeeklyReportPage /> : <Navigate to="/dashboard" replace />} />

          <Route path="/nutrition" element={isEnabled('nutrition') ? <NutritionPage /> : <Navigate to="/dashboard" replace />} />
          <Route path="/journey" element={isEnabled('journey') ? <JourneyPage /> : <Navigate to="/dashboard" replace />} />
          <Route path="/nutrition/plan" element={<Navigate to="/nutrition#meal-plan" replace />} />
          <Route path="/nutrition/setup" element={isEnabled('nutritionLayer') ? <NutritionSetupPage /> : <Navigate to="/nutrition" replace />} />
          <Route path="/nutrition/log" element={isEnabled('nutrition') ? <Suspense fallback={<div className="min-h-[50vh]" />}><LogMealPage /></Suspense> : <Navigate to="/dashboard" replace />} />

          <Route path="/settings/profile" element={<EditProfilePage />} />
          <Route path="/settings/nutrition" element={<Navigate to="/settings/profile#nutrition" replace />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/privacy" element={<PrivacyPage />} />
          <Route path="/settings/subscription" element={<SubscriptionPage />} />
          <Route path="/settings/notifications" element={<NotificationsPage />} />
        </Route>

        {/* No auth needed */}
        <Route path="/support" element={<PublicOrShell><HelpPage /></PublicOrShell>} />
        <Route path="/about" element={<PublicOrShell><AboutPage /></PublicOrShell>} />
        <Route path="*" element={<ErrorPage />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
