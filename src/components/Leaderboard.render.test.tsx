// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.stubEnv('VITE_API_ENDPOINT', 'https://api.test')
const { Leaderboard } = await import('./Leaderboard')

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const TOKEN = 'a'.repeat(48)
/** A worker that answers every board with one row naming the board asked for. */
const boards = () =>
  vi.fn(async (_url: string, init: RequestInit) => {
    const { board } = JSON.parse(String(init.body))
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        total: 1,
        entries: [
          { name: `on ${board}`, score: 400, marks: '44440', streak: 0 },
        ],
      }),
    }
  })
const asked = (f: ReturnType<typeof boards>) =>
  f.mock.calls.map((c) => JSON.parse(String(c[1].body)).board)
const ROCK = { decades: [1980], genres: ['Rock' as const] }

describe('Leaderboard', () => {
  it('shows the game’s own board when no music is ticked, with no switch', async () => {
    const f = boards()
    vi.stubGlobal('fetch', f)
    render(
      <Leaderboard
        mode="clip"
        dateKey="2026-12-10"
        token={TOKEN}
        onModeChange={() => {}}
      />,
    )
    expect(await screen.findByText('on clip')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Everyone' })).toBeNull()
  })

  it('with music ticked, shows that board first and lets you switch to everyone’s and back', async () => {
    const f = boards()
    vi.stubGlobal('fetch', f)
    render(
      <Leaderboard
        mode="clip"
        filter={ROCK}
        dateKey="2026-12-10"
        token={TOKEN}
        onModeChange={() => {}}
      />,
    )
    expect(await screen.findByText('on clip~d1980~grock')).toBeTruthy()
    expect(
      screen.getByRole('heading', { name: /Needle Drop · 80s · Rock/ }),
    ).toBeTruthy()
    const mine = screen.getByRole('button', { name: '80s · Rock' })
    const all = screen.getByRole('button', { name: 'Everyone' })
    expect(mine.getAttribute('aria-pressed')).toBe('true')
    expect(all.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(all)
    expect(await screen.findByText('on clip')).toBeTruthy()
    expect(all.getAttribute('aria-pressed')).toBe('true')
    expect(
      screen.getByRole('heading', { name: /^Needle Drop leaderboard/ }),
    ).toBeTruthy()

    fireEvent.click(mine)
    expect(await screen.findByText('on clip~d1980~grock')).toBeTruthy()
    expect(asked(f)).toEqual(['clip~d1980~grock', 'clip', 'clip~d1980~grock'])
  })

  it('never shows one board’s rows under another’s heading while the next loads', async () => {
    const f = boards()
    vi.stubGlobal('fetch', f)
    render(
      <Leaderboard
        mode="clip"
        filter={ROCK}
        dateKey="2026-12-10"
        token={TOKEN}
        onModeChange={() => {}}
      />,
    )
    await screen.findByText('on clip~d1980~grock')
    // The next answer never arrives.
    f.mockImplementation(() => new Promise(() => {}))
    fireEvent.click(screen.getByRole('button', { name: 'Everyone' }))
    expect(
      screen.getByRole('heading', { name: /^Needle Drop leaderboard/ }),
    ).toBeTruthy()
    expect(screen.queryByText('on clip~d1980~grock')).toBeNull()
  })

  it('under a finished daily there is no switch: it is that daily’s board', async () => {
    vi.stubGlobal('fetch', boards())
    render(
      <Leaderboard
        mode="clip"
        filter={ROCK}
        dateKey="2026-12-10"
        token={TOKEN}
      />,
    )
    expect(await screen.findByText('on clip~d1980~grock')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Everyone' })).toBeNull()
  })

  it('every genre ticked is no filter: nothing to switch between', async () => {
    vi.stubGlobal('fetch', boards())
    render(
      <Leaderboard
        mode="clip"
        filter={{
          decades: [],
          genres: [
            'Pop',
            'Rock',
            'Alternative',
            'Hip-Hop',
            'R&B',
            'Country',
            'Other',
          ],
        }}
        dateKey="2026-12-10"
        token={TOKEN}
        onModeChange={() => {}}
      />,
    )
    expect(await screen.findByText('on clip')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Everyone' })).toBeNull()
  })
})
