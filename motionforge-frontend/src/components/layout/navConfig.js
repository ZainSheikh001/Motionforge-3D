import { LayoutDashboard, Dumbbell, BarChart2, ShieldAlert, Trophy, MessageCircle, Zap, Bot, UtensilsCrossed, LineChart } from 'lucide-react'
import { isEnabled } from '../../utils/features'

// `feature`: shown only while that flag is on (utils/features.js); `unless`: hidden while that flag is on;
// `nutritionOnly`: shown only to "Workout + Nutrition" users (chosen in onboarding / Profile; see visibleNav)
export const NAV_LINKS = [
  { label: 'Dashboard',    to: '/dashboard',       icon: LayoutDashboard },
  { label: 'Workout',      to: '/workout/setup',   icon: Dumbbell },
  { label: 'My Plan',      to: '/workout-plan',    icon: Zap },
  { label: 'Analytics',   to: '/analytics',        icon: BarChart2 },
  { label: 'Nutrition',    to: '/nutrition',        icon: UtensilsCrossed, feature: 'nutrition', nutritionOnly: true },
  { label: 'Journey',      to: '/journey',          icon: LineChart, feature: 'journey', nutritionOnly: true },
  { label: 'Joint Health', to: '/injury/analysis', icon: ShieldAlert, feature: 'injury' },
  { label: 'Injury Risk',  to: '/injury',          icon: ShieldAlert, feature: 'injuryRisk', unless: 'injury' },
  { label: 'Gamification', to: '/gamification',    icon: Trophy },
  { label: 'Chatbot',      to: '/chatbot',          icon: MessageCircle, feature: 'chatbot' },
  { label: 'AI Coach',     to: '/coach',            icon: Bot, feature: 'coach' },
].filter((l) => (!l.feature || isEnabled(l.feature)) && !(l.unless && isEnabled(l.unless)))

/** The links one user sees: "Workout only" users (nutrition layer off) don't get Nutrition / Journey.
 *  Without the nutrition-layer flag every user keeps them (the old behaviour). */
export const visibleNav = (nutritionOn) =>
  NAV_LINKS.filter((l) => !l.nutritionOnly || nutritionOn || !isEnabled('nutritionLayer'))
