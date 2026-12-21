import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildLandmarks } from '../scripts/lib/syntheticPose.mjs'
import { calculateAllAngles } from '../src/utils/angleCalculator3D.js'

const angles = (pose, opts) => { const { world, image } = buildLandmarks(pose, opts); return calculateAllAngles(image, world) }
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} ±${tol}`)

test('neutral standing: arms by the sides, facing the camera', () => {
  const a = angles({})
  near(a.rightShoulderFlexionDeg, 0, 1, 'flexion')
  near(a.rightShoulderAbductionDeg, 8, 1, 'abduction')
  near(a.shoulderFacingRatio, 1, 0.01, 'facing')
  near(a.trunkInclineDeg, 0, 1, 'incline')
})

test('front raise reads as shoulder flexion, lateral raise as abduction', () => {
  const fr = angles({ arms: { right: { flex: 90, abd: 0, elbow: 5 } } })
  near(fr.rightShoulderFlexionDeg, 90, 1, 'front raise flexion')
  near(fr.rightShoulderAbductionDeg, 0, 2, 'front raise abduction')
  const lr = angles({ arms: { right: { flex: 0, abd: 80, elbow: 5 } } })
  near(lr.rightShoulderAbductionDeg, 80, 1, 'lateral raise abduction')
  assert.equal(lr.rightShoulderFlexionDeg, null, 'flexion undefined with the arm straight out sideways')
})

test('row pull: shoulder extension with the elbow behind the torso', () => {
  const a = angles({ torsoPitch: 45, arms: { right: { flex: -40, abd: 15, elbow: 90 } } })
  near(a.rightShoulderFlexionDeg, -40, 2, 'extension')
  assert.ok(a.rightElbowBehindTorso > 0.3, `elbow behind torso: ${a.rightElbowBehindTorso}`)
  near(a.rightElbowAngle, 90, 1, 'elbow angle')
})

test('curl keeps the upper arm pinned; elbow angle follows the bend', () => {
  const a = angles({ arms: { right: { elbow: 120 } } })
  near(a.rightElbowAngle, 60, 1, 'elbow angle')
  assert.ok(a.rightElbowTorsoDist < 0.1, `elbow-to-torso ${a.rightElbowTorsoDist}`)
  near(a.minElbowAngle, 60, 1, 'working-arm elbow')
})

test('shrug lowers shoulder elevation (ear-to-shoulder gap)', () => {
  const base = angles({}).rightShoulderElevation
  const shrug = angles({ shrug: 0.05 }).rightShoulderElevation
  // ear 0.2 m above the shoulders on a 0.5 m torso; a 0.05 m shrug → 0.15 / 0.55
  near(base - shrug, 0.2 / 0.5 - 0.15 / 0.55, 0.01, 'elevation drop')
})

test('knee valgus is positive when the knee caves inward, on both sides', () => {
  const legs = { hipFlex: 60, knee: 90, valgus: 0.06 }
  const a = angles({ torsoPitch: 30, legs: { left: legs, right: legs } })
  assert.ok(a.leftKneeValgus > 0.05 && a.rightKneeValgus > 0.05, `${a.leftKneeValgus} ${a.rightKneeValgus}`)
})

test('heel lift is positive when the heel rises', () => {
  const a = angles({ legs: { left: { heelLift: 0.06 }, right: { heelLift: 0.06 } } })
  assert.ok(a.leftHeelLift > 0.05, `${a.leftHeelLift}`)
})

test('body-frame fields do not depend on camera angle', () => {
  const pose = { torsoPitch: 30, arms: { right: { flex: -30, elbow: 80 } } }
  const f0 = angles(pose, { yaw: 0 }), f45 = angles(pose, { yaw: 45 }), f90 = angles(pose, { yaw: 90 })
  for (const k of ['rightShoulderFlexionDeg', 'rightShoulderAbductionDeg', 'rightElbowBehindTorso', 'trunkInclineDeg']) {
    near(f45[k], f0[k], 0.5, `${k} at 45°`); near(f90[k], f0[k], 0.5, `${k} at 90°`)
  }
  near(f45.shoulderFacingRatio, 0.71, 0.02, 'facing ratio at 45°')
})

test('mirrored camera: sides swap but flexion vs extension keeps its sign', () => {
  const a = angles({ torsoPitch: 45, arms: { right: { flex: -40, elbow: 90 } } }, { mirror: true })
  near(a.leftShoulderFlexionDeg, -40, 2, 'mirrored extension (labels swapped)')
  assert.ok(a.leftElbowBehindTorso > 0.3)
})

test('trunk twist and side bend are measured', () => {
  near(angles({ twist: 30 }).torsoTwistDeg, 30, 1, 'twist')
  near(angles({ sideBend: 25 }).trunkSideBendSignedDeg, 25, 1, 'side bend')
})

test('forward lean component excludes sideways bend', () => {
  near(angles({ sideBend: 25 }).trunkSagittalDeg, 0, 1, 'pure side bend')
  near(angles({ torsoPitch: 20 }).trunkSagittalDeg, 20, 1, 'pure forward lean')
})

test('row arm against world vertical: hanging ≈ 0°, reaching forward > 0, pulling back < 0', () => {
  const hang = angles({ torsoPitch: 60, arms: { right: { flex: 60, abd: 0, elbow: 0 } } })
  near(hang.rightUpperArmWorldFlexDeg, 0, 2, 'hanging in a hinge')
  near(hang.rightForearmFromDownDeg, 0, 2, 'forearm hanging')
  const reach = angles({ torsoPitch: 60, arms: { right: { flex: 120, elbow: 0 } } })
  assert.ok(reach.rightUpperArmWorldFlexDeg > 50, `reach ${reach.rightUpperArmWorldFlexDeg}`)
  const pull = angles({ torsoPitch: 60, arms: { right: { flex: 10, elbow: 70 } } })
  assert.ok(pull.rightUpperArmWorldFlexDeg < -30, `pull ${pull.rightUpperArmWorldFlexDeg}`)
})

test('chest facing: up when lying back, sideways standing, down in a plank', () => {
  near(angles({}).chestUpDeg, 90, 2, 'standing')
  near(angles({ rootPitch: 88 }).chestUpDeg, 178, 3, 'face down')
  near(angles({ rootPitch: -80 }).chestUpDeg, 10, 3, 'lying back')
})

test('knee/ankle width ratio narrows when both knees cave in, regardless of slight turn', () => {
  const legs = { hipFlex: 60, knee: 90, abd: 8 }
  const base = angles({ torsoPitch: 30, legs: { left: legs, right: legs } }, { yaw: 12 }).kneeAnkleWidthRatio
  const cave = { ...legs, valgus: 0.07 }
  const caved = angles({ torsoPitch: 30, legs: { left: cave, right: cave } }, { yaw: 12 }).kneeAnkleWidthRatio
  assert.ok(caved < base - 0.2, `${base} → ${caved}`)
})
