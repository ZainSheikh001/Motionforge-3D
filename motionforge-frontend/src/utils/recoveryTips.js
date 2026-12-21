/**
 * Recovery tips (Joint Health page): shown only for a joint at High. Static text, written by the team (2026-12-09);
 * keep it word for word. Regions: knee → Knee · spine → Back · shoulder ("Shoulder / elbow") → Shoulder, plus Elbow
 * when the region's top error is an elbow fault.
 */
export const RECOVERY_TIPS = {
  knee: {
    title: 'Knee',
    description: 'Your knee is under high stress. Keep it in line with your toes, reduce the depth or weight, and switch to low-impact moves such as cycling. Stop if the pain keeps rising.',
    meal: 'Grilled salmon with spinach and brown rice, and an orange on the side. The omega-3 in the fish may ease joint inflammation, and the vitamin C supports collagen.',
  },
  back: {
    title: 'Back',
    description: 'Your back is under heavy strain. Keep a neutral spine, brace your core, hinge at the hips, and lighten the load. Stop if the pain spreads into your leg.',
    meal: 'Eggs, a glass of milk or a bowl of yogurt, and a handful of almonds. These give you calcium, vitamin D and protein for bone and muscle support.',
  },
  shoulder: {
    title: 'Shoulder',
    description: 'Your shoulder is moving into a risky position. Keep your arm below shoulder height, control the movement, and avoid heavy overhead lifting for now.',
    meal: 'A chicken and lentil bowl with bell peppers and broccoli. You get protein for muscle repair and vitamin C for the tendons.',
  },
  elbow: {
    title: 'Elbow',
    description: "Your elbow is overloaded. Don't snap your elbow straight, loosen your grip, keep your wrist straight, and reduce the weight.",
    meal: 'Tuna or sardines on whole-grain bread with leafy greens, and a handful of walnuts. These provide omega-3 and magnesium, which support muscle and tendon health.',
  },
}

export const RECOVERY_NOTE = "Food supports recovery but doesn't replace treatment. Sharp pain or swelling? See a doctor."

// shoulder-region faults measured at the elbow / forearm (constants INJURY_REGION_OF_KEY)
const ELBOW_KEYS = new Set(['elbow_flare', 'elbow_drift', 'elbows_in', 'elbow_wide', 'forearm_path'])
export const isElbowKey = (key) => ELBOW_KEYS.has(String(key ?? '').replace(/_(left|right|body)$/, ''))

/** The tip entries for one region's body-check row; [] unless the joint is at High. */
export function recoveryTipsFor(region, r) {
  if (r?.level !== 'High') return []
  if (region === 'knee') return [RECOVERY_TIPS.knee]
  if (region === 'spine') return [RECOVERY_TIPS.back]
  if (region === 'shoulder') return isElbowKey(r.top_error?.key) ? [RECOVERY_TIPS.shoulder, RECOVERY_TIPS.elbow] : [RECOVERY_TIPS.shoulder]
  return []
}
