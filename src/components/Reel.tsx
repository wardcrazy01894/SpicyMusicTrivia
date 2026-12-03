import { useEffect, useState } from 'react'
import type { Era } from '../types'
import { ERAS, ERA_LABEL } from '../types'

interface Props {
  /** Where the wheel stops. */
  era: Era
  /** Called once the wheel has stopped and the player has had a beat to see it. */
  onDone: () => void
}

/** How many labels flick past before the wheel settles. */
const TICKS = 14
/** The pause on the result before the question appears. */
export const REEL_SETTLE_MS = 700

const instant = () =>
  typeof window === 'undefined' ||
  typeof window.matchMedia !== 'function' ||
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Decade Roulette's wheel: the eras flick past, slowing down, and stop on the
 * one the day (or free play's dice) chose. Where it stops is decided before
 * it spins — the animation is only suspense. With reduced motion it simply
 * shows the result.
 */
export function Reel({ era, onDone }: Props) {
  const target = ERAS.indexOf(era)
  const skip = instant()
  const [tick, setTick] = useState(skip ? TICKS : 0)
  const stopped = tick >= TICKS

  useEffect(() => {
    if (stopped) {
      const t = setTimeout(onDone, skip ? 0 : REEL_SETTLE_MS)
      return () => clearTimeout(t)
    }
    // Each flick takes a little longer than the last.
    const t = setTimeout(() => setTick((n) => n + 1), 60 + tick * tick * 1.6)
    return () => clearTimeout(t)
    // onDone is the parent's inline callback; the wheel runs once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, stopped])

  // Count down to the target so the last flick lands on it.
  const showing =
    (((target - (TICKS - tick)) % ERAS.length) + ERAS.length) % ERAS.length
  return (
    <div className={`wheel ${stopped ? 'stopped' : ''}`} role="status">
      <div className="wheel-title">{stopped ? 'It’s…' : 'Spinning…'}</div>
      <div className="wheel-window">
        {ERAS.map((e, i) => (
          <span key={e} className={i === showing ? 'on' : undefined}>
            {ERA_LABEL[e]}
          </span>
        ))}
      </div>
      <div className="wheel-result" aria-live="polite">
        {stopped ? ERA_LABEL[era] : ' '}
      </div>
    </div>
  )
}

/** The five eras in a row, the current one lit — "you are here" for the decade games. */
export function EraStrip({ era }: { era: Era }) {
  return (
    <ol className="era-strip" aria-label={`Era: ${ERA_LABEL[era]}`}>
      {ERAS.map((e) => (
        <li key={e} className={e === era ? 'on' : undefined} aria-hidden="true">
          {ERA_LABEL[e]}
        </li>
      ))}
    </ol>
  )
}
