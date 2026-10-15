import { BoxGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, TorusGeometry, type BufferGeometry } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { arcPanel, mergeAll, roundedProfile, type Corner } from './scannerGeometry'
import { HOLO } from './shared'

const deg = (d: number) => (d * Math.PI) / 180
const SEAM = deg(0.45)

/**
 * The scanner in the background: exterior only, since nothing inside it is
 * ever seen. Bore along +Z, centred on the origin, bed toward +Z. Every
 * surface sharing a material is merged, so the whole machine is five draw calls.
 */
export function buildScanner(): { model: Group; glow: MeshStandardMaterial } {
  const white: BufferGeometry[] = []
  const graphite: BufferGeometry[] = []

  // Barrel: eight panels with hairline seams, the two under the belly in graphite.
  const barrel = roundedProfile(
    [
      [1.3, -0.8],
      [1.36, -0.8],
      [1.36, 0.8],
      [1.3, 0.8],
    ],
    0.012,
  )
  for (let i = 0; i < 8; i++) {
    const panel = arcPanel(barrel, i * deg(45) + SEAM, deg(45) - SEAM * 2, 20)
    ;(i === 0 || i === 7 ? graphite : white).push(panel)
  }

  // End fascias (white, split left/right) and the lip funnelling into the bore (graphite, top/bottom).
  const fascia = roundedProfile(
    [
      [0.86, 0.8],
      [1.36, 0.8],
      [1.36, 1.02, 0.1],
      [0.86, 1.02],
    ],
    0.01,
    6,
  )
  const lip: Corner[] = [
    [0.64, 0.8],
    [0.86, 0.8],
    [0.86, 1.04],
    [0.8, 1.04],
    [0.64, 0.88],
  ]
  const lipProfile = roundedProfile(lip, 0.008)
  for (const flip of [0, Math.PI]) {
    white.push(arcPanel(fascia, SEAM, Math.PI - SEAM * 2, 48).rotateY(flip))
    white.push(arcPanel(fascia, Math.PI + SEAM, Math.PI - SEAM * 2, 48).rotateY(flip))
    graphite.push(arcPanel(lipProfile, Math.PI / 2 + SEAM, Math.PI - SEAM * 2, 48).rotateY(flip))
    graphite.push(arcPanel(lipProfile, Math.PI * 1.5 + SEAM, Math.PI - SEAM * 2, 48).rotateY(flip))
  }

  // Cradle feet and the table pedestal.
  for (const x of [-0.78, 0.78]) graphite.push(new RoundedBoxGeometry(0.46, 0.42, 1.7, 3, 0.04).translate(x, -1.25, 0))
  graphite.push(new RoundedBoxGeometry(0.6, 1, 2.5, 3, 0.05).translate(0, -0.96, 2.36))

  const liner = new CylinderGeometry(0.62, 0.62, 2, 64, 1, true).rotateX(Math.PI / 2)

  // Light strips along the bore ceiling and a ring at each mouth.
  const R = 0.612
  const lights = mergeAll([
    ...[-38, 38].map((a) => new BoxGeometry(0.03, 0.008, 1.84).translate(0, R, 0).rotateZ(deg(-a))),
    ...[-0.94, 0.94].map((z) => new TorusGeometry(R, 0.006, 6, 96).translate(0, 0, z)),
  ])

  const table = mergeAll([
    new RoundedBoxGeometry(0.5, 0.05, 3, 3, 0.02).translate(0, -0.425, 1),
    new RoundedBoxGeometry(0.42, 0.03, 2.5, 3, 0.014).translate(0, -0.385, 0.95),
  ])

  const glow = new MeshStandardMaterial({ color: '#000000', emissive: HOLO.warm, emissiveIntensity: 0 })
  const model = new Group()
  model.add(
    new Mesh(mergeAll(white), new MeshStandardMaterial({ color: '#e3e6ec', roughness: 0.5, side: DoubleSide })),
    new Mesh(mergeAll(graphite), new MeshStandardMaterial({ color: '#1b1d22', roughness: 0.55, metalness: 0.2, side: DoubleSide })),
    new Mesh(liner, new MeshStandardMaterial({ color: '#0d0f14', roughness: 0.42, metalness: 0.35, side: DoubleSide })),
    new Mesh(lights, glow),
    new Mesh(table, new MeshStandardMaterial({ color: '#15171b', roughness: 0.35, metalness: 0.3 })),
  )
  return { model, glow }
}
