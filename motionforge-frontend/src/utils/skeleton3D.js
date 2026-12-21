import * as THREE from 'three'

// poseWorldLandmarks are metric (meters), hip-centered, with x/y following the same
// down/right convention as image landmarks and z following "smaller = closer to camera"
// (confirmed by this codebase's own angleCalculator3D.js: shoulderHipDepthDelta comment —
// "negative = shoulders rolled forward toward camera"). The Three.js camera sits at
// (0,0,3) looking at the origin, so *larger* z is closer to it — hence z is negated
// below, same as x/y, to keep depth direction consistent with the mirrored 2D views.
//
// Real limb lengths in this coordinate space run ~0.25–0.5 units after scaling — much
// longer than the old image-space coordinates ever produced — so joint/bone thickness
// below is sized for this scale. If you change WORLD_SCALE, rescale JOINT_RADIUS and
// BONE_RADIUS roughly in proportion or the figure will look like thin wire again.
const WORLD_SCALE = 1.8
const JOINT_RADIUS = 0.05
const BONE_RADIUS  = 0.032

const CONNECTIONS = [
  [11, 12], [11, 13], [13, 15],
  [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27],
  [24, 26], [26, 28],
]

export class Skeleton3DRenderer {
  constructor(canvas) {
    this.canvas = canvas
    this.disposed = false

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(60, canvas.width / canvas.height, 0.1, 100)
    this.camera.position.set(0, 0, 3)

    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
    this.renderer.setSize(canvas.width, canvas.height)
    this.renderer.setClearColor(0x000000, 0)

    // Subtle ambient light so materials look decent
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.8))

    this.joints = []
    this.bones = []

    this._initGeometry()
    // Render once so the (empty) scene isn't a blank/undefined canvas before the
    // first pose frame arrives. No standalone RAF loop — see update() below.
    this.renderer.render(this.scene, this.camera)
  }

  _initGeometry() {
    for (let i = 0; i < 33; i++) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(JOINT_RADIUS, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0x10b981 })
      )
      mesh.visible = false
      this.scene.add(mesh)
      this.joints.push(mesh)
    }

    CONNECTIONS.forEach(() => {
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(BONE_RADIUS, BONE_RADIUS, 1, 8),
        new THREE.MeshBasicMaterial({ color: 0x10b981 })
      )
      mesh.visible = false
      this.scene.add(mesh)
      this.bones.push(mesh)
    })
  }

  /**
   * Render-on-demand: this used to run its own requestAnimationFrame loop forever,
   * re-rendering an unchanged scene up to 60x/sec regardless of how often real pose
   * data arrived (which can be well under 10fps on a loaded machine) — pure wasted
   * main-thread/GPU work competing with pose inference for the same frame budget.
   * Now a frame is only drawn when update() actually has new landmarks to show.
   */
  /**
   * @param jointStates optional per-joint 'ok' | 'warn' | 'off' | 'missing' — same colours as
   *   the 2D overlay (green / amber / red, unjudged grey). Without it: errorJoints red, rest green.
   */
  update(landmarks, errorJoints = [], jointStates = null) {
    if (!landmarks || landmarks.length < 29 || this.disposed) return
    const errSet = new Set(errorJoints)
    const hex = { ok: 0x10b981, warn: 0xf59e0b, off: 0xef4444 }
    const rank = { off: 3, warn: 2, ok: 1 }
    const colorOf = (i) => (jointStates ? hex[jointStates[i]] ?? 0x64748b : errSet.has(i) ? 0xef4444 : 0x10b981)

    landmarks.forEach((lm, i) => {
      if (!lm || (lm.visibility || 0) < 0.4) { this.joints[i].visible = false; return }
      this.joints[i].visible = true
      this.joints[i].position.set(-lm.x * WORLD_SCALE, -lm.y * WORLD_SCALE, -(lm.z || 0) * WORLD_SCALE)
      const isErr = jointStates ? jointStates[i] === 'off' : errSet.has(i)
      this.joints[i].material.color.setHex(colorOf(i))
      this.joints[i].scale.setScalar(isErr ? 1.6 : 1)
    })

    CONNECTIONS.forEach(([s, e], idx) => {
      const sLm = landmarks[s]
      const eLm = landmarks[e]
      if (!sLm || !eLm || (sLm.visibility || 0) < 0.4 || (eLm.visibility || 0) < 0.4) {
        this.bones[idx].visible = false; return
      }
      this.bones[idx].visible = true

      const sPos = new THREE.Vector3(-sLm.x * WORLD_SCALE, -sLm.y * WORLD_SCALE, -(sLm.z || 0) * WORLD_SCALE)
      const ePos = new THREE.Vector3(-eLm.x * WORLD_SCALE, -eLm.y * WORLD_SCALE, -(eLm.z || 0) * WORLD_SCALE)
      const dir = new THREE.Vector3().subVectors(ePos, sPos)
      const len = dir.length()

      this.bones[idx].position.copy(sPos).add(dir.clone().multiplyScalar(0.5))
      this.bones[idx].scale.set(1, len, 1)
      this.bones[idx].quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())

      if (jointStates) {
        const a = jointStates[s], b = jointStates[e]
        const worst = (rank[a] ?? 0) >= (rank[b] ?? 0) ? a : b
        this.bones[idx].material.color.setHex(hex[worst] ?? 0x64748b)
      } else {
        const isErr = errSet.has(s) || errSet.has(e)
        this.bones[idx].material.color.setHex(isErr ? 0xef4444 : 0x10b981)
      }
    })

    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.disposed = true
    this.renderer.dispose()
  }
}
