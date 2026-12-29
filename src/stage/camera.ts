import * as THREE from 'three'
import { createRandom } from './random'
import { ADDITIVE, xray, xrayInstanced } from './xray'

/**
 * A handheld coded-aperture gamma camera, modelled on the outside of M3D's RAVIN CAM
 * (22 x 20 x 25.5 cm). The inside is illustrative. One unit is 10 cm; +z faces the source.
 */
export const MASK_CELLS = 13
export const MASK_SIZE = 1.56
export const DETECTOR_SIZE = 1.04
export const MASK_Z = 0.98
export const DETECTOR_Z = 0.1

/** Modified uniformly redundant array: the hole pattern real coded apertures use. */
export function maskPattern() {
  const p = MASK_CELLS
  const residues = new Set(Array.from({ length: p - 1 }, (_, i) => ((i + 1) * (i + 1)) % p))
  const sign = (i: number) => (residues.has(i) ? 1 : -1)
  return Array.from({ length: p * p }, (_, n) => {
    const i = Math.floor(n / p)
    const j = n % p
    if (i === 0) return 0
    if (j === 0) return 1
    return sign(i) * sign(j) === 1 ? 1 : 0
  })
}

export function createMaskTexture() {
  const texture = new THREE.DataTexture(new Uint8Array(maskPattern().map((v) => v * 255)), MASK_CELLS, MASK_CELLS, THREE.RedFormat)
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  return texture
}

/** Skins a run of rounded-square cross-sections along z, with both ends capped. */
function loft(stations: [z: number, halfWidth: number, halfHeight: number, lift: number][], squareness = 4.2, segments = 72) {
  const positions: number[] = []
  const index: number[] = []
  for (const [z, w, h, lift] of stations)
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2
      const c = Math.cos(a)
      const s = Math.sin(a)
      positions.push(
        Math.sign(c) * Math.pow(Math.abs(c), 2 / squareness) * w,
        Math.sign(s) * Math.pow(Math.abs(s), 2 / squareness) * h + lift,
        z,
      )
    }
  for (let k = 0; k < stations.length - 1; k++)
    for (let i = 0; i < segments; i++) {
      const a = k * segments + i
      const b = k * segments + ((i + 1) % segments)
      index.push(a, a + segments, b, b, a + segments, b + segments)
    }
  const cap = (k: number, flip: boolean) => {
    const centre = positions.length / 3
    positions.push(0, stations[k][3], stations[k][0])
    for (let i = 0; i < segments; i++) {
      const a = k * segments + i
      const b = k * segments + ((i + 1) % segments)
      if (flip) index.push(centre, b, a)
      else index.push(centre, a, b)
    }
  }
  // Stations run front (+z) to back, so the winding below faces outwards.
  cap(0, false)
  cap(stations.length - 1, true)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

/** A tube whose end rings are pinched shut; thickness only adds up on closed surfaces. */
function closedTube(curve: THREE.Curve<THREE.Vector3>, segments: number, radius: number, sides: number) {
  const geometry = new THREE.TubeGeometry(curve, segments, radius, sides)
  const position = geometry.attributes.position
  for (const [ring, t] of [[0, 0], [segments, 1]]) {
    const end = curve.getPointAt(t)
    for (let i = 0; i <= sides; i++) position.setXYZ(ring * (sides + 1) + i, end.x, end.y, end.z)
  }
  return geometry
}

const detectorVertex = /* glsl */ `
precision highp float;
in vec3 position;
uniform mat4 modelViewMatrix, projectionMatrix;
out vec2 vAt;
void main() {
  vAt = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

/** The mask's shadow as the source casts it on the crystals, with counting noise. */
const detectorFragment = /* glsl */ `
precision highp float;
in vec2 vAt;
uniform sampler2D uMask;
uniform vec3 uSource;
uniform float uMaskZ, uDetectorZ, uTime, uVisible;
out vec4 outCounts;
float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
void main() {
  float t = (uMaskZ - uSource.z) / (uDetectorZ - uSource.z);
  vec2 cell = (mix(uSource.xy, vAt, t) / ${MASK_SIZE.toFixed(3)} + 0.5) * ${MASK_CELLS.toFixed(1)};
  vec2 c = fract(cell) - 0.5;
  float inside = step(0.0, min(cell.x, cell.y)) * step(max(cell.x, cell.y), ${MASK_CELLS.toFixed(1)});
  float open = texelFetch(uMask, ivec2(cell), 0).r * inside * smoothstep(0.5, 0.4, max(abs(c.x), abs(c.y)));
  float noise = hash(vec3(floor(vAt * 90.0) + 200.0, floor(uTime * 9.0)));
  outCounts = vec4((open * (0.5 + noise) + 0.05) * 1.15 * uVisible, 0.0, 0.0, 0.0);
}`

export function createGammaCamera(mask: THREE.Texture, source: THREE.Vector3) {
  const r = createRandom(77)
  const group = new THREE.Group()
  const housing = new THREE.Group()
  const face = new THREE.Group()
  const aperture = new THREE.Group()
  const detector = new THREE.Group()
  const electronics = new THREE.Group()
  group.add(housing, face, aperture, detector, electronics)

  const place = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => {
    o.position.set(x, y, z)
    return o
  }
  const box = (w: number, h: number, d: number, mu: number, edge = 0.25) => xray(new THREE.BoxGeometry(w, h, d), mu, edge)

  // Housing: outside skin minus the cavity.
  const body: [number, number, number, number][] = [
    [1.08, 0.97, 1.04, 0], [0.7, 0.98, 1.05, 0], [0.2, 0.97, 1.03, 0], [-0.3, 0.95, 0.99, -0.01], [-0.75, 0.91, 0.9, -0.03],
    [-1.05, 0.85, 0.78, -0.06], [-1.22, 0.77, 0.66, -0.09], [-1.31, 0.64, 0.52, -0.12], [-1.35, 0.42, 0.34, -0.13],
  ]
  housing.add(xray(loft(body), 0.4, 0.75))
  housing.add(xray(loft(body.map(([z, w, h, l]) => [z * 0.965, w - 0.045, h - 0.045, l])), -0.4, 0.25))
  const handle = new THREE.CatmullRomCurve3(
    [[0, 0.95, 0.85], [0, 1.2, 0.62], [0, 1.27, 0.1], [0, 1.2, -0.45], [0, 0.9, -0.85]].map((p) => new THREE.Vector3(...p)),
  )
  housing.add(xray(closedTube(handle, 48, 0.1, 18), 0.5, 0.6))
  for (const x of [-0.55, 0.55])
    for (const z of [-0.65, 0.65])
      housing.add(place(xray(new THREE.CylinderGeometry(0.13, 0.085, 0.26, 24), 0.6, 0.5), x, -1.1, z))

  // Grey front plate with the optical camera window.
  face.add(xray(loft([[1.3, 0.93, 1.0, 0], [1.27, 0.99, 1.06, 0], [1.12, 1.0, 1.07, 0], [1.08, 0.98, 1.05, 0]]), 0.5, 0.75))
  const lens = (x: number, radius: number) => {
    const m = place(xray(new THREE.CylinderGeometry(radius, radius, 0.16, 28), 2.2, 0.5), x, 0.86, 1.22)
    m.rotation.x = Math.PI / 2
    return m
  }
  face.add(lens(-0.14, 0.05), lens(0, 0.065), lens(0.14, 0.05), place(box(0.52, 0.17, 0.08, 0.8), 0, 0.86, 1.14))

  // Tungsten aperture: one block per closed cell, plus a frame.
  const cell = MASK_SIZE / MASK_CELLS
  const closed = maskPattern().flatMap((open, n) => (open ? [] : [n]))
  const blocks = xrayInstanced(new THREE.BoxGeometry(cell * 0.96, cell * 0.96, 0.07), closed.length, 5.5, 0.22)
  const matrix = new THREE.Matrix4()
  closed.forEach((n, k) => {
    const y = Math.floor(n / MASK_CELLS)
    const x = n % MASK_CELLS
    blocks.setMatrixAt(k, matrix.makeTranslation((x + 0.5) * cell - MASK_SIZE / 2, (y + 0.5) * cell - MASK_SIZE / 2, 0))
  })
  aperture.add(blocks)
  for (const s of [-1, 1]) {
    aperture.add(place(box(MASK_SIZE + 0.16, 0.06, 0.1, 2.2), 0, s * (MASK_SIZE / 2 + 0.05), 0))
    aperture.add(place(box(0.06, MASK_SIZE + 0.04, 0.1, 2.2), s * (MASK_SIZE / 2 + 0.05), 0, 0))
  }
  aperture.position.z = MASK_Z

  // CZT crystals, two by two.
  const crystal = DETECTOR_SIZE / 2
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      detector.add(place(box(crystal - 0.03, crystal - 0.03, 0.22, 1.3, 0.5), (x * crystal) / 2, (y * crystal) / 2, -0.12))
  detector.add(place(box(DETECTOR_SIZE + 0.14, DETECTOR_SIZE + 0.14, 0.04, 1.1), 0, 0, -0.29))
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(DETECTOR_SIZE, DETECTOR_SIZE),
    new THREE.RawShaderMaterial({
      ...ADDITIVE,
      side: THREE.DoubleSide,
      vertexShader: detectorVertex,
      fragmentShader: detectorFragment,
      uniforms: {
        uMask: { value: mask },
        uSource: { value: source },
        uMaskZ: { value: MASK_Z },
        uDetectorZ: { value: DETECTOR_Z },
        uTime: { value: 0 },
        uVisible: { value: 1 },
      },
    }),
  )
  shadow.frustumCulled = false
  detector.add(shadow)
  detector.position.z = DETECTOR_Z

  // Boards, chips, cells and screws give the x-ray something to find.
  for (const z of [-0.42, -0.62]) electronics.add(place(box(1.3, 1.3, 0.025, 1.5, 0.3), 0, 0, z))
  const chips = xrayInstanced(new THREE.BoxGeometry(1, 1, 1), 90, 3.2, 0.1)
  for (let i = 0; i < 90; i++) {
    const big = r.next() < 0.14
    const w = big ? r.range(0.14, 0.24) : r.range(0.025, 0.07)
    const h = big ? w : r.range(0.025, 0.09)
    matrix.makeScale(w, h, 0.05).setPosition(r.range(-0.58, 0.58), r.range(-0.58, 0.58), r.next() < 0.5 ? -0.38 : -0.58)
    chips.setMatrixAt(i, matrix)
  }
  const cells = xrayInstanced(new THREE.CylinderGeometry(0.09, 0.09, 0.62, 24), 6, 1.5, 0.35)
  const upright = new THREE.Matrix4().makeRotationZ(Math.PI / 2)
  for (let i = 0; i < 6; i++)
    cells.setMatrixAt(i, matrix.copy(upright).setPosition(i % 2 ? 0.33 : -0.33, -0.42 + Math.floor(i / 2) * 0.21, -0.88))
  const screws = xrayInstanced(new THREE.CylinderGeometry(0.03, 0.03, 0.24, 10), 8, 4, 0.2)
  const forward = new THREE.Matrix4().makeRotationX(Math.PI / 2)
  for (let i = 0; i < 8; i++)
    screws.setMatrixAt(i, matrix.copy(forward).setPosition(i % 2 ? 0.74 : -0.74, [0.78, -0.78, 0.26, -0.26][i >> 1], i < 4 ? -0.3 : -0.55))
  electronics.add(chips, cells, screws)

  return {
    group,
    shadow: shadow.material as THREE.RawShaderMaterial,
    /** Slides the assembly apart along its axis. Returns where the mask and crystals ended up. */
    open(amount: number) {
      face.position.z = amount * 1.15
      aperture.position.z = MASK_Z + amount * 0.62
      detector.position.z = DETECTOR_Z
      housing.position.z = -amount * 1.35
      electronics.position.z = -amount * 0.55
      return { mask: aperture.position.z, detector: detector.position.z }
    },
  }
}
