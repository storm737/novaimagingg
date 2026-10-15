import type { SliceMode } from './SlicePanel'

export type Vec3 = [number, number, number]

export interface Placement {
  position: Vec3
  rotation?: Vec3
  scale?: number
}

export interface Layout {
  portrait: boolean
  brain: Vec3
  hudScale: number
  panels: { mode: SliceMode; position: Vec3; rotation: Vec3; size: number; delay: number }[]
  dna: Placement
  ecg: Placement
  bars?: Placement
  scanner: Placement
  /** The region (in the z = 0 plane) the camera must keep in frame. */
  frame: { x: number; y: number; width: number; height: number }
}

/** Widescreen: hologram left, instruments right, scanner behind on the right, as in the reference. */
const landscape: Layout = {
  portrait: false,
  brain: [-0.55, 0.12, 0],
  hudScale: 1,
  panels: [
    { mode: 'axial', position: [0.62, 0.62, 0.35], rotation: [0, -0.32, 0], size: 0.74, delay: 3.2 },
    { mode: 'sagittal', position: [1.05, -0.05, 0.15], rotation: [0, -0.4, 0], size: 0.66, delay: 3.55 },
    { mode: 'coronal', position: [0.68, -0.7, 0.45], rotation: [0, -0.3, 0], size: 0.58, delay: 3.9 },
  ],
  dna: { position: [-0.9, 1.32, -1.4], rotation: [0, 0.22, 0.12] },
  ecg: { position: [-1.55, -1.02, 0.55], rotation: [0, 0.28, 0] },
  bars: { position: [0.32, 1.22, -0.7], rotation: [0, -0.25, 0] },
  scanner: { position: [3, -0.6, -7], rotation: [0, 0.3, 0], scale: 1.35 },
  frame: { x: -0.35, y: 0.1, width: 4.2, height: 3 },
}

/**
 * Phone, upright: everything stacks on one axis. DNA across the top, the
 * hologram in the middle with the scanner's warm bore glowing behind it like
 * a halo, the three slices in a row underneath, the trace at the bottom.
 */
const portrait: Layout = {
  portrait: true,
  brain: [0, 0.55, 0],
  hudScale: 0.82,
  panels: [
    { mode: 'axial', position: [-0.66, -1.42, 0.35], rotation: [0, 0.18, 0], size: 0.56, delay: 3.2 },
    { mode: 'sagittal', position: [0, -1.47, 0.35], rotation: [0, 0, 0], size: 0.56, delay: 3.45 },
    { mode: 'coronal', position: [0.66, -1.42, 0.35], rotation: [0, -0.18, 0], size: 0.56, delay: 3.7 },
  ],
  dna: { position: [0, 2.15, -1], rotation: [0, 0, 0.06], scale: 0.8 },
  ecg: { position: [0, -2.2, 0.4], rotation: [0, 0, 0], scale: 0.95 },
  // Turned around so the table runs away from the viewer and the rear mouth of the bore faces out.
  scanner: { position: [0, -0.45, -7], rotation: [0, Math.PI, 0], scale: 1.3 },
  frame: { x: 0, y: -0.25, width: 2.9, height: 5.6 },
}

export const getLayout = (aspect: number): Layout => (aspect < 0.8 ? portrait : landscape)
