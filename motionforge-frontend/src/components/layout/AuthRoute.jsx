import { Navigate } from 'react-router-dom'
import useAuthStore from '../../store/authStore'
import { authRouteTarget, getOnboardingStep } from '../../utils/onboardingManager'

// Public auth pages (landing, login, register, password). A signed-in user goes where their
// onboarding step says — the same target Register / Login navigate to — so a new account lands
// on onboarding instead of racing to the Dashboard.
const AuthRoute = ({ children }) => {
  const { isAuthenticated } = useAuthStore()
  const to = authRouteTarget(isAuthenticated, getOnboardingStep())
  if (to) return <Navigate to={to} replace />
  return children
}

export default AuthRoute
