// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { EraStrip, REEL_SETTLE_MS, Reel } from './Reel'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Reel', () => {
  it('flicks through the eras, stops on the chosen one, then hands over', () => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const onDone = vi.fn()
    render(<Reel era="90s" onDone={onDone} />)
    expect(screen.getByText('Spinning…')).toBeTruthy()
    const lit = () => document.querySelector('.wheel-window .on')!.textContent
    const seen = new Set<string | null>()
    for (let i = 0; i < 40 && !onDone.mock.calls.length; i++) {
      seen.add(lit())
      act(() => {
        vi.advanceTimersByTime(REEL_SETTLE_MS)
      })
    }
    expect(seen.size).toBeGreaterThan(3)
    expect(lit()).toBe('The 90s')
    expect(document.querySelector('.wheel-result')!.textContent).toBe('The 90s')
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  // Both environments are set explicitly: jsdom >= 31.1 ships a real
  // window.matchMedia (reporting no reduced-motion preference), so neither
  // case can be left to whatever the test env happens to provide.
  it.each([
    ['reduced motion', () => ({ matches: true })],
    ['no matchMedia', undefined],
  ])('with %s shows the result at once', (_name, matchMedia) => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', matchMedia)
    const onDone = vi.fn()
    render(<Reel era="classic" onDone={onDone} />)
    expect(document.querySelector('.wheel-result')!.textContent).toBe(
      '60s & 70s',
    )
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})

describe('EraStrip', () => {
  it('lights the current era and names it for screen readers', () => {
    render(<EraStrip era="00s" />)
    expect(screen.getByLabelText('Era: The 2000s')).toBeTruthy()
    expect(document.querySelector('li.on')!.textContent).toBe('The 2000s')
  })
})
