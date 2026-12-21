import { Navigate, useLocation } from 'react-router-dom'
import useAuthStore from '../../store/authStore'
import { getOnboardingStep, getRedirectPath } from '../../utils/onboardingManager'
import { ONBOARDING_STEPS } from '../../utils/constants'

// NOT_STARTED means the user registered but hasn't touched onboarding yet.
// RegisterPage handles the initial navigate('/onboarding/profile'); we don't
// force it again on subsequent visits so returning users aren't stuck in a loop.
const COMPLETE = new Set([
  ONBOARDING_STEPS.NOT_STARTED,
  ONBOARDING_STEPS.PLAN_DONE,
  ONBOARDING_STEPS.COMPLETED,
])

const ProtectedRoute = ({ children }) => {
  const { isAuthenticated } = useAuthStore()
  const { pathname } = useLocation()

  if (!isAuthenticated) return <Navigate to="/login" replace />

  // Onboarding and settings routes are always accessible once authenticated
  const exempt = pathname.startsWith('/onboarding') || pathname.startsWith('/settings')
  if (!exempt) {
    const step = getOnboardingStep()
    if (!COMPLETE.has(step)) {
      return <Navigate to={getRedirectPath(step)} replace />
    }
  }

  return children
}

export default ProtectedRoute
