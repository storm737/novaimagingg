import { createRandom } from '../lib/random'

/**
 * One implicit brain, written twice: in GLSL for the live MRI slices and in JS
 * for sampling the hologram's particles. The formulas must stay identical, so
 * a slice taken by the scan plane is exactly the cross-section of the cloud.
 *
 * Signed distance: negative inside. Units: the brain is ~1.4 wide, ~1.65 long.
 */
export const BRAIN_GLSL = /* glsl */ `
float brainFold(vec3 p) {
  return sin(p.x * 11.0 + sin(p.z * 7.0) * 1.6)
       * sin(p.y * 12.0 + sin(p.x * 6.0) * 1.5)
       * sin(p.z * 10.0 + sin(p.y * 8.0) * 1.7);
}
float sdEllipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / k1;
}
float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float brainSmooth(vec3 p) {
  float cerebrum = sdEllipsoid(vec3(abs(p.x) - 0.35, p.y - 0.06, p.z), vec3(0.33, 0.5, 0.82));
  float cerebellum = sdEllipsoid(vec3(abs(p.x) - 0.2, p.y + 0.36, p.z + 0.52), vec3(0.26, 0.2, 0.26));
  float stem = sdCapsule(p, vec3(0.0, -0.2, -0.15), vec3(0.0, -0.8, -0.3), 0.1);
  return smin(smin(cerebrum, cerebellum, 0.05), stem, 0.08);
}
float brainSDF(vec3 p) {
  float cerebrum = sdEllipsoid(vec3(abs(p.x) - 0.35, p.y - 0.06, p.z), vec3(0.33, 0.5, 0.82)) + brainFold(p) * 0.03;
  float cerebellum = sdEllipsoid(vec3(abs(p.x) - 0.2, p.y + 0.36, p.z + 0.52), vec3(0.26, 0.2, 0.26)) + sin(p.y * 60.0) * 0.006;
  float stem = sdCapsule(p, vec3(0.0, -0.2, -0.15), vec3(0.0, -0.8, -0.3), 0.1);
  return smin(smin(cerebrum, cerebellum, 0.05), stem, 0.08);
}
float brainVentricles(vec3 p) {
  return sdEllipsoid(vec3(abs(p.x) - 0.09, p.y - 0.08, p.z + 0.02), vec3(0.05, 0.1, 0.32));
}
`

const fold = (x: number, y: number, z: number) =>
  Math.sin(x * 11 + Math.sin(z * 7) * 1.6) * Math.sin(y * 12 + Math.sin(x * 6) * 1.5) * Math.sin(z * 10 + Math.sin(y * 8) * 1.7)

// The JS twins below avoid Math.hypot and allocations: they run a few million
// times while the cloud is sampled.
function ellipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  const ax = x / rx
  const ay = y / ry
  const az = z / rz
  const bx = ax / rx
  const by = ay / ry
  const bz = az / rz
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az)
  return (k0 * (k0 - 1)) / Math.sqrt(bx * bx + by * by + bz * bz)
}

function capsule(x: number, y: number, z: number) {
  // a = (0, -0.2, -0.15), b = (0, -0.8, -0.3), r = 0.1
  const pay = y + 0.2
  const paz = z + 0.15
  const h = Math.min(1, Math.max(0, (pay * -0.6 + paz * -0.15) / 0.3825))
  const dy = pay + 0.6 * h
  const dz = paz + 0.15 * h
  return Math.sqrt(x * x + dy * dy + dz * dz) - 0.1
}

function smin(a: number, b: number, k: number) {
  const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (b - a)) / k))
  return b + (a - b) * h - k * h * (1 - h)
}

const cerebrumBase = (x: number, y: number, z: number) => ellipsoid(Math.abs(x) - 0.35, y - 0.06, z, 0.33, 0.5, 0.82)
const cerebellumBase = (x: number, y: number, z: number) => ellipsoid(Math.abs(x) - 0.2, y + 0.36, z + 0.52, 0.26, 0.2, 0.26)

export function brainSDF(x: number, y: number, z: number) {
  const cerebrum = cerebrumBase(x, y, z) + fold(x, y, z) * 0.03
  const cerebellum = cerebellumBase(x, y, z) + Math.sin(y * 60) * 0.006
  return smin(smin(cerebrum, cerebellum, 0.05), capsule(x, y, z), 0.08)
}

/** The envelope without folds. smin is 1-Lipschitz, so |brainSDF - brainSmooth| <= 0.03. */
function brainSmooth(x: number, y: number, z: number) {
  return smin(smin(cerebrumBase(x, y, z), cerebellumBase(x, y, z), 0.05), capsule(x, y, z), 0.08)
}

export interface BrainCloud {
  positions: Float32Array
  scatter: Float32Array
  seeds: Float32Array
  surface: Float32Array
  /** 0 in a sulcus, 1 on a gyrus crest; draws the folds onto the cloud. */
  ridge: Float32Array
  count: number
}

const CORTEX = 0.011
const FOLD_BOUND = 0.031

/**
 * Rejection-samples the field: most points sit on the cortex (|d| small), a
 * sparse few fill the volume. Each also gets a far-flung start position for
 * the intro, where the cloud condenses out of drifting dust.
 *
 * Candidates are screened with the fold-free envelope first; the full field
 * (and its sines) is only evaluated where the bound says a hit is possible.
 */
export function sampleBrain(count: number, seed = 7): BrainCloud {
  const rng = createRandom(seed)
  const positions = new Float32Array(count * 3)
  const scatter = new Float32Array(count * 3)
  const seeds = new Float32Array(count)
  const surface = new Float32Array(count)
  const ridge = new Float32Array(count)

  let n = 0
  for (let guard = 0; n < count && guard < count * 80; guard++) {
    const x = rng.range(-0.72, 0.72)
    const y = rng.range(-0.92, 0.62)
    const z = rng.range(-0.9, 0.9)
    const envelope = brainSmooth(x, y, z)

    let onCortex = false
    let inVolume = false
    if (Math.abs(envelope) < CORTEX + FOLD_BOUND) {
      const d = brainSDF(x, y, z)
      onCortex = Math.abs(d) < CORTEX
      inVolume = !onCortex && d < -0.03 && rng.next() < 0.01
    } else if (envelope < 0 && rng.next() < 0.01) {
      inVolume = envelope < -0.03 - FOLD_BOUND || brainSDF(x, y, z) < -0.03
    }
    if (!onCortex && !inVolume) continue

    const i3 = n * 3
    positions[i3] = x
    positions[i3 + 1] = y
    positions[i3 + 2] = z
    const a = rng.range(0, Math.PI * 2)
    const u = rng.range(-1, 1)
    const r = rng.range(2.5, 6.5)
    const s = Math.sqrt(1 - u * u)
    scatter[i3] = r * s * Math.cos(a)
    scatter[i3 + 1] = r * u * 0.6
    scatter[i3 + 2] = r * s * Math.sin(a) - 1
    seeds[n] = rng.next()
    surface[n] = onCortex ? 1 : 0
    ridge[n] = 0.5 + 0.5 * fold(x, y, z)
    n++
  }

  return {
    positions: positions.slice(0, n * 3),
    scatter: scatter.slice(0, n * 3),
    seeds: seeds.slice(0, n),
    surface: surface.slice(0, n),
    ridge: ridge.slice(0, n),
    count: n,
  }
}
