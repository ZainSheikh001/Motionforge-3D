/**
 * Feature flags. 60% evaluation scope: Dashboard, Workout, My Plan, Profile, Analytics,
 * Gamification — Injury and Chatbot are planned for the final evaluation.
 *
 * A flag that is off hides its nav item, Dashboard Quick Access card, links and UI cards, and
 * its URLs redirect to the Dashboard. Nothing is deleted: the injury tracker keeps running and
 * saving its data with every session, so history exists when the flag is turned back on.
 * Set a flag to true to restore everything.
 *
 * injuryRisk / coach (on for the 60% build): the Injury Risk page (/injury, built only from
 * saved sessions) and the local AI Coach preview (/coach, no external service). They are
 * separate from `injury` / `chatbot`: those also control the live injury
 * indicator on the workout page, the summary's Injury Risk card and the old mock-up pages.
 */
export const FEATURES = {
  injury: true,       // on for the final evaluation (body check, pain check-ins, live banner, summary line)
  chatbot: true,      // AI Chatbot Assistant (final release, 5 Dec): /chatbot, answers from the user's own data via the Claude server
  injuryRisk: true,
  coach: false,       // AI Coach preview (/coach) hidden 6 Dec: replaced by the Chatbot. Plan suggestions stay on My Plan
  nutrition: true,    // calorie module: /nutrition (food log) and /nutrition/log (photo / text)
  journey: true,      // Phase 5: daily targets (food log), /journey (weight, eaten vs target, workout kcal),
                      // Adaptive Coach suggestions in My Plan. Off → no targets card, /journey redirects,
                      // no suggestions, and the plan shows its generated sets × reps only
  nutritionLayer: true, // Checkpoint 6a: the per-user nutrition switch (off for existing users), Set up nutrition
                        // (/nutrition/setup), workout window, fuel check, "I'll manage my own plan". Off → none of it
  mealPlans: true,      // Checkpoint 6c: /nutrition/plan (daily plan, swap, what should I eat) for layer-ON users
  mealPlanActions: false, // the meal plan only SHOWS what to eat (today + This week): no Log this / Swap / I ate something
  claudeFoodApi: true,   // Log meal → photo analysed by the local Claude Code food API (food-claude-server/) instead of
                         // the on-device models (kept: set false to use them again). VITE_FOOD_API_URL / VITE_FOOD_API_TOKEN
                         // else / progress bar / re-planning / What should I eat? On → the interactive 6c section again
}

export const isEnabled = (name) => FEATURES[name] === true
