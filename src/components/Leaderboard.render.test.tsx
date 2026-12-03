// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.stubEnv('VITE_API_ENDPOINT', 'https://api.test')
const { Leaderboard } = await import('./Leaderboard')

const TODAY = '2026-12-10'
const token = 'a'.repeat(48)
/** The boards asked for, in order. */
let asked: string[] = []

beforeEach(() => {
  asked = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: { body?: string }) => {
      asked.push(JSON.parse(init?.body ?? '{}').board)
      return {
        ok: true,
        json: async () => ({ ok: true, total: 0, entries: [] }),
      }
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Leaderboard', () => {
  it('shows a game’s Deep Cuts board when asked to', async () => {
    render(<Leaderboard mode="clip" deep dateKey={TODAY} token={token} />)
    expect(
      await screen.findByRole('heading', {
        name: /Needle Drop · Deep Cuts leaderboard/,
      }),
    ).toBeTruthy()
    expect(asked).toEqual(['clip~deep'])
  })

  it('Deep Cuts has no filtered boards: the music ticked is ignored', async () => {
    render(
      <Leaderboard
        mode="clip"
        deep
        filter={{ decades: [1980], genres: ['Rock'] }}
        dateKey={TODAY}
        token={token}
      />,
    )
    await screen.findByRole('heading', { name: /Deep Cuts leaderboard/ })
    expect(asked).toEqual(['clip~deep'])
  })

  it('the standalone screen switches between the dailies and Deep Cuts', async () => {
    const onDeepChange = vi.fn()
    const { rerender } = render(
      <Leaderboard
        mode="mix"
        dateKey={TODAY}
        token={token}
        onModeChange={() => {}}
        onDeepChange={onDeepChange}
      />,
    )
    const daily = screen.getByRole('button', { name: 'Dailies' })
    const deep = screen.getByRole('button', { name: 'Deep Cuts' })
    expect(daily.getAttribute('aria-pressed')).toBe('true')
    expect(deep.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(deep)
    expect(onDeepChange).toHaveBeenCalledWith(true)
    rerender(
      <Leaderboard
        mode="mix"
        deep
        dateKey={TODAY}
        token={token}
        onModeChange={() => {}}
        onDeepChange={onDeepChange}
      />,
    )
    expect(
      await screen.findByRole('heading', {
        name: /Daily Mixtape · Deep Cuts leaderboard/,
      }),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dailies' }))
    expect(onDeepChange).toHaveBeenLastCalledWith(false)
    expect(asked).toEqual(['mix', 'mix~deep'])
  })

  it('offers no switch where Deep Cuts cannot be reached (before it starts, or under a game)', () => {
    render(<Leaderboard mode="mix" dateKey={TODAY} token={token} />)
    expect(screen.queryByRole('button', { name: 'Deep Cuts' })).toBeNull()
  })
})
