import { BufferGeometry, LatheGeometry, Shape, ShapeGeometry, Vector2 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** A cross-section corner as (radius, z along the bore, optional bevel). */
export type Corner = [r: number, z: number, bevel?: number]

/**
 * Turns a polygon cross-section into a lathe profile with bevelled corners.
 * Support points either side of each arc keep the smooth normals flat across
 * faces, so only the edges roll over and catch light.
 *
 * Corners run: low-z face inner→outer, outer face upward, high-z face
 * outer→inner, inner face downward.
 */
export function roundedProfile(corners: Corner[], defaultBevel = 0.008, arcSteps = 3): Vector2[] {
  const n = corners.length
  const at = (i: number) => {
    const [r, z] = corners[(i + n) % n]
    return new Vector2(r, z)
  }

  const start = at(n - 1).lerp(at(0), 0.5)
  const points = [start]

  for (let i = 0; i < n; i++) {
    const corner = at(i)
    const dirIn = corner.clone().sub(at(i - 1))
    const dirOut = at(i + 1).sub(corner)
    const lenIn = dirIn.length()
    const lenOut = dirOut.length()
    dirIn.divideScalar(lenIn)
    dirOut.divideScalar(lenOut)

    const bevel = Math.min(corners[i][2] ?? defaultBevel, lenIn * 0.4, lenOut * 0.4)
    const a = corner.clone().addScaledVector(dirIn, -bevel)
    const b = corner.clone().addScaledVector(dirOut, bevel)

    points.push(corner.clone().addScaledVector(dirIn, -(bevel + Math.min(bevel * 0.5, lenIn * 0.08))))
    points.push(a)
    for (let s = 1; s <= arcSteps; s++) {
      const t = s / (arcSteps + 1)
      const u = 1 - t
      points.push(
        new Vector2(u * u * a.x + 2 * u * t * corner.x + t * t * b.x, u * u * a.y + 2 * u * t * corner.y + t * t * b.y),
      )
    }
    points.push(b)
    points.push(corner.clone().addScaledVector(dirOut, bevel + Math.min(bevel * 0.5, lenOut * 0.08)))
  }

  points.push(start.clone())
  return points
}

/**
 * A capped arc of a revolved profile: one solid shell panel, laid along Z.
 * phi = 0 points down (-Y), π/2 right (+X), π up (+Y).
 */
export function arcPanel(profile: Vector2[], phiStart: number, phiLength: number, segments = 24): BufferGeometry {
  const outline = new Shape(profile.slice(0, -1))
  const capAt = (phi: number) => new ShapeGeometry(outline).rotateY(phi - Math.PI / 2)

  return mergeGeometries([
    new LatheGeometry(profile, segments, phiStart, phiLength),
    capAt(phiStart),
    capAt(phiStart + phiLength),
  ]).rotateX(Math.PI / 2)
}

/** Merges geometries into one draw call, whatever mix of indexed/non-indexed they are. */
export function mergeAll(geometries: BufferGeometry[]): BufferGeometry {
  const flat = geometries.map((g) => (g.index ? g.toNonIndexed() : g))
  for (const g of flat) {
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name)
  }
  return mergeGeometries(flat)
}
