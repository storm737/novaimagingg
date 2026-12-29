import '@fontsource/special-gothic-expanded-one/400.css'
import '@fontsource-variable/special-gothic/standard.css'
import 'lenis/dist/lenis.css'
import './style.css'
import Lenis from 'lenis'
import { LUTS, LUT_NAMES, lutBackground, lutGradient, type LutName } from './stage/luts'
import { createStage, type Score } from './stage/stage'

const root = document.documentElement
const main = document.querySelector<HTMLElement>('main')!
const canvas = document.querySelector<HTMLCanvasElement>('#stage')!
const scaleButton = document.querySelector<HTMLButtonElement>('#scale')!
const themeColor = document.querySelector('meta[name=theme-color]')!
const sections = [...document.querySelectorAll<HTMLElement>('.scene')]
const pins = sections.map((s) => s.querySelector<HTMLElement>('.pin')!)
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const M3D = sections.findIndex((s) => s.id === 'm3d')
const PHANTOM = M3D + 1

/** null follows the scenes; otherwise every scene uses this map. */
let chosen: LutName | null = null
const lutOf = (i: number) => chosen ?? (sections[i].dataset.lut as LutName)

let bounds: { top: number; height: number }[] = []
let screen = innerHeight
function measure() {
  screen = canvas.clientHeight || innerHeight
  bounds = sections.map((s) => ({ top: s.offsetTop, height: s.offsetHeight }))
}

const sat = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (x: number) => sat(x) * sat(x) * (3 - 2 * sat(x))

/** `y` drives the picture; `liveY` is the page itself, which the words move with. */
function read(y: number, liveY: number): Score {
  const enter = bounds.map((b) => sat((y - b.top + screen) / screen))
  const local = bounds.map((b) => sat((y - b.top) / Math.max(b.height - screen, 1)))
  // The colour change is pinned to the real page edge, so text always sits on its own ground.
  let current = 0
  bounds.forEach((b, i) => {
    if (b.top - liveY < screen) current = i
  })
  const edge = (bounds[current].top - liveY) / screen
  // The camera scene turns into the phantom's yellow by overexposure, not at the page edge,
  // so between those two the picture alone decides which map is showing.
  const resolve = (i: number) => (i === M3D || i === PHANTOM ? lutOf(enter[PHANTOM] > 0 ? PHANTOM : M3D) : lutOf(i))
  const below = resolve(current)
  return { enter, local, above: edge > 0 ? resolve(Math.max(current - 1, 0)) : below, below, edge: edge > 0 ? edge : -1, flood: !chosen, cut: null }
}

let lastTop = ''
let lastBottom = ''
function tint(top: LutName, bottom: LutName) {
  if (top !== lastTop) {
    root.style.setProperty('--ink-top', LUTS[top].ink)
    themeColor.setAttribute('content', lutBackground(top))
    lastTop = top
  }
  if (bottom !== lastBottom) {
    root.style.setProperty('--ink-bottom', LUTS[bottom].ink)
    scaleButton.style.background = lutGradient(bottom)
    lastBottom = bottom
  }
}

function paintSections() {
  sections.forEach((s, i) => {
    s.style.setProperty('--ink', LUTS[lutOf(i)].ink)
    s.style.setProperty('--ground', lutBackground(lutOf(i)))
  })
}

const shown = pins.map(() => -1)
/** Words clear out before the next scene's events sweep across them. */
function fadeWords(score: Score) {
  pins.forEach((pin, i) => {
    let words = sat((0.45 - (score.enter[i + 1] ?? 0)) / 0.3)
    if (i === M3D) words = Math.min(words, sat((0.79 - score.local[i]) / 0.06))
    if (words === shown[i]) return
    shown[i] = words
    pin.style.opacity = String(words)
    pin.style.visibility = words ? 'visible' : 'hidden'
  })
}

/**
 * Watches the frame rate. If frames run long it lowers the resolution a step, then checks that
 * it helped; a phone in low-power mode is capped at 30 fps whatever is drawn, so there it is undone.
 */
function createGovernor(stage: { scale: number; setScale(s: number): void }) {
  let sum = 0
  let frames = 0
  let skip = 30
  let before: { ms: number; scale: number } | null = null
  let settled = false
  return (ms: number) => {
    if (settled || ms > 250) return
    if (skip > 0) {
      skip--
      return
    }
    sum += ms
    if (++frames < 50) return
    const average = sum / frames
    sum = frames = 0
    if (before && average > before.ms * 0.92) {
      stage.setScale(before.scale)
      settled = true
    } else if (average > 21 && stage.scale > 0.5) {
      before = { ms: average, scale: stage.scale }
      stage.setScale(Math.max(0.5, stage.scale * 0.82))
      skip = 20
    } else before = null
  }
}

async function start() {
  paintSections()
  await document.fonts.load('400 100px "Special Gothic Expanded One"', 'NOVA')
  const stage = await createStage(canvas, calm)
  measure()

  // Wheels move in steps; touch already glides natively and is left alone.
  const lenis = calm ? null : new Lenis({ lerp: 0.12, autoRaf: false })

  let resized = false
  const onResize = () => (resized = true)
  new ResizeObserver(onResize).observe(document.body)
  addEventListener('resize', onResize)

  const point = (e: PointerEvent) => stage.point((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)
  const lift = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') stage.release()
  }
  addEventListener('pointerdown', point, { passive: true })
  addEventListener('pointermove', point, { passive: true })
  addEventListener('pointerup', lift, { passive: true })
  addEventListener('pointercancel', lift, { passive: true })
  document.documentElement.addEventListener('pointerleave', () => stage.release())

  scaleButton.addEventListener('click', () => {
    const next = LUT_NAMES.indexOf(chosen ?? (lastBottom as LutName)) + 1
    chosen = LUT_NAMES[next] ?? null
    paintSections()
  })

  let y = scrollY
  let time = 0
  let count = calm ? 1 : 0
  let last = performance.now()
  const govern = createGovernor(stage)

  /** Jumps between scenes: the picture fades to an empty film, and the next one is exposed. */
  let jump: { to: number; top: number; from: LutName; t: number; moved: boolean } | null = null
  const land = (top: number) => {
    lenis?.resize()
    lenis?.scrollTo(top, { immediate: true, force: true })
    scrollTo({ top, behavior: 'instant' })
    y = scrollY
  }
  document.querySelectorAll<HTMLAnchorElement>('.bar a[href^="#"]').forEach((link) =>
    link.addEventListener('click', (e) => {
      const to = sections.findIndex((s) => `#${s.id}` === link.hash)
      if (to < 0 || e.ctrlKey || e.metaKey || e.shiftKey) return
      e.preventDefault()
      if (jump) return
      history.pushState(null, '', link.hash)
      if (calm) return land(bounds[to].top)
      jump = { to, top: bounds[to].top, from: lastTop as LutName, t: 0, moved: false }
    }),
  )

  const frame = (now: number) => {
    requestAnimationFrame(frame)
    const real = now - last
    last = now
    const dt = Math.min(Math.max(real, 0) / 1000, 0.1)
    time += dt

    // Anything that reallocates the canvas happens here, before drawing, so no frame is blank.
    if (resized) {
      resized = false
      stage.resize()
      measure()
    }
    govern(real)

    lenis?.raf(now)
    if (jump) {
      jump.t += dt / 1.1
      if (jump.t >= 0.5 && !jump.moved) {
        land(jump.top)
        jump.moved = true
      }
      if (jump.t >= 1) jump = null
    }
    y += (scrollY - y) * (calm ? 1 : 1 - Math.exp(-dt * 16))
    if (Math.abs(scrollY - y) < 0.1) y = scrollY

    const score = read(y, scrollY)
    // Acquisition: counts pile up and the name resolves out of noise. Early scrollers get
    // the full exposure by the next scene.
    count = Math.max(Math.min(1, count + dt * (0.04 + count * 1.15)), score.enter[1])

    if (jump) {
      const expose = jump.t < 0.5 ? 1 - smooth(jump.t / 0.4) : smooth((jump.t - 0.55) / 0.45)
      const to = lutOf(jump.to)
      score.cut = { expose, from: jump.from, to, dissolve: smooth((jump.t - 0.3) / 0.4) }
      main.style.opacity = String(expose)
      stage.render(score, time, dt, count)
      tint(jump.t < 0.5 ? jump.from : to, jump.t < 0.5 ? jump.from : to)
    } else {
      if (main.style.opacity) main.style.opacity = ''
      stage.render(score, time, dt, count)
      const at = (fromTop: number) => {
        const lut = score.edge > fromTop ? score.above : score.below
        return score.flood && lut === 'iron' && stage.overexposed(fromTop) ? 'sign' : lut
      }
      tint(at(0.05), at(0.94))
    }
    fadeWords(score)
  }
  requestAnimationFrame(frame)
  root.classList.add('live')

  if (import.meta.env.DEV) {
    Object.assign(window, {
      /** Jump to a scene ("m3d", 0.5) with the acquisition finished. */
      seek(id: string, local: number, enter = 1) {
        measure()
        const b = bounds[sections.findIndex((s) => s.id === id)]
        land(enter < 1 ? b.top - screen + enter * screen : b.top + local * (b.height - screen))
        count = 1
      },
      cost: (frames = 40) => ({ ...stage.cost(read(scrollY, scrollY), frames), scale: stage.scale }),
      /** Scrolls through the page at a frozen moment and reports the biggest jumps between steps. */
      scan(step = 0.02) {
        measure()
        const small = document.createElement('canvas')
        small.width = small.height = 40
        const ctx = small.getContext('2d', { willReadFrequently: true })!
        const steps: { at: string; change: number }[] = []
        let previous: Uint8ClampedArray | null = null
        const end = document.body.scrollHeight - innerHeight
        for (let at = 0; at <= end; at += step * screen) {
          stage.render(read(at, at), 20, 0, 1)
          ctx.drawImage(canvas, 0, 0, 40, 40)
          const pixels = ctx.getImageData(0, 0, 40, 40).data
          if (previous) {
            let sum = 0
            for (let i = 0; i < pixels.length; i++) sum += Math.abs(pixels[i] - previous[i])
            const i = bounds.findLastIndex((b) => b.top <= at + 1)
            steps.push({ at: `${sections[i].id} ${((at - bounds[i].top) / bounds[i].height).toFixed(3)}`, change: +(sum / pixels.length).toFixed(2) })
          }
          previous = pixels
        }
        const sorted = [...steps].sort((a, b) => b.change - a.change)
        return { steps: steps.length, median: sorted[sorted.length >> 1].change, worst: sorted.slice(0, 8) }
      },
    })
  }
}

start().catch((error) => {
  // Without WebGL the page still reads: the drawn names become ordinary text.
  console.error(error)
  root.classList.add('flat')
})
