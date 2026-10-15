/** Deterministic PRNG (mulberry32) so the exploded layout is identical on every visit. */
export function createRandom(seed: number) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    range: (min: number, max: number) => min + (max - min) * next(),
    sign: () => (next() < 0.5 ? -1 : 1),
  }
}

export type Random = ReturnType<typeof createRandom>
