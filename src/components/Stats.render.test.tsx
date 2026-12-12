// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import type { BoardId } from '../lib/board'
import { newQuestion } from '../lib/game'
import { type DailyGame, saveDaily, saveStats } from '../lib/storage'
import { questionFromMark } from '../lib/sync'
import { Stats } from './Stats'

const TODAY = '2026-12-20'
const LINEUP = ['tracks:al1', 'cover:al2', 'clip:s1', 'finish:s2', 'lyric:s3']

/** A finished daily with those marks ('4' no hints … '0' missed). */
function game(board: BoardId, dateKey: string, marks: string): DailyGame {
  const mode = board.split('~')[0] as DailyGame['mode']
  return {
    mode,
    ...(board === mode ? {} : { board }),
    dateKey,
    lineup: LINEUP,
    questions: [...marks].map(questionFromMark),
  }
}
const streak = (current: number, best: number, lastDate: string) => ({
  current,
  best,
  lastDate,
  played: 0,
  totalPoints: 0,
})

beforeEach(() => localStorage.clear())
afterEach(cleanup)

/** A "term: value" pair of a description list, as text. */
const value = (within_: HTMLElement, term: string) =>
  within(within_).getByText(term, { selector: 'dt' }).nextElementSibling
    ?.textContent
const card = (name: RegExp) =>
  screen.getByRole('heading', { level: 3, name }).closest('section')!

describe('Stats', () => {
  it('with nothing played: says so, and where the numbers come from', () => {
    render(<Stats today={TODAY} />)
    expect(screen.getByRole('heading', { name: 'Your stats' })).toBeTruthy()
    expect(screen.getByText(/Nothing here yet/)).toBeTruthy()
    expect(
      screen.getByText(/history is per device; streaks follow your account/),
    ).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull()
  })

  it('signed in, leaves out days that belong to another account on this device', () => {
    saveDaily({ ...game('clip', '2026-12-18', '44444'), owner: 'someone' })
    saveDaily({ ...game('clip', '2026-12-19', '44440'), owner: 'spicyal' })
    // Played before signing in: nobody's yet, so it counts.
    saveDaily(game('clip', TODAY, '44400'))
    const view = render(<Stats today={TODAY} username="spicyal" />)
    expect(value(card(/Needle Drop/), 'Days played')).toBe('2')
    expect(value(card(/Needle Drop/), 'Best')).toBe('400')
    view.unmount()
    // Signed out there is no telling whose is whose: all of it is shown.
    render(<Stats today={TODAY} />)
    expect(value(card(/Needle Drop/), 'Days played')).toBe('3')
    expect(value(card(/Needle Drop/), 'Best')).toBe('500')
  })

  it('an unfinished daily is not a day played', () => {
    const half = game('clip', TODAY, '44444')
    half.questions[4] = newQuestion()
    saveDaily(half)
    render(<Stats today={TODAY} />)
    expect(screen.getByText(/Nothing here yet/)).toBeTruthy()
  })

  describe('with dailies finished', () => {
    beforeEach(() => {
      saveDaily(game('clip', '2026-12-18', '44444')) // 500
      saveDaily(game('clip', '2026-12-19', '43210')) // 250
      saveDaily(game('clip', '2026-12-20', '00001')) // 25
      saveDaily(game('clip~deep', '2026-12-20', '33333')) // 375
      saveDaily(game('clip~d1980~grock', '2026-12-10', '22222')) // 250
      saveDaily(game('mix', '2026-12-20', '44444')) // 500
      saveStats('clip', streak(12, 15, TODAY))
      saveStats('clip~deep', streak(1, 4, TODAY))
      saveStats('mix', streak(3, 3, '2026-12-01'))
      render(<Stats today={TODAY} />)
    })

    it('sums up all games', () => {
      const all = screen
        .getByRole('heading', { level: 3, name: 'All games' })
        .closest('section')!
      expect(value(all, 'Days played')).toBe('4')
      expect(value(all, 'Dailies finished')).toBe('6')
      expect(value(all, 'Total points')).toBe('1,900')
      expect(value(all, 'Perfect games')).toBe('2')
      expect(screen.queryByText(/Nothing here yet/)).toBeNull()
    })

    it('shows a game’s days, scores and streaks', () => {
      const clip = card(/Needle Drop/)
      expect(value(clip, 'Days played')).toBe('3')
      expect(value(clip, 'Average')).toBe('258')
      expect(value(clip, 'Best')).toBe('500')
      expect(value(clip, 'Streak')).toBe('🔥 12')
      expect(value(clip, 'Best streak')).toBe('15')
      // The Mixtape's stored streak ended weeks ago; today starts a new one.
      const mix = card(/Daily Mixtape/)
      expect(value(mix, 'Streak')).toBe('🔥 1')
      expect(value(mix, 'Best streak')).toBe('3')
    })

    it('says how often each mark came up, with its square and in words', () => {
      const list = within(card(/Needle Drop/)).getByRole('list', {
        name: 'How you answered',
      })
      expect(
        within(list)
          .getAllByRole('listitem')
          .map((li) => li.textContent),
      ).toEqual([
        '🟩No hints6',
        '🟨One hint1',
        '🟧Two hints1',
        '🟥Multiple choice2',
        '⬛Missed5',
      ])
    })

    it('draws the last 30 days, and says in words what they hold', () => {
      const strip = within(card(/Needle Drop/)).getByRole('img', {
        name: 'Last 30 days: played 3, best 500',
      })
      const days = [...strip.querySelectorAll('[data-day]')]
      expect(days).toHaveLength(30)
      // What hovering a day's column shows (drawn by CSS from `data-tip`).
      expect(days[29].getAttribute('data-tip')).toBe('Dec 20 · 25 pts')
      expect(days[27].getAttribute('data-tip')).toBe('Dec 18 · 500 pts')
      expect(days[26].getAttribute('data-tip')).toBe('Dec 17 · not played')
      // No native tooltip as well: it would come up over the drawn one.
      expect(days.some((d) => d.hasAttribute('title'))).toBe(false)
      expect(days.filter((d) => d.className.includes('gap'))).toHaveLength(27)
    })

    it('lists a game’s other dailies under it, by name, in a table', () => {
      const table = within(card(/Needle Drop/)).getByRole('table', {
        name: 'Other Needle Drop dailies',
      })
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((th) => th.textContent),
      ).toEqual(['Daily', 'Played', 'Average', 'Best', 'Streak'])
      expect(
        within(table)
          .getAllByRole('row')
          .slice(1)
          .map((tr) => [...tr.children].map((c) => c.textContent)),
      ).toEqual([
        ['Needle Drop · Deep Cuts', '1', '375', '375', '🔥 1'],
        ['Needle Drop · 80s · Rock', '1', '250', '250', '–'],
      ])
      // The Mixtape has none: no table.
      expect(within(card(/Daily Mixtape/)).queryByRole('table')).toBeNull()
    })

    it('puts Needle Drop first, ahead of the Mixtape', () => {
      expect(
        screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
      ).toEqual(['All games', '🎧 Needle Drop', '📼 Daily Mixtape'])
    })

    it('opens another daily’s charts under its row, and closes them again', () => {
      const table = within(card(/Needle Drop/)).getByRole('table')
      const deep = within(table).getByRole('button', {
        name: 'Needle Drop · Deep Cuts',
      })
      const rock = within(table).getByRole('button', {
        name: 'Needle Drop · 80s · Rock',
      })
      expect(deep.getAttribute('aria-expanded')).toBe('false')
      expect(within(table).queryByRole('img')).toBeNull()

      fireEvent.click(deep)
      expect(deep.getAttribute('aria-expanded')).toBe('true')
      expect(rock.getAttribute('aria-expanded')).toBe('false')
      // Right under its own row, ahead of the next daily's.
      const detail = deep.closest('tr')!.nextElementSibling as HTMLElement
      expect(detail.contains(rock)).toBe(false)
      expect(
        within(detail)
          .getAllByRole('listitem')
          .map((li) => li.textContent),
      ).toEqual([
        '🟩No hints0',
        '🟨One hint5',
        '🟧Two hints0',
        '🟥Multiple choice0',
        '⬛Missed0',
      ])
      expect(
        within(detail).getByRole('img', {
          name: 'Last 30 days: played 1, best 375',
        }),
      ).toBeTruthy()
      expect(value(detail, 'Best streak')).toBe('4')

      // Each opens on its own.
      fireEvent.click(rock)
      expect(within(table).getAllByRole('img')).toHaveLength(2)

      fireEvent.click(deep)
      expect(deep.getAttribute('aria-expanded')).toBe('false')
      expect(within(table).getAllByRole('img')).toHaveLength(1)
    })

    it('names the games not played yet, in one line', () => {
      expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(3)
      expect(screen.getByText(/^Not played yet:/).textContent).toBe(
        'Not played yet: Track List, Cover Story, Finish the Lyric, Who Sang It?, Time Machine, Decade Roulette, Whose Album?, What Year?.',
      )
    })
  })

  it('a game only ever played filtered still gets its card', () => {
    saveDaily(game('cover~ghiphop', TODAY, '44444'))
    render(<Stats today={TODAY} />)
    const cover = card(/Cover Story/)
    expect(
      within(cover).getByText(/No Cover Story daily finished here yet/),
    ).toBeTruthy()
    expect(within(cover).getByRole('table')).toBeTruthy()
    expect(within(cover).queryByRole('img')).toBeNull()
  })
})
