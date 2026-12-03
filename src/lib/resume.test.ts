import { describe, expect, it } from 'vitest'
import { buildIndex } from './catalog'
import { QUESTIONS_PER_DAY, dailyLineup } from './daily'
import { newQuestion } from './game'
import { isWhole, resumable } from './resume'
import type { DailyGame } from './storage'
import { makeCatalog } from '../test/fixture'

const ix = buildIndex(makeCatalog(40, 30))
const DAY = '2026-12-10'
const lineup = dailyLineup(ix, 'tracks', DAY).map((it) => it.key)
const game = (over: Partial<DailyGame> = {}): DailyGame => ({
  mode: 'tracks',
  dateKey: DAY,
  lineup,
  questions: Array.from({ length: QUESTIONS_PER_DAY }, newQuestion),
  ...over,
})
const done = { ...newQuestion(), done: true }

describe('a saved daily that can be opened as it is', () => {
  it('needs a full lineup AND an answer slot for every question', () => {
    expect(isWhole(game())).toBe(true)
    expect(isWhole(game({ lineup: lineup.slice(1) }))).toBe(false)
    expect(isWhole(game({ lineup: [] }))).toBe(false)
    expect(isWhole(game({ questions: [] }))).toBe(false)
    expect(isWhole(game({ questions: [done, done, done, done] }))).toBe(false)
  })

  it('a game in progress needs every question it asks to still exist', () => {
    expect(resumable(ix, game())).toBe(true)
    expect(
      resumable(ix, game({ lineup: ['tracks:al-gone', ...lineup.slice(1)] })),
    ).toBe(false)
  })

  it('a finished day stands whatever happened to the catalogue', () => {
    expect(
      resumable(
        ix,
        game({
          lineup: ['tracks:al-gone', ...lineup.slice(1)],
          questions: lineup.map(() => done),
        }),
      ),
    ).toBe(true)
  })

  it('a malformed save is never resumable, finished-looking or not', () => {
    // [].every(…) is true: an empty list must not pass for a finished day.
    expect(resumable(ix, game({ questions: [] }))).toBe(false)
    expect(resumable(ix, game({ questions: [done, done] }))).toBe(false)
    expect(
      resumable(ix, game({ lineup: [], questions: lineup.map(() => done) })),
    ).toBe(false)
  })
})
