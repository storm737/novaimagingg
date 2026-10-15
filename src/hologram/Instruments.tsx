import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, DoubleSide, ShaderMaterial } from 'three'
import type { Placement, Vec3 } from './layout'
import { beat, HOLO, pulse, sceneTime } from './shared'

const vertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
void main() { vUv = uv; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`

function useHoloMaterial(fragmentShader: string, extra: Record<string, { value: unknown }> = {}) {
  return useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: vertex,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uReveal: { value: 0 }, uColor: { value: HOLO.ice }, ...extra },
      }),
    [fragmentShader],
  )
}

/**
 * Monitor-style trace: a write head sweeps left to right, the line it leaves
 * fades with age, and a short blank gap runs just ahead of it.
 */
const ecgFragment = /* glsl */ `
uniform float uTime;
uniform float uReveal;
uniform vec3 uColor;
varying vec2 vUv;

float g(float x, float c, float w) { float u = (x - c) / w; return exp(-u * u); }
float beatShape(float ph) {
  return 0.09 * g(ph, 0.16, 0.03) - 0.1 * g(ph, 0.36, 0.012) + 0.85 * g(ph, 0.39, 0.012)
       - 0.24 * g(ph, 0.42, 0.012) + 0.2 * g(ph, 0.66, 0.05);
}

void main() {
  float x = vUv.x;
  float period = 0.31;
  float y = 0.4 + beatShape(fract(x / period)) * 0.62;
  float dist = abs(vUv.y - y);
  float slope = fwidth(y) + fwidth(vUv.y);
  float line = 1.0 - smoothstep(0.0, slope * 1.2 + 0.006, dist);
  float halo = exp(-dist * 60.0) * 0.35;

  float head = fract(uTime * 0.22);
  float age = fract(head - x);
  float written = exp(-age * 3.2) * step(0.025, age);
  float tu = (x - head) / 0.006;
  float tip = exp(-tu * tu) * exp(-dist * 40.0) * 2.0;

  float grid = (step(fract(x * 40.0), 0.04) + step(fract(vUv.y * 9.0), 0.08)) * 0.05;
  float edge = step(vUv.x, uReveal);
  float v = ((line + halo) * written + tip + grid) * edge;
  gl_FragColor = vec4(uColor * v, v);
}
`

/** The ECG strip along the bottom-left. */
export function EcgStrip({ position, rotation, scale = 1 }: Placement) {
  const material = useHoloMaterial(ecgFragment)
  useFrame(({ clock }) => {
    material.uniforms.uTime.value = sceneTime(clock)
    material.uniforms.uReveal.value = beat(sceneTime(clock), 3.4, 1.2)
  })
  return (
    <mesh position={position} rotation={rotation} scale={scale} material={material}>
      <planeGeometry args={[1.7, 0.36]} />
    </mesh>
  )
}

/** Thin bar meters that breathe with the pulse; abstract, no figures. */
const barsFragment = /* glsl */ `
uniform float uTime;
uniform float uReveal;
uniform float uPulseAge;
uniform vec3 uColor;
varying vec2 vUv;
float hash(float n) { return fract(sin(n * 91.7) * 43758.5); }
void main() {
  float n = 14.0;
  float i = floor(vUv.x * n);
  float inBar = step(0.25, fract(vUv.x * n)) * step(fract(vUv.x * n), 0.75);
  float level = 0.25 + 0.55 * (0.5 + 0.5 * sin(uTime * (0.6 + hash(i) * 1.4) + hash(i + 7.0) * 6.28));
  level += exp(-max(uPulseAge, 0.0) * 2.5) * step(0.0, uPulseAge) * 0.3 * hash(i + 3.0);
  level *= step(i / n, uReveal);
  float bar = inBar * step(vUv.y, level);
  float cap = inBar * (1.0 - smoothstep(0.0, 0.02, abs(vUv.y - level))) * 1.5;
  float base = (1.0 - smoothstep(0.0, 0.015, vUv.y)) * 0.5 * step(vUv.x, uReveal);
  float v = bar * 0.35 + cap + base;
  gl_FragColor = vec4(uColor * v, v);
}
`

export function BarMeter({ position, rotation }: Placement) {
  const material = useHoloMaterial(barsFragment, { uPulseAge: { value: -1 } })
  useFrame(({ clock }) => {
    const t = sceneTime(clock)
    material.uniforms.uTime.value = t
    material.uniforms.uReveal.value = beat(t, 3.8, 1)
    material.uniforms.uPulseAge.value = t - pulse.time
  })
  return (
    <mesh position={position} rotation={rotation} material={material}>
      <planeGeometry args={[0.75, 0.32]} />
    </mesh>
  )
}

/**
 * The emitter under the hologram, standing in for the palm in the reference:
 * a turning dial on the "floor" and a soft cone of light rising from it.
 */
const discFragment = /* glsl */ `
uniform float uTime;
uniform float uReveal;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float aa = fwidth(r);
  float a = fract(atan(p.y, p.x + 1e-5) / 6.2831853 + uTime * 0.05);
  float rings = (1.0 - smoothstep(0.0, aa * 1.5, abs(r - 0.95))) * 0.9
              + (1.0 - smoothstep(0.0, aa * 1.5, abs(r - 0.7))) * step(fract(a * 36.0), 0.5) * 0.6
              + (1.0 - smoothstep(0.0, aa * 2.0, abs(r - 0.4))) * 0.5;
  float core = exp(-r * 6.0) * 1.4;
  float v = clamp((rings + core) * uReveal, 0.0, 4.0);
  gl_FragColor = vec4(uColor * v, min(v, 1.0));
}
`

const coneFragment = /* glsl */ `
uniform float uTime;
uniform float uReveal;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float y = clamp(1.0 - vUv.y, 0.0, 1.0);
  float fade = y * sqrt(y);
  float edge = sqrt(abs(sin(vUv.x * 3.14159265)));
  float stripes = 0.75 + 0.25 * sin(vUv.y * 90.0 - uTime * 4.0);
  float v = clamp(fade * stripes * 0.16 * uReveal * (0.6 + 0.4 * edge), 0.0, 1.0);
  gl_FragColor = vec4(uColor * v, v);
}
`

/** Sits under the hologram whose centre is `brain`. */
export function Projector({ brain }: { brain: Vec3 }) {
  const disc = useHoloMaterial(discFragment)
  const cone = useHoloMaterial(coneFragment)
  useFrame(({ clock }) => {
    const t = sceneTime(clock)
    const reveal = beat(t, 0, 1.4)
    for (const m of [disc, cone]) {
      m.uniforms.uTime.value = t
      m.uniforms.uReveal.value = reveal
    }
  })
  const [x, y, z] = brain
  return (
    <group position={[x, y - 1.44, z]}>
      <mesh rotation-x={-Math.PI / 2} material={disc}>
        <circleGeometry args={[0.55, 96]} />
      </mesh>
      <mesh position-y={0.5} material={cone}>
        <cylinderGeometry args={[1.05, 0.3, 1, 64, 1, true]} />
      </mesh>
    </group>
  )
}
