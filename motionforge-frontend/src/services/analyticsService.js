/**
 * Thin wrappers over the analytics endpoints, cached in store/analyticsStore.js (60 s per
 * endpoint + params, cleared when a session is saved or deleted). Every call sends the user's
 * timezone so days and weeks follow their local calendar.
 */
import {
  getSessions,
  getAnalyticsOverview, getAnalyticsProgress, getAnalyticsExercises, getAnalyticsErrors, getAnalyticsKeyMetrics,
  getAnalyticsCalories,
} from './api'
import useAnalyticsStore from '../store/analyticsStore'
import { localTimezone } from '../utils/sessionRecord'

const tz = () => localTimezone()
const key = (name, params) => `${name}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)).toString()}`
const load = (name, params, fetcher, opts) => useAnalyticsStore.getState().load(key(name, params), () => fetcher(params), opts)

export const analyticsKey = key
// mode: 'gym' | 'athlete' | undefined (all) — the Performance page's Mode filter
export const loadOverview = (opts, mode) => load('overview', { tz: tz(), mode }, getAnalyticsOverview, opts)
export const loadProgress = (period, opts, mode) => load('progress', { period, tz: tz(), mode }, getAnalyticsProgress, opts)
export const loadCalories = (period, opts, mode) => load('calories', { period, tz: tz(), mode }, getAnalyticsCalories, opts)
export const loadExercises = (period, opts, mode) => load('exercises', { period, tz: tz(), mode }, getAnalyticsExercises, opts)
export const loadErrors = (period, exercise, opts) => load('errors', { period, exercise, tz: tz() }, getAnalyticsErrors, opts)
/** This week's completed sessions (Sun 00:00 local → next Sun) — plan completion is built from them. */
export const loadWeekSessions = (opts) => {
  const now = new Date()
  const sun = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay())
  const next = new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + 7)
  return load('week-sessions', { from: sun.toISOString(), to: next.toISOString(), status: 'completed', limit: 100 },
    (p) => getSessions(p), opts)
}
export const loadKeyMetrics = (weeks = 8, opts) => load('key-metrics', { weeks, tz: tz() }, getAnalyticsKeyMetrics, opts)
