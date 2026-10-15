import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, ShaderMaterial } from 'three'
import type { Vec3 } from './layout'
import { beat, HOLO, pulse, sceneTime } from './shared'

const vertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`

/**
 * Every ring is drawn analytically in polar space on one quad, so they stay
 * razor-thin at any zoom. Each draws on clockwise with its own delay.
 */
const fragment = /* glsl */ `
uniform float uTime;
uniform float uReveal;
uniform float uPulseAge;
uniform vec3 uColor;
uniform vec3 uAccent;
varying vec2 vUv;

#define TAU 6.2831853

float band(float r, float r0, float w, float aa) {
  return 1.0 - smoothstep(w - aa, w + aa, abs(r - r0));
}
float drawOn(float a01, float start) {
  return step(a01, clamp((uReveal - start) / 0.6, 0.0, 1.0));
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a01 = fract(atan(p.y, p.x) / TAU + 0.25);
  float aa = fwidth(r) * 0.75;
  float v = 0.0;
  float accent = 0.0;

  // 1 · hairline
  v += band(r, 0.6, 0.0015, aa) * 0.55 * drawOn(a01, 0.0);
  // 2 · graduated scale, a long tick every ten
  float minor = step(fract(a01 * 180.0), 0.14) * band(r, 0.665, 0.012, aa);
  float major = step(fract(a01 * 18.0), 0.012) * band(r, 0.672, 0.02, aa);
  v += max(minor * 0.45, major * 0.9) * drawOn(a01, 0.1);
  // 3 · segmented track, slowly turning
  float seg = step(fract((a01 + uTime * 0.012) * 24.0), 0.82);
  v += band(r, 0.76, 0.003, aa) * seg * 0.6 * drawOn(a01, 0.2);
  // 4 · three heavy arcs, counter-rotating
  float arcs = step(fract((a01 - uTime * 0.03) * 3.0), 0.18);
  accent += band(r, 0.82, 0.011, aa) * arcs * drawOn(a01, 0.3);
  // 5 · dotted outer ring
  v += band(r, 0.9, 0.0025, aa) * step(fract(a01 * 260.0), 0.35) * 0.35 * drawOn(a01, 0.4);
  // 6 · short bright marker riding the outer ring
  float marker = 1.0 - smoothstep(0.0, 0.012, abs(fract(a01 - uTime * 0.05) - 0.5));
  accent += band(r, 0.9, 0.006, aa) * marker * drawOn(a01, 0.5);

  // Radar wedge sweeping the annulus
  float wedge = pow(fract(a01 - uTime * 0.08), 8.0) * smoothstep(0.58, 0.62, r) * smoothstep(0.95, 0.88, r) * 0.22;
  v += wedge * step(1.0, uReveal);

  // Pulse ring expanding out of the brain
  float ring = band(r, 0.25 + uPulseAge * 0.55, 0.006 + uPulseAge * 0.01, aa * 3.0) * exp(-uPulseAge * 1.4) * step(0.0, uPulseAge);
  accent += ring * 1.5;

  vec3 color = uColor * v + uAccent * accent;
  gl_FragColor = vec4(color, max(v, accent));
}
`

/** The instrument dial behind the brain. */
export function HudRings({ position, scale = 1 }: { position: Vec3; scale?: number }) {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uReveal: { value: 0 },
          uPulseAge: { value: -1 },
          uColor: { value: HOLO.ice },
          uAccent: { value: HOLO.scan },
        },
      }),
    [],
  )

  useFrame(({ clock }) => {
    const t = sceneTime(clock)
    material.uniforms.uTime.value = t
    material.uniforms.uReveal.value = beat(t, 1.2, 2.6) * 1.5
    material.uniforms.uPulseAge.value = t - pulse.time
  })

  return (
    <mesh position={[position[0], position[1], position[2] - 0.7]} rotation={[0.05, 0.18, 0]} scale={scale} material={material}>
      <planeGeometry args={[3.3, 3.3]} />
    </mesh>
  )
}
