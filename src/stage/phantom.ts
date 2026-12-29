import * as THREE from 'three'
import type { Random } from './random'
import { xray, xrayInstanced } from './xray'

/**
 * SPECT accreditation phantom, to the published dimensions of the one Diagnomatic
 * sells: 209.6 x 184 mm, six wedges of cold rods from 4.8 to 12.7 mm, and six cold
 * spheres from 9.5 to 31.8 mm. One unit is 100 mm.
 */
export const PHANTOM = { radius: 1.048, height: 1.84, rodTop: 0.88 }

const ROD_DIAMETERS = [0.127, 0.048, 0.064, 0.079, 0.095, 0.111]
const SPHERE_DIAMETERS = [0.318, 0.095, 0.127, 0.159, 0.191, 0.254]
const SPHERE_Y = 1.3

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

const SPHERES = SPHERE_DIAMETERS.map((d, i) => {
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

export function createPhantom() {
  const group = new THREE.Group()
  const shell = new THREE.Group()
  const insert = new THREE.Group()
  group.add(shell, insert)

  const { radius: R, height: H } = PHANTOM
  const at = (mesh: THREE.Object3D, x: number, y: number, z: number) => {
    mesh.position.set(x, y - H / 2, z)
    return mesh
  }
  const cylinder = (r: number, h: number, mu: number, edge = 0.5, seg = 96) =>
    xray(new THREE.CylinderGeometry(r, r, h, seg, 1), mu, edge)

  // Wall: the outer cylinder minus its bore.
  shell.add(at(cylinder(R + 0.035, H, 0.55, 0.9), 0, H / 2, 0))
  shell.add(at(cylinder(R - 0.02, H - 0.06, -0.55, 0.45), 0, H / 2, 0))
  shell.add(at(cylinder(R + 0.12, 0.1, 0.3, 0.7), 0, H + 0.05, 0))
  shell.add(at(cylinder(R + 0.07, 0.05, 0.3, 0.6), 0, -0.02, 0))
  shell.add(at(cylinder(0.17, 0.12, 0.6, 0.7, 48), 0, H + 0.15, 0))
  shell.add(at(cylinder(0.1, 0.12, -0.5, 0.5, 48), 0, H + 0.15, 0))

  const screws = 12
  const matrix = new THREE.Matrix4()
  const screw = xrayInstanced(new THREE.CylinderGeometry(0.03, 0.03, 0.26, 12), screws, 2.4, 0.4)
  const cap = xrayInstanced(new THREE.CylinderGeometry(0.055, 0.055, 0.07, 12), screws, 1.6, 0.4)
  for (let i = 0; i < screws; i++) {
    const a = (i / screws) * Math.PI * 2
    const x = Math.cos(a) * (R + 0.07)
    const z = Math.sin(a) * (R + 0.07)
    screw.setMatrixAt(i, matrix.makeTranslation(x, H / 2, z))
    cap.setMatrixAt(i, matrix.makeTranslation(x, H / 2 + 0.13, z))
  }
  shell.add(screw, cap)

  const rods = xrayInstanced(new THREE.CylinderGeometry(1, 1, PHANTOM.rodTop, 20, 1), RODS.length, 0.85, 0.32)
  RODS.forEach((rod, i) => {
    matrix.makeScale(rod.radius, 1, rod.radius).setPosition(rod.x, PHANTOM.rodTop / 2 - H / 2, rod.z)
    rods.setMatrixAt(i, matrix)
  })
  insert.add(rods, at(cylinder(R - 0.03, 0.03, 0.6, 0.4), 0, PHANTOM.rodTop, 0))

  for (const s of SPHERES) {
    insert.add(at(xray(new THREE.SphereGeometry(s.radius, 40, 28), 1.5, 0.6), s.x, SPHERE_Y, s.z))
    insert.add(at(cylinder(0.014, SPHERE_Y - PHANTOM.rodTop, 1.4, 0.4, 10), s.x, (SPHERE_Y + PHANTOM.rodTop) / 2, s.z))
  }
  return { group, shell, insert }
}
