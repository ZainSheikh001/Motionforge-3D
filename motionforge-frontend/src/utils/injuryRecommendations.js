/**
 * Static guidance for the Injury Risk page, per body region — general training advice only,
 * and only exercises this app supports (utils/exerciseCatalog VISIBLE_EXERCISES). The cues
 * repeat the live cues the app already gives for those faults.
 */
export const INJURY_RECOMMENDATIONS = {
  knee: [
    { title: 'Knees out on every squat', exercise: 'squat',
      text: 'Push your knees out over your toes as you sit down and stand up. Slow the descent so you can control the knee path.' },
    { title: 'Keep your heels down', exercise: 'squat',
      text: 'Weight through the whole foot. If the heels lift, squat only as deep as you can with them flat.' },
    { title: 'Even on both legs', exercise: 'squat',
      text: 'Bend both knees evenly. Face the camera so the app can check both knees.' },
  ],
  spine: [
    { title: 'Chest up in the squat', exercise: 'squat',
      text: 'Keep your chest up and your back long; stop the rep where you start to fold forward.' },
    { title: 'Body in a line on push-ups', exercise: 'pushup',
      text: 'Tighten your core and glutes: a straight line from shoulders to heels, hips neither sagging nor piking.' },
    { title: 'Hold the hinge on rows', exercise: 'dumbbell_bent_over_row',
      text: 'Stay hinged with a flat back; pull with your back, not by standing up or swinging the torso.' },
    { title: 'Bend sideways, not forward', exercise: 'dumbbell_side_bend',
      text: 'On side bends keep your chest facing ahead and control the range — don’t collapse to the side.' },
    { title: 'Ribs down on presses', exercise: 'dumbbell_shoulder_press',
      text: 'Brace your core and keep your ribs down as you press; don’t lean back to get the weight up.' },
  ],
  shoulder: [
    { title: 'Pin your elbows on curls', exercise: 'dumbbell_bicep_curl',
      text: 'Keep your upper arms still and elbows at your sides; lower the weight if you have to swing it up.' },
    { title: 'Shoulders down', exercise: 'dumbbell_bicep_curl',
      text: 'Don’t shrug while curling — relax the shoulders away from the ears.' },
    { title: 'Elbows close on rows', exercise: 'dumbbell_bent_over_row',
      text: 'Pull the elbow straight back close to the body with the forearm vertical.' },
    { title: 'Tuck the elbows on push-ups', exercise: 'pushup',
      text: 'Keep the elbows about 45° from the body instead of flaring them out to the sides.' },
    { title: 'Elbows slightly forward on presses', exercise: 'dumbbell_shoulder_press',
      text: 'Press with the elbows a little in front of you, not flared straight out to the sides, and keep the shoulders down.' },
  ],
}

export const INJURY_DISCLAIMER = 'General training guidance, not medical advice. Stop and consult a professional if you feel pain.'
