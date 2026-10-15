import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, BufferAttribute, BufferGeometry, Group, ShaderMaterial } from 'three'
import type { Placement } from './layout'
import { beat, HOLO, sceneTime } from './shared'

const STEPS = 520
const TURNS = 5.5
const LENGTH = 3
const RADIUS = 0.17
const RUNG_EVERY = 8

const vertex = /* glsl */ `
attribute float aT;
uniform float uBuild;
uniform float uTime;
uniform float uSize;
varying float vAlpha;
void main() {
  float shown = smoothstep(aT, aT + 0.04, uBuild);
  float shimmer = 0.75 + 0.25 * sin(uTime * 3.0 - aT * 40.0);
  vAlpha = shown * shimmer;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (1.0 + (1.0 - shown) * 2.0) / -mv.z;
}
`

const pointFragment = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(uColor, smoothstep(0.5, 0.05, d) * vAlpha);
}
`

const lineFragment = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
void main() { gl_FragColor = vec4(uColor, 0.28 * vAlpha); }
`

/** Two phosphor strands and their base pairs, building from one end and turning slowly. */
export function DnaHelix({ position, rotation = [0, 0, 0], scale = 1 }: Placement) {
  const group = useRef<Group>(null)

  const { strands, rungs } = useMemo(() => {
    const strandPos: number[] = []
    const strandT: number[] = []
    const rungPos: number[] = []
    const rungT: number[] = []

    for (let i = 0; i < STEPS; i++) {
      const t = i / (STEPS - 1)
      const a = t * TURNS * Math.PI * 2
      const x = (t - 0.5) * LENGTH
      const pA = [x, RADIUS * Math.cos(a), RADIUS * Math.sin(a)]
      const pB = [x, RADIUS * Math.cos(a + Math.PI), RADIUS * Math.sin(a + Math.PI)]
      strandPos.push(...pA, ...pB)
      strandT.push(t, t)
      if (i % RUNG_EVERY === 0) {
        rungPos.push(...pA, ...pB)
        rungT.push(t, t)
      }
    }

    const strands = new BufferGeometry()
    strands.setAttribute('position', new BufferAttribute(new Float32Array(strandPos), 3))
    strands.setAttribute('aT', new BufferAttribute(new Float32Array(strandT), 1))
    const rungs = new BufferGeometry()
    rungs.setAttribute('position', new BufferAttribute(new Float32Array(rungPos), 3))
    rungs.setAttribute('aT', new BufferAttribute(new Float32Array(rungT), 1))
    return { strands, rungs }
  }, [])

  const [pointMaterial, lineMaterial] = useMemo(() => {
    const uniforms = {
      uBuild: { value: 0 },
      uTime: { value: 0 },
      uSize: { value: 9 },
      uColor: { value: HOLO.ice },
    }
    const base = { vertexShader: vertex, transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms }
    return [
      new ShaderMaterial({ ...base, fragmentShader: pointFragment }),
      new ShaderMaterial({ ...base, fragmentShader: lineFragment }),
    ]
  }, [])

  useFrame(({ clock }) => {
    const t = sceneTime(clock)
    pointMaterial.uniforms.uTime.value = t
    pointMaterial.uniforms.uBuild.value = beat(t, 1.6, 3) * 1.05
    if (group.current) group.current.rotation.x = t * 0.45
  })

  return (
    <group position={position} rotation={rotation} scale={scale}>
      <group ref={group}>
        <points geometry={strands} material={pointMaterial} />
        <lineSegments geometry={rungs} material={lineMaterial} />
      </group>
    </group>
  )
}
