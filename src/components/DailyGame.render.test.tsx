// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { buildIndex } from '../lib/catalog'
import { dailyLineup, spareFor } from '../lib/daily'
import { NO_FILTER } from '../lib/filter'
import { clearLyricsCache } from '../lib/lyricsApi'
import { loadDaily } from '../lib/storage'
import { FAKE_LYRICS, makeCatalog } from '../test/fixture'
import { DailyGame } from './DailyGame'

const ix = buildIndex(makeCatalog(40, 30))
const TODAY = '2026-12-10'
const lineup = dailyLineup(ix, 'finish', TODAY).map((it) => it.key)
const spare = spareFor(ix, 'finish', NO_FILTER, TODAY, lineup, 0)!
/** The LRCLIB record a question's lyrics come from. */
const record = (key: string) => ix.song.get(ix.item.get(key)!.id)!.ly!

/** LRCLIB record ids that will not load (`true`: none will). */
let down: number[] | true
beforeEach(() => {
  localStorage.clear()
  clearLyricsCache()
  down = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const id = Number(String(url).split('/').pop())
      return down === true || down.includes(id)
        ? { ok: false, status: 503, json: async () => ({}) }
        : { ok: true, json: async () => ({ plainLyrics: FAKE_LYRICS }) }
    }),
  )
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const game = (official = true) => (
  <DailyGame
    ix={ix}
    mode="finish"
    filter={NO_FILTER}
    dateKey={TODAY}
    official={official}
    identity={{ token: 'a'.repeat(48), name: '' }}
    onNeedName={() => {}}
  />
)
const swapButton = () =>
  screen.queryByRole('button', { name: 'Swap this question' })

describe('swapping a lyric question whose lyrics will not load', () => {
  it('swaps in the day’s spare, saves it with the game, and plays on from there', async () => {
    down = [record(lineup[0])]
    const { unmount } = render(game())
    await screen.findByRole('button', { name: 'Try again' })
    fireEvent.click(swapButton()!)

    // The spare is asked in the same place, for the same points.
    expect(
      await screen.findByText(/Meet me where the copper mountains/),
    ).toBeTruthy()
    expect(screen.getByText(/1 of 5/)).toBeTruthy()
    expect(vi.mocked(fetch).mock.calls.map((c) => String(c[0]))).toContain(
      `https://lrclib.net/api/get/${record(spare.key)}`,
    )
    const saved = loadDaily('finish', TODAY)!
    expect(saved.lineup).toEqual([spare.key, ...lineup.slice(1)])
    expect(saved.swapped).toEqual([0])
    expect(saved.questions.every((q) => !q.done && q.stage === 0)).toBe(true)

    // A reload keeps the swapped lineup.
    unmount()
    render(game())
    await screen.findByText(/Meet me where the copper mountains/)
    expect(loadDaily('finish', TODAY)!.lineup[0]).toBe(spare.key)

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'glow' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guess' }))
    expect(loadDaily('finish', TODAY)!.questions[0]).toMatchObject({
      done: true,
      correct: true,
      points: 100,
    })
  })

  it('gives one spare per question: if that will not load either it says so and leaves "I don’t know"', async () => {
    down = true
    render(game())
    await screen.findByRole('button', { name: 'Try again' })
    fireEvent.click(swapButton()!)
    expect(await screen.findByText(/won’t load either/)).toBeTruthy()
    expect(swapButton()).toBeNull()
    expect(loadDaily('finish', TODAY)!.lineup[0]).toBe(spare.key)

    // The day can still be finished; the next question gets its own spare.
    fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
    await screen.findByRole('button', { name: 'Try again' })
    expect(screen.getByText(/2 of 5/)).toBeTruthy()
    fireEvent.click(swapButton()!)
    await screen.findByText(/won’t load either/)
    const saved = loadDaily('finish', TODAY)!
    expect(saved.swapped).toEqual([0, 1])
    expect(saved.lineup[1]).toBe(
      spareFor(
        ix,
        'finish',
        NO_FILTER,
        TODAY,
        [spare.key, ...lineup.slice(1)],
        1,
      )!.key,
    )
    expect(new Set(saved.lineup).size).toBe(5)
  })

  it('offers no swap when the lyrics load', async () => {
    render(game())
    await screen.findByText(/Meet me where the copper mountains/)
    expect(swapButton()).toBeNull()
  })

  it('swaps on a practice day too, and records nothing', async () => {
    down = [record(lineup[0])]
    render(game(false))
    await screen.findByRole('button', { name: 'Try again' })
    fireEvent.click(swapButton()!)
    await screen.findByText(/Meet me where the copper mountains/)
    expect(loadDaily('finish', TODAY)).toBeUndefined()
  })
})

describe('the progress dots', () => {
  const dots = () =>
    [...document.querySelectorAll('.dots i')].map((d) => d.className)

  it('take the colour of each answer’s mark, as the share squares do', async () => {
    render(game())
    await screen.findByText(/Meet me where the copper mountains/)
    expect(dots()).toEqual(['now', '', '', '', ''])

    // Right with no hints: green, and still the question on screen.
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'glow' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guess' }))
    expect(dots()).toEqual(['m4 now', '', '', '', ''])

    // Right after one hint: yellow.
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
    await screen.findByRole('textbox')
    fireEvent.click(screen.getByRole('button', { name: /75 pts/ }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'glow' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guess' }))
    expect(loadDaily('finish', TODAY)!.questions[1].points).toBe(75)
    expect(dots()).toEqual(['m4', 'm3 now', '', '', ''])

    // Missed: black.
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
    await screen.findByRole('textbox')
    fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
    expect(dots()).toEqual(['m4', 'm3', 'm0', 'now', ''])
  })
})
