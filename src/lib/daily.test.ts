import { describe, expect, it } from 'vitest'
import { ERAS, KINDS, MIX_KINDS, MODES, eraOf, isMixed } from '../types'
import { buildIndex } from './catalog'
import {
  COOLDOWN_DAYS,
  DEEP_START_DATE_KEY,
  DEEP_TIERS,
  EPOCH_DATE_KEY,
  MIN_FILTERED_ARTISTS,
  MIN_FILTERED_WINDOW,
  MIX_SHUFFLE_START_DATE_KEY,
  QUESTIONS_PER_DAY,
  addDays,
  cooldownFor,
  cooldownWindow,
  dailyAvailable,
  dailyLineup,
  dateSeed,
  dayLineups,
  deepCooldownWindow,
  deepOpen,
  eraPlan,
  getDateKey,
  hashString,
  isValidDateKey,
  kindPlan,
  lineupFor,
  longDate,
  puzzleNumber,
  selectBoard,
  spareFor,
  tierPlan,
} from './daily'
import { boardId, isBoardId } from './board'
import { PINNED_LINEUPS, pinnedLineup } from './pins'
import { type Filter, GENRES, NO_FILTER, matches } from './filter'
import { makeCatalog } from '../test/fixture'

describe('the things that decide every day’s puzzle (do not change casually)', () => {
  it('pins the hash, the seed and the epoch', () => {
    expect(hashString('')).toBe(1382371643)
    expect(hashString('spicy')).toBe(2435599319)
    expect(hashString('mix:2026-12-03|tracks:al1000')).toBe(4049247540)
    expect(dateSeed('mix', '2026-12-03')).toBe('mix:2026-12-03')
    // #1 is the day the game opened (the owner's call, made that night).
    expect(EPOCH_DATE_KEY).toBe('2026-12-03')
    expect(puzzleNumber('2026-12-03')).toBe(1)
    expect(puzzleNumber('2026-12-04')).toBe(2)
    expect(puzzleNumber('2027-01-01')).toBe(30)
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
  it('is five different kinds for the Mixtape, in an order set by the day', () => {
    const orders = new Set<string>()
    for (let d = 0; d < 20; d++) {
      const plan = kindPlan('mix', dateSeed('mix', addDays(EPOCH_DATE_KEY, d)))
      expect(new Set(plan).size).toBe(5)
      expect(plan).toContain('clip')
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

describe('new games join at the end ("Whose Album?", issue #71; "What Year?")', () => {
  it("keeps KINDS (the decade games' plan) and appends each new game to MODES", () => {
    expect(KINDS).toEqual(['tracks', 'cover', 'clip', 'finish', 'lyric'])
    expect(MODES).toEqual([
      'mix',
      'tracks',
      'cover',
      'clip',
      'finish',
      'lyric',
      'eras',
      'spin',
      'whose',
      'year',
    ])
  })

  it("leaves every older game's lineups exactly as they were drawn without it", () => {
    const ix = buildIndex(makeCatalog(60, 45))
    for (const added of ['whose', 'year'] as const) {
      const older = MODES.slice(0, MODES.indexOf(added))
      // drawDay as it was before the new game: the same walk, older games only.
      const history: Record<string, string[]>[] = []
      for (let n = 0; n < 45; n++) {
        const date = addDays(EPOCH_DATE_KEY, n)
        const used = new Set<string>()
        const today: Record<string, string[]> = {}
        for (const mode of older) {
          const window = cooldownWindow(ix, mode, date)
          const recent = new Set(
            (window > 0 ? history.slice(-window) : []).flatMap((d) => d[mode]),
          )
          today[mode] = selectBoard(
            ix.pools,
            mode,
            dateSeed(mode, date),
            recent,
            used,
          ).map((it) => it.key)
        }
        history.push(today)
        const now = dayLineups(ix, date)
        for (const mode of older)
          expect(
            now[mode].map((it) => it.key),
            `${mode} ${date}`,
          ).toEqual(today[mode])
      }
    }
  })
})

describe('the shuffled Mixtape (five of the seven kinds a day, from its start date)', () => {
  const START = MIX_SHUFFLE_START_DATE_KEY
  const before = addDays(START, -1)

  it('pins its start date and the kinds it draws from (they decide puzzles)', () => {
    expect(START).toBe('2026-12-15')
    expect(MIX_KINDS).toEqual([
      'tracks',
      'cover',
      'clip',
      'finish',
      'lyric',
      'whose',
      'year',
    ])
  })

  it('leaves every day before it exactly as it was drawn', () => {
    expect(kindPlan('mix', 'mix:2026-12-03')).toEqual([
      'clip',
      'tracks',
      'finish',
      'cover',
      'lyric',
    ])
    expect(kindPlan('mix', 'mix:2026-12-14')).toEqual([
      'tracks',
      'clip',
      'cover',
      'lyric',
      'finish',
    ])
    expect(kindPlan('mix', 'mix~d1980:2026-12-14')).toEqual([
      'cover',
      'finish',
      'lyric',
      'tracks',
      'clip',
    ])
    expect(kindPlan('mix', 'mix~deep:2026-12-14')).toEqual([
      'tracks',
      'lyric',
      'clip',
      'cover',
      'finish',
    ])
    const ix = buildIndex(makeCatalog(60, 45))
    expect(dailyLineup(ix, 'mix', '2026-12-12').map((it) => it.key)).toEqual([
      'tracks:al1027',
      'lyric:s5161',
      'finish:s5069',
      'clip:s5256',
      'cover:al1003',
    ])
    expect(dailyLineup(ix, 'mix', before).map((it) => it.key)).toEqual([
      'tracks:al1054',
      'clip:s5260',
      'cover:al1013',
      'lyric:s5252',
      'finish:s5157',
    ])
  })

  it('from then on: five different kinds, a Needle Drop always, the rest by the day', () => {
    for (const board of ['mix', 'mix~d1980', 'mix~deep', 'mix~deep~grock']) {
      const seen = new Set<string>()
      const sets = new Set<string>()
      const clipAt = new Set<number>()
      for (let n = 0; n < 120; n++) {
        const plan = kindPlan('mix', `${board}:${addDays(START, n)}`)
        expect(plan).toHaveLength(5)
        expect(new Set(plan).size).toBe(5)
        expect(plan).toContain('clip')
        for (const k of plan) {
          expect(MIX_KINDS).toContain(k)
          seen.add(k)
        }
        sets.add([...plan].sort().join())
        clipAt.add(plan.indexOf('clip'))
      }
      expect(seen.size).toBe(7)
      // Four of the other six: fifteen ways, and a year meets most of them.
      expect(sets.size).toBeGreaterThan(10)
      expect(clipAt.size).toBe(5)
    }
  })

  it('leaves the decade games one of each of the five, as ever', () => {
    for (const mode of ['eras', 'spin'] as const)
      for (let n = 0; n < 30; n++)
        expect(
          [...kindPlan(mode, dateSeed(mode, addDays(START, n)))].sort(),
        ).toEqual([...KINDS].sort())
  })

  it('draws the official Mixtape by the plan, without repeats inside its cooldown', () => {
    const ix = buildIndex(makeCatalog(60, 45))
    for (let n = 0; n < 40; n++) {
      const date = addDays(START, n)
      const today = dailyLineup(ix, 'mix', date)
      expect(today.map((it) => it.kind)).toEqual(
        kindPlan('mix', dateSeed('mix', date)),
      )
      const window = cooldownWindow(ix, 'mix', date)
      expect(window).toBeGreaterThan(5)
      // (Days before the epoch are plain draws: no cooldown reaches them.)
      for (let back = 1; back <= Math.min(window, 12 + n); back++) {
        const earlier = new Set(
          dailyLineup(ix, 'mix', addDays(date, -back)).map((it) => it.key),
        )
        expect(today.filter((it) => earlier.has(it.key))).toEqual([])
      }
    }
  })

  it('counts all seven kinds in the Mixtape’s cooldown from then on', () => {
    // Twelve easy songs to date: the thinnest of the seven pools.
    const c = makeCatalog(60, 45)
    const keep = new Set(c.albums.slice(0, 4).map((al) => al.id))
    const ix = buildIndex(c)
    const thin = {
      ...ix,
      pools: {
        ...ix.pools,
        year: ix.pools.year.filter((it) => keep.has(ix.song.get(it.id)!.al)),
      },
    }
    expect(cooldownWindow(thin, 'mix', before)).toBe(
      cooldownWindow(ix, 'mix', before),
    )
    expect(cooldownWindow(thin, 'mix', START)).toBe(cooldownFor(12, 1))
    expect(cooldownWindow(thin, 'eras', START)).toBe(
      cooldownWindow(ix, 'eras', START),
    )
  })

  it('a filtered Mixtape needs enough of all seven kinds from then on, of the five before', () => {
    // A filter under which the five have plenty and "Whose Album?" nothing:
    // on every 80s album, the tracks that are not hits name the artist.
    const c = makeCatalog(140, 120)
    for (const al of c.albums)
      if (al.y >= 1980 && al.y < 1990) {
        const by = c.artists.find((a) => a.id === al.a)!.n
        al.tr = al.tr.map((t, i) => (al.h.includes(i) ? t : `${by} Jam ${i}`))
      }
    const ix = buildIndex(c)
    const eighties: Filter = { decades: [1980], genres: [] }
    expect(dailyAvailable(ix, 'mix', eighties, false, before)).toBe(true)
    expect(lineupFor(ix, 'mix', eighties, before)).toHaveLength(5)
    expect(dailyAvailable(ix, 'mix', eighties, false, START)).toBe(false)
    expect(dailyAvailable(ix, 'mix', eighties)).toBe(false)
    expect(lineupFor(ix, 'mix', eighties, START)).toBeNull()
    // The decade games go on as they were.
    expect(dailyAvailable(ix, 'spin', eighties, false, START)).toBe(
      dailyAvailable(ix, 'spin', eighties, false, before),
    )
  })

  it('a filtered and a Deep Cuts Mixtape follow the plan too', () => {
    const ix = buildIndex(makeCatalog(220, 150))
    const rock: Filter = { decades: [], genres: ['Rock'] }
    for (const [f, deep] of [
      [rock, false],
      [NO_FILTER, true],
    ] as const) {
      expect(dailyAvailable(ix, 'mix', f, deep, START)).toBe(true)
      for (let n = 0; n < 20; n++) {
        const date = addDays(START, n)
        expect(
          lineupFor(ix, 'mix', f, date, deep)!.map((it) => it.kind),
        ).toEqual(kindPlan('mix', `${boardId('mix', f, deep)}:${date}`))
      }
    }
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
      for (let n = 0; n < 60; n++) {
        const window = cooldownWindow(ix, mode, day(n))
        expect(window).toBeGreaterThan(5)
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
  // 120 easy artists: forty a genre (eighty albums), and about a hundred
  // albums from the 70s and 80s — a week of cooldown (MIN_FILTERED_WINDOW)
  // for every game under ROCK and under OLD.
  const make = () => buildIndex(makeCatalog(140, 120))
  const ix = make()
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
          expect(lineup.map((it) => it.kind)).toEqual(
            kindPlan(mode, `${boardId(mode, f)}:${day(n)}`),
          )
        }
  })

  it('is a pure function of the catalogue, the filter and the date', () => {
    const other = make()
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
    for (const mode of MODES) {
      expect(dailyAvailable(ix, mode, NO_FILTER)).toBe(true)
      expect(dailyAvailable(ix, mode, ROCK)).toBe(true)
      expect(dailyAvailable(ix, mode, country)).toBe(false)
      expect(lineupFor(ix, mode, country, day(0))).toBeNull()
    }
    // One decade of one genre: sixteen easy albums, two each by eight
    // artists (every other Rock album is from the 90s).
    const thin: Filter = { decades: [1970], genres: ['Rock'] }
    const c = makeCatalog(60, 45)
    for (const al of c.albums)
      if (al.g === 'Rock')
        al.y = Number(al.a.replace('artist-', '')) < 24 ? 1975 : 1995
    const small = buildIndex(c)
    const easy = small.pools.tracks.filter(
      (it) => it.tier === 'easy' && matches(thin, it),
    )
    // Five a day from one pool needs more than one a day from each: this is
    // a week of cooldown for a mixed game, and nowhere near for Track List.
    expect(easy.length).toBeLessThan(67)
    expect(easy.length).toBeGreaterThanOrEqual(14)
    expect(cooldownFor(easy.length, 1)).toBeGreaterThanOrEqual(
      MIN_FILTERED_WINDOW,
    )
    expect(dailyAvailable(small, 'tracks', thin)).toBe(false)
    // And any daily needs enough different artists to go round.
    expect(new Set(easy.map((it) => it.artist)).size).toBeLessThan(
      MIN_FILTERED_ARTISTS,
    )
    expect(dailyAvailable(small, 'mix', thin)).toBe(false)
  })

  it('is only offered when nothing can come back within a week', () => {
    // One genre, every album easy, two albums an artist: the pool is the
    // only thing that varies.
    const rock = (artists: number) => {
      const c = makeCatalog(artists, artists)
      for (const al of c.albums) al.g = 'Rock'
      return buildIndex(c)
    }
    expect(MIN_FILTERED_WINDOW).toBe(7)
    // Five a day from one pool: 67 questions rest one for seven days.
    // 33 artists are 66 albums (one short), 34 are 68.
    expect(cooldownFor(66, 5)).toBe(6)
    expect(cooldownFor(67, 5)).toBe(7)
    expect(dailyAvailable(rock(33), 'tracks', ROCK)).toBe(false)
    expect(dailyAvailable(rock(34), 'tracks', ROCK)).toBe(true)
    // Three songs an album: the song games get there with fewer albums.
    expect(dailyAvailable(rock(12), 'clip', ROCK)).toBe(true)
    expect(dailyAvailable(rock(11), 'clip', ROCK)).toBe(false)
    // One of each kind a day: 14 of each rest one for seven days.
    expect(cooldownFor(13, 1)).toBe(6)
    expect(cooldownFor(14, 1)).toBe(7)
    expect(dailyAvailable(rock(10), 'mix', ROCK)).toBe(true)
    // And it holds: nothing asked in the last seven days is asked again.
    const ix34 = rock(34)
    for (const mode of ['tracks', 'clip', 'mix'] as const) {
      const seen: string[][] = []
      for (let n = 0; n < 40; n++) {
        const today = lineupFor(ix34, mode, ROCK, day(n))!.map((it) => it.key)
        const recent = new Set(seen.slice(-MIN_FILTERED_WINDOW).flat())
        expect(
          today.filter((k) => recent.has(k)),
          `${mode} day ${n}`,
        ).toEqual([])
        seen.push(today)
      }
    }
  })

  it('needs ten artists: one prolific artist cannot carry a daily alone', () => {
    const c = makeCatalog(34, 34)
    // Sixty-eight easy Rock albums (a week of cooldown for any game), but
    // by only eight artists.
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

describe('easy within its decade (`de`)', () => {
  // 20 easy artists and 480 others: about eight easy albums a decade — no
  // decade has a daily — and some hundred medium ones.
  const plain = () => makeCatalog(500, 20)
  const marked = () => {
    const c = plain()
    for (const al of c.albums) if (al.t === 'medium') al.de = 1
    return c
  }
  const day = (n: number) => addDays(EPOCH_DATE_KEY, n)
  const EIGHTIES: Filter = { decades: [1980], genres: [] }
  const ROCK: Filter = { decades: [], genres: ['Rock'] }
  const keysOf = (items: readonly { key: string }[] | null) =>
    items?.map((it) => it.key)

  it('counts as easy in a daily for decades the player picked', () => {
    const before = buildIndex(plain())
    const ix = buildIndex(marked())
    for (const mode of MODES) {
      expect(dailyAvailable(before, mode, EIGHTIES), mode).toBe(false)
      expect(dailyAvailable(ix, mode, EIGHTIES), mode).toBe(true)
    }
    const asked = [0, 1, 2].flatMap((n) =>
      lineupFor(ix, 'tracks', EIGHTIES, day(n))!,
    )
    for (const it of asked) {
      expect(it.tier === 'easy' || it.decadeEasy).toBe(true)
      expect(Math.floor(it.year / 10) * 10).toBe(1980)
    }
    expect(asked.some((it) => it.decadeEasy)).toBe(true)
  })

  it('is drawn like any easy question: the day’s five are by different artists', () => {
    // One act with a great many easy songs in the decade, as The Beatles
    // have in the 60s: once the cooldown rests the rest of the easy tier,
    // the day must not fall back on that act alone.
    const c = marked()
    const big = c.albums.filter((al) => al.t === 'easy').slice(0, 30)
    for (const al of big) {
      al.a = big[0].a
      al.y = 1985
    }
    const ix = buildIndex(c)
    for (let n = 0; n < 40; n++) {
      const lineup = lineupFor(ix, 'clip', EIGHTIES, day(n))!
      expect(new Set(lineup.map((it) => it.artist)).size, `day ${n}`).toBe(5)
    }
  })

  it('changes nothing where no decade is picked: the official daily, a genre, Deep Cuts', () => {
    const before = buildIndex(plain())
    const ix = buildIndex(marked())
    for (const mode of MODES)
      for (const n of [0, 1, 2]) {
        expect(keysOf(lineupFor(ix, mode, NO_FILTER, day(n)))).toEqual(
          keysOf(lineupFor(before, mode, NO_FILTER, day(n))),
        )
        expect(keysOf(lineupFor(ix, mode, ROCK, day(n)))).toEqual(
          keysOf(lineupFor(before, mode, ROCK, day(n))),
        )
        const deepDay = addDays(DEEP_START_DATE_KEY, n)
        expect(keysOf(lineupFor(ix, mode, NO_FILTER, deepDay, true))).toEqual(
          keysOf(lineupFor(before, mode, NO_FILTER, deepDay, true)),
        )
      }
  })

  it('can be the spare for a question of such a daily', () => {
    const c = marked()
    // No easy album in the decade at all: every question is a decade-easy one.
    for (const al of c.albums)
      if (al.t === 'easy' && al.y >= 1980 && al.y < 1990) al.y = 1995
    const ix = buildIndex(c)
    const lineup = lineupFor(ix, 'tracks', EIGHTIES, day(0))!.map(
      (it) => it.key,
    )
    const spare = spareFor(ix, 'tracks', EIGHTIES, day(0), lineup, 2)
    expect(spare?.decadeEasy).toBe(true)
    expect(lineup).not.toContain(spare!.key)
  })
})

describe('easy within its genre (`ge`)', () => {
  const day = (n: number) => addDays(EPOCH_DATE_KEY, n)
  const plain = () => makeCatalog(500, 20)
  const marked = () => {
    const c = plain()
    for (const al of c.albums) if (al.t === 'medium') al.ge = 1
    return c
  }
  const ROCK: Filter = { decades: [], genres: ['Rock'] }
  const EIGHTIES: Filter = { decades: [1980], genres: [] }
  const keysOf = (items: readonly { key: string }[] | null) =>
    items?.map((it) => it.key)

  it('counts as easy in a daily for genres the player picked, and is drawn by different artists', () => {
    const before = buildIndex(plain())
    const ix = buildIndex(marked())
    expect(dailyAvailable(before, 'tracks', ROCK)).toBe(false)
    expect(dailyAvailable(ix, 'tracks', ROCK)).toBe(true)
    let marks = 0
    for (let n = 0; n < 10; n++) {
      const lineup = lineupFor(ix, 'tracks', ROCK, day(n))!
      for (const it of lineup) {
        expect(it.genre).toBe('Rock')
        expect(it.tier === 'easy' || it.genreEasy).toBe(true)
        if (it.genreEasy) marks++
      }
      expect(new Set(lineup.map((it) => it.artist)).size).toBe(5)
    }
    expect(marks).toBeGreaterThan(0)
  })

  it('changes nothing where no genre is picked: the official daily, a decade, Deep Cuts', () => {
    const before = buildIndex(plain())
    const ix = buildIndex(marked())
    for (const mode of MODES)
      for (const n of [0, 1]) {
        expect(keysOf(lineupFor(ix, mode, NO_FILTER, day(n)))).toEqual(
          keysOf(lineupFor(before, mode, NO_FILTER, day(n))),
        )
        expect(keysOf(lineupFor(ix, mode, EIGHTIES, day(n)))).toEqual(
          keysOf(lineupFor(before, mode, EIGHTIES, day(n))),
        )
        const deepDay = addDays(DEEP_START_DATE_KEY, n)
        expect(keysOf(lineupFor(ix, mode, NO_FILTER, deepDay, true))).toEqual(
          keysOf(lineupFor(before, mode, NO_FILTER, deepDay, true)),
        )
      }
  })
})

describe('spareFor (the swap for a question that cannot be asked)', () => {
  // Forty easy Rock artists: every game has a Rock daily (a week of cooldown).
  const make = () => buildIndex(makeCatalog(140, 120))
  const ix = make()
  const day = (n: number) => addDays(EPOCH_DATE_KEY, n)
  const ROCK: Filter = { decades: [], genres: ['Rock'] }
  const keys = (mode: Parameters<typeof lineupFor>[1], f: Filter, n: number) =>
    lineupFor(ix, mode, f, day(n))!.map((it) => it.key)

  it('draws nothing itself: every lineup is exactly what it was', () => {
    // An index nobody ever asked a spare of…
    const plain = make()
    // …and one asked for spares first, out of order, before any lineup.
    const asked = make()
    for (const n of [12, 3, 20])
      for (const f of [NO_FILTER, ROCK])
        for (const mode of MODES)
          for (let slot = 0; slot < QUESTIONS_PER_DAY; slot++) {
            const lineup = lineupFor(plain, mode, f, day(n))!
            spareFor(
              asked,
              mode,
              f,
              day(n),
              lineup.map((it) => it.key),
              slot,
            )
          }
    for (let n = 0; n < 25; n++)
      for (const f of [NO_FILTER, ROCK])
        for (const mode of MODES)
          expect(
            lineupFor(asked, mode, f, day(n))!.map((it) => it.key),
          ).toEqual(lineupFor(plain, mode, f, day(n))!.map((it) => it.key))
    // The day's games drawn together, too.
    expect(dayLineups(asked, day(24))).toEqual(dayLineups(plain, day(24)))
  })

  it('is an easy question of the slot’s kind, not in the lineup and not a recent one', () => {
    for (const f of [NO_FILTER, ROCK])
      for (const mode of MODES)
        for (const n of [0, 9, 30]) {
          const lineup = keys(mode, f, n)
          const recent = new Set<string>()
          // What the draw itself was resting: the game's cooldown window (a
          // filtered board's is at least a week).
          const window =
            f === NO_FILTER
              ? cooldownWindow(ix, mode, day(n))
              : MIN_FILTERED_WINDOW
          for (let back = 1; back <= Math.min(n, window); back++)
            keys(mode, f, n - back).forEach((k) => recent.add(k))
          for (let slot = 0; slot < QUESTIONS_PER_DAY; slot++) {
            const spare = spareFor(ix, mode, f, day(n), lineup, slot)!
            expect(spare).toBeTruthy()
            expect(spare.kind).toBe(ix.item.get(lineup[slot])!.kind)
            expect(spare.tier).toBe('easy')
            expect(lineup).not.toContain(spare.key)
            expect(recent.has(spare.key)).toBe(false)
            expect(matches(f, spare)).toBe(true)
          }
        }
  })

  it('is the best-ranked of what is left, by an artist not asked about that day', () => {
    // Day 0: no cooldown in play yet, so "what is left" is easy to list.
    for (const f of [NO_FILTER, ROCK]) {
      const lineup = keys('clip', f, 0)
      const seed = `${boardId('clip', f)}:${day(0)}`
      // The official day keeps all its games' artists apart; a filtered
      // board only its own five.
      const asked = new Set(
        (f === NO_FILTER
          ? MODES.flatMap((m) => dayLineups(ix, day(0))[m])
          : lineup.map((k) => ix.item.get(k)!)
        ).map((it) => it.artist),
      )
      const left = ix.pools.clip
        .filter(
          (it) =>
            it.tier === 'easy' &&
            matches(f, it) &&
            !lineup.includes(it.key) &&
            !asked.has(it.artist),
        )
        .sort(
          (a, b) =>
            hashString(`${seed}|${a.key}`) - hashString(`${seed}|${b.key}`),
        )
      expect(left.length).toBeGreaterThan(1)
      expect(spareFor(ix, 'clip', f, day(0), lineup, 2)!.key).toBe(left[0].key)
    }
  })

  it('is the same spare for everyone', () => {
    const other = make()
    for (const f of [NO_FILTER, ROCK])
      for (const mode of MODES) {
        const lineup = keys(mode, f, 14)
        expect(spareFor(other, mode, f, day(14), lineup, 3)!.key).toBe(
          spareFor(ix, mode, f, day(14), lineup, 3)!.key,
        )
      }
  })

  it('keeps a decade game’s slot in its era', () => {
    for (const mode of ['eras', 'spin'] as const)
      for (const n of [0, 6]) {
        const lineup = keys(mode, NO_FILTER, n)
        const eras = eraPlan(mode, dateSeed(mode, day(n)))
        for (let slot = 0; slot < QUESTIONS_PER_DAY; slot++)
          expect(spareFor(ix, mode, NO_FILTER, day(n), lineup, slot)!.era).toBe(
            eras[slot],
          )
      }
  })

  it('never hands the same spare to two questions of one game', () => {
    const lineup = keys('finish', NO_FILTER, 2)
    const first = spareFor(ix, 'finish', NO_FILTER, day(2), lineup, 0)!
    const swapped = [first.key, ...lineup.slice(1)]
    const second = spareFor(ix, 'finish', NO_FILTER, day(2), swapped, 1)!
    expect(second.key).not.toBe(first.key)
    // Nor the question that was swapped out.
    expect(second.key).not.toBe(lineup[0])
    expect(swapped).not.toContain(second.key)
    expect(second.artist).not.toBe(first.artist)
  })

  it('is null when there is nothing fit to swap in', () => {
    // One easy artist: the lineup itself already leans on harder tiers.
    const tiny = buildIndex(makeCatalog(3, 1))
    const lineup = dailyLineup(tiny, 'tracks', day(0)).map((it) => it.key)
    expect(spareFor(tiny, 'tracks', NO_FILTER, day(0), lineup, 0)).toBeNull()
    // A slot that does not exist; a board that has no daily.
    expect(
      spareFor(ix, 'clip', NO_FILTER, day(0), keys('clip', NO_FILTER, 0), 5),
    ).toBeNull()
    const country: Filter = { decades: [], genres: ['Country'] }
    expect(spareFor(ix, 'clip', country, day(0), [], 0)).toBeNull()
  })
})

describe('Deep Cuts dailies (a second daily per game: medium and hard questions every day)', () => {
  // 150 easy artists (the filtered boards below all have a daily) and 70
  // medium/hard ones: 140 albums, some 28 an era — a week of cooldown
  // (MIN_FILTERED_WINDOW) for every game, the decade games included.
  const make = () => buildIndex(makeCatalog(220, 150))
  const ix = make()
  const day = (n: number) => addDays(DEEP_START_DATE_KEY, n)
  type M = Parameters<typeof lineupFor>[1]
  const deep = (mode: M, n: number, index = ix) =>
    lineupFor(index, mode, NO_FILTER, day(n), true)!
  const keys = (mode: M, n: number, index = ix) =>
    deep(mode, n, index).map((it) => it.key)
  const count = (lineup: { tier: string }[], tier: string) =>
    lineup.filter((it) => it.tier === tier).length

  it('pins the start date and the board id its seed is built on (do not change casually)', () => {
    expect(DEEP_START_DATE_KEY).toBe('2026-12-10')
    expect(boardId('clip', NO_FILTER, true)).toBe('clip~deep')
    expect(DEEP_TIERS).toEqual(['medium', 'hard'])
  })

  it('pins the tier plan: one slot for a hard question, two for a medium one, two open — placed by the day', () => {
    const seen = new Set<string>()
    for (let n = 0; n < 40; n++) {
      const seed = `clip~deep:${day(n)}`
      const plan = tierPlan(seed)
      expect(plan).toHaveLength(QUESTIONS_PER_DAY)
      expect(plan.filter((t) => t === 'hard')).toHaveLength(1)
      expect(plan.filter((t) => t === 'medium')).toHaveLength(2)
      expect(plan.filter((t) => t === null)).toHaveLength(2)
      expect(tierPlan(seed)).toEqual(plan)
      // The slots in rank order: the first is hard, the next two medium.
      const order = [0, 1, 2, 3, 4].sort(
        (x, y) =>
          hashString(`${seed}|tier|${x}`) - hashString(`${seed}|tier|${y}`) ||
          x - y,
      )
      expect(plan[order[0]]).toBe('hard')
      expect([plan[order[1]], plan[order[2]]]).toEqual(['medium', 'medium'])
      seen.add(plan.join())
    }
    expect(seen.size).toBeGreaterThan(5)
  })

  it('pins the draw: slot by slot, the best-ranked question of the slot’s tier under `<board id>:<date>`', () => {
    // Day one has no history, so the single-kind draw can be redone by hand:
    // each slot takes the best-ranked question of its tier (any tier for an
    // open slot) by an artist not yet asked about — never one the game's own
    // daily asks that day.
    for (const mode of KINDS) {
      const seed = `${mode}~deep:2026-12-10`
      const official = new Set(
        dailyLineup(ix, mode, '2026-12-10').map((it) => it.key),
      )
      const ranked = ix.pools[mode]
        .filter((it) => !official.has(it.key))
        .sort(
          (a, b) =>
            hashString(`${seed}|${a.key}`) - hashString(`${seed}|${b.key}`) ||
            (a.key < b.key ? -1 : 1),
        )
      const want: string[] = []
      const artists = new Set<string>()
      for (const tier of tierPlan(seed)) {
        const it = ranked.find(
          (r) => (tier === null || r.tier === tier) && !artists.has(r.artist),
        )!
        artists.add(it.artist)
        want.push(it.key)
      }
      expect(keys(mode, 0), mode).toEqual(want)
    }
  })

  it('is not offered, and cannot be drawn, before its start date', () => {
    expect(deepOpen(addDays(DEEP_START_DATE_KEY, -1))).toBe(false)
    expect(deepOpen(DEEP_START_DATE_KEY)).toBe(true)
    expect(deepOpen(day(40))).toBe(true)
    for (const mode of MODES) {
      expect(lineupFor(ix, mode, NO_FILTER, day(-1), true)).toBeNull()
      expect(lineupFor(ix, mode, NO_FILTER, EPOCH_DATE_KEY, true)).toBeNull()
      expect(lineupFor(ix, mode, NO_FILTER, '2026-11-01', true)).toBeNull()
      expect(
        spareFor(ix, mode, NO_FILTER, day(-1), keys(mode, 0), 0, true),
      ).toBeNull()
    }
  })

  it('asks five questions of the right kinds, by five artists: a hard one, two medium ones, and two of any tier', () => {
    let easy = 0
    for (const mode of MODES)
      for (let n = 0; n < 40; n++) {
        const lineup = deep(mode, n)
        const plan = tierPlan(`${mode}~deep:${day(n)}`)
        expect(lineup).toHaveLength(QUESTIONS_PER_DAY)
        expect(new Set(lineup.map((it) => it.key)).size).toBe(5)
        // Each slot holds the tier it was planned for.
        lineup.forEach((it, slot) => {
          if (plan[slot]) expect(it.tier, `${mode} ${n}`).toBe(plan[slot])
        })
        expect(count(lineup, 'hard')).toBeGreaterThanOrEqual(1)
        expect(count(lineup, 'medium')).toBeGreaterThanOrEqual(2)
        easy += count(lineup, 'easy')
        expect(new Set(lineup.map((it) => it.artist)).size, mode).toBe(5)
        expect(lineup.map((it) => it.kind)).toEqual(
          kindPlan(mode, `${mode}~deep:${day(n)}`),
        )
      }
    // The open slots take anything: easy questions are in Deep Cuts too.
    expect(easy).toBeGreaterThan(0)
  })

  describe('under the player’s music (a filtered Deep Cuts board)', () => {
    // 250 medium/hard artists: a third of them Rock, enough for every game.
    const big = buildIndex(makeCatalog(400, 150))
    const ROCK: Filter = { decades: [], genres: ['Rock'] }
    const rock = (mode: M, n: number, index = big) =>
      lineupFor(index, mode, ROCK, day(n), true)!

    it('is a board of its own, drawn from that music only', () => {
      for (const mode of MODES) {
        expect(dailyAvailable(big, mode, ROCK, true), mode).toBe(true)
        for (let n = 0; n < 20; n++) {
          const lineup = rock(mode, n)
          expect(lineup).toHaveLength(QUESTIONS_PER_DAY)
          expect(lineup.every((it) => matches(ROCK, it))).toBe(true)
          expect(new Set(lineup.map((it) => it.artist)).size, mode).toBe(5)
          expect(count(lineup, 'hard')).toBeGreaterThanOrEqual(1)
          expect(count(lineup, 'medium')).toBeGreaterThanOrEqual(2)
        }
        // Not everyone's Deep Cuts, and not the filtered daily.
        expect(rock(mode, 3)).not.toEqual(
          lineupFor(big, mode, NO_FILTER, day(3), true),
        )
        expect(rock(mode, 3)).not.toEqual(lineupFor(big, mode, ROCK, day(3)))
      }
      // The same board however the filter is ticked.
      expect(
        lineupFor(
          big,
          'mix',
          { decades: [], genres: ['Rock', 'Rock'] },
          day(3),
          true,
        ),
      ).toBe(rock('mix', 3))
    })

    it('is seeded by its own board id, and no day exists before the start date', () => {
      const seed = `clip~deep~grock:${day(0)}`
      expect(boardId('clip', ROCK, true)).toBe('clip~deep~grock')
      const plan = tierPlan(seed)
      rock('clip', 0).forEach((it, slot) => {
        if (plan[slot]) expect(it.tier).toBe(plan[slot])
      })
      expect(lineupFor(big, 'clip', ROCK, day(-1), true)).toBeNull()
    })

    it('rests a question for its own window, at least a week', () => {
      for (const mode of MODES) {
        const window = deepCooldownWindow(big, mode, ROCK)
        expect(window, mode).toBeGreaterThanOrEqual(MIN_FILTERED_WINDOW)
        const last = new Map<string, number>()
        for (let n = 0; n < 45; n++)
          for (const it of rock(mode, n)) {
            const before = last.get(it.key)
            if (before !== undefined)
              expect(n - before, `${mode} ${it.key}`).toBeGreaterThan(window)
            last.set(it.key, n)
          }
      }
    })

    it('is offered only when the music’s medium and hard questions can go a week without a repeat', () => {
      // 70 medium/hard artists, 23 of them Rock: 46 albums (too few for a
      // game of albums: 67), 138 songs.
      expect(dailyAvailable(ix, 'tracks', ROCK, true)).toBe(false)
      expect(lineupFor(ix, 'tracks', ROCK, day(0), true)).toBeNull()
      expect(dailyAvailable(ix, 'clip', ROCK, true)).toBe(true)
      expect(dailyAvailable(ix, 'mix', ROCK, true)).toBe(true)
      // The easy questions do not count towards it: plenty of easy Rock
      // (the filtered daily is offered), no Deep Cuts.
      const easyOnly = buildIndex(makeCatalog(160, 150))
      expect(dailyAvailable(easyOnly, 'clip', ROCK)).toBe(true)
      expect(dailyAvailable(easyOnly, 'clip', ROCK, true)).toBe(false)
      // Everyone's Deep Cuts is judged on its own.
      expect(dailyAvailable(ix, 'tracks', NO_FILTER, true)).toBe(true)
    })

    it('spares keep to the music and to the slot’s tier', () => {
      for (const mode of ['mix', 'clip', 'spin'] as const)
        for (const n of [0, 12]) {
          const lineup = rock(mode, n).map((it) => it.key)
          const plan = tierPlan(`${mode}~deep~grock:${day(n)}`)
          for (let slot = 0; slot < QUESTIONS_PER_DAY; slot++) {
            const spare = spareFor(big, mode, ROCK, day(n), lineup, slot, true)!
            expect(spare, `${mode} ${n} ${slot}`).toBeTruthy()
            expect(matches(ROCK, spare)).toBe(true)
            expect(spare.kind).toBe(big.item.get(lineup[slot])!.kind)
            if (plan[slot]) expect(spare.tier).not.toBe('easy')
            expect(lineup).not.toContain(spare.key)
          }
        }
    })
  })

  it('a hard slot takes a medium question rather than bring a hard one back early', () => {
    // Plenty of medium music, and two hard artists (four albums, twelve
    // songs): far fewer than a hard question a day for the cooldown.
    const catalog = makeCatalog(220, 150)
    const hardArtists = new Set(['artist-151', 'artist-153'])
    for (const al of catalog.albums)
      if (al.t === 'hard' && !hardArtists.has(al.a)) al.t = 'medium'
    const scarce = buildIndex(catalog)
    for (const mode of ['clip', 'tracks', 'mix'] as const) {
      expect(dailyAvailable(scarce, mode, NO_FILTER, true)).toBe(true)
      const window = deepCooldownWindow(scarce, mode)
      const last = new Map<string, number>()
      let hard = 0
      for (let n = 0; n < 40; n++) {
        const lineup = deep(mode, n, scarce)
        hard += count(lineup, 'hard')
        // Three slots are still never easy.
        expect(
          lineup.filter((it) => it.tier !== 'easy').length,
          `${mode} ${n}`,
        ).toBeGreaterThanOrEqual(3)
        for (const it of lineup) {
          const before = last.get(it.key)
          if (before !== undefined)
            expect(n - before, it.key).toBeGreaterThan(window)
          last.set(it.key, n)
        }
      }
      // The hard ones are asked, as often as the cooldown lets them be.
      expect(hard, mode).toBeGreaterThan(0)
    }
  })

  it('is a pure function of the catalogue and the date, whatever was asked first', () => {
    const other = make()
    const late = keys('mix', 25, other)
    expect(keys('mix', 25)).toEqual(late)
    expect(keys('mix', 3, other)).toEqual(keys('mix', 3))
    expect(deep('mix', 3)).toBe(deep('mix', 3))
  })

  it('is its own draw: not the official daily’s, and different from day to day', () => {
    expect(keys('clip', 0)).not.toEqual(keys('clip', 1))
    // Never a question the game's own daily asks that day — the official
    // one, or the filtered one under the same music.
    const ROCK: Filter = { decades: [], genres: ['Rock'] }
    for (const mode of MODES)
      for (let n = 0; n < 40; n++) {
        const official = new Set(
          dailyLineup(ix, mode, day(n)).map((it) => it.key),
        )
        expect(keys(mode, n).some((k) => official.has(k))).toBe(false)
        const filtered = lineupFor(ix, mode, ROCK, day(n))
        const deepRock = lineupFor(ix, mode, ROCK, day(n), true)
        if (filtered && deepRock)
          expect(
            deepRock.some((it) => filtered.some((f) => f.key === it.key)),
          ).toBe(false)
      }
  })

  it('walks its own history from the start date, and rests a question for its own window', () => {
    for (const mode of MODES) {
      const window = deepCooldownWindow(ix, mode)
      expect(window, mode).toBeGreaterThanOrEqual(MIN_FILTERED_WINDOW)
      const last = new Map<string, number>()
      for (let n = 0; n < 60; n++)
        for (const key of keys(mode, n)) {
          const before = last.get(key)
          if (before !== undefined)
            expect(n - before, `${mode} ${key}`).toBeGreaterThan(window)
          last.set(key, n)
        }
    }
    // The window comes from the medium/hard pool, not the easy one.
    const lopsided = buildIndex(makeCatalog(100, 20))
    expect(deepCooldownWindow(lopsided, 'clip')).toBeGreaterThan(
      cooldownWindow(lopsided, 'clip', DEEP_START_DATE_KEY),
    )
  })

  it('a decade game keeps to the era its slot planned', () => {
    const big = buildIndex(makeCatalog(200, 40))
    for (const mode of ['eras', 'spin'] as const)
      for (let n = 0; n < 20; n++)
        expect(
          lineupFor(big, mode, NO_FILTER, day(n), true)!.map((it) => it.era),
        ).toEqual(eraPlan(mode, `${mode}~deep:${day(n)}`))
  })

  it('is unavailable when the catalogue has too little medium and hard music', () => {
    // Three medium/hard artists: no room for five artists a day.
    const thin = buildIndex(makeCatalog(33, 30))
    for (const mode of MODES) {
      expect(dailyAvailable(thin, mode, NO_FILTER, true)).toBe(false)
      expect(lineupFor(thin, mode, NO_FILTER, day(0), true)).toBeNull()
      // The official daily is not affected.
      expect(dailyAvailable(thin, mode, NO_FILTER)).toBe(true)
    }
    for (const mode of MODES)
      expect(dailyAvailable(ix, mode, NO_FILTER, true)).toBe(true)
  })

  it('a decade game is only offered when every era can rest a question for a week (its real cooldown)', () => {
    // Plenty of medium and hard music, by seventy artists — but only
    // `eighties` albums of it from the 80s.
    const withEighties = (eighties: number) => {
      const catalog = makeCatalog(220, 150)
      const harder = catalog.albums.filter((al) => al.t !== 'easy')
      harder.forEach(
        (al, i) =>
          (al.y = i < eighties ? 1985 : [1975, 1995, 2005, 2015][i % 4]),
      )
      return buildIndex(catalog)
    }
    // Thirteen: a slot planned for the 80s could rest a question for six
    // days, one short of the week.
    const thinEra = withEighties(13)
    for (const mode of MODES) {
      const window = deepCooldownWindow(thinEra, mode)
      const decade = mode === 'eras' || mode === 'spin'
      if (decade) expect(window, mode).toBe(MIN_FILTERED_WINDOW - 1)
      else expect(window, mode).toBeGreaterThanOrEqual(MIN_FILTERED_WINDOW)
      // Offered exactly when the window it is drawn with is a week or more.
      expect(dailyAvailable(thinEra, mode, NO_FILTER, true), mode).toBe(!decade)
      expect(lineupFor(thinEra, mode, NO_FILTER, day(0), true) === null).toBe(
        decade,
      )
      // The official daily is not affected.
      expect(dailyAvailable(thinEra, mode, NO_FILTER)).toBe(true)
    }
    // One more album from the 80s is the week: the decade games are offered.
    const justEnough = withEighties(14)
    for (const mode of ['eras', 'spin'] as const) {
      expect(deepCooldownWindow(justEnough, mode), mode).toBe(
        MIN_FILTERED_WINDOW,
      )
      expect(dailyAvailable(justEnough, mode, NO_FILTER, true), mode).toBe(true)
      expect(lineupFor(justEnough, mode, NO_FILTER, day(0), true)).toHaveLength(
        QUESTIONS_PER_DAY,
      )
    }
    // Everywhere a deep daily is offered, it rests a question for a week.
    let offered = 0
    for (const index of [
      ix,
      buildIndex(makeCatalog(100, 20)),
      buildIndex(makeCatalog(60, 30)),
      thinEra,
      justEnough,
    ])
      for (const mode of MODES)
        if (dailyAvailable(index, mode, NO_FILTER, true)) {
          offered++
          expect(deepCooldownWindow(index, mode), mode).toBeGreaterThanOrEqual(
            MIN_FILTERED_WINDOW,
          )
        } else
          expect(deepCooldownWindow(index, mode), mode).toBeLessThan(
            MIN_FILTERED_WINDOW,
          )
    expect(offered).toBeGreaterThan(3 * MODES.length)
  })

  it('leaves every official and filtered lineup byte-for-byte as it was', () => {
    const ROCK: Filter = { decades: [], genres: ['Rock'] }
    const OLD: Filter = { decades: [1970, 1980], genres: [] }
    const MIX: Filter = { decades: [1990, 2000], genres: ['Pop', 'Rock'] }
    const filters = [ROCK, OLD, MIX]
    const snapshot = (index: ReturnType<typeof make>) => {
      const out: string[] = []
      for (let n = 0; n < 30; n++) {
        const date = addDays(EPOCH_DATE_KEY, n)
        for (const mode of MODES) {
          out.push(
            `${mode} ${date} ` +
              dailyLineup(index, mode, date)
                .map((it) => it.key)
                .join(','),
          )
          for (const f of filters)
            out.push(
              `${boardId(mode, f)} ${date} ` +
                (lineupFor(index, mode, f, date)
                  ?.map((it) => it.key)
                  .join(',') ?? 'none'),
            )
        }
      }
      return out
    }
    // An index never asked for a deep lineup…
    const plain = make()
    // …one asked for deep lineups (and spares) first, out of order…
    const asked = make()
    for (const n of [20, 2, 45])
      for (const mode of MODES) {
        const lineup = keys(mode, n, asked)
        spareFor(asked, mode, NO_FILTER, day(n), lineup, 0, true)
        dailyAvailable(asked, mode, NO_FILTER, true)
      }
    // …and one asked for them in between the others.
    const mixed = make()
    dailyLineup(mixed, 'mix', addDays(EPOCH_DATE_KEY, 4))
    for (const mode of MODES) keys(mode, 9, mixed)
    lineupFor(mixed, 'clip', ROCK, addDays(EPOCH_DATE_KEY, 12))
    for (const mode of MODES) keys(mode, 1, mixed)

    const want = snapshot(plain)
    expect(
      want.filter((line) => !line.endsWith('none')).length,
    ).toBeGreaterThan(30 * MODES.length * 2)
    expect(snapshot(asked)).toEqual(want)
    expect(snapshot(mixed)).toEqual(want)
    // And the deep lineups do not depend on what else was drawn, either.
    for (const mode of MODES)
      for (const n of [0, 9, 20])
        expect(keys(mode, n, plain)).toEqual(keys(mode, n, asked))
  })

  it('selectBoard prefers the easy tier unless told otherwise', () => {
    const seed = 'clip:2026-12-03'
    const byDefault = selectBoard(ix.pools, 'clip', seed, new Set(), new Set())
    expect(byDefault.every((it) => it.tier === 'easy')).toBe(true)
    expect(
      selectBoard(ix.pools, 'clip', seed, new Set(), new Set(), false, [
        'easy',
      ]),
    ).toEqual(byDefault)
    const hard = selectBoard(
      ix.pools,
      'clip',
      seed,
      new Set(),
      new Set(),
      false,
      ['medium', 'hard'],
    )
    expect(hard.every((it) => it.tier !== 'easy')).toBe(true)
  })

  it('spares keep to the slot’s tier (medium or hard where it was planned), outside the lineup and its cooldown', () => {
    for (const mode of MODES)
      for (const n of [0, 5, 30]) {
        const lineup = keys(mode, n)
        const recent = new Set<string>()
        const window = deepCooldownWindow(ix, mode)
        for (let back = 1; back <= Math.min(n, window); back++)
          keys(mode, n - back).forEach((k) => recent.add(k))
        for (let slot = 0; slot < QUESTIONS_PER_DAY; slot++) {
          const spare = spareFor(
            ix,
            mode,
            NO_FILTER,
            day(n),
            lineup,
            slot,
            true,
          )!
          expect(spare, `${mode} ${n} ${slot}`).toBeTruthy()
          expect(spare.kind).toBe(ix.item.get(lineup[slot])!.kind)
          const planned = tierPlan(`${mode}~deep:${day(n)}`)[slot]
          if (planned) expect(spare.tier).not.toBe('easy')
          expect(lineup).not.toContain(spare.key)
          expect(recent.has(spare.key)).toBe(false)
          // Nor one the game's own daily asks that day.
          expect(
            dailyLineup(ix, mode, day(n)).some((it) => it.key === spare.key),
          ).toBe(false)
        }
      }
  })

  it('names a date for people', () => {
    expect(longDate('2026-12-10')).toBe('December 10')
    expect(longDate('2027-01-01')).toBe('January 1')
  })
})

describe('pinned lineups (a day someone has already played, kept as it was)', () => {
  const ix = buildIndex(makeCatalog(140, 120))
  const day = addDays(EPOCH_DATE_KEY, 1)
  const ROCK: Filter = { decades: [], genres: ['Rock'] }
  const drawn = lineupFor(ix, 'mix', ROCK, day)!
  // Any five questions the catalogue has that the draw did not pick.
  const other = ix.pools.clip
    .filter((it) => !drawn.some((d) => d.key === it.key))
    .slice(0, 5)
  const pins = { [`${day}:${boardId('mix', ROCK)}`]: other.map((it) => it.key) }

  it('a pinned board is played on exactly its pinned questions that day', () => {
    expect(lineupFor(ix, 'mix', ROCK, day, false, pins)).toEqual(other)
    expect(pinnedLineup(ix, boardId('mix', ROCK), day, pins)).toEqual(other)
  })

  it('leaves every other day and every other board as drawn', () => {
    const next = addDays(day, 1)
    expect(lineupFor(ix, 'mix', ROCK, next, false, pins)).toEqual(
      lineupFor(ix, 'mix', ROCK, next),
    )
    expect(lineupFor(ix, 'clip', ROCK, day, false, pins)).toEqual(
      lineupFor(ix, 'clip', ROCK, day),
    )
    expect(lineupFor(ix, 'mix', NO_FILTER, day, false, pins)).toBe(
      dailyLineup(ix, 'mix', day),
    )
  })

  it('pins the official daily and Deep Cuts by their own board ids', () => {
    const official = { [`${day}:mix`]: other.map((it) => it.key) }
    expect(lineupFor(ix, 'mix', NO_FILTER, day, false, official)).toEqual(other)
    // Deep Cuts has no daily before its first day: nothing to pin there.
    const early = { [`${day}:mix~deep`]: other.map((it) => it.key) }
    expect(lineupFor(ix, 'mix', NO_FILTER, day, true, early)).toBeNull()
    const open = DEEP_START_DATE_KEY
    expect(lineupFor(ix, 'mix', NO_FILTER, open, true)).not.toBeNull()
    const deep = { [`${open}:mix~deep`]: other.map((it) => it.key) }
    expect(lineupFor(ix, 'mix', NO_FILTER, open, true, deep)).toEqual(other)
  })

  it('ignores a pin the catalogue cannot play whole, and draws instead', () => {
    const broken = {
      [`${day}:${boardId('mix', ROCK)}`]: [
        ...other.slice(0, 4).map((it) => it.key),
        'clip:gone',
      ],
    }
    expect(lineupFor(ix, 'mix', ROCK, day, false, broken)).toEqual(drawn)
    expect(pinnedLineup(ix, boardId('mix', ROCK), day, broken)).toBeNull()
  })

  it('a swap on a pinned board rests the same week whoever asks first', () => {
    // Three weeks of pinned days, each with a week of history behind it.
    const days = Array.from({ length: 21 }, (_, n) =>
      addDays(EPOCH_DATE_KEY, 10 + n),
    )
    const manyPins = Object.fromEntries(
      days.map((d) => [
        `${d}:${boardId('mix', ROCK)}`,
        other.map((it) => it.key),
      ]),
    )
    const lineup = other.map((it) => it.key)
    // One index is asked for the swaps cold; the other has walked past them.
    const cold = buildIndex(makeCatalog(140, 120))
    const warm = buildIndex(makeCatalog(140, 120))
    lineupFor(warm, 'mix', ROCK, addDays(EPOCH_DATE_KEY, 40))
    for (const d of days) {
      const week = new Set<string>()
      for (let n = 1; n <= MIN_FILTERED_WINDOW; n++)
        for (const it of lineupFor(warm, 'mix', ROCK, addDays(d, -n))!)
          week.add(it.key)
      for (let slot = 0; slot < QUESTIONS_PER_DAY; slot++) {
        const a = spareFor(cold, 'mix', ROCK, d, lineup, slot, false, manyPins)!
        const b = spareFor(warm, 'mix', ROCK, d, lineup, slot, false, manyPins)!
        expect(a.key).toBe(b.key)
        expect(week.has(a.key)).toBe(false)
        expect(lineup).not.toContain(a.key)
      }
    }
  })

  it('a board with no daily has none, pinned or not', () => {
    const NONE: Filter = { decades: [1950], genres: [] }
    expect(dailyAvailable(ix, 'mix', NONE)).toBe(false)
    const forced = {
      [`${day}:${boardId('mix', NONE)}`]: other.map((it) => it.key),
    }
    expect(lineupFor(ix, 'mix', NONE, day, false, forced)).toBeNull()
  })

  it("a swap on a pinned official board keeps apart from the pinned artists of the day's other games", () => {
    const lineup = dailyLineup(ix, 'clip', day).map((it) => it.key)
    const plain = spareFor(ix, 'clip', NO_FILTER, day, lineup, 0)!
    // Pin another game of the day onto the artist the swap would have used.
    const same = ix.pools.tracks.filter((it) => it.artist === plain.artist)
    const rest = ix.pools.tracks.filter((it) => it.artist !== plain.artist)
    const tracksPin = {
      [`${day}:tracks`]: [...same.slice(0, 1), ...rest.slice(0, 4)].map(
        (it) => it.key,
      ),
    }
    if (same.length) {
      const swapped = spareFor(
        ix,
        'clip',
        NO_FILTER,
        day,
        lineup,
        0,
        false,
        tracksPin,
      )!
      expect(swapped.artist).not.toBe(plain.artist)
    }
  })

  it('the pins in force are well formed: a date, a board, five questions', () => {
    for (const [key, lineup] of Object.entries(PINNED_LINEUPS)) {
      const [date, board] = [key.slice(0, 10), key.slice(11)]
      expect(isValidDateKey(date)).toBe(true)
      expect(key[10]).toBe(':')
      expect(isBoardId(board)).toBe(true)
      expect(lineup).toHaveLength(QUESTIONS_PER_DAY)
      expect(new Set(lineup).size).toBe(QUESTIONS_PER_DAY)
    }
    // The one game finished on 2026-12-04 before that day's catalogue grew.
    expect(PINNED_LINEUPS['2026-12-04:mix~d2010.2020~gcountry']).toEqual([
      'clip:s1563946213',
      'tracks:al904056319',
      'finish:s1753232053',
      'lyric:s1689853043',
      'cover:al1677828191',
    ])
  })
})
