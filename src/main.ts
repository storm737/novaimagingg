import '@fontsource/special-gothic-expanded-one/400.css'
import '@fontsource-variable/special-gothic/standard.css'
import './style.css'
import { LUTS, LUT_NAMES, lutBackground, lutGradient, type LutName } from './stage/luts'
import { createStage, type Score } from './stage/stage'

const root = document.documentElement
const canvas = document.querySelector<HTMLCanvasElement>('#stage')!
const scaleButton = document.querySelector<HTMLButtonElement>('#scale')!
const sections = [...document.querySelectorAll<HTMLElement>('.scene')]
const pins = sections.map((s) => s.querySelector<HTMLElement>('.pin')!)
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

/** null follows the scenes; otherwise every scene uses this map. */
let chosen: LutName | null = null
const lutOf = (section: HTMLElement) => chosen ?? (section.dataset.lut as LutName)

let bounds: { top: number; height: number }[] = []
let screen = innerHeight
function measure() {
  screen = canvas.clientHeight
  bounds = sections.map((s) => ({ top: s.offsetTop, height: s.offsetHeight }))
}

const sat = (x: number) => Math.min(1, Math.max(0, x))

function read(y: number, liveY: number): Score {
  const enter = bounds.map((b) => sat((y - b.top + screen) / screen))
  const local = bounds.map((b) => sat((y - b.top) / Math.max(b.height - screen, 1)))
  // The colour change is pinned to the real page edge, so text always sits on its own ground.
  let current = 0
  bounds.forEach((b, i) => {
    if (b.top - liveY < screen) current = i
  })
  const edge = (bounds[current].top - liveY) / screen
  const before = sections[Math.max(current - 1, 0)]
  return { enter, local, above: edge > 0 ? lutOf(before) : lutOf(sections[current]), below: lutOf(sections[current]), edge: edge > 0 ? edge : -1 }
}

const inkOf = (name: LutName) => LUTS[name].ink
let lastTop = ''
let lastBottom = ''
function tint(score: Score, overexposed: (fromTop: number) => boolean) {
  let top = score.edge > 0.05 ? score.above : score.below
  let bottom = score.edge > 0.94 ? score.above : score.below
  if (!chosen && top === 'iron' && overexposed(0.05)) top = 'sign'
  if (!chosen && bottom === 'iron' && overexposed(0.95)) bottom = 'sign'
  if (top !== lastTop) {
    root.style.setProperty('--ink-top', inkOf(top))
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', lutBackground(top))
    lastTop = top
  }
  if (bottom !== lastBottom) {
    root.style.setProperty('--ink-bottom', inkOf(bottom))
    scaleButton.style.background = lutGradient(bottom)
    lastBottom = bottom
  }
}

function paintSections() {
  for (const s of sections) {
    s.style.setProperty('--ink', inkOf(lutOf(s)))
    s.style.setProperty('--ground', lutBackground(lutOf(s)))
  }
}

async function start() {
  paintSections()
  await document.fonts.load('400 100px "Special Gothic Expanded One"', 'NOVA')

  const stage = createStage(canvas, calm)
  const resize = () => {
    stage.resize()
    measure()
  }
  resize()
  new ResizeObserver(resize).observe(document.body)
  addEventListener('resize', resize)
  addEventListener('pointermove', (e) => stage.point((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), { passive: true })
  addEventListener('pointerdown', (e) => stage.point((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), { passive: true })

  scaleButton.addEventListener('click', () => {
    const next = chosen === null ? LUT_NAMES.indexOf(lastBottom as LutName) + 1 : LUT_NAMES.indexOf(chosen) + 1
    chosen = LUT_NAMES[next] ?? null
    if (chosen === null) lastTop = lastBottom = ''
    paintSections()
  })

  let y = scrollY
  let time = 0
  let count = calm ? 1 : 0
  let last = performance.now()
  let slow = 0
  let frames = 0

  const frame = (now: number) => {
    const real = (now - last) / 1000
    last = now
    const dt = Math.min(real, 0.1)
    time += dt
    // Acquisition: counts pile up and the name resolves out of noise.
    count = Math.min(1, count + dt * (0.04 + count * 1.15))
    y += (scrollY - y) * (calm ? 1 : 1 - Math.exp(-Math.min(real, 1) * 6.5))

    const score = read(y, scrollY)
    // Someone who scrolls early gets the full exposure by the next scene.
    count = Math.max(count, score.enter[1])
    stage.render(score, time, dt, count)
    tint(score, stage.overexposed)
    // Words clear out before the next scene's events sweep across them.
    pins.forEach((pin, i) => {
      let words = sat((0.45 - (score.enter[i + 1] ?? 0)) / 0.3)
      if (sections[i].id === 'm3d') words = Math.min(words, sat((0.84 - score.local[i]) / 0.06))
      pin.style.opacity = String(words)
      pin.style.visibility = words ? 'visible' : 'hidden'
    })

    // Judge speed on steady frames only; a hidden or resumed tab says nothing about the device.
    if (real < 0.25 && ++frames > 15) {
      slow += real > 0.0225 ? 1 : -0.6
      slow = Math.max(slow, 0)
      if (slow > 28) {
        stage.ease()
        slow = 0
        frames = 0
      }
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  root.classList.add('live')

  if (import.meta.env.DEV) {
    // Dev only: jump to a scene ("m3d", 0.5) with the acquisition finished.
    Object.assign(window, {
      seek(id: string, local: number, enter = 1) {
        const b = bounds[sections.findIndex((s) => s.id === id)]
        const to = enter < 1 ? b.top - screen + enter * screen : b.top + local * (b.height - screen)
        scrollTo({ top: to, behavior: 'instant' })
        y = scrollY
        count = 1
      },
      cost: (frames = 40) => stage.cost(read(scrollY, scrollY), frames),
    })
  }
}

start().catch((error) => {
  // Without WebGL the page still reads: the drawn names become ordinary text.
  console.error(error)
  root.classList.add('flat')
})
