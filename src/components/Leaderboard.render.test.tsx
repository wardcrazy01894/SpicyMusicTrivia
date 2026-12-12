// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import type { Mode } from '../types'
import { boardId } from '../lib/board'
import { buildIndex } from '../lib/catalog'
import { dailyLineup } from '../lib/daily'
import type { Filter } from '../lib/filter'
import { recapLabel, buildQuestion } from '../lib/question'
import { makeCatalog } from '../test/fixture'

vi.stubEnv('VITE_API_ENDPOINT', 'https://api.test')
const { Leaderboard } = await import('./Leaderboard')

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const TOKEN = 'a'.repeat(48)
const DAY = '2026-12-10'
type Listing = Record<string, { board: unknown; total: unknown }[]>
const answer = (status: number, body: unknown) => ({
  ok: status === 200,
  status,
  json: async () => body,
})
/**
 * A worker that answers every board with one row naming the board asked
 * for, and `/boards` from `listing` (by game) — or, given none, like a worker
 * deployed before that route existed: 404.
 */
const worker = (listing?: Listing) =>
  vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    if (url.endsWith('/boards'))
      return listing
        ? answer(200, { ok: true, boards: listing[body.mode] ?? [] })
        : answer(404, { error: 'not found' })
    return answer(200, {
      ok: true,
      total: 1,
      entries: [
        { name: `on ${body.board}`, score: 400, marks: '44440', streak: 0 },
      ],
    })
  })
type Worker = ReturnType<typeof worker>
/** The boards whose rows were asked for, in order. */
const asked = (f: Worker) =>
  f.mock.calls
    .filter((c) => c[0].endsWith('/board'))
    .map((c) => JSON.parse(String(c[1].body)).board)
const listed = (f: Worker) =>
  f.mock.calls
    .filter((c) => c[0].endsWith('/boards'))
    .map((c) => JSON.parse(String(c[1].body)))
const ROCK: Filter = { decades: [1980], genres: ['Rock'] }
const CLIP: Listing = {
  clip: [
    { board: 'clip', total: 12 },
    { board: 'clip~d1990', total: 7 },
    { board: 'clip~d1980~grock', total: 3 },
    { board: 'clip~ghiphop', total: 1 },
  ],
}

const group = () => screen.getByRole('group', { name: 'Leaderboards' })
const chips = () =>
  within(group())
    .getAllByRole('button')
    .map((b) => b.textContent)
const chip = (name: RegExp) => within(group()).getByRole('button', { name })
const pressed = () =>
  within(group())
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent)

/** The standalone screen: the game tabs really switch games. */
function Screen({
  filter,
  start = 'clip',
  listWaitMs,
}: {
  filter?: Filter
  start?: Mode
  listWaitMs?: number
}) {
  const [mode, setMode] = useState<Mode>(start)
  return (
    <Leaderboard
      mode={mode}
      filter={filter}
      listWaitMs={listWaitMs}
      dateKey={DAY}
      token={TOKEN}
      onModeChange={setMode}
    />
  )
}

describe('Leaderboard', () => {
  it('lists every board of the game for anyone, opening on Everyone with no music ticked', async () => {
    const f = worker(CLIP)
    vi.stubGlobal('fetch', f)
    render(<Screen />)
    expect(await screen.findByText('on clip')).toBeTruthy()
    await waitFor(() =>
      expect(chips()).toEqual([
        'Everyone12',
        '90s7',
        '80s · Rock3',
        'Hip-Hop1',
      ]),
    )
    expect(pressed()).toEqual(['Everyone12'])
    expect(listed(f)).toEqual([{ mode: 'clip', date: DAY }])

    fireEvent.click(chip(/^90s/))
    expect(await screen.findByText('on clip~d1990')).toBeTruthy()
    expect(pressed()).toEqual(['90s7'])
    expect(
      screen.getByRole('heading', { name: /Needle Drop · 90s leaderboard/ }),
    ).toBeTruthy()
    expect(asked(f)).toEqual(['clip', 'clip~d1990'])
  })

  it('with music ticked, opens on that board — second in the row, even with nobody on it', async () => {
    const f = worker({
      clip: [
        { board: 'clip', total: 12 },
        { board: 'clip~d1990', total: 7 },
      ],
    })
    vi.stubGlobal('fetch', f)
    render(<Screen filter={ROCK} />)
    expect(await screen.findByText('on clip~d1980~grock')).toBeTruthy()
    expect(
      screen.getByRole('heading', { name: /Needle Drop · 80s · Rock/ }),
    ).toBeTruthy()
    await waitFor(() =>
      expect(chips()).toEqual(['Everyone12', '80s · Rock0', '90s7']),
    )
    expect(pressed()).toEqual(['80s · Rock0'])

    fireEvent.click(chip(/^Everyone/))
    expect(await screen.findByText('on clip')).toBeTruthy()
    expect(pressed()).toEqual(['Everyone12'])
    expect(
      screen.getByRole('heading', { name: /^Needle Drop leaderboard/ }),
    ).toBeTruthy()

    fireEvent.click(chip(/^80s · Rock/))
    expect(await screen.findByText('on clip~d1980~grock')).toBeTruthy()
    expect(asked(f)).toEqual(['clip~d1980~grock', 'clip', 'clip~d1980~grock'])
  })

  it('says how many players in words for a screen reader', async () => {
    vi.stubGlobal('fetch', worker(CLIP))
    render(<Screen />)
    expect(
      await screen.findByRole('button', { name: 'Everyone, 12 players' }),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Hip-Hop, 1 player' }),
    ).toBeTruthy()
  })

  it('against a worker without /boards: Everyone and your music, no counts, no error', async () => {
    const f = worker()
    vi.stubGlobal('fetch', f)
    render(<Screen filter={ROCK} />)
    expect(await screen.findByText('on clip~d1980~grock')).toBeTruthy()
    await waitFor(() => expect(listed(f)).toHaveLength(1))
    expect(chips()).toEqual(['Everyone', '80s · Rock'])
    expect(pressed()).toEqual(['80s · Rock'])
    expect(screen.queryByText(/unavailable/)).toBeNull()

    fireEvent.click(chip(/^Everyone/))
    expect(await screen.findByText('on clip')).toBeTruthy()
    expect(screen.queryByText(/unavailable/)).toBeNull()
  })

  it('when the list fails outright there is still Everyone', async () => {
    const f = worker()
    f.mockImplementation(async (url: string, init: RequestInit) => {
      if (url.endsWith('/boards')) throw new Error('offline')
      return worker()(url, init)
    })
    vi.stubGlobal('fetch', f)
    render(<Screen />)
    expect(await screen.findByText('on clip')).toBeTruthy()
    expect(chips()).toEqual(['Everyone'])
    expect(screen.queryByText(/unavailable/)).toBeNull()
  })

  it('skips boards this build cannot read', async () => {
    vi.stubGlobal(
      'fetch',
      worker({
        clip: [
          { board: 'clip~live', total: 40 },
          { board: 'clip~d1990~deep', total: 40 },
          { board: 'clip', total: 12 },
          { board: 'tracks~d1990', total: 9 },
          { board: 'clip~d1990', total: 7 },
          { board: '<b>clip</b>', total: 7 },
        ],
      }),
    )
    render(<Screen />)
    await waitFor(() => expect(chips()).toEqual(['Everyone12', '90s7']))
  })

  it('a game’s Deep Cuts board is a chip when it has results: after your music, before the rest', async () => {
    const f = worker({
      clip: [...CLIP.clip, { board: 'clip~deep', total: 5 }],
      tracks: [
        { board: 'tracks', total: 4 },
        { board: 'tracks~deep', total: 2 },
      ],
      cover: [{ board: 'cover', total: 1 }],
    })
    vi.stubGlobal('fetch', f)
    render(<Screen filter={ROCK} />)
    await waitFor(() =>
      expect(chips()).toEqual([
        'Everyone12',
        '80s · Rock3',
        'Deep Cuts5',
        '90s7',
        'Hip-Hop1',
      ]),
    )
    expect(chip(/^Deep Cuts/).getAttribute('aria-label')).toBe(
      'Deep Cuts, 5 players',
    )
    fireEvent.click(chip(/^Deep Cuts/))
    expect(await screen.findByText('on clip~deep')).toBeTruthy()
    expect(pressed()).toEqual(['Deep Cuts5'])
    expect(
      screen.getByRole('heading', {
        name: /Needle Drop · Deep Cuts leaderboard/,
      }),
    ).toBeTruthy()

    // The pick carries to the next game's Deep Cuts board …
    fireEvent.click(screen.getByRole('tab', { name: /Track List/ }))
    expect(await screen.findByText('on tracks~deep')).toBeTruthy()
    expect(pressed()).toEqual(['Deep Cuts2'])
    // … and a game with nobody on its Deep Cuts board has no such chip.
    fireEvent.click(screen.getByRole('tab', { name: /Cover Story/ }))
    expect(await screen.findByText('on cover')).toBeTruthy()
    expect(chips()).toEqual(['Everyone1', '80s · Rock0'])
    expect(asked(f)).toEqual([
      'clip~d1980~grock',
      'clip~deep',
      'tracks~deep',
      'cover',
    ])
  })

  it('under a finished Deep Cuts daily it is that game’s Deep Cuts board for the music ticked', async () => {
    const f = worker(CLIP)
    vi.stubGlobal('fetch', f)
    render(
      <Leaderboard
        mode="clip"
        deep
        filter={ROCK}
        dateKey={DAY}
        token={TOKEN}
      />,
    )
    const board = boardId('clip', ROCK, true)
    expect(board).toMatch(/^clip~deep~/)
    expect(await screen.findByText(`on ${board}`)).toBeTruthy()
    expect(
      screen.getByRole('heading', {
        name: /Needle Drop · Deep Cuts · .* leaderboard/,
      }),
    ).toBeTruthy()
    expect(screen.queryByRole('group')).toBeNull()
    expect(asked(f)).toEqual([board])
    expect(listed(f)).toEqual([])
  })

  it('never shows one board’s rows under another’s heading while the next loads', async () => {
    const f = worker(CLIP)
    vi.stubGlobal('fetch', f)
    render(<Screen filter={ROCK} />)
    await screen.findByText('on clip~d1980~grock')
    await waitFor(() => expect(chips()).toHaveLength(4))
    // The next answer never arrives.
    f.mockImplementation(() => new Promise(() => {}))
    fireEvent.click(chip(/^90s/))
    expect(
      screen.getByRole('heading', { name: /Needle Drop · 90s leaderboard/ }),
    ).toBeTruthy()
    expect(screen.queryByText('on clip~d1980~grock')).toBeNull()
  })

  it('changing game keeps the music picked when that game has it', async () => {
    const f = worker({
      ...CLIP,
      tracks: [
        { board: 'tracks', total: 4 },
        { board: 'tracks~d1990', total: 2 },
      ],
    })
    vi.stubGlobal('fetch', f)
    render(<Screen />)
    await waitFor(() => expect(chips()).toHaveLength(4))
    fireEvent.click(chip(/^90s/))
    await screen.findByText('on clip~d1990')

    fireEvent.click(screen.getByRole('tab', { name: /Track List/ }))
    expect(await screen.findByText('on tracks~d1990')).toBeTruthy()
    expect(chips()).toEqual(['Everyone4', '90s2'])
    expect(pressed()).toEqual(['90s2'])
    // Never a detour through a board that was not picked, nor the old game's rows.
    expect(asked(f)).toEqual(['clip', 'clip~d1990', 'tracks~d1990'])
    expect(screen.queryByText('on clip~d1990')).toBeNull()
  })

  it('does not wait for ever on a list that never comes: it falls back to Everyone', async () => {
    const f = worker(CLIP)
    vi.stubGlobal('fetch', f)
    render(<Screen listWaitMs={40} />)
    await waitFor(() => expect(chips()).toHaveLength(4))
    fireEvent.click(chip(/^90s/))
    await screen.findByText('on clip~d1990')
    // The next game's list never answers.
    const answerAs = f.getMockImplementation()!
    f.mockImplementation((url: string, init: RequestInit) =>
      url.endsWith('/boards') ? new Promise(() => {}) : answerAs(url, init),
    )
    fireEvent.click(screen.getByRole('tab', { name: /Track List/ }))
    // Nothing is fetched for a board that may not exist while it waits…
    expect(asked(f)).toEqual(['clip', 'clip~d1990'])
    // …but not for long.
    expect(await screen.findByText('on tracks')).toBeTruthy()
    expect(pressed()).toEqual(['Everyone'])
  })

  it('changing game falls back to Everyone when that game has no such board', async () => {
    const f = worker({ ...CLIP, tracks: [{ board: 'tracks', total: 4 }] })
    vi.stubGlobal('fetch', f)
    render(<Screen filter={ROCK} />)
    await waitFor(() => expect(chips()).toHaveLength(4))
    fireEvent.click(chip(/^90s/))
    await screen.findByText('on clip~d1990')

    fireEvent.click(screen.getByRole('tab', { name: /Track List/ }))
    expect(await screen.findByText('on tracks')).toBeTruthy()
    expect(chips()).toEqual(['Everyone4', '80s · Rock0'])
    expect(pressed()).toEqual(['Everyone4'])
    expect(
      screen.getByRole('heading', { name: /^Track List leaderboard/ }),
    ).toBeTruthy()
    expect(asked(f)).toEqual(['clip~d1980~grock', 'clip~d1990', 'tracks'])

    // Back on the first game the pick is still there.
    fireEvent.click(screen.getByRole('tab', { name: /Needle Drop/ }))
    expect(await screen.findByText('on clip~d1990')).toBeTruthy()
  })

  it('changing game keeps Everyone, and keeps your own music', async () => {
    const f = worker({})
    vi.stubGlobal('fetch', f)
    render(<Screen filter={ROCK} />)
    await screen.findByText('on clip~d1980~grock')
    fireEvent.click(screen.getByRole('tab', { name: /Track List/ }))
    expect(await screen.findByText('on tracks~d1980~grock')).toBeTruthy()
    fireEvent.click(chip(/^Everyone/))
    await screen.findByText('on tracks')
    fireEvent.click(screen.getByRole('tab', { name: /Needle Drop/ }))
    expect(await screen.findByText('on clip')).toBeTruthy()
    expect(asked(f)).toEqual([
      'clip~d1980~grock',
      'tracks~d1980~grock',
      'tracks',
      'clip',
    ])
  })

  it('under a finished daily there are no chips: it is that daily’s board', async () => {
    const f = worker(CLIP)
    vi.stubGlobal('fetch', f)
    render(
      <Leaderboard mode="clip" filter={ROCK} dateKey={DAY} token={TOKEN} />,
    )
    expect(await screen.findByText('on clip~d1980~grock')).toBeTruthy()
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.queryByRole('button', { name: /Everyone/ })).toBeNull()
    expect(listed(f)).toEqual([])
  })

  it('every genre ticked is no filter: it opens on Everyone, with no chip of its own', async () => {
    vi.stubGlobal('fetch', worker())
    render(
      <Screen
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
            'Gospel & Worship',
          ],
        }}
      />,
    )
    expect(await screen.findByText('on clip')).toBeTruthy()
    expect(chips()).toEqual(['Everyone'])
  })

  describe('guesses', () => {
    const ix = buildIndex(makeCatalog(40, 30))
    const keys = dailyLineup(ix, 'mix', DAY).map((it) => it.key)
    const label = (key: string) => recapLabel(buildQuestion(ix, key)!)
    const GUESSES = [
      { k: keys[0], s: [] },
      { k: keys[1], s: ['Amber Mistake'] },
      { k: keys[2], s: [null, 'Bison Mistake'] },
      { k: keys[3], s: [null] },
      { k: 'tracks:gone', s: ['one', 'two', 'three', 'four'] },
    ]
    const row = (name: string, more: object = {}) => ({
      name,
      score: 225,
      marks: '43200',
      streak: 0,
      ...more,
    })
    const serving = (body: object) =>
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => answer(200, { ok: true, total: 2, ...body })),
      )
    const board = () => (
      <Leaderboard mode="mix" dateKey={DAY} token={TOKEN} ix={ix} />
    )

    it('a name with guesses behind it opens them: each question, its mistakes and hints', async () => {
      serving({
        entries: [row('Ada', { guesses: GUESSES }), row('Bo', { you: true })],
      })
      render(board())
      const ada = await screen.findByRole('button', { name: /Ada/ })
      expect(ada.getAttribute('aria-expanded')).toBe('false')
      // No guesses came for Bo: just a name, as before.
      expect(screen.queryByRole('button', { name: /Bo/ })).toBeNull()
      expect(screen.queryByText('✗ Amber Mistake')).toBeNull()

      fireEvent.click(ada)
      expect(ada.getAttribute('aria-expanded')).toBe('true')
      const list = screen.getByRole('list', { name: 'Ada’s guesses' })
      const items = within(list).getAllByRole('listitem')
      expect(items).toHaveLength(5)
      for (const i of [0, 1, 2, 3])
        expect(items[i].textContent).toContain(label(keys[i]))
      expect(within(items[0]).queryByText(/✗|Hint/)).toBeNull()
      expect(within(items[1]).getByText('✗ Amber Mistake')).toBeTruthy()
      expect(
        within(items[2])
          .getAllByText(/✗|Hint/)
          .map((c) => c.textContent),
      ).toEqual(['💡 Hint taken', '✗ Bison Mistake'])
      expect(within(items[3]).getByText('💡 Hint taken')).toBeTruthy()
      // A question this catalogue does not have still shows what was guessed.
      expect(items[4].textContent).toContain('No longer in the catalogue')
      expect(within(items[4]).getAllByText(/✗/)).toHaveLength(4)

      fireEvent.click(ada)
      expect(screen.queryByRole('list', { name: 'Ada’s guesses' })).toBeNull()
    })

    it('one row is open at a time', async () => {
      serving({
        entries: [
          row('Ada', { guesses: GUESSES }),
          row('Cy', { guesses: GUESSES }),
        ],
      })
      render(board())
      fireEvent.click(await screen.findByRole('button', { name: /Ada/ }))
      fireEvent.click(screen.getByRole('button', { name: /Cy/ }))
      expect(screen.queryByRole('list', { name: 'Ada’s guesses' })).toBeNull()
      expect(screen.getByRole('list', { name: 'Cy’s guesses' })).toBeTruthy()
    })

    it('guesses that do not read as guesses leave the name as it was', async () => {
      serving({ entries: [row('Ada', { guesses: [{ k: 'x' }] })] })
      render(board())
      expect(await screen.findByText('Ada')).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Ada/ })).toBeNull()
    })

    it('without the catalogue there is nothing to name the questions with: no button', async () => {
      serving({ entries: [row('Ada', { guesses: GUESSES })] })
      render(<Leaderboard mode="mix" dateKey={DAY} token={TOKEN} />)
      expect(await screen.findByText('Ada')).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Ada/ })).toBeNull()
    })

    it('says how to see the guesses while the board keeps them back', async () => {
      serving({ entries: [row('Ada')], locked: true })
      render(board())
      expect(await screen.findByText('Ada')).toBeTruthy()
      expect(screen.getByText(/Finish this daily to see/)).toBeTruthy()
      cleanup()
      serving({ entries: [row('Ada')] })
      render(board())
      expect(await screen.findByText('Ada')).toBeTruthy()
      expect(screen.queryByText(/Finish this daily to see/)).toBeNull()
    })
  })

  describe('a player’s stats', () => {
    const row = (name: string, more: object = {}) => ({
      name,
      score: 500,
      marks: '44444',
      streak: 2,
      ...more,
    })
    /** A worker with one board, and `/player` answering `player`. */
    const serving = (entries: object[], player: () => unknown) => {
      const f = vi.fn(async (url: string, _init: RequestInit) =>
        url.endsWith('/player')
          ? (player() as ReturnType<typeof answer>)
          : answer(200, { ok: true, total: entries.length, entries }),
      )
      vi.stubGlobal('fetch', f)
      return f
    }
    const ADA = {
      ok: true,
      name: 'Ada',
      streaks: [{ board: 'clip', current: 2, best: 5, last: DAY }],
      scores: [
        { board: 'clip', date: DAY, marks: '44444' },
        { board: 'clip', date: '2026-12-09', marks: '43210' },
        { board: 'mix~deep', date: DAY, marks: '00001' },
      ],
    }
    const board = () => (
      <Leaderboard mode="clip" dateKey={DAY} token={TOKEN} today={DAY} />
    )
    const value = (within_: HTMLElement, term: string) =>
      within(within_).getByText(term, { selector: 'dt' }).nextElementSibling
        ?.textContent

    it('a row opens its player’s stats: asked for by the row, shown in a dialog', async () => {
      const f = serving([row('Ada', { id: 7 }), row('Bo', { id: 9 })], () =>
        answer(200, ADA),
      )
      render(board())
      const opener = await screen.findByRole('button', { name: 'Ada’s stats' })
      opener.focus()
      fireEvent.click(opener)
      const dialog = await screen.findByRole('dialog', { name: 'Ada’s stats' })
      const sent = f.mock.calls.filter((c) => c[0].endsWith('/player'))
      expect(sent).toHaveLength(1)
      expect(JSON.parse(String(sent[0][1].body))).toEqual({
        board: 'clip',
        date: DAY,
        id: 7,
      })
      const all = (
        await within(dialog).findByRole('heading', {
          level: 3,
          name: 'All games',
        })
      ).closest('section')!
      expect(value(all, 'Dailies finished')).toBe('3')
      expect(value(all, 'Total points')).toBe('775')
      const clip = within(dialog)
        .getByRole('heading', { level: 3, name: /Needle Drop/ })
        .closest('section')!
      expect(value(clip, 'Days played')).toBe('2')
      expect(value(clip, 'Streak')).toBe('🔥 2')
      expect(value(clip, 'Best streak')).toBe('5')
      // Theirs, not the viewer's: said so, and nothing about "this device".
      expect(within(dialog).getByText('How they answered')).toBeTruthy()
      expect(within(dialog).queryByText(/this device|your/i)).toBeNull()
      expect(
        within(dialog).getByRole('table', {
          name: 'Other Daily Mixtape dailies',
        }),
      ).toBeTruthy()

      // Focus went into the dialog, and comes back to the row it was opened from.
      expect(document.activeElement).toBe(dialog)
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Ada’s stats' }),
      )
    })

    it('a row with no id (an older worker) has no stats to open', async () => {
      serving([row('Ada')], () => answer(404, { error: 'not found' }))
      render(board())
      expect(await screen.findByText('Ada')).toBeTruthy()
      expect(screen.queryByRole('button', { name: /stats/ })).toBeNull()
    })

    it('says so when the stats do not come, and when there are none', async () => {
      let reply = answer(404, { error: 'not found' })
      serving([row('Ada', { id: 7 })], () => reply)
      render(board())
      fireEvent.click(
        await screen.findByRole('button', { name: 'Ada’s stats' }),
      )
      expect(
        await screen.findByText('These stats are unavailable right now.'),
      ).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))

      reply = answer(200, { ok: true, name: 'Ada', streaks: [], scores: 'x' })
      fireEvent.click(screen.getByRole('button', { name: 'Ada’s stats' }))
      expect(await screen.findByText('Nothing on record yet.')).toBeTruthy()
    })

    it('Escape closes the dialog', async () => {
      serving([row('Ada', { id: 7 })], () => answer(200, ADA))
      render(board())
      fireEvent.click(
        await screen.findByRole('button', { name: 'Ada’s stats' }),
      )
      const dialog = await screen.findByRole('dialog')
      fireEvent.keyDown(dialog, { key: 'Escape' })
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })
})
