import { describe, expect, it } from 'vitest'
import { ERAS, KINDS, MODES, eraOf, isMixed } from '../types'
import { buildIndex } from './catalog'
import {
  COOLDOWN_DAYS,
  EPOCH_DATE_KEY,
  MIN_FILTERED_ARTISTS,
  QUESTIONS_PER_DAY,
  addDays,
  cooldownFor,
  cooldownWindow,
  dailyAvailable,
  dailyLineup,
  dateSeed,
  dayLineups,
  eraPlan,
  getDateKey,
  hashString,
  isValidDateKey,
  kindPlan,
  lineupFor,
  puzzleNumber,
} from './daily'
import { type Filter, GENRES, NO_FILTER, matches } from './filter'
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
      if (isMixed(mode))
        expect(d[mode].map((it) => it.kind).sort()).toEqual([...KINDS].sort())
      else expect(d[mode].every((it) => it.kind === mode)).toBe(true)
    }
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
      const window = cooldownWindow(ix, mode)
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

  it('never asks about the same artist twice in a day across the Mixtape and the five single games, while the pool allows', () => {
    // 45 easy artists, 30 questions a day. (The decade games come last and
    // are tied to an era, so they take what is left.)
    for (let n = 0; n < 30; n++) {
      const d = dayLineups(ix, day(n))
      const artists = MODES.slice(0, 6).flatMap((m) =>
        d[m].map((it) => it.artist),
      )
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

describe('the decade games', () => {
  const ix = buildIndex(makeCatalog(60, 45))
  const day = (n: number) => addDays(EPOCH_DATE_KEY, n)

  it('eraOf sorts years into the five eras', () => {
    expect(
      [1959, 1979, 1980, 1989, 1990, 1999, 2000, 2009, 2010, 2026].map(eraOf),
    ).toEqual([
      'classic',
      'classic',
      '80s',
      '80s',
      '90s',
      '90s',
      '00s',
      '00s',
      'now',
      'now',
    ])
  })

  it('the Time Machine plans the eras oldest first; the others plan none', () => {
    expect(eraPlan('eras', 'x')).toEqual(ERAS)
    expect(eraPlan('mix', 'x')).toEqual([null, null, null, null, null])
    expect(eraPlan('clip', 'x')).toEqual([null, null, null, null, null])
  })

  it('Decade Roulette spins the same eras for everyone, different from day to day', () => {
    const spins = new Set<string>()
    for (let n = 0; n < 30; n++) {
      const plan = eraPlan('spin', dateSeed('spin', day(n)))
      expect(plan).toHaveLength(5)
      expect(plan.every((e) => e !== null && ERAS.includes(e))).toBe(true)
      expect(eraPlan('spin', dateSeed('spin', day(n)))).toEqual(plan)
      spins.add(plan.join())
    }
    expect(spins.size).toBeGreaterThan(20)
  })

  it('every question comes from the era its slot asked for, one of each kind', () => {
    for (let n = 0; n < 40; n++)
      for (const mode of ['eras', 'spin'] as const) {
        const lineup = dailyLineup(ix, mode, day(n))
        expect(lineup.map((it) => it.era)).toEqual(
          eraPlan(mode, dateSeed(mode, day(n))),
        )
        expect(new Set(lineup.map((it) => it.kind)).size).toBe(5)
        expect(lineup.every((it) => it.tier === 'easy')).toBe(true)
      }
  })

  it('falls back to any era when one is empty', () => {
    const c = makeCatalog(12, 12)
    for (const al of c.albums) al.y = 1995
    const flat = buildIndex(c)
    expect(dailyLineup(flat, 'eras', day(0))).toHaveLength(5)
  })
})

describe('filtered dailies', () => {
  const ix = buildIndex(makeCatalog(60, 45))
  const day = (n: number) => addDays(EPOCH_DATE_KEY, n)
  const keys = (mode: Parameters<typeof lineupFor>[1], f: Filter, n: number) =>
    lineupFor(ix, mode, f, day(n))!.map((it) => it.key)
  const ROCK: Filter = { decades: [], genres: ['Rock'] }
  const OLD: Filter = { decades: [1970, 1980], genres: [] }

  it('no filter (or every genre ticked) is the official daily, untouched', () => {
    for (const mode of MODES)
      for (const n of [0, 7, 20]) {
        expect(lineupFor(ix, mode, NO_FILTER, day(n))).toBe(
          dailyLineup(ix, mode, day(n)),
        )
        expect(
          lineupFor(ix, mode, { decades: [], genres: [...GENRES] }, day(n)),
        ).toBe(dailyLineup(ix, mode, day(n)))
      }
  })

  it('asks five easy questions that all pass the filter, of the right kinds', () => {
    for (const f of [ROCK, OLD])
      for (const mode of MODES)
        for (let n = 0; n < 30; n++) {
          const lineup = lineupFor(ix, mode, f, day(n))!
          expect(lineup).toHaveLength(QUESTIONS_PER_DAY)
          expect(new Set(lineup.map((it) => it.key)).size).toBe(5)
          expect(lineup.every((it) => matches(f, it))).toBe(true)
          expect(lineup.every((it) => it.tier === 'easy')).toBe(true)
          if (isMixed(mode))
            expect(lineup.map((it) => it.kind).sort()).toEqual(
              [...KINDS].sort(),
            )
          else expect(lineup.every((it) => it.kind === mode)).toBe(true)
        }
  })

  it('is a pure function of the catalogue, the filter and the date', () => {
    const other = buildIndex(makeCatalog(60, 45))
    const late = lineupFor(other, 'clip', ROCK, day(25))!.map((it) => it.key)
    expect(keys('clip', ROCK, 25)).toEqual(late)
    expect(lineupFor(other, 'clip', ROCK, day(3))!.map((it) => it.key)).toEqual(
      keys('clip', ROCK, 3),
    )
    // However the filter was ticked, it is the same board.
    expect(
      lineupFor(ix, 'mix', { decades: [1980, 1970, 1970], genres: [] }, day(4)),
    ).toBe(lineupFor(ix, 'mix', OLD, day(4)))
  })

  it('is its own draw: different day to day, and from one filter to the next', () => {
    expect(keys('clip', ROCK, 0)).not.toEqual(keys('clip', ROCK, 1))
    expect(keys('clip', ROCK, 0)).not.toEqual(
      keys('clip', { decades: [], genres: ['Rock', 'Pop'] }, 0),
    )
  })

  it('does not repeat a question from the day before (or inside its window)', () => {
    for (const f of [ROCK, OLD])
      for (const mode of MODES)
        for (let n = 1; n < 40; n++) {
          const before = new Set(keys(mode, f, n - 1))
          expect(keys(mode, f, n).filter((k) => before.has(k))).toEqual([])
        }
  })

  it('never asks about the same artist twice in a day', () => {
    for (let n = 0; n < 30; n++) {
      const artists = lineupFor(ix, 'mix', ROCK, day(n))!.map((it) => it.artist)
      expect(new Set(artists).size).toBe(5)
    }
  })

  it('in a decade game the filter wins over the slot’s era', () => {
    const eighties: Filter = { decades: [1980], genres: [] }
    expect(dailyAvailable(ix, 'eras', eighties)).toBe(true)
    for (let n = 0; n < 10; n++)
      expect(
        lineupFor(ix, 'eras', eighties, day(n))!.every(
          (it) => it.era === '80s',
        ),
      ).toBe(true)
    // With only a genre ticked the Time Machine still rides the eras.
    expect(lineupFor(ix, 'eras', ROCK, day(0))!.map((it) => it.era)).toEqual(
      ERAS,
    )
  })

  it('is unavailable when the filter leaves too little to vary from day to day', () => {
    // The fixture has no Country at all.
    const country: Filter = { decades: [], genres: ['Country'] }
    // One year of one genre: a handful of albums.
    const thin: Filter = { decades: [1970], genres: ['Rock'] }
    for (const mode of MODES) {
      expect(dailyAvailable(ix, mode, NO_FILTER)).toBe(true)
      expect(dailyAvailable(ix, mode, ROCK)).toBe(true)
      expect(dailyAvailable(ix, mode, country)).toBe(false)
      expect(lineupFor(ix, mode, country, day(0))).toBeNull()
    }
    const easy = ix.pools.tracks.filter(
      (it) => it.tier === 'easy' && matches(thin, it),
    )
    // Five a day from one pool needs more than one a day from each.
    expect(easy.length).toBeLessThan(17)
    expect(easy.length).toBeGreaterThanOrEqual(4)
    expect(dailyAvailable(ix, 'tracks', thin)).toBe(false)
    // And any daily needs enough different artists to go round.
    expect(new Set(easy.map((it) => it.artist)).size).toBeLessThan(
      MIN_FILTERED_ARTISTS,
    )
    expect(dailyAvailable(ix, 'mix', thin)).toBe(false)
  })

  it('needs ten artists: one prolific artist cannot carry a daily alone', () => {
    const c = makeCatalog(12, 12)
    // Twenty-four easy Rock albums, but by only eight artists.
    c.albums.forEach((al, i) => {
      al.g = 'Rock'
      al.a = `artist-${i % 8}`
    })
    const few = buildIndex(c)
    expect(dailyAvailable(few, 'tracks', ROCK)).toBe(false)
    expect(dailyAvailable(few, 'mix', ROCK)).toBe(false)
    c.albums.forEach((al, i) => (al.a = `artist-${i % 10}`))
    const enough = buildIndex(c)
    expect(dailyAvailable(enough, 'tracks', ROCK)).toBe(true)
    expect(dailyAvailable(enough, 'mix', ROCK)).toBe(true)
  })

  it('gives a day before the epoch a plain draw', () => {
    expect(lineupFor(ix, 'mix', ROCK, '2026-11-01')).toHaveLength(5)
  })

  it('pins a filtered board’s seed (do not change casually)', () => {
    // `<board id>:<date>|<kind>:<id>` — the board id stands where the game's did.
    expect(hashString('clip~grock:2026-12-03|clip:s5000')).toBe(1766225522)
  })
})
