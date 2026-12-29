import * as THREE from 'three'
import { createGammaCamera, createMaskTexture } from './camera'
import { createDeveloper } from './develop'
import { createEvents, TEX_WIDTH, type Kind } from './events'
import type { LutName } from './luts'
import { createPhantom } from './phantom'
import { requestShapes } from './shapes'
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
  /** False while the visitor has picked a colour map: the overexposure swaps maps, so it is skipped. */
  flood: boolean
  /** A jump between scenes in progress. */
  cut: { expose: number; from: LutName; to: LutName; dissolve: number } | null
}

const SCENES: { kind: Kind; size: number; gain: number }[] = [
  { kind: 'word', size: 2.5, gain: 0.8 },
  { kind: 'body', size: 2.3, gain: 0.5 },
  { kind: 'photons', size: 2.5, gain: 0.85 },
  { kind: 'phantom', size: 2.4, gain: 0.5 },
  { kind: 'word', size: 2.5, gain: 0.8 },
]
const FLOOD_START = 0.75

const sat = (x: number) => Math.min(1, Math.max(0, x))
const span = (x: number, a: number, b: number) => {
  const t = sat((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export async function createStage(canvas: HTMLCanvasElement, calm: boolean) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' })
  renderer.autoClear = false
  renderer.setClearColor(0x000000, 0)
  // Half-float targets need this to be renderable; every WebGL2 phone in use has one of the two.
  renderer.extensions.get('EXT_color_buffer_float') ?? renderer.extensions.get('EXT_color_buffer_half_float')

  const phone = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4
  const rows = phone ? 150 : 320
  const maxPixel = phone ? 1.6 : 1.75

  const computed = await requestShapes(TEX_WIDTH * rows)

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60)
  camera.position.z = 10
  camera.updateMatrixWorld()
  const halfHeight = Math.tan((35 * Math.PI) / 360) * 10

  const scene = new THREE.Scene()
  scene.matrixWorldAutoUpdate = false
  const mask = createMaskTexture()
  const source = new THREE.Vector3(0, 0, 4)
  const events = createEvents(rows, computed, mask, source)
  const gammaCamera = createGammaCamera(mask, source)
  const phantom = createPhantom()
  scene.add(gammaCamera.group, phantom.group, events.points)
  const developer = createDeveloper(renderer, phone ? 2 : 4)

  let halfWidth = halfHeight
  let portrait = false
  let short = false
  let scale = 1
  let applied = ''
  /** Brightness per event, so a picture looks the same whatever its size and event count. */
  const exposure = { word: 1, figure: 1 }

  function resize() {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (!width || !height) return
    const pixel = Math.min(devicePixelRatio, maxPixel) * scale
    // Phone toolbars fire resize events while scrolling. Reallocating for those would flicker.
    const wanted = [width, height, pixel].join()
    if (wanted === applied) return
    applied = wanted
    renderer.setPixelRatio(pixel)
    renderer.setSize(width, height, false)
    developer.setSize(canvas.width, canvas.height, pixel)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    halfWidth = halfHeight * camera.aspect
    portrait = camera.aspect < 0.85
    short = !portrait && height < 500
    const crowd = rows / 320
    const clamp = (x: number) => Math.min(1.7, Math.max(0.2, x))
    const letters = (width * (portrait ? 0.9 : short ? 0.76 : 0.91)) / 1165
    exposure.word = clamp((letters * letters) / crowd / (portrait ? 0.52 : 1))
    const tall = height / (portrait ? 812 : 720)
    exposure.figure = clamp(Math.pow((tall * tall * (portrait ? 0.47 : 1)) / crowd, 0.8))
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
  const drift = new THREE.Vector2()
  let push = 0
  // How firmly the visitor holds the source, 0 to 1. It wanders on its own when let go.
  let grip = 0
  let held = false

  function place(score: Score, time: number) {
    const { enter, local } = score
    const px = follow.x * grip
    const py = follow.y * grip

    // Name
    const wordWidth = halfWidth * 2 * (portrait ? 0.9 : short ? 0.76 : 0.91)
    compose(matrices[0], 0, (portrait ? 0.35 : 0.62) + enter[1] * 1.2, enter[1] * 2, -py * 0.05, px * 0.07, 0, wordWidth)
    compose(matrices[4], 0, portrait ? 1.0 : short ? 0.62 : 1.05, 0, -py * 0.05, px * 0.07, 0, wordWidth)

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
      halfWidth * (portrait ? 0.32 : short ? 0.52 : lerp(0.34, 0.42, opened)),
      portrait ? 0.35 : short ? 0.3 : 0.55,
      0,
      // On a phone the axis runs up and to the left, which keeps the source on screen.
      portrait ? -0.62 : 0.2 - span(q, 0, 0.8) * 0.12,
      portrait ? lerp(-0.85, -0.5, span(q, 0.05, 0.7)) : lerp(-1.25, -0.72, span(q, 0.05, 0.7)),
      0,
      size,
    )
    const wander = 1 - grip * 0.75
    source.set(
      px * 1.3 + Math.sin(time * 0.43) * 0.55 * wander,
      py * 1.1 + Math.cos(time * 0.31) * 0.42 * wander,
      portrait ? 4.2 : short ? 3.7 : 5,
    )

    // Phantom: fill it, turn it, read it from above.
    const f = local[3]
    const turn = span(f, 0.36, 0.66)
    const phantomSize = portrait
      ? lerp(Math.min(halfWidth * 0.66, 1.25), Math.min(halfWidth * 0.86, 1.6), turn)
      : lerp(1.62, Math.min(2.62, halfWidth * 0.5), turn) * (short ? 0.82 : 1)
    compose(
      matrices[3],
      portrait ? 0 : lerp(halfWidth * 0.34, halfWidth * 0.44, turn),
      portrait ? 0.95 : short ? -0.32 : 0,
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

  const setScale = (next: number) => {
    scale = next
    resize()
  }

  const stage = {
    resize,
    get scale() {
      return scale
    },
    /** Internal resolution relative to the screen. Clears the canvas, so call it before drawing. */
    setScale,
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
      if (held) push = Math.min(0.34, push + Math.hypot(x - pointer.x, y - pointer.y) * 0.9)
      pointer.set(x, y)
      if (grip < 0.02) follow.copy(pointer)
      held = true
    },
    release() {
      held = false
    },
    render(score: Score, time: number, dt: number, count: number) {
      const k = 1 - Math.exp(-dt * 5)
      follow.lerp(pointer, k)
      push *= Math.exp(-dt * 2.2)
      grip += ((held ? 1 : 0) - grip) * (1 - Math.exp(-dt * (held ? 5 : 1.4)))
      const t = calm ? time * 0.3 : time

      place(score, t)

      const u = events.uniforms
      let to = 1
      for (let i = 1; i < SCENES.length; i++) if (score.enter[i] > 0) to = i
      const a = SCENES[to - 1]
      const b = SCENES[to]
      // Smaller pictures pack the same events tighter, so each one is drawn finer.
      const fine = portrait ? 0.72 : 1
      // The whole patient holds the same counts in a fifth of the area.
      const far = span(score.local[1], 0.52, 0.86)
      const flat = u.uCollapse.value
      const tune = (s: (typeof SCENES)[number]) => {
        if (s.kind === 'body') return [s.size * fine * lerp(1, 0.8, far), s.gain * lerp(0.9, 0.42, far) * exposure.figure]
        if (s.kind === 'phantom') return [s.size * fine * lerp(0.85, 1, flat), s.gain * lerp(0.42, 1, flat) * exposure.figure]
        return [s.size * fine, s.gain * (s.kind === 'word' ? exposure.word : Math.sqrt(exposure.figure))]
      }
      const [sizeA, gainA] = tune(a)
      const [sizeB, gainB] = tune(b)
      events.set('A', a.kind, matrices[to - 1], sizeA, gainA)
      events.set('B', b.kind, matrices[to], sizeB, gainB)
      u.uMix.value = score.enter[to]
      u.uChaos.value = calm ? 0 : 1
      u.uTime.value = t
      u.uCount.value = count
      drift.set(Math.sin(t * 0.4) * halfWidth * 0.5, Math.cos(t * 0.3) * 0.9)
      u.uPointer.value.set(lerp(drift.x, follow.x * halfWidth, grip), lerp(drift.y, follow.y * halfHeight, grip))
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
      const flooding = score.flood && !score.cut && flood > 0 && score.enter[3] <= 0
      d.uFlood.value = flooding ? Math.pow(flood, 1.7) * (camera.aspect + 0.7) : 0
      d.uEdge.value = score.edge
      d.uExpose.value = score.cut ? score.cut.expose : 1
      d.uDissolve.value = score.cut ? score.cut.dissolve : -1
      if (score.cut) developer.setLuts(score.cut.from, score.cut.to)
      else if (flooding) developer.setLuts('iron', 'sign')
      else developer.setLuts(score.above, score.below)

      if (canvas.clientWidth) developer.render(scene, camera)
    },
  }

  /**
   * Everything a scene needs is uploaded and compiled now, so nothing stalls the first
   * time it scrolls into view. The heaviest scene is then timed to pick a quality.
   */
  async function warm() {
    const at = (scene: number, local: number): Score => ({
      enter: SCENES.map((_, i) => (i <= scene ? 1 : 0)),
      local: SCENES.map((_, i) => (i < scene ? 1 : i === scene ? local : 0)),
      above: 'film', below: 'film', edge: -1, flood: false, cut: null,
    })
    for (const texture of events.textures) renderer.initTexture(texture)
    for (const [scene, local] of [[1, 0.5], [2, 0.5], [3, 0.2]]) {
      stage.render(at(scene, local), 1, 0, 0)
      await new Promise((next) => setTimeout(next, 0))
    }
    const budget = 10
    const heavy = at(2, 0.6)
    let { ms } = stage.cost(heavy, 3)
    if (ms > budget && !phone) {
      developer.setSamples(2)
      ms = stage.cost(heavy, 3).ms
    }
    if (ms > budget) setScale(Math.max(0.6, Math.sqrt(budget / ms)))
    if (ms > budget * 3) events.thin(0.6)
    push = 0
  }
  await warm()
  return stage
}
