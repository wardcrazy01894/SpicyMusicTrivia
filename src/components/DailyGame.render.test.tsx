// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { buildIndex } from '../lib/catalog'
import { dailyLineup, spareFor } from '../lib/daily'
import { NO_FILTER } from '../lib/filter'
import { clearLyricsCache } from '../lib/lyricsApi'
import { loadDaily, saveDaily } from '../lib/storage'
import { newQuestion } from '../lib/game'
import { questionFromMark } from '../lib/sync'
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

describe('the results recap', () => {
  const type = (text: string) => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: 'Guess' }))
  }
  const next = async (last = false) => {
    fireEvent.click(
      screen.getByRole('button', {
        name: last ? 'See results' : 'Next question',
      }),
    )
    if (!last) await screen.findByRole('textbox')
  }
  /** Each question's wrong guesses on show, e.g. [['✗ river'], []]. */
  const guesses = () =>
    [...document.querySelectorAll('.recap > li')].map((li) =>
      [...li.querySelectorAll('.wrong .chip')].map((c) => c.textContent),
    )
  const toggles = () => screen.queryAllByRole('button', { name: 'See guesses' })
  /** Open every question's guesses: they start folded away. */
  const seeAll = () => toggles().forEach((b) => fireEvent.click(b))
  const answers = () =>
    [...document.querySelectorAll('.recap-answer strong')].map(
      (a) => a.textContent,
    )

  it('shows each question’s answer and, behind "See guesses", its wrong guesses', async () => {
    const { unmount } = render(game())
    await screen.findByText(/Meet me where the copper mountains/)
    // 1: two wrong, then right.
    type('river')
    type('stone')
    type('glow')
    await next()
    // 2: a hint, a wrong guess, then "I don't know".
    fireEvent.click(screen.getByRole('button', { name: /75 pts/ }))
    type('lantern')
    fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
    await next()
    // 3–5: right first time.
    for (let i = 2; i < 5; i++) {
      type('glow')
      await next(i === 4)
    }

    const want = [
      ['✗ river', '✗ stone'],
      ['💡 Hint taken', '✗ lantern'],
      [],
      [],
      [],
    ]
    // A question with no wrong guess has nothing to open.
    expect(toggles()).toHaveLength(2)
    seeAll()
    expect(guesses()).toEqual(want)
    // The missing words come from the lyrics, which are never saved.
    await screen.findAllByText('glow', { selector: '.recap-answer strong' })
    expect(answers()).toEqual(['glow', 'glow', 'glow', 'glow', 'glow'])

    // It is all there on a later visit.
    unmount()
    clearLyricsCache()
    render(game())
    seeAll()
    expect(guesses()).toEqual(want)
    await screen.findAllByText('glow', { selector: '.recap-answer strong' })
  })

  it('keeps the guesses folded away until "See guesses" opens that question’s', async () => {
    render(game())
    await screen.findByText(/Meet me where the copper mountains/)
    type('river')
    type('glow')
    await next()
    type('lantern')
    type('glow')
    await next()
    for (let i = 2; i < 5; i++) {
      type('glow')
      await next(i === 4)
    }

    // The answers show; no guess does.
    await screen.findAllByText('glow', { selector: '.recap-answer strong' })
    expect(document.querySelector('.wrong')).toBeNull()
    const [first, second] = toggles()
    expect(first.getAttribute('aria-expanded')).toBe('false')

    // Opening one question leaves the others shut.
    fireEvent.click(first)
    expect(first.getAttribute('aria-expanded')).toBe('true')
    expect(first.textContent).toBe('Hide guesses')
    expect(second.getAttribute('aria-expanded')).toBe('false')
    expect(guesses()).toEqual([['✗ river'], [], [], [], []])

    // And it folds away again.
    fireEvent.click(first)
    expect(document.querySelector('.wrong')).toBeNull()
    expect(first.textContent).toBe('See guesses')
  })

  it('a day played on another device has no guesses to show, only the answers', async () => {
    saveDaily({
      mode: 'finish',
      dateKey: TODAY,
      lineup,
      questions: ['4', '2', '0', '4', '4'].map(questionFromMark),
      synced: true,
    })
    render(game())
    await screen.findAllByText('glow', { selector: '.recap-answer strong' })
    // Nothing to open, so nothing offers to.
    expect(toggles()).toHaveLength(0)
    expect(document.querySelector('.wrong')).toBeNull()
  })

  it('a save from before levels were recorded shows its wrong guesses the same way', () => {
    const right = { ...newQuestion(), done: true, correct: true, points: 100 }
    saveDaily({
      mode: 'finish',
      dateKey: TODAY,
      lineup,
      questions: [
        { ...right, stage: 2, points: 50, wrong: ['river'] },
        right,
        right,
        right,
        right,
      ],
    })
    render(game())
    expect(toggles()).toHaveLength(1)
    seeAll()
    expect(guesses()).toEqual([['✗ river'], [], [], [], []])
  })

  it('a save whose guesses are not a list says nothing instead of crashing', () => {
    const right = { ...newQuestion(), done: true, correct: true, points: 100 }
    saveDaily({
      mode: 'finish',
      dateKey: TODAY,
      lineup,
      questions: [
        { ...right, wrong: 'river' as unknown as string[] },
        right,
        right,
        right,
        right,
      ],
    })
    render(game())
    expect(toggles()).toHaveLength(0)
  })
})
