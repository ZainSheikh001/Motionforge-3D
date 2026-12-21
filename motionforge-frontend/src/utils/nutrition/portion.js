// Grams for a photo item (Phase 3 rules, reports/phase3_report.md §5):
//   countable food  → pieces × the food's piece weight              (portion_source 'pieces')
//   heaped + coin   → food area (cm², coin = scale) × grams per cm² (portion_source 'coin')
//   heaped + plate  → the same with the detected plate as the ruler  (portion_source 'plate';
//                     plate size from settings, area ÷ b/a for a tilted plate — utils/nutrition/plateDetect.js)
//   otherwise       → the food's default serving                    (portion_source 'default_serving')
// then × the Small / Normal / Large factor.
import { NUTRITION } from '../constants.js'
import { defaultServing, gramsPerCm2, isCountable } from './catalog.js'

const D = NUTRITION.DETECTOR

/** cm per pixel of the ORIGINAL photo from a detected coin box (letterboxed 640 space) and its diameter. */
export function cmPerPixelFromCoin(coinBox, coinDiameterMm, scale) {
  const dPx640 = ((coinBox[2] - coinBox[0]) + (coinBox[3] - coinBox[1])) / 2
  if (!(dPx640 > 2) || !(coinDiameterMm > 0)) return null
  const dPxOrig = dPx640 / scale
  return coinDiameterMm / 10 / dPxOrig
}

/** Food area in cm² from its mask (cells on the 160 grid of the 640 letterbox); tilt = plate b / a. */
export function areaCm2(maskCells, scale, cmPerPx, tilt = 1) {
  const pxPerCell640 = (D.INPUT / D.MASK_GRID) ** 2
  const pxOrig = (maskCells * pxPerCell640) / (scale * scale)
  return (pxOrig * cmPerPx * cmPerPx) / Math.max(0.4, tilt)
}

/**
 * → { grams, pieces, source, base } where base = grams before the size factor.
 * opts: { pieces, maskCells, scale, cmPerPx, sizeFactor }
 */
export function portionFor(food, { pieces = 1, maskCells = 0, scale = 1, cmPerPx = null, scaleSource = 'coin', tilt = 1, sizeFactor = 1 } = {}) {
  const serving = defaultServing(food)
  let base, source
  if (isCountable(food)) {
    base = pieces * (serving?.grams ?? 0)
    source = 'pieces'
  } else if (cmPerPx && maskCells > 0) {
    base = areaCm2(maskCells, scale, cmPerPx, tilt) * gramsPerCm2(food)
    source = scaleSource
  } else {
    base = serving?.grams ?? 0
    source = 'default_serving'
  }
  const grams = Math.round(base * sizeFactor * 10) / 10
  return { grams, pieces: isCountable(food) ? pieces : null, source, base: Math.round(base * 10) / 10 }
}
