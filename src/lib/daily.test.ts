import { describe, expect, it } from 'vitest'
import { KINDS, MODES } from '../types'
import { buildIndex } from './catalog'
import {
  COOLDOWN_DAYS,
  EPOCH_DATE_KEY,
  QUESTIONS_PER_DAY,
  addDays,
  cooldownFor,
  dailyLineup,
  dateSeed,
  dayLineups,
  getDateKey,
  hashString,
  isValidDateKey,
  kindPlan,
  puzzleNumber,
} from './daily'
import { makeCatalog } from '../test/fixture'

describe('the things that decide every day’s puzzle (do not change casually)', () => {
  it('pins the hash, the seed and the epoch', () => {
    expect(hashString('')).toBe(1382371643)
    expect(hashString('spicy')).toBe(2435599319)
    expect(hashString('mix:2026-12-03|tracks:al1000')).toBe(4049247540)
    expect(dateSeed('mix', '2026-12-03')).toBe('mix:2026-12-03')
    expect(EPOCH_DATE_KEY).toBe('2026-12-01')
    expect(puzzleNumber('2026-12-01')).toBe(1)
    expect(puzzleNumber('2027-01-01')).toBe(32)
  })
})

describe('dates', () => {
  it('adds days across months and validates real dates only', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(isValidDateKey('2026-02-30')).toBe(false)
    expect(isValidDateKey('2026-12-03')).toBe(true)
    expect(isValidDateKey('12/03/2026')).toBe(false)
  })
  it('uses the calendar day of the given time zone', () => {
    const t = new Date('2026-12-04T03:30:00Z')
    expect(getDateKey(t, 'America/New_York')).toBe('2026-12-03')
    expect(getDateKey(t, 'Europe/Paris')).toBe('2026-12-04')
  })
})

describe('kindPlan', () => {
  it('is five of a kind for a single game', () => {
    expect(kindPlan('clip', 'x')).toEqual(Array(5).fill('clip'))
  })
  it('is one of each for the Mixtape, in an order set by the day', () => {
    const orders = new Set<string>()
    for (let d = 0; d < 20; d++) {
      const plan = kindPlan('mix', dateSeed('mix', addDays(EPOCH_DATE_KEY, d)))
      expect([...plan].sort()).toEqual([...KINDS].sort())
      orders.add(plan.join())
    }
    expect(orders.size).toBeGreaterThan(5)
  })
})

describe('cooldownFor', () => {
  it('is the base window, or what the pool can sustain', () => {
    expect(cooldownFor(1000, 5)).toBe(COOLDOWN_DAYS)
    // Never more than 60% of the pool locked away.
    expect(cooldownFor(100, 5)).toBe(11)
    expect(cooldownFor(60, 5)).toBe(6)
    expect(cooldownFor(5, 5)).toBe(0)
    expect(cooldownFor(0, 5)).toBe(0)
  })
})

describe('dayLineups', () => {
  const ix = buildIndex(makeCatalog(60, 45))
  const day = (n: number) => addDays(EPOCH_DATE_KEY, n)

  it('gives every game five questions of the right kinds', () => {
    const d = dayLineups(ix, day(0))
    for (const mode of MODES) {
      expect(d[mode]).toHaveLength(QUESTIONS_PER_DAY)
      expect(new Set(d[mode].map((it) => it.key)).size).toBe(5)
      if (mode !== 'mix')
        expect(d[mode].every((it) => it.kind === mode)).toBe(true)
    }
    expect(d.mix.map((it) => it.kind).sort()).toEqual([...KINDS].sort())
  })

  it('draws dailies from the easy tier only', () => {
    for (let n = 0; n < 40; n++)
      for (const mode of MODES)
        expect(
          dayLineups(ix, day(n))[mode].every((it) => it.tier === 'easy'),
        ).toBe(true)
  })

  it('is a pure function of the catalogue and the date', () => {
    const other = buildIndex(makeCatalog(60, 45))
    // Asked out of order, on a fresh index: same answer.
    const late = dailyLineup(other, 'mix', day(25)).map((it) => it.key)
    expect(dailyLineup(ix, 'mix', day(25)).map((it) => it.key)).toEqual(late)
    expect(dailyLineup(other, 'mix', day(3)).map((it) => it.key)).toEqual(
      dailyLineup(ix, 'mix', day(3)).map((it) => it.key),
    )
  })

  it('differs from day to day', () => {
    const a = dailyLineup(ix, 'tracks', day(0)).map((it) => it.key)
    const b = dailyLineup(ix, 'tracks', day(1)).map((it) => it.key)
    expect(a).not.toEqual(b)
  })

  it('does not repeat a question inside a game’s cooldown window', () => {
    for (const mode of MODES) {
      const perDay = mode === 'mix' ? 1 : QUESTIONS_PER_DAY
      const kinds = mode === 'mix' ? KINDS : [mode]
      const window = Math.min(
        ...kinds.map((k) =>
          cooldownFor(
            ix.pools[k].filter((it) => it.tier === 'easy').length,
            perDay,
          ),
        ),
      )
      expect(window).toBeGreaterThan(5)
      for (let n = 0; n < 60; n++) {
        const today = dailyLineup(ix, mode, day(n)).map((it) => it.key)
        for (let back = 1; back <= Math.min(window, n); back++) {
          const earlier = new Set(
            dailyLineup(ix, mode, day(n - back)).map((it) => it.key),
          )
          expect(today.filter((k) => earlier.has(k))).toEqual([])
        }
      }
    }
  })

  it('never asks about the same artist twice in a day, across all six games, while the pool allows', () => {
    // 45 easy artists, 30 questions a day.
    for (let n = 0; n < 30; n++) {
      const d = dayLineups(ix, day(n))
      const artists = MODES.flatMap((m) => d[m].map((it) => it.artist))
      expect(new Set(artists).size).toBe(artists.length)
    }
  })

  it('still fills a lineup from a tiny catalogue (fallbacks)', () => {
    const tiny = buildIndex(makeCatalog(3, 1))
    for (let n = 0; n < 10; n++)
      for (const mode of MODES)
        expect(dayLineups(tiny, day(n))[mode]).toHaveLength(5)
  })

  it('leaves other questions’ ranks alone when the catalogue grows', () => {
    // Ranks are per item: with no history in play (day 0), a bigger catalogue
    // can only swap in newcomers, never reshuffle the rest.
    const bigger = buildIndex(makeCatalog(61, 45))
    const before = dailyLineup(ix, 'clip', day(0)).map((it) => it.key)
    const after = dailyLineup(bigger, 'clip', day(0)).map((it) => it.key)
    expect(after).toEqual(before)
  })

  it('gives a day before the epoch a plain draw', () => {
    expect(dailyLineup(ix, 'mix', '2026-11-01')).toHaveLength(5)
  })
})
