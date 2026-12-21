// Part A (5.1) — core utilities: 3-D joint angle, midpoint, score / risk bands, feature flags,
// onboarding redirects, API error messages, colour tone map.
import { qaTable, fmt } from '../harness.mjs'
import { calculateAngle3D, getMidpoint } from '../../../src/utils/angleCalculator3D.js'
import { getScoreLabel, getRiskLevel } from '../../../src/utils/accuracyScorer.js'
import { scoreLabel } from '../../../src/utils/sessionScoring.js'
import { isEnabled, FEATURES } from '../../../src/utils/features.js'
import { getRedirectPath, authRouteTarget } from '../../../src/utils/onboardingManager.js'
import { apiErrorMessage } from '../../../src/utils/apiError.js'
import { tone } from '../../../src/theme/tone.js'

const P = (x, y, z, visibility) => ({ x, y, z, ...(visibility != null ? { visibility } : {}) })
const near = (a, b, tol = 1e-6) => typeof a === 'number' && Math.abs(a - b) <= tol
const deg = (v) => (typeof v === 'number' && Number.isFinite(v) ? `${Math.round(v * 1000) / 1000}°` : fmt(v))

// ── calculateAngle3D ─────────────────────────────────────────────────────────────────────
const A = qaTable(import.meta.url, 'UF-angle', {
  level: 'unit', unit: 'calculateAngle3D', file: 'src/utils/angleCalculator3D.js',
  title: 'calculateAngle3D() three-point 3-D joint angle',
  objective: 'To verify that the joint angle at B between rays B→A and B→C is computed in 3-D (x, y, z) for normal, boundary, degenerate and invalid inputs.',
})
const angleCases = [
  ['Right angle in the image plane', 'A(1,0,0) B(0,0,0) C(0,1,0)', '90°', [P(1, 0, 0), P(0, 0, 0), P(0, 1, 0)], 90],
  ['Straight limb (collinear, opposite rays)', 'A(1,0,0) B(0,0,0) C(-1,0,0)', '180°', [P(1, 0, 0), P(0, 0, 0), P(-1, 0, 0)], 180],
  ['Fully folded (collinear, same ray)', 'A(1,0,0) B(0,0,0) C(2,0,0)', '0°', [P(1, 0, 0), P(0, 0, 0), P(2, 0, 0)], 0],
  ['Depth (z) changes the angle', 'A(1,0,0) B(0,0,0) C(0,0,1)', '90° (z included)', [P(1, 0, 0), P(0, 0, 0), P(0, 0, 1)], 90],
  ['45° in 3-D', 'A(1,0,0) B(0,0,0) C(1,1,0)', '45°', [P(1, 0, 0), P(0, 0, 0), P(1, 1, 0)], 45],
  ['Obtuse 135°', 'A(1,0,0) B(0,0,0) C(-1,1,0)', '135°', [P(1, 0, 0), P(0, 0, 0), P(-1, 1, 0)], 135],
  ['Normalised image coordinates (0–1)', 'A(0.5,0.2,-0.1) B(0.5,0.5,-0.1) C(0.8,0.5,-0.1)', '90°', [P(0.5, 0.2, -0.1), P(0.5, 0.5, -0.1), P(0.8, 0.5, -0.1)], 90],
  ['Very large coordinates', 'A(1e6,0,0) B(0,0,0) C(0,1e6,0)', '90°', [P(1e6, 0, 0), P(0, 0, 0), P(0, 1e6, 0)], 90],
  ['Very small (non-zero) vectors', 'A(1e-9,0,0) B(0,0,0) C(0,1e-9,0)', '90°', [P(1e-9, 0, 0), P(0, 0, 0), P(0, 1e-9, 0)], 90],
  ['Missing z treated as 0', 'A{x:1,y:0} B{x:0,y:0} C{x:0,y:1}', '90°', [{ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }], 90],
  ['Identical points A = B (zero-length ray)', 'A(0,0,0) B(0,0,0) C(1,0,0)', 'null — not measurable, frame skipped (D-1 decision; was 0)', [P(0, 0, 0), P(0, 0, 0), P(1, 0, 0)], null],
  ['All three points identical', 'A = B = C = (0.3,0.3,0.3)', 'null — not measurable, frame skipped (D-1 decision; was 0)', [P(0.3, 0.3, 0.3), P(0.3, 0.3, 0.3), P(0.3, 0.3, 0.3)], null],
  ['Missing landmark (null)', 'A = null', 'null (D-1 decision; was 0)', [null, P(0, 0, 0), P(1, 0, 0)], null],
  ['Missing landmark (undefined)', 'C = undefined', 'null (D-1 decision; was 0)', [P(1, 0, 0), P(0, 0, 0), undefined], null],
  ['Numeric strings (wrong type)', "A{x:'1',y:'0',z:'0'}", '90° (coerced)', [{ x: '1', y: '0', z: '0' }, P(0, 0, 0), P(0, 1, 0)], 90],
  ['NaN coordinate', 'A(NaN,0,0)', 'null — invalid input not propagated as NaN, frame skipped (D-1 decision; was 0)', [P(NaN, 0, 0), P(0, 0, 0), P(0, 1, 0)], null],
  ['Floating-point rounding near 180°', 'A(1,0,0) B(0,0,0) C(-1,1e-12,0)', '180° (clamped, no NaN)', [P(1, 0, 0), P(0, 0, 0), P(-1, 1e-12, 0)], 180],
]
for (const [name, attr, expected, pts, want] of angleCases) {
  A.case({ name, attr, expected, run: () => calculateAngle3D(...pts), pass: (v) => (want === null ? v === null : near(v, want, 1e-6)), show: deg })
}

// ── getMidpoint ──────────────────────────────────────────────────────────────────────────
const M = qaTable(import.meta.url, 'UF-midpoint', {
  level: 'unit', unit: 'getMidpoint', file: 'src/utils/angleCalculator3D.js',
  title: 'getMidpoint() midpoint of two landmarks',
  objective: 'To verify the 3-D midpoint of two landmarks and that its visibility is the weaker of the two.',
})
M.case({ name: 'Midpoint in 3-D', attr: '(0,0,0) & (2,2,2)', expected: '{1,1,1}', run: () => getMidpoint(P(0, 0, 0, 1), P(2, 2, 2, 1)), pass: (m) => m.x === 1 && m.y === 1 && m.z === 1 })
M.case({ name: 'Visibility = the lower of the two', attr: 'vis 0.9 & 0.4', expected: 'visibility 0.4', run: () => getMidpoint(P(0, 0, 0, 0.9), P(1, 1, 1, 0.4)).visibility, pass: (v) => v === 0.4 })
M.case({ name: 'Missing z treated as 0', attr: '{x:0,y:0} & {x:2,y:2,z:2}', expected: 'z = 1', run: () => getMidpoint({ x: 0, y: 0 }, P(2, 2, 2)).z, pass: (v) => v === 1 })
M.case({ name: 'Missing visibility treated as 0', attr: 'no visibility fields', expected: 'visibility 0', run: () => getMidpoint(P(0, 0, 0), P(1, 1, 1)).visibility, pass: (v) => v === 0 })
M.case({ name: 'Missing landmark', attr: 'B = null', expected: 'null', run: () => getMidpoint(P(0, 0, 0), null), pass: (v) => v === null })

// ── score label bands ────────────────────────────────────────────────────────────────────
const S = qaTable(import.meta.url, 'UF-score-label', {
  level: 'unit', unit: 'getScoreLabel / scoreLabel', file: 'src/utils/accuracyScorer.js, sessionScoring.js',
  title: 'getScoreLabel() / scoreLabel() score band labels',
  objective: 'To verify the score bands (≥90 Excellent, ≥75 Good, ≥60 Needs Improvement, else Poor) at every boundary and that a null score is "No score", never a band.',
})
for (const [v, want] of [[100, 'Excellent'], [90, 'Excellent'], [89.9, 'Good'], [75, 'Good'], [74.9, 'Needs Improvement'], [60, 'Needs Improvement'], [59.9, 'Poor'], [0, 'Poor']]) {
  S.case({ name: `Score ${v}`, attr: `score = ${v}`, expected: want, run: () => getScoreLabel(v).label, pass: (l) => l === want })
}
S.case({ name: 'Null score (no attempts)', attr: 'score = null', expected: 'No score', run: () => scoreLabel(null).label, pass: (l) => l === 'No score' })
S.case({ name: 'Undefined score', attr: 'score = undefined', expected: 'No score', run: () => scoreLabel(undefined).label, pass: (l) => l === 'No score' })

// ── injury risk bands (indicator hidden by the flag; the value is still saved) ───────────
const R = qaTable(import.meta.url, 'UF-risk-level', {
  level: 'unit', unit: 'getRiskLevel', file: 'src/utils/accuracyScorer.js',
  title: 'getRiskLevel() injury-risk band',
  objective: 'To verify the risk bands 0–30 Low, 31–60 Moderate, 61–100 High at each boundary.',
})
for (const [v, want] of [[0, 'Low'], [30, 'Low'], [31, 'Moderate'], [60, 'Moderate'], [61, 'High'], [100, 'High']]) {
  R.case({ name: `Risk ${v}`, attr: `score = ${v}`, expected: want, run: () => getRiskLevel(v).level, pass: (l) => l === want })
}

// ── feature flags ────────────────────────────────────────────────────────────────────────
const F = qaTable(import.meta.url, 'UF-flags', {
  level: 'unit', unit: 'isEnabled', file: 'src/utils/features.js',
  title: 'isEnabled() feature flags for out-of-scope modules',
  objective: 'To verify that Injury is on (merged for the final evaluation, 2026-11-30), Chatbot is off and unknown flags are off.',
})
F.case({ name: 'Injury flag', attr: "isEnabled('injury')", expected: 'true', run: () => isEnabled('injury'), pass: (v) => v === true })
F.case({ name: 'Chatbot flag', attr: "isEnabled('chatbot')", expected: 'true', run: () => isEnabled('chatbot'), pass: (v) => v === true })
F.case({ name: 'Unknown flag', attr: "isEnabled('teleport')", expected: 'false', run: () => isEnabled('teleport'), pass: (v) => v === false })
F.case({ name: 'Empty / undefined name', attr: 'isEnabled(undefined)', expected: 'false', run: () => isEnabled(undefined), pass: (v) => v === false })
F.case({ name: 'Only boolean true enables', attr: "FEATURES: chatbot on, injury / injuryRisk / nutrition / journey / nutritionLayer / mealPlans on", expected: "{injury:true, chatbot:true, injuryRisk:true, coach:false, nutrition:true, journey:true, nutritionLayer:true, mealPlans:true}", run: () => FEATURES, pass: (f) => f.injury === true && f.chatbot === true && f.injuryRisk === true && f.coach === false && f.nutrition === true && f.journey === true && f.nutritionLayer === true && f.mealPlans === true && Object.keys(f).length === 8 })

// ── onboarding redirects ─────────────────────────────────────────────────────────────────
const O = qaTable(import.meta.url, 'UF-onboarding', {
  level: 'unit', unit: 'getRedirectPath / authRouteTarget', file: 'src/utils/onboardingManager.js',
  title: 'getRedirectPath() / authRouteTarget() onboarding routing',
  objective: 'To verify that every onboarding step maps to the next page and that signed-in visitors of public pages go to their step (new account → onboarding, finished → Dashboard).',
})
const steps = [['not_started', '/onboarding/profile'], ['profile_done', '/onboarding/mode'], ['mode_done', '/onboarding/preferences'],
  ['preferences_done', '/onboarding/workout-plan'], ['plan_done', '/dashboard'], ['completed', '/dashboard'], ['garbage', '/onboarding/profile']]
for (const [step, want] of steps) O.case({ name: `Step "${step}"`, attr: `getRedirectPath('${step}')`, expected: want, run: () => getRedirectPath(step), pass: (v) => v === want })
O.case({ name: 'Signed out stays on the public page', attr: "authRouteTarget(false, 'completed')", expected: 'null', run: () => authRouteTarget(false, 'completed'), pass: (v) => v === null })
O.case({ name: 'New account goes to onboarding', attr: "authRouteTarget(true, 'not_started')", expected: '/onboarding/profile', run: () => authRouteTarget(true, 'not_started'), pass: (v) => v === '/onboarding/profile' })

// ── API error messages ───────────────────────────────────────────────────────────────────
const E = qaTable(import.meta.url, 'UF-api-error', {
  level: 'unit', unit: 'apiErrorMessage', file: 'src/utils/apiError.js',
  title: 'apiErrorMessage() readable API error text',
  objective: 'To verify that string, list (422 validation) and missing error details always become a readable sentence, never a raw object.',
})
const er = (detail) => ({ response: { data: { detail } } })
E.case({ name: 'String detail', attr: "detail = 'Email already registered'", expected: 'Email already registered', run: () => apiErrorMessage(er('Email already registered'), 'x'), pass: (v) => v === 'Email already registered' })
E.case({ name: '422 list detail', attr: "detail = [{msg:'Value error, bad email'}]", expected: 'bad email', run: () => apiErrorMessage(er([{ loc: ['body'], msg: 'Value error, bad email' }]), 'x'), pass: (v) => v === 'bad email' })
E.case({ name: 'Empty list', attr: 'detail = []', expected: 'fallback', run: () => apiErrorMessage(er([]), 'fallback'), pass: (v) => v === 'fallback' })
E.case({ name: 'Network error (no response)', attr: 'err = Error("Network Error")', expected: 'fallback', run: () => apiErrorMessage(new Error('Network Error'), 'fallback'), pass: (v) => v === 'fallback' })
E.case({ name: 'Whitespace-only string', attr: "detail = '   '", expected: 'fallback', run: () => apiErrorMessage(er('   '), 'fallback'), pass: (v) => v === 'fallback' })
E.case({ name: 'Unicode message kept', attr: "detail = 'ای میل پہلے سے رجسٹرڈ ہے'", expected: 'same text', run: () => apiErrorMessage(er('ای میل پہلے سے رجسٹرڈ ہے'), 'x'), pass: (v) => v === 'ای میل پہلے سے رجسٹرڈ ہے' })

// ── colour tone map ──────────────────────────────────────────────────────────────────────
const T = qaTable(import.meta.url, 'UF-tone', {
  level: 'unit', unit: 'tone', file: 'src/theme/tone.js',
  title: 'tone() legacy colour class → theme colour',
  objective: 'To verify that colour classes returned by utils/ are mapped to the lime / white / red theme (orange never used as a warning) and other classes pass through.',
})
for (const [inp, want] of [['text-green-400', 'text-mf-lime'], ['bg-green-900/40', 'bg-mf-lime/10'], ['text-brand', 'text-white'], ['text-amber-400', 'text-white'],
  ['text-red-400', 'text-mf-danger'], ['hover:text-red-400', 'hover:text-mf-danger'], ['text-white font-bold', 'text-white font-bold'], ['', ''], [null, null], ['text-foo-400', 'text-foo-400']]) {
  T.case({ name: `Map ${JSON.stringify(inp)}`, attr: `tone(${JSON.stringify(inp)})`, expected: JSON.stringify(want), run: () => tone(inp), pass: (v) => v === want, show: (v) => JSON.stringify(v) })
}
