/** The three questions follow the factors of the ACSM 2015 pre-participation screening (Riebe et al. 2015):
 *  current physical activity, signs or symptoms, known cardiovascular / metabolic / renal disease.
 *  The wording is ours. Only yes / no is stored. */
export const SCREENING_QUESTIONS = [
  { key: 'currently_active', q: 'Have you done planned exercise most weeks for the last 3 months?', hint: 'For example 30 minutes, 3 times a week.' },
  { key: 'symptoms', q: 'Do you get chest pain or pressure, unusual breathlessness, dizziness or fainting, a racing or irregular heartbeat, or ankle swelling?', hint: 'At rest or with light effort.' },
  { key: 'known_disease', q: 'Has a doctor told you that you have heart disease, diabetes (type 1 or 2) or kidney disease?', hint: null },
]

/** Clearance is advised when symptoms or a known disease are reported (the server decides; this mirrors it). */
export const clearanceAdvised = (a) => !!(a && (a.symptoms || a.known_disease))
