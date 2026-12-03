// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { buildIndex } from '../lib/catalog'
import { NO_FILTER } from '../lib/filter'
import { clearLyricsCache } from '../lib/lyricsApi'
import { FAKE_LYRICS, makeCatalog } from '../test/fixture'
import { FreePlay } from './FreePlay'

const ix = buildIndex(makeCatalog(40, 30))

/** How many lyric fetches fail before LRCLIB "comes back". */
let failures: number
const asked = () => vi.mocked(fetch).mock.calls.map((c) => String(c[0]))
beforeEach(() => {
  localStorage.clear()
  clearLyricsCache()
  failures = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      failures-- > 0
        ? { ok: false, status: 503, json: async () => ({}) }
        : { ok: true, json: async () => ({ plainLyrics: FAKE_LYRICS }) },
    ),
  )
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('free play: a lyric question whose lyrics will not load', () => {
  it('deals another question on "Swap this question", as often as it takes, without counting it as played', async () => {
    failures = 2
    render(
      <FreePlay
        ix={ix}
        mode="lyric"
        prefs={NO_FILTER}
        onPrefsChange={() => {}}
      />,
    )
    const swap = () =>
      screen.findByRole('button', { name: 'Swap this question' })
    fireEvent.click(await swap())
    // The second one will not load either: swap again.
    fireEvent.click(await swap())
    expect(
      await screen.findByText('Walking down to the river in the morning light'),
    ).toBeTruthy()
    // Three different songs were asked for.
    expect(new Set(asked()).size).toBe(3)
    expect(screen.getByText(/0 pts · 0 played/)).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Swap this question' }),
    ).toBeNull()
  })
})
