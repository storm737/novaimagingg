import * as THREE from 'three'
import { PHANTOM, RODS, SPHERES, SPHERE_Y } from './phantomShape'
import { xray, xrayInstanced } from './xray'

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
