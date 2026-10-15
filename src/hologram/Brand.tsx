import type { CSSProperties } from 'react'

/** Seconds after the loader lets go: the scan sheet has made its first pass by then. */
const TITLE_AT = 7.2

const delay = (seconds: number): CSSProperties => ({ animationDelay: `${seconds}s` })

/** One word of the title, rising from behind an invisible baseline. */
function MaskedWord({ children, at }: { children: string; at: number }) {
  return (
    <span className="block overflow-hidden py-[0.06em]">
      <span className="title-word block" style={delay(at)}>
        {children}
      </span>
    </span>
  )
}

/**
 * The only copy on the page, mounted when the scene starts. Once the scan is
 * under way the room dims and the name takes the whole screen, with "Coming
 * Soon" fading in beneath it and breathing slowly from then on.
 */
export function Brand() {
  return (
    <>
      <div className="title-dim pointer-events-none absolute inset-0" style={delay(TITLE_AT - 0.6)} />
      <header className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-white">
        <h1
          aria-label="NOVA IMAGING"
          className="title-glow flex flex-col items-center font-display text-[15.5vw] leading-[0.92] font-bold tracking-[-0.035em] md:flex-row md:gap-[0.32em] md:text-[8.7vw]"
        >
          <MaskedWord at={TITLE_AT}>NOVA</MaskedWord>
          <MaskedWord at={TITLE_AT + 0.14}>IMAGING</MaskedWord>
        </h1>
        <p
          className="title-tagline mt-[5vh] pl-[0.75em] font-display text-[2.8vw] font-normal tracking-[0.75em] text-white/85 uppercase md:mt-[4.5vh] md:text-[clamp(11px,0.95vw,17px)]"
          style={{ animationDelay: `${TITLE_AT + 1.5}s, ${TITLE_AT + 3.3}s` }}
        >
          Coming Soon
        </p>
      </header>
    </>
  )
}
