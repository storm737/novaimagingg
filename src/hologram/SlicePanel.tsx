import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, DoubleSide, Group, ShaderMaterial } from 'three'
import { BRAIN_GLSL } from './brainField'
import { beat, HOLO, scanHeight, sceneTime } from './shared'

export type SliceMode = 'axial' | 'sagittal' | 'coronal'
const MODE_INDEX: Record<SliceMode, number> = { axial: 0, sagittal: 1, coronal: 2 }

const vertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`

/**
 * A live MRI slice: the brain field is evaluated on this panel's plane and
 * shaded the way a T1 image reads — bright white matter, grey cortex, dark
 * fluid in the sulci and ventricles, a bright bony rim around it all.
 */
const fragment = /* glsl */ `
uniform float uTime;
uniform float uSlice;
uniform float uReveal;
uniform int uMode;
uniform vec3 uColor;
varying vec2 vUv;

${BRAIN_GLSL}

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float box(vec2 p, vec2 size, float w) {
  vec2 d = abs(p) - size;
  float outside = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  return 1.0 - smoothstep(0.0, w, abs(outside));
}

void main() {
  vec2 uv = vUv * 2.0 - 1.0;
  vec3 p;
  if (uMode == 0) p = vec3(uv.x * 0.95, uSlice, -uv.y * 1.05);
  else if (uMode == 1) p = vec3(uSlice, uv.y * 1.0 - 0.12, -uv.x * 1.05);
  else p = vec3(uv.x * 0.95, uv.y * 1.0 - 0.12, uSlice);

  float d = brainSDF(p);
  float smoothD = brainSmooth(p);
  float fold = brainFold(p);

  // Kept well under the bloom threshold so tissue contrast survives; only the skull rim glows.
  float intensity = 0.0;
  // Skull and scalp follow the smooth envelope, not the folds.
  intensity += (1.0 - smoothstep(0.0, 0.01, abs(smoothD - 0.085))) * 0.55;
  intensity += (1.0 - smoothstep(0.0, 0.02, abs(smoothD - 0.13))) * 0.08;
  // Cortex and white matter.
  float inside = 1.0 - smoothstep(-0.004, 0.004, d);
  float white = 1.0 - smoothstep(-0.075, -0.05, d);
  intensity += inside * mix(0.14 + fold * 0.06, 0.32, white);
  // Fluid: ventricles go dark.
  intensity *= mix(0.12, 1.0, smoothstep(-0.005, 0.01, brainVentricles(p)));

  // Film of a real scan: grain, a rolling refresh bar, faint raster.
  intensity += (hash(vUv * 480.0 + floor(uTime * 24.0)) - 0.5) * 0.09 * step(0.02, intensity);
  float ru = (fract(vUv.y - uTime * 0.35) - 0.5) / 0.04;
  float roll = exp(-ru * ru) * 0.08;
  float raster = 0.92 + 0.08 * sin(vUv.y * 420.0);

  // Frame: hairline border, heavier corner brackets.
  vec2 q = vUv * 2.0 - 1.0;
  float frame = box(q, vec2(0.985), 0.008) * 0.35;
  vec2 c = abs(q);
  float corners = step(0.86, max(c.x, c.y)) * step(0.86, min(c.x, c.y) + 0.12) * box(q, vec2(0.985), 0.018);
  float backdrop = 0.05;

  // Power-on: rows light from the top with a stutter.
  float flicker = step(hash(vec2(floor(uTime * 26.0), 3.0)), 0.85 + uReveal * 0.15);
  float rows = step(1.0 - vUv.y, uReveal * 1.1);
  float on = rows * mix(flicker, 1.0, step(1.0, uReveal));

  float v = max((intensity * raster + roll + backdrop) * on, 0.0);
  float lines = (frame + corners) * on;
  gl_FragColor = vec4(uColor * v + uColor * lines * 1.4, max(v, lines));
}
`

interface Props {
  mode: SliceMode
  position: [number, number, number]
  rotation?: [number, number, number]
  size?: number
  /** Second at which the panel powers on. */
  delay: number
}

/** Where each panel slices. Axial follows the scan sheet through the hologram. */
function slicePosition(mode: SliceMode, time: number) {
  if (mode === 'axial') return scanHeight(time)
  if (mode === 'sagittal') return Math.sin(time * 0.31) * 0.55
  return Math.sin(time * 0.23 + 1.3) * 0.7
}

export function SlicePanel({ mode, position, rotation = [0, 0, 0], size = 0.78, delay }: Props) {
  const group = useRef<Group>(null)
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uSlice: { value: 0 },
          uReveal: { value: 0 },
          uMode: { value: MODE_INDEX[mode] },
          uColor: { value: HOLO.ice },
        },
      }),
    [mode],
  )

  useFrame(({ clock }) => {
    const t = sceneTime(clock)
    material.uniforms.uTime.value = t
    material.uniforms.uSlice.value = slicePosition(mode, t)
    material.uniforms.uReveal.value = beat(t, delay, 0.9)
    if (group.current) group.current.position.y = position[1] + Math.sin(t * 0.6 + delay * 3) * 0.025
  })

  return (
    <group ref={group} position={position} rotation={rotation}>
      <mesh material={material}>
        <planeGeometry args={[size, size]} />
      </mesh>
    </group>
  )
}
