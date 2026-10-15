import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Lightformer, PerformanceMonitor } from '@react-three/drei'
import { Bloom, ChromaticAberration, EffectComposer, Noise, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, ToneMappingMode } from 'postprocessing'
import { Fog, HalfFloatType, Vector2, Vector3 } from 'three'
import { BackdropScanner, Sky } from './Backdrop'
import { Brand } from './Brand'
import { BrainHologram } from './BrainHologram'
import { DnaHelix } from './DnaHelix'
import { HudRings } from './HudRings'
import { BarMeter, EcgStrip, Projector } from './Instruments'
import { getLayout, type Layout } from './layout'
import { detectQuality, type Quality } from './quality'
import { SlicePanel } from './SlicePanel'
import { beat, easeInOutCubic, firePulse, INTRO_END, pulse, sceneTime, startTimeline, timeline } from './shared'

const PULSE_EVERY = 7
const LOADER_MIN_MS = 1600
const FOV = 36
const HALF_FOV_TAN = Math.tan(((FOV / 2) * Math.PI) / 180)
const ABERRATION = new Vector2(0.0007, 0.0004)

const look = new Vector3()
const parallax = new Vector2()

/**
 * Backs off just far enough to hold the layout's frame on any screen shape,
 * pushes in from further out during the intro, then breathes and leans
 * toward the pointer.
 */
function CameraDrift({ layout }: { layout: Layout }) {
  useFrame(({ camera, clock, pointer, scene, size }, delta) => {
    const t = sceneTime(clock)
    const { frame } = layout
    const aspect = size.width / size.height
    const distance = Math.max(frame.height / (2 * HALF_FOV_TAN), frame.width / (2 * HALF_FOV_TAN * aspect))
    const push = easeInOutCubic(beat(t, 0, 5.5))

    // Fog is measured from the lens, so it has to travel with the camera's resting distance.
    if (scene.fog instanceof Fog) {
      scene.fog.near = distance - 0.6
      scene.fog.far = distance + 12.4
    }

    const ease = 1 - Math.exp(-delta * 1.5)
    parallax.x += (pointer.x * 0.35 - parallax.x) * ease
    parallax.y += (pointer.y * 0.2 - parallax.y) * ease

    look.set(frame.x, frame.y, 0)
    camera.position.set(
      frame.x + (layout.portrait ? 0 : 0.3) + Math.sin(t * 0.07) * 0.3 + parallax.x,
      frame.y + Math.sin(t * 0.05) * 0.1 + parallax.y,
      distance * (1.38 - push * 0.38),
    )
    camera.lookAt(look)
  })
  return null
}

/** Fires a neural pulse every few seconds once the scene has built. */
function PulseClock() {
  useFrame(({ clock }) => {
    const t = sceneTime(clock)
    if (t > INTRO_END && t - pulse.time > PULSE_EVERY) firePulse(t)
  })
  return null
}

/**
 * Reports once the scene can be shown without a hitch: the brain cloud is in
 * and every shader has been compiled. Also stamps the scene clock's origin on
 * the first frame after `startTimeline()`.
 */
function ReadyGate({ onReady }: { onReady: () => void }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)

  useEffect(() => {
    let live = true
    let frame = 0
    const poll = () => {
      if (!live) return
      if (!timeline.brainReady) {
        frame = requestAnimationFrame(poll)
        return
      }
      const settle = () => {
        // Two more frames so the compiled scene has actually been presented once.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => live && onReady())
        })
      }
      gl.compileAsync(scene, camera).then(settle, settle)
    }
    poll()
    return () => {
      live = false
      cancelAnimationFrame(frame)
    }
  }, [gl, scene, camera, onReady])

  useFrame(({ clock }) => {
    if (!timeline.pending) return
    timeline.origin = clock.elapsedTime
    timeline.pending = false
  })

  return null
}

function Scene({ quality }: { quality: Quality }) {
  const aspect = useThree((s) => s.size.width / s.size.height)
  const layout = getLayout(aspect)

  return (
    <>
      <CameraDrift layout={layout} />
      <PulseClock />

      <Sky toward={layout.scanner.position} />
      <fog attach="fog" args={['#061430', 4, 17]} />

      <ambientLight color="#3c6cff" intensity={0.2} />
      <directionalLight color="#9cc4ff" position={[-4, 5, 3]} intensity={0.5} />
      <Environment resolution={64} frames={1}>
        <Lightformer form="rect" color="#7fb0ff" intensity={1.4} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[10, 4, 1]} />
        <Lightformer form="rect" color="#2f6bff" intensity={1.2} position={[-6, 1, 2]} target={[0, 0, 0]} scale={[4, 6, 1]} />
      </Environment>

      <BackdropScanner {...layout.scanner} />
      <Projector brain={layout.brain} />
      <HudRings position={layout.brain} scale={layout.hudScale} />
      <DnaHelix {...layout.dna} />
      <BrainHologram position={layout.brain} pointCount={quality.points} pointScale={quality.pointScale} />

      {layout.panels.map((panel) => (
        <SlicePanel key={panel.mode} {...panel} />
      ))}
      <EcgStrip {...layout.ecg} />
      {layout.bars && <BarMeter {...layout.bars} />}
    </>
  )
}

export default function HologramApp() {
  const quality = useMemo(detectQuality, [])
  const [dpr, setDpr] = useState(quality.startDpr)
  // Set once resolution is already at its floor and the frame rate still sags.
  const [lean, setLean] = useState(false)
  const dprRef = useRef(dpr)
  dprRef.current = dpr

  const decline = () => {
    if (dprRef.current <= quality.minDpr) setLean(true)
    else setDpr(Math.max(quality.minDpr, +(dprRef.current - 0.25).toFixed(2)))
  }

  // The loader lives in index.html so it is on screen before any script runs.
  // It is held for a short minimum so it never just flickers past.
  const [started, setStarted] = useState(false)
  const handled = useRef(false)
  const handleReady = useCallback(() => {
    if (handled.current) return
    handled.current = true
    const wait = Math.max(0, LOADER_MIN_MS - performance.now())
    window.setTimeout(() => {
      document.getElementById('loader')?.classList.add('loader-out')
      window.setTimeout(() => document.getElementById('loader')?.remove(), 1200)
      startTimeline()
      setStarted(true)
    }, wait)
  }, [])

  return (
    <main className="fixed inset-0 cursor-crosshair overflow-hidden bg-[#01040b]">
      <Canvas
        dpr={dpr}
        camera={{ fov: FOV, near: 0.1, far: 100, position: [0, 0, 9] }}
        gl={{ antialias: false, stencil: false, powerPreference: 'high-performance' }}
        onCreated={({ gl, clock }) => {
          // Click or tap anywhere to send a pulse through the brain.
          gl.domElement.addEventListener('pointerdown', () => firePulse(sceneTime(clock)))
        }}
      >
        {/* Walks resolution down (and back up) to hold the frame rate on whatever device this is. */}
        <PerformanceMonitor
          flipflops={4}
          onDecline={decline}
          onIncline={() => setDpr((d) => Math.min(quality.maxDpr, +(d + 0.25).toFixed(2)))}
          onFallback={() => {
            setDpr(quality.minDpr)
            setLean(true)
          }}
        />

        <ReadyGate onReady={handleReady} />
        <Scene quality={quality} />

        <EffectComposer multisampling={lean ? 0 : quality.msaa} frameBufferType={HalfFloatType}>
          <Bloom mipmapBlur levels={quality.bloomLevels} luminanceThreshold={0.25} luminanceSmoothing={0.2} intensity={0.9} radius={0.72} />
          {quality.aberration && !lean ? <ChromaticAberration offset={ABERRATION} radialModulation modulationOffset={0.25} /> : <></>}
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <Vignette offset={0.25} darkness={0.75} />
          <Noise premultiply blendFunction={BlendFunction.SCREEN} opacity={0.35} />
        </EffectComposer>
      </Canvas>

      {started && <Brand />}
    </main>
  )
}
