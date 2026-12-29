/** Seeded generator, so every visit gets the same shapes. */
export function createRandom(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const gauss = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(Math.PI * 2 * next())
  return { next, gauss, range: (lo: number, hi: number) => lo + (hi - lo) * next() }
}

export type Random = ReturnType<typeof createRandom>
