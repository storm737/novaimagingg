import * as THREE from 'three'
import { createGammaCamera, createMaskTexture } from './camera'
import { createDeveloper } from './develop'
import { createEvents, type Kind } from './events'
import type { LutName } from './luts'
import { createPhantom } from './phantom'
import { setVisible, xrayDepth } from './xray'

/** Scroll, reduced to what the picture needs. */
export interface Score {
  /** How far each scene has risen into view, 0 to 1. */
  enter: number[]
  /** How far through each scene the reader is, 0 to 1. */
  local: number[]
  /** Colour maps above and below `edge` (fraction of the screen from the top). */
  above: LutName
  below: LutName
  edge: number
}

const SCENES: { kind: Kind; size: number; gain: number }[] = [
  { kind: 'word', size: 2.5, gain: 0.8 },
  { kind: 'body', size: 2.3, gain: 0.5 },
  { kind: 'photons', size: 2.5, gain: 0.85 },
  { kind: 'phantom', size: 2.4, gain: 0.5 },
  { kind: 'word', size: 2.5, gain: 0.8 },
]
export const FLOOD_START = 0.8

const sat = (x: number) => Math.min(1, Math.max(0, x))
const span = (x: number, a: number, b: number) => {
  const t = sat((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export function createStage(canvas: HTMLCanvasElement, calm: boolean) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' })
  renderer.autoClear = false
  renderer.setClearColor(0x000000, 0)
  // Half-float targets need this to be renderable; every WebGL2 phone in use has one of the two.
  renderer.extensions.get('EXT_color_buffer_float') ?? renderer.extensions.get('EXT_color_buffer_half_float')

  const phone = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4
  const rows = phone ? 150 : 320
  const maxPixel = phone ? 1.6 : 1.75

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60)
  camera.position.z = 10
  camera.updateMatrixWorld()
  const halfHeight = Math.tan((35 * Math.PI) / 360) * 10

  const scene = new THREE.Scene()
  scene.matrixWorldAutoUpdate = false
  const mask = createMaskTexture()
  const source = new THREE.Vector3(0, 0, 4)
  const events = createEvents(rows, mask, source)
  const gammaCamera = createGammaCamera(mask, source)
  const phantom = createPhantom()
  scene.add(gammaCamera.group, phantom.group, events.points)
  const developer = createDeveloper(renderer, phone ? 2 : 4)

  let halfWidth = halfHeight
  let portrait = false
  let scale = 1

  function resize() {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (!width || !height) return
    const pixel = Math.min(devicePixelRatio, maxPixel) * scale
    renderer.setPixelRatio(pixel)
    renderer.setSize(width, height, false)
    developer.setSize(canvas.width, canvas.height, pixel)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    halfWidth = halfHeight * camera.aspect
    portrait = camera.aspect < 0.85
    events.uniforms.uPixel.value = pixel
    events.uniforms.uView.value.set(halfWidth, halfHeight)
  }
  resize()

  const matrices = SCENES.map(() => new THREE.Matrix4())
  const dummy = new THREE.Object3D()
  const compose = (into: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number, s: number) => {
    dummy.position.set(x, y, z)
    dummy.rotation.set(rx, ry, rz)
    dummy.scale.setScalar(s)
    dummy.updateMatrix()
    into.copy(dummy.matrix)
  }

  const pointer = new THREE.Vector2()
  const follow = new THREE.Vector2()
  const spot = new THREE.Vector3()
  let push = 0
  let touched = false

  function place(score: Score, time: number) {
    const { enter, local } = score
    const px = follow.x
    const py = follow.y

    // Name
    const wordWidth = halfWidth * 2 * (portrait ? 0.9 : 0.91)
    compose(matrices[0], 0, (portrait ? 0.35 : 0.62) + enter[1] * 1.2, enter[1] * 2, -py * 0.05, px * 0.07, 0, wordWidth)
    compose(matrices[4], 0, portrait ? 1.0 : 1.05, 0, -py * 0.05, px * 0.07, 0, wordWidth)

    // Patient: travel from skull to pelvis, then step back to the whole body.
    const p = local[1]
    const back = span(p, 0.52, 0.86)
    const close = portrait ? 0.052 : 0.074
    const bodyScale = lerp(close, portrait ? 0.0242 : 0.0335, back)
    const focus = lerp(lerp(52, -14, span(p, 0.04, 0.6)), 0, back)
    const bodyX = portrait ? 0 : lerp(halfWidth * 0.3, halfWidth * 0.34, back)
    compose(matrices[1], bodyX, -focus * bodyScale + (portrait ? lerp(0.45, 0.52, back) : 0), 0, 0, -0.75 + p * Math.PI * 2 + px * 0.25, 0, bodyScale)

    // Gamma camera
    const q = local[2]
    const opened = span(q, 0.12, 0.55) * (1 - span(q, 0.7, 0.84) * 0.35)
    const at = gammaCamera.open(opened)
    events.uniforms.uMaskZ.value = at.mask
    events.uniforms.uDetectorZ.value = at.detector
    const size = portrait ? 0.62 : Math.min(1.05, halfWidth / 5.2)
    compose(
      matrices[2],
      halfWidth * (portrait ? 0.32 : lerp(0.34, 0.42, opened)),
      portrait ? 0.35 : 0.55,
      0,
      // On a phone the axis runs up and to the left, which keeps the source on screen.
      portrait ? -0.62 : 0.2 - span(q, 0, 0.8) * 0.12,
      portrait ? lerp(-0.85, -0.5, span(q, 0.05, 0.7)) : lerp(-1.25, -0.72, span(q, 0.05, 0.7)),
      0,
      size,
    )
    // The visitor carries the source. Until they move, it wanders on its own.
    const wander = touched ? 0.25 : 1
    source.set(
      (touched ? px * 1.3 : 0) + Math.sin(time * 0.43) * 0.55 * wander,
      (touched ? py * 1.1 : 0) + Math.cos(time * 0.31) * 0.42 * wander,
      portrait ? 4.2 : 5,
    )

    // Phantom: fill it, turn it, read it from above.
    const f = local[3]
    const turn = span(f, 0.36, 0.66)
    const phantomSize = portrait
      ? lerp(halfWidth * 0.66, halfWidth * 0.86, turn)
      : lerp(1.62, Math.min(2.62, halfWidth * 0.5), turn)
    compose(
      matrices[3],
      portrait ? 0 : lerp(halfWidth * 0.34, halfWidth * 0.44, turn),
      portrait ? 0.95 : 0,
      // Seen from above, bring the rod section up to the focal plane.
      turn * 0.48 * phantomSize,
      lerp(0.26, Math.PI / 2, turn) + py * 0.1 * (turn * 1.6 - 0.8),
      lerp(-0.5, 1.15, f) + time * 0.04,
      px * -0.08 * turn,
      phantomSize,
    )
    events.uniforms.uFill.value = span(f, 0.0, 0.36) * 1.02
    events.uniforms.uCollapse.value = span(f, 0.4, 0.68)

    gammaCamera.group.matrixWorld.copy(matrices[2])
    phantom.group.matrixWorld.copy(matrices[3])
    for (const g of [gammaCamera.group, phantom.group])
      for (const child of g.children) {
        child.updateMatrix()
        child.matrixWorld.multiplyMatrices(g.matrixWorld, child.matrix)
        for (const leaf of child.children) {
          leaf.updateMatrix()
          leaf.matrixWorld.multiplyMatrices(child.matrixWorld, leaf.matrix)
        }
      }

    setVisible(gammaCamera.group, span(enter[2], 0.35, 1) * (1 - span(enter[3], 0.05, 0.45)))
    const phantomIn = span(enter[3], 0.35, 1) * (1 - span(enter[4], 0, 0.4))
    setVisible(phantom.shell, phantomIn * lerp(1, 0.07, turn))
    // Rods start as dark plastic and end as the cold gaps in the activity.
    setVisible(phantom.insert, phantomIn * (1 - span(f, 0.12, 0.4) * 0.93) * (1 - turn))
  }

  return {
    resize,
    /** Lower the internal resolution when the device cannot keep up. */
    ease() {
      if (scale <= 0.55) return
      scale *= 0.84
      resize()
    },
    /** Has the overexposure reached this height, at the middle of the screen? */
    overexposed(fromTop: number) {
      const { uFlood, uSpotAt } = developer.uniforms
      return Math.hypot((0.5 - uSpotAt.value.x) * camera.aspect, 1 - fromTop - uSpotAt.value.y) < uFlood.value * 1.15
    },
    /** Milliseconds per frame including the GPU, averaged. For development. */
    cost(score: Score, frames: number) {
      const gl = renderer.getContext()
      const pixel = new Uint8Array(4)
      const flush = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      this.render(score, 5, 0.016, 1)
      flush()
      const from = performance.now()
      for (let i = 0; i < frames; i++) {
        this.render(score, 5 + i * 0.016, 0.016, 1)
        flush()
      }
      return { ms: (performance.now() - from) / frames, size: [canvas.width, canvas.height] }
    },
    point(x: number, y: number) {
      push = Math.min(0.34, push + Math.hypot(x - pointer.x, y - pointer.y) * 0.9)
      pointer.set(x, y)
      touched = true
    },
    render(score: Score, time: number, dt: number, count: number) {
      const k = 1 - Math.exp(-dt * 5)
      follow.lerp(pointer, k)
      push *= Math.exp(-dt * 2.2)
      const t = calm ? time * 0.3 : time

      place(score, t)

      const u = events.uniforms
      let to = 1
      for (let i = 1; i < SCENES.length; i++) if (score.enter[i] > 0) to = i
      const a = SCENES[to - 1]
      const b = SCENES[to]
      // Smaller pictures pack the same events tighter, so each one is drawn finer.
      const fine = portrait ? 0.72 : 1
      const dim = portrait ? 0.34 : 1
      // The whole patient holds the same counts in a fifth of the area.
      const far = span(score.local[1], 0.52, 0.86)
      const flat = u.uCollapse.value
      const tune = (s: (typeof SCENES)[number]) => {
        if (s.kind === 'body') return [s.size * fine * lerp(1, 0.8, far), s.gain * lerp(0.9, 0.42, far)]
        if (s.kind === 'phantom') return [s.size * fine * lerp(0.85, 1, flat), s.gain * lerp(0.42, 1, flat)]
        return [s.size * fine, s.gain * (s.kind === 'word' ? dim : 1)]
      }
      const [sizeA, gainA] = tune(a)
      const [sizeB, gainB] = tune(b)
      events.set('A', a.kind, matrices[to - 1], sizeA, gainA)
      events.set('B', b.kind, matrices[to], sizeB, gainB)
      u.uMix.value = score.enter[to]
      u.uChaos.value = calm ? 0 : 1
      u.uTime.value = t
      u.uCount.value = count
      u.uPointer.value.set(touched ? follow.x * halfWidth : Math.sin(t * 0.4) * halfWidth * 0.5, touched ? follow.y * halfHeight : Math.cos(t * 0.3) * 0.9)
      u.uPush.value = calm ? 0 : push
      gammaCamera.shadow.uniforms.uTime.value = t

      const d = developer.uniforms
      d.uTime.value = t
      spot.copy(source).applyMatrix4(matrices[2])
      xrayDepth.value = 10
      spot.project(camera)
      d.uSpotAt.value.set(spot.x * 0.5 + 0.5, spot.y * 0.5 + 0.5)
      const heat = span(score.enter[2], 0.5, 1) * (1 - sat(score.enter[3] * 4))
      const flood = sat((score.local[2] - FLOOD_START) / (1 - FLOOD_START))
      d.uSpot.value = heat * (0.85 + 0.15 * Math.sin(t * 3.1)) * (1 + flood * 2)
      const flooding = flood > 0 && score.enter[3] <= 0
      d.uFlood.value = flooding ? flood * flood * (camera.aspect + 0.7) : 0
      d.uEdge.value = score.edge
      if (flooding) developer.setLuts('iron', 'sign')
      else developer.setLuts(score.above, score.below)

      if (canvas.clientWidth) developer.render(scene, camera)
    },
  }
}
