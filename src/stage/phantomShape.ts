import type { Random } from './random'

/**
 * SPECT accreditation phantom, to the published dimensions of the one Diagnomatic
 * sells: 209.6 x 184 mm, six wedges of cold rods from 4.8 to 12.7 mm, and six cold
 * spheres from 9.5 to 31.8 mm. One unit is 100 mm.
 */
export const PHANTOM = { radius: 1.048, height: 1.84, rodTop: 0.88 }

const ROD_DIAMETERS = [0.127, 0.048, 0.064, 0.079, 0.095, 0.111]
const SPHERE_DIAMETERS = [0.318, 0.095, 0.127, 0.159, 0.191, 0.254]
export const SPHERE_Y = 1.3

export interface Rod {
  x: number
  z: number
  radius: number
}

/** Each wedge is a triangular grid with a pitch of twice the rod diameter. */
export const RODS: Rod[] = ROD_DIAMETERS.flatMap((d, wedge) => {
  const rods: Rod[] = []
  const axis = (wedge / 6) * Math.PI * 2
  const pitch = d * 2
  const start = 0.11 + d * 0.7
  for (let row = 0; ; row++) {
    const along = start + row * pitch * 0.866
    if (along > PHANTOM.radius) break
    for (let j = 0; j <= row; j++) {
      const across = (j - row / 2) * pitch
      if (Math.hypot(along, across) + d / 2 > PHANTOM.radius - 0.035) continue
      rods.push({
        x: Math.cos(axis) * along - Math.sin(axis) * across,
        z: Math.sin(axis) * along + Math.cos(axis) * across,
        radius: d / 2,
      })
    }
  }
  return rods
})

export const SPHERES = SPHERE_DIAMETERS.map((d, i) => {
  const a = (i / 6) * Math.PI * 2 + 0.3
  return { x: Math.cos(a) * 0.6, z: Math.sin(a) * 0.6, radius: d / 2 }
})

/** Activity fills the water and is absent from every rod and sphere. Glow above 1 marks the rod section. */
export function fillPhantom(out: Float32Array, r: Random) {
  const rodShare = 0.72
  for (let i = 0; i < out.length; i += 4) {
    const inRods = r.next() < rodShare
    for (;;) {
      const a = r.next() * Math.PI * 2
      const d = Math.sqrt(r.next()) * (PHANTOM.radius - 0.03)
      const x = Math.cos(a) * d
      const z = Math.sin(a) * d
      const y = inRods ? r.range(0.03, PHANTOM.rodTop) : r.range(PHANTOM.rodTop, PHANTOM.height - 0.04)
      const blocked = inRods
        ? RODS.some((rod) => (rod.x - x) ** 2 + (rod.z - z) ** 2 < rod.radius ** 2)
        : SPHERES.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 + (SPHERE_Y - y) ** 2 < s.radius ** 2)
      if (blocked) continue
      out[i] = x
      out[i + 1] = y - PHANTOM.height / 2
      out[i + 2] = z
      out[i + 3] = inRods ? 2 : 1
      break
    }
  }
}
