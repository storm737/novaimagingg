import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { BackSide, ShaderMaterial, Vector3 } from 'three'
import type { Placement, Vec3 } from './layout'
import { buildScanner } from './scanner'
import { beat, HOLO, sceneTime } from './shared'

/**
 * The scanner from the reference, behind the hologram: a white gantry washed
 * in blue by the fog, with a warm ring burning in its bore.
 */
export function BackdropScanner({ position, rotation, scale = 1 }: Placement) {
  const { model, glow } = useMemo(buildScanner, [])

  useFrame(({ clock }) => {
    glow.emissiveIntensity = 7 * beat(sceneTime(clock), 0.4, 2.5)
  })

  return (
    <group position={position} rotation={rotation} scale={scale}>
      <primitive object={model} />
      <pointLight color={HOLO.warm} intensity={9} distance={4} decay={2} />
      <pointLight color={HOLO.warm} position={[0, 0, 1.2]} intensity={4} distance={3} decay={2} />
    </group>
  )
}

const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`

/** Deep blue room tone, brightest toward the scanner, near-black at the edges. */
const skyFragment = /* glsl */ `
uniform vec3 uGlowDir;
varying vec3 vDir;
void main() {
  float g = pow(max(dot(normalize(vDir), uGlowDir), 0.0), 6.0);
  float floorFade = smoothstep(-0.6, 0.2, vDir.y);
  vec3 base = vec3(0.004, 0.012, 0.035);
  vec3 col = base + vec3(0.03, 0.09, 0.26) * g * (0.5 + 0.5 * floorFade);
  gl_FragColor = vec4(col, 1.0);
}
`

/** `toward` is the point the room glows brightest behind, normally the scanner. */
export function Sky({ toward }: { toward: Vec3 }) {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        side: BackSide,
        depthWrite: false,
        uniforms: { uGlowDir: { value: new Vector3() } },
      }),
    [],
  )
  useEffect(() => {
    // Seen from roughly where the camera stands.
    material.uniforms.uGlowDir.value.set(toward[0], toward[1], toward[2] - 5).normalize()
  }, [material, toward])

  return (
    <mesh material={material} renderOrder={-1}>
      <sphereGeometry args={[40, 24, 12]} />
    </mesh>
  )
}
