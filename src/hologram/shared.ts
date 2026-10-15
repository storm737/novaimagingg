import { Color } from 'three'

export const HOLO = {
  ice: new Color('#8fd2ff'),
  scan: new Color('#e8f6ff'),
  deep: new Color('#2f7dff'),
  warm: new Color('#ffb36e'),
  void: '#01040b',
} as const

export const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t)
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3)
export const easeInOutCubic = (t: number) => {
  const x = clamp01(t)
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

/** 0→1 progress of an intro beat that starts at `start` seconds and lasts `duration`. */
export const beat = (time: number, start: number, duration: number) => clamp01((time - start) / duration)

/** Second at which the intro has finished building; the scan starts here. */
export const INTRO_END = 4.8

/**
 * Height of the scan plane in brain space, sweeping crown to brainstem and back.
 * Shared by the hologram, the scan sheet and the axial panel so they stay in lockstep.
 */
export function scanHeight(time: number) {
  const t = Math.max(0, time - INTRO_END)
  return 0.62 - 1.42 * (0.5 - 0.5 * Math.cos((t / 7) * Math.PI * 2))
}

/** A "neural pulse": fired automatically and on click, read by every layer. */
export const pulse = { time: -100 }
export const firePulse = (time: number) => {
  pulse.time = time
}

/**
 * The scene's own clock. It stays at 0 while the loader is up and starts
 * counting from the moment the loader lets go, so the intro is never spent
 * behind it. Every animation reads time through `sceneTime`.
 */
export const timeline = {
  origin: null as number | null,
  /** Set by `startTimeline`; the next frame stamps `origin`. */
  pending: false,
  /** The brain cloud has arrived from its worker and is in the scene. */
  brainReady: false,
}

export const sceneTime = (clock: { elapsedTime: number }) =>
  timeline.origin === null ? 0 : clock.elapsedTime - timeline.origin

export const startTimeline = () => {
  timeline.pending = true
}
