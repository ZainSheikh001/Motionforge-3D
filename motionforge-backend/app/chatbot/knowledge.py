"""The assistant's APP KNOWLEDGE: short, fixed entries about the app's exercises, form faults and rules (the same rules
the app uses: CLAUDE.md, movementSpecs cues, injury module, plan and XP). Retrieved by keyword (retrieval.py) together
with the user's own data. General training guidance, not medical advice."""

KNOWLEDGE = [
    # ── exercises ──────────────────────────────────────────────────────────────
    ("Squat: how the app judges it", "squat depth knee hip valgus lean heel",
     "A squat counts when the knees bend below about 110° (from standing ≥ 145°) and the hips drop at least 40°. "
     "Checks: knees caving in (judged from the FRONT view only), forward lean, heels lifting, uneven knees. "
     "Cues: knees track over your toes, chest up, weight over mid-foot, sit back and down."),
    ("Bicep curl: how the app judges it", "curl bicep elbow swing shrug drift flare",
     "Each arm is judged on its own (alternating = one rep per arm). Checks: upper arm swinging, elbows drifting forward "
     "or flaring out, body swing, shrugging, hips moving. Cues: pin your elbows to your sides, keep the torso still, "
     "lower the weight slowly. Lifting the arm above about 60° reads as a different movement."),
    ("Push-up: how the app judges it", "pushup push-up elbow hip sag pike head",
     "A push-up counts when the elbows bend below about 128° (good push-ups bottom out near 98°) from a straight-arm "
     "plank. Checks: hips sagging or piking (body line), elbows flaring at the bottom, head dropping, knees down. "
     "Cues: one straight line from head to heels, elbows about 45° from the body."),
    ("Bent-over dumbbell row: how the app judges it", "row back hinge elbow torso swing upright",
     "The row is no longer offered in the app (the shoulder press took its place in the plans); earlier row sessions "
     "still count in history and analytics. A row counted when the elbow travelled back behind the torso while you "
     "stayed hinged. Checks: standing up too much, hinging too low, torso swinging, elbows wide, forearm not vertical."),
    ("Dumbbell shoulder press: how the app judges it", "shoulder press overhead press dumbbell elbow flare arch lean back shrug",
     "Each arm is judged on its own (alternating presses count one rep per arm). A press counts when the elbow goes "
     "from about 110° or less (dumbbells at the shoulders) to 148° or more overhead. Rejected: partial range and elbows "
     "flaring out wide (more than 55° front-on, 65° at 45°). Cues only (they don't reject a rep): leaning back / "
     "arching, shrugging, hips or knees moving. Film it facing the camera or at 45°; side-on it can't be tracked. "
     "Cues: press with the elbows slightly in front of you, ribs down, shoulders away from the ears."),
    ("Dumbbell side bend: how the app judges it", "side bend abs oblique lean twist arm",
     "Judged from the FRONT view only. Checks: leaning forward, bending too far, twisting, the free arm drifting, "
     "knees moving. Cue: bend straight to the side, hips still, face the camera."),
    # ── fixing common faults ───────────────────────────────────────────────────
    ("Fixing knees caving in (valgus)", "knee valgus caving cave in knees inward pain",
     "Push the knees out over the toes, spread the floor with your feet, slow the descent, reduce depth or load while "
     "learning, and strengthen the glutes (banded side steps, glute bridges). Safer options: partial squat, box squat, "
     "wall slide. Pain of 5/10 or more: stop and see a professional."),
    ("Fixing forward lean / back position", "back lean forward spine rounding lower back",
     "Keep the chest up and brace the trunk; in squats sit between the heels rather than folding forward; ankle "
     "mobility helps. Note: the app measures trunk angle, not spinal rounding."),
    ("Fixing elbow swing in curls", "elbow swing curl momentum shoulder",
     "Use a lighter dumbbell, keep the elbows pinned, 2 s up and 2 to 3 s down, no hip drive. Shoulder or elbow pain: "
     "lighter curls or elbow bend-and-straighten without weight."),
    ("Fixing push-up hips", "hip sag pike plank core",
     "Squeeze glutes and brace the stomach; if the body line breaks, use an incline or wall push-up (hands higher = "
     "lighter) and build up."),
    # ── app rules ──────────────────────────────────────────────────────────────
    ("Valid and rejected reps", "rep counted not counted rejected valid partial range why",
     "Only VALID reps count: the full range reached and every check held for most of the rep. A rejected rep shows "
     "'Rep not counted: <reason>' (e.g. partial range, arm swing, back moved, different movement). Reps during a "
     "wrong-exercise alert never count."),
    ("Session score and accuracy", "score accuracy percent excellent good poor",
     "Session score = the mean of every rep attempt (rejected reps count at most 50, a different movement 0). "
     "90+ Excellent, 75+ Good, 60+ Needs improvement, below 60 Poor. A session is 'completed' with at least one valid "
     "rep and 20 s of active time."),
    ("Body check (injury risk)", "injury risk body check knee back shoulder medium high low pain score",
     "The body check gives Low / Medium / High per joint (knee, back, shoulder / elbow) from the form score: the time "
     "spent past form limits over the last 14 days (newer sessions weigh more, 7-day half-life). 0-30 Low, 31-60 "
     "Medium, 61-100 High. The score alone sets the level and the plan: Low = the normal plan; Medium = 2 fewer reps "
     "(min 5) on exercises that load that joint; High = those exercises are paused and the app suggests exercises "
     "that don't load it. A High pause ends when the score drops below High (a new session with better form, or the "
     "sessions behind it leaving the 14-day window). There is no manual pain check-in any more; the Start "
     "check-in can reset the score (see below)."),
    ("Start check-in (how does it feel today?)", "check in check-in start feel today low medium high pop-up skip pain",
     "When you start an exercise that loads a joint at Medium or High, a pop-up asks 'Your <joint> risk is "
     "<Medium/High>. How does it feel today?' Low / Medium / High, once per joint per exercise per day. An answer at a "
     "different level resets that joint's form score to the start of the answered band (Low 0, Medium 31, High 61), "
     "and later sessions move it up or down from there (sessions before the answer no longer count for that joint; "
     "the reset ages out after 14 days). The same level keeps the score. So the answer sets the level everywhere: "
     "Low = the normal plan, Medium = 2 fewer reps, High = paused. Skipping keeps the score level. Sharp pain or "
     "swelling: stop and see a doctor."),
    ("Sets, plan and levels", "plan set sets reps rest level start build strong coach weekly",
     "One set = one session; the next unfinished set comes from today's saved sessions. My Plan rotates the day's "
     "exercises; the weekly review can suggest a level up (Start → Build → Strong) after two good weeks, one change a "
     "week, which you approve."),
    ("XP, levels and badges", "xp level badge streak points challenge leaderboard",
     "Session XP: 50 base for the first set + 5 per valid rep at ≥ 90 % (max 250) + 20 for a clean set of 5+ reps + "
     "100 for a session above 90 with 5+ reps; 1,500 a day at most. Level N → N+1 costs 500 + (N−1) × 100 XP. "
     "Streak = local days in a row with a completed session."),
    ("Camera set-up", "camera view front side diagonal distance light visible",
     "Stand 1.5 to 2.5 m from the camera, full body in frame, good light. Knee caving and side bends need the front "
     "view; shoulder presses need the front or a 45° view. Video never leaves the browser: only scores are saved."),
    ("Nutrition targets", "nutrition calories protein kcal meal food diet target weight",
     "Daily targets come from age, height, weight, sex, activity and goal (Mifflin-St Jeor style energy need, adjusted "
     "for the goal), with protein per kg of body weight. Log meals by photo or text; the weekly review compares intake "
     "with the target and weight trend."),
    ("Recovery and pain", "rest recovery sore soreness pain hurt doctor",
     "Muscle soreness 1 to 2 days after training is normal; joint pain is not. Rest days matter; sleep and protein help "
     "recovery. Sharp pain, swelling, numbness or pain at rest: stop that exercise and see a medical professional."),
]
