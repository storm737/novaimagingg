import * as THREE from 'three'

/**
 * Colour maps. The stage renders counts, not colour; one of these turns counts
 * into the picture, the way a nuclear medicine workstation does. Position 0 is
 * an empty pixel, so it is also the page background.
 */
type Stop = [at: number, hex: string]

export const LUTS = {
  /** Inverse grey on blue-tinted film base. */
  film: { ink: '#06121c', stops: [[0, '#d3e4ed'], [0.3, '#93b6c9'], [0.65, '#34596e'], [1, '#06121c']] },
  /** Hot iron. Its value at IRON_FLOOD equals the background of `sign`. */
  iron: {
    ink: '#fff3da',
    stops: [[0, '#070509'], [0.2, '#35091c'], [0.42, '#9c1710'], [0.64, '#ee5409'], [0.86, '#ffc20a'], [1, '#fff8e2']],
  },
  /** Radiation-sign yellow and black. */
  sign: { ink: '#140700', stops: [[0, '#ffc20a'], [0.3, '#e28a00'], [0.62, '#742b00'], [1, '#140700']] },
  cold: { ink: '#e9f6ff', stops: [[0, '#020812'], [0.3, '#06305c'], [0.6, '#1583b8'], [0.85, '#a6e3ee'], [1, '#ffffff']] },
  spectrum: {
    ink: '#ffffff',
    stops: [[0, '#0b0620'], [0.2, '#2b1a8f'], [0.4, '#0f8fae'], [0.58, '#2fb457'], [0.76, '#f3d21b'], [0.9, '#ec3b1a'], [1, '#ffffff']],
  },
} satisfies Record<string, { ink: string; stops: Stop[] }>

export type LutName = keyof typeof LUTS
export const LUT_NAMES = Object.keys(LUTS) as LutName[]
export const IRON_FLOOD = 0.86

export const lutBackground = (name: LutName) => LUTS[name].stops[0][1] as string

export const lutGradient = (name: LutName) =>
  `linear-gradient(90deg, ${LUTS[name].stops.map(([at, hex]) => `${hex} ${Number(at) * 100}%`).join(', ')})`

const WIDTH = 256

export function createLutTexture() {
  const data = new Uint8Array(WIDTH * LUT_NAMES.length * 4)
  const a = new THREE.Color()
  const b = new THREE.Color()
  LUT_NAMES.forEach((name, row) => {
    const stops = LUTS[name].stops as Stop[]
    for (let x = 0; x < WIDTH; x++) {
      const t = x / (WIDTH - 1)
      let i = 0
      while (i < stops.length - 2 && t > stops[i + 1][0]) i++
      const [t0, c0] = stops[i]
      const [t1, c1] = stops[i + 1]
      // Kept in display space on purpose: colour maps are defined in it.
      a.setStyle(c0, THREE.LinearSRGBColorSpace).lerp(b.setStyle(c1, THREE.LinearSRGBColorSpace), (t - t0) / (t1 - t0))
      data.set([a.r * 255, a.g * 255, a.b * 255, 255].map(Math.round), (row * WIDTH + x) * 4)
    }
  })
  const texture = new THREE.DataTexture(data, WIDTH, LUT_NAMES.length)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}
