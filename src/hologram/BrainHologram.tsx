import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, ShaderMaterial } from 'three'
import type { BrainCloud } from './brainField'
import type { Vec3 } from './layout'
import { beat, HOLO, INTRO_END, pulse, scanHeight, sceneTime, timeline } from './shared'


const pointVertex = /* glsl */ `
attribute vec3 aScatter;
attribute float aSeed;
attribute float aSurface;
attribute float aRidge;
uniform float uTime;
uniform float uAssemble;
uniform float uScanY;
uniform float uScanOn;
uniform float uPulseAge;
uniform float uSize;
uniform float uPixelRatio;
uniform float uAlphaScale;
varying float vGlow;
varying float vScan;
varying float vAlpha;

void main() {
  // Each point condenses on its own schedule, so the cloud thickens rather than snaps.
  float k = clamp((uAssemble - aSeed * 0.45) / 0.55, 0.0, 1.0);
  k = k * k * k * (k * (k * 6.0 - 15.0) + 10.0);
  vec3 drift = vec3(sin(uTime * 0.3 + aSeed * 30.0), cos(uTime * 0.27 + aSeed * 21.0), sin(uTime * 0.21 + aSeed * 17.0)) * 0.25;
  vec3 p = mix(aScatter + drift, position, k);
  p += normalize(position + 1e-4) * sin(uTime * 2.3 + aSeed * 40.0) * 0.0035 * k;

  // Gaussians are squared by hand: pow() with a negative base is undefined in GLSL (NaN on D3D).
  float sd = (position.y - uScanY) / 0.018;
  float scan = exp(-sd * sd) * uScanOn;
  float trail = exp(-max(position.y - uScanY, 0.0) * 9.0) * step(uScanY, position.y) * 0.25 * uScanOn;
  float radius = length(position);
  float pd = (radius - uPulseAge * 1.3) / 0.07;
  float pulse = exp(-pd * pd) * step(0.0, uPulseAge) * exp(-uPulseAge * 0.9);
  float spark = step(0.9975, fract(aSeed * 137.0 + uTime * 0.17 + sin(aSeed * 53.0) * 0.5));

  vGlow = scan * 1.5 + trail + pulse * 2.0 + spark * 1.6;
  vScan = clamp(scan + pulse, 0.0, 1.0);
  float crest = aSurface > 0.5 ? mix(0.3, 1.0, smoothstep(0.35, 0.85, aRidge)) : 0.2;
  vAlpha = mix(0.22, 0.85 * crest, k) * uAlphaScale;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPixelRatio * (1.0 + vGlow * 0.5) / -mv.z;
}
`

const pointFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uScanColor;
varying float vGlow;
varying float vScan;
varying float vAlpha;

void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = pow(smoothstep(0.5, 0.0, d), 1.6);
  vec3 color = mix(uColor, uScanColor, vScan) * (0.55 + vGlow);
  gl_FragColor = vec4(color, a * vAlpha);
}
`

/** The laser sheet that sweeps through the hologram. */
const sheetFragment = /* glsl */ `
uniform float uOpacity;
uniform float uTime;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float aa = fwidth(r);
  float rim = 1.0 - smoothstep(0.0, aa * 2.0, abs(r - 0.97));
  float rings = (1.0 - smoothstep(0.0, aa * 1.5, abs(fract(r * 14.0) - 0.5) / 14.0)) * 0.12;
  float fill = (1.0 - r) * 0.18;
  float sweep = pow(fract(atan(p.y, p.x) / 6.2831853 - uTime * 0.25), 6.0) * 0.35 * smoothstep(1.0, 0.3, r);
  gl_FragColor = vec4(uColor, (rim * 0.9 + rings + fill + sweep) * uOpacity);
}
`

const sheetVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`

/**
 * ~70k points on an implicit brain surface. Intro: they condense out of
 * drifting dust. Then a scan sheet sweeps crown to stem, lighting the
 * cross-section it passes; pulses ripple outward from the centre.
 */
export function BrainHologram({ position, pointCount, pointScale }: { position: Vec3; pointCount: number; pointScale: number }) {
  const brain = useRef<Group>(null)
  const sheet = useRef<Group>(null)

  // Sampled in a worker; the cloud joins the intro while it is still loose dust.
  const [geometry, setGeometry] = useState<BufferGeometry | null>(null)
  useEffect(() => {
    const worker = new Worker(new URL('./brainWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: cloud }: MessageEvent<BrainCloud>) => {
      const g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(cloud.positions, 3))
      g.setAttribute('aScatter', new BufferAttribute(cloud.scatter, 3))
      g.setAttribute('aSeed', new BufferAttribute(cloud.seeds, 1))
      g.setAttribute('aSurface', new BufferAttribute(cloud.surface, 1))
      g.setAttribute('aRidge', new BufferAttribute(cloud.ridge, 1))
      setGeometry(g)
      worker.terminate()
    }
    worker.postMessage({ count: pointCount })
    return () => worker.terminate()
  }, [pointCount])
  useEffect(() => {
    timeline.brainReady = geometry !== null
    return () => geometry?.dispose()
  }, [geometry])

  const points = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: pointVertex,
        fragmentShader: pointFragment,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uAssemble: { value: 0 },
          uScanY: { value: 0 },
          uScanOn: { value: 0 },
          uPulseAge: { value: -1 },
          uSize: { value: 6.8 * pointScale },
          uAlphaScale: { value: pointScale > 1 ? 1.15 : 1 },
          uPixelRatio: { value: 1 },
          uColor: { value: HOLO.ice },
          uScanColor: { value: HOLO.scan },
        },
      }),
    [pointScale],
  )

  const sheetMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: sheetVertex,
        fragmentShader: sheetFragment,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 }, uColor: { value: HOLO.ice } },
      }),
    [],
  )

  const yaw = useRef(0)
  const pitch = useRef(0)

  useFrame(({ clock, pointer, gl }, delta) => {
    const t = sceneTime(clock)
    const u = points.uniforms
    u.uTime.value = t
    u.uAssemble.value = beat(t, 0.4, 4.4)
    u.uScanY.value = scanHeight(t)
    u.uScanOn.value = beat(t, INTRO_END - 0.4, 0.8)
    u.uPulseAge.value = t - pulse.time
    u.uPixelRatio.value = gl.getPixelRatio()

    sheetMaterial.uniforms.uTime.value = t
    sheetMaterial.uniforms.uOpacity.value = u.uScanOn.value
    if (sheet.current) sheet.current.position.y = u.uScanY.value

    // Slow turntable, leaning toward the pointer.
    const ease = 1 - Math.exp(-delta * 1.8)
    yaw.current += (pointer.x * 0.5 - yaw.current) * ease
    pitch.current += (-pointer.y * 0.18 - pitch.current) * ease
    if (brain.current) {
      brain.current.rotation.y = t * 0.16 + yaw.current
      brain.current.rotation.x = 0.12 + pitch.current
    }
  })

  return (
    <group position={position}>
      <group ref={brain}>
        {geometry && <points geometry={geometry} material={points} frustumCulled={false} />}
        <group ref={sheet}>
          <mesh rotation-x={-Math.PI / 2} material={sheetMaterial}>
            <circleGeometry args={[0.95, 96]} />
          </mesh>
        </group>
      </group>
    </group>
  )
}
