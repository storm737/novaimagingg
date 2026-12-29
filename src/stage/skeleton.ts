import type { Random } from './random'

/**
 * A whole-body bone scan as a point distribution.
 * Units are centimetres on a 175 cm adult: x is lateral, y is height, z is anterior.
 */
type P = [number, number, number]
interface Source {
  /** Relative number of counts. */
  counts: number
  /** Brightness of each count. */
  glow: number
  sample: (r: Random) => P
}

const mirror = (side: number, [x, y, z]: P): P => [x * side, y, z]

function curvePoint(points: P[], t: number): P {
  const f = Math.min(t, 0.9999) * (points.length - 1)
  const i = Math.floor(f)
  const u = f - i
  const p0 = points[Math.max(i - 1, 0)]
  const p1 = points[i]
  const p2 = points[i + 1]
  const p3 = points[Math.min(i + 2, points.length - 1)]
  return [0, 1, 2].map(
    (k) =>
      0.5 *
      (2 * p1[k] +
        (p2[k] - p0[k]) * u +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u +
        (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * u * u * u),
  ) as P
}

const length = (points: P[]) => {
  let sum = 0
  for (let i = 1; i < points.length; i++)
    sum += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1], points[i][2] - points[i - 1][2])
  return sum
}

/** A rod of bone. Counts sit near its surface, so shafts read as hollow. */
const bone = (points: P[], radius: number, density = 1, glow = 1): Source => ({
  counts: length(points) * radius * density * 1.5,
  glow,
  sample: (r) => {
    const [x, y, z] = curvePoint(points, r.next())
    const a = r.next() * Math.PI * 2
    const b = Math.acos(2 * r.next() - 1)
    const d = radius * (0.72 + 0.3 * r.next())
    return [x + Math.sin(b) * Math.cos(a) * d, y + Math.cos(b) * d, z + Math.sin(b) * Math.sin(a) * d]
  },
})

const blob = (centre: P, radii: P, counts: number, glow = 1): Source => ({
  counts,
  glow,
  sample: (r) => [
    centre[0] + r.gauss() * radii[0] * 0.5,
    centre[1] + r.gauss() * radii[1] * 0.5,
    centre[2] + r.gauss() * radii[2] * 0.5,
  ],
})

/** Triangular plate, brighter along its edges. */
const plate = (a: P, b: P, c: P, counts: number): Source => ({
  counts,
  glow: 0.8,
  sample: (r) => {
    let u = r.next()
    let v = r.next()
    if (u + v > 1) [u, v] = [1 - u, 1 - v]
    if (r.next() < 0.6) {
      const edge = r.next()
      if (edge < 0.34) u = 0
      else if (edge < 0.67) v = 0
      else v = 1 - u
    }
    return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * u + (c[k] - a[k]) * v + r.gauss() * 0.35) as P
  },
})

function skull(): Source {
  const centre: P = [0, 164, 0]
  const radii: P = [7.6, 10.8, 9.6]
  return {
    counts: 620,
    glow: 0.85,
    sample: (r) => {
      for (;;) {
        const a = r.next() * Math.PI * 2
        const c = 2 * r.next() - 1
        const s = Math.sqrt(1 - c * c)
        const d = 1 + r.gauss() * 0.025
        const p: P = [
          centre[0] + Math.cos(a) * s * radii[0] * d,
          centre[1] + c * radii[1] * d,
          centre[2] + Math.sin(a) * s * radii[2] * d,
        ]
        const nearOrbit = p[2] > 3 && Math.hypot(Math.abs(p[0]) - 3.3, (p[1] - 161.5) * 1.1) < 2.3
        const nearNose = p[2] > 3 && Math.hypot(p[0] * 1.5, p[1] - 157.2) < 1.7
        // The vault is open below: jaw and neck are separate bones.
        if (p[1] < 156 && r.next() < 0.75) continue
        if (nearOrbit || nearNose) continue
        return p
      }
    },
  }
}

function spine(out: Source[]) {
  const vertebra = (y: number, z: number, width: number, height: number, counts: number) => {
    out.push(blob([0, y, z], [width, height, width * 0.85], counts, 1.1))
    out.push(blob([0, y - 0.6, z - width * 1.25], [0.8, height * 0.9, 1.6], counts * 0.25))
    for (const side of [-1, 1]) out.push(blob([side * width * 1.15, y, z - 1.4], [1.3, 0.6, 0.7], counts * 0.16))
  }
  for (let i = 0; i < 7; i++) vertebra(152 - i * 1.55, -1.5 - Math.sin((i / 6) * Math.PI) * -0.9, 1.7, 0.75, 34)
  for (let i = 0; i < 12; i++) {
    const t = i / 11
    vertebra(141 - i * 2.5, -3.2 - Math.sin(t * Math.PI) * 3, 1.75 + t * 0.55, 1.15, 52 + t * 24)
  }
  for (let i = 0; i < 5; i++) {
    const t = i / 4
    vertebra(110.5 - i * 3.5, -3.4 + Math.sin(t * Math.PI) * 1.6, 2.5 + t * 0.3, 1.5, 96)
  }
  out.push(bone([[0, 94, -4], [0, 90, -6.2], [0, 86, -7]], 2.6, 1.5))
  out.push(bone([[0, 86, -7], [0, 83, -5.6]], 1, 1))
}

function ribs(out: Source[]) {
  const width = [7, 9.8, 11.8, 13, 13.8, 14.3, 14.5, 14.5, 14, 13, 11.5, 9.5]
  const sweep = [150, 156, 160, 162, 162, 160, 156, 150, 143, 135, 105, 80]
  for (let i = 0; i < 12; i++) {
    const y0 = 141 - i * 2.5
    const drop = 6 + Math.min(i, 7) * 0.95
    const depth = 7.4 + Math.min(i, 6) * 0.45
    const end = (sweep[i] * Math.PI) / 180
    for (const side of [-1, 1]) {
      const points: P[] = []
      for (let k = 0; k <= 9; k++) {
        const a = 0.2 + (end - 0.2) * (k / 9)
        points.push([side * Math.sin(a) * width[i], y0 + 0.8 - drop * Math.pow(a / Math.PI, 1.25), 1.2 - Math.cos(a) * depth])
      }
      out.push(bone(points, 0.62, 1.15, 0.9))
      // Costochondral end: a real bone scan shows these as faint beads.
      const tip = points[points.length - 1]
      if (i < 10) out.push(blob(tip, [0.9, 0.9, 0.9], 9, 1.2))
    }
  }
  out.push(bone([[0, 137.5, 7.4], [0, 130, 8.8], [0, 121.5, 9.2]], 1.5, 1.7))
}

function limbs(out: Source[]) {
  for (const s of [-1, 1]) {
    const m = (p: P) => mirror(s, p)
    // Shoulder girdle
    out.push(bone([m([1.8, 138.5, 7]), m([6.5, 140.2, 6]), m([12, 142, 1.5]), m([17, 143, -1.5])], 0.8, 1.5))
    out.push(plate(m([16, 140.5, -4]), m([7, 138.5, -8.2]), m([9.5, 123.5, -8.8]), 120))
    out.push(bone([m([7.5, 136, -9]), m([13, 140, -7.5]), m([18, 143.4, -3])], 0.75, 1.4))
    // Arm
    out.push(blob(m([18.6, 139.8, -2]), [2.6, 2.7, 2.6], 95, 1.2))
    out.push(bone([m([19.4, 138, -2]), m([21, 124, -2.6]), m([22.2, 110.5, -2.6])], 1.25, 0.85))
    out.push(blob(m([22.4, 109.4, -2.6]), [3, 1.7, 1.7], 46))
    out.push(bone([m([21.4, 108.5, -3]), m([22.6, 97, -1.4]), m([24.4, 84.5, 0.6])], 0.75, 1))
    out.push(bone([m([23.6, 107.8, -2.2]), m([25.4, 97, 0]), m([26.8, 84.5, 1.8])], 0.75, 1))
    out.push(blob(m([25.8, 82, 1.4]), [2.4, 1.6, 1.3], 46, 1.1))
    for (let f = 0; f < 5; f++) {
      const spread = (f - 1.7) * 1.35
      const reach = [9, 15, 17, 16, 13][4 - f]
      out.push(
        bone(
          [m([25.8 + spread * 0.55, 80.6, 1.6]), m([26.2 + spread, 80 - reach * 0.5, 2.6]), m([26 + spread * 1.12, 80 - reach, 3.4])],
          0.42,
          1.4,
        ),
      )
      out.push(blob(m([26.2 + spread, 80 - reach * 0.5, 2.6]), [0.7, 0.6, 0.6], 7))
    }
    // Pelvis
    const crest: P[] = [m([4.6, 96, -6.5]), m([9, 103, -5]), m([14, 102, 0]), m([14.6, 96.5, 5])]
    const hip = m([9.6, 88.5, 0.5])
    out.push(bone(crest, 0.95, 1.7))
    out.push({
      counts: 260,
      glow: 0.75,
      sample: (r) => {
        const c = curvePoint(crest, r.next())
        const t = Math.pow(r.next(), 0.75) * 0.92
        return [0, 1, 2].map((k) => c[k] + (hip[k] - c[k]) * t + r.gauss() * 0.4) as P
      },
    })
    out.push(blob(m([4.8, 94, -6]), [1.4, 4.4, 1.6], 90, 1.25))
    out.push(bone([hip, m([5.5, 86.5, 4.5]), m([1.2, 84, 5.6])], 1.05, 1.3))
    out.push(bone([hip, m([7.4, 81, -1.5]), m([5.6, 77.6, -0.5]), m([1.6, 81.5, 4.8])], 1.1, 1.3))
    // Leg
    out.push(blob(m([9.8, 88.3, 0.5]), [2.7, 2.7, 2.6], 95, 1.2))
    out.push(bone([m([10.4, 88, 0.4]), m([15, 84.5, -0.8])], 1.5, 1.4))
    out.push(blob(m([15.8, 85.6, -1]), [2, 2.6, 2], 52))
    out.push(bone([m([15.4, 84, -0.8]), m([13.6, 67, 1.4]), m([9.8, 50.5, 0.4])], 1.4, 0.8))
    out.push(blob(m([9.4, 47.8, 0.2]), [4.4, 2.5, 3], 150, 1.2))
    out.push(blob(m([9.4, 49.5, 5]), [2, 2, 1], 34))
    out.push(blob(m([9.2, 43.6, 0]), [4.3, 1.8, 2.8], 120, 1.2))
    out.push(bone([m([9, 42.5, 0.4]), m([8.6, 26, 0.6]), m([8.2, 8.5, -1])], 1.3, 0.85))
    out.push(bone([m([12.6, 41, -1.8]), m([11.8, 25, -2]), m([10.8, 6.5, -1.8])], 0.55, 0.95))
    out.push(blob(m([8.6, 6.6, -1]), [3, 1.9, 2.4], 80, 1.2))
    out.push(blob(m([8.8, 3, -5]), [2.2, 2.6, 3.4], 64))
    for (let t = 0; t < 5; t++)
      out.push(bone([m([7.8 + t * 0.9, 4.2, 1.5]), m([7 + t * 1.5, 2, 9]), m([6.9 + t * 1.6, 1, 15 - t * 0.9])], 0.5, 1.2))
    // Tracer leaves through the kidneys, so they show too.
    out.push(blob(m([6.4, 111, -6]), [2.6, 4.8, 2], 80, 0.7))
  }
  out.push(bone([[-6.2, 158.5, 0.5], [-5.4, 153.4, 4], [0, 150.8, 8.6], [5.4, 153.4, 4], [6.2, 158.5, 0.5]], 0.95, 1.7))
  out.push(bone([[-3.4, 155, 5.4], [0, 154.2, 8.6], [3.4, 155, 5.4]], 0.8, 2))
  out.push(bone([[-6.4, 159.4, 5], [-3.4, 158.4, 8]], 0.7, 1.4), bone([[6.4, 159.4, 5], [3.4, 158.4, 8]], 0.7, 1.4))
  out.push(blob([0, 88, 2.4], [3, 2.7, 2.6], 130, 1.1))
}

function tissue(out: Source[]) {
  const haze = (points: P[], radius: number, counts: number) =>
    out.push({
      counts,
      glow: 0.35,
      sample: (r) => {
        const [x, y, z] = curvePoint(points, r.next())
        return [x + r.gauss() * radius, y + r.gauss() * radius * 0.5, z + r.gauss() * radius * 0.6]
      },
    })
  haze([[0, 142, -1], [0, 118, 0], [0, 86, 0]], 7, 340)
  for (const s of [-1, 1]) {
    haze([[s * 12, 84, 0], [s * 9.4, 48, 0], [s * 9, 8, -1]], 2.8, 150)
    haze([[s * 20, 138, -2], [s * 22, 110, -2], [s * 26, 82, 1]], 2, 80)
  }
}

export const BODY_HEIGHT = 175

/** Fills `out` (x, y, z, glow) with points centred on mid-height, in centimetres. */
export function fillSkeleton(out: Float32Array, r: Random) {
  const sources: Source[] = [skull()]
  spine(sources)
  ribs(sources)
  limbs(sources)
  tissue(sources)

  const cumulative: number[] = []
  let total = 0
  for (const s of sources) cumulative.push((total += s.counts))

  for (let i = 0; i < out.length; i += 4) {
    const pick = r.next() * total
    let lo = 0
    let hi = cumulative.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (cumulative[mid] < pick) lo = mid + 1
      else hi = mid
    }
    const p = sources[lo].sample(r)
    out[i] = p[0]
    out[i + 1] = p[1] - BODY_HEIGHT / 2
    out[i + 2] = p[2]
    out[i + 3] = sources[lo].glow
  }
}
