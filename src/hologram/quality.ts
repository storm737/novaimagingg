/**
 * Two budgets, picked once at load. Phones and small/low-core machines get a
 * lighter cloud (fewer, slightly larger points so it reads just as dense), a
 * lower resolution ceiling and no MSAA.
 *
 * Resolution starts conservative and the runtime monitor in <HologramApp>
 * walks it between `minDpr` and `maxDpr` to hold the frame rate; if it keeps
 * struggling, MSAA and chromatic aberration are dropped as well.
 */
export interface Quality {
  tier: 'high' | 'low'
  points: number
  /** Point size and opacity compensation for the cloud's density. */
  pointScale: number
  startDpr: number
  maxDpr: number
  minDpr: number
  msaa: number
  aberration: boolean
  /** Mip levels of the bloom blur; fewer is cheaper and slightly tighter. */
  bloomLevels: number
}

export function detectQuality(): Quality {
  const coarse = window.matchMedia('(pointer: coarse)').matches
  const small = Math.min(window.screen.width, window.screen.height) < 820
  const cores = navigator.hardwareConcurrency ?? 8
  const low = coarse || small || cores <= 4
  const device = window.devicePixelRatio || 1

  return low
    ? {
        tier: 'low',
        points: 26000,
        pointScale: 1.35,
        startDpr: Math.min(device, 1.25),
        maxDpr: Math.min(device, 1.5),
        minDpr: 0.75,
        msaa: 0,
        aberration: false,
        bloomLevels: 5,
      }
    : {
        tier: 'high',
        points: 60000,
        pointScale: 1,
        startDpr: Math.min(device, 1.5),
        maxDpr: Math.min(device, 1.75),
        minDpr: 1,
        msaa: 2,
        aberration: true,
        bloomLevels: 7,
      }
}
