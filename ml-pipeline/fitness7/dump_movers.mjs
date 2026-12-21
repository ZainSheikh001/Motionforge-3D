// Mover bands from the app's movement specs → spec_movers.json (train_classifier_unified.py uses
// them to keep only frames from inside a rep).   node --import ./esm-loader.mjs dump_movers.mjs
import { writeFileSync } from 'node:fs'
import { MOVEMENT_SPECS } from '../../motionforge-frontend/src/utils/movementSpecs.js'
const out = Object.fromEntries(Object.entries(MOVEMENT_SPECS).map(([k, s]) => [k, s.mover]))
writeFileSync(new URL('./spec_movers.json', import.meta.url), JSON.stringify(out, null, 1))
console.log(out)
