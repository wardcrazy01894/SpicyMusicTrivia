/**
 * Guards on the REAL catalogue (public/catalog.json): the shape the app
 * relies on, deep enough pools for every game, and a simulated year of
 * dailies. These run in CI, so a bad rebuild cannot merge.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import type { Catalog } from '../types'
import { KINDS, MIX_KINDS, MODES, isMixed } from '../types'
import { buildIndex } from './catalog'
import {
  COOLDOWN_DAYS,
  easyUnder,
  DEEP_START_DATE_KEY,
  EPOCH_DATE_KEY,
  MIN_FILTERED_ARTISTS,
  MIN_FILTERED_WINDOW,
  QUESTIONS_PER_DAY,
  addDays,
  cooldownFor,
  cooldownWindow,
  dateSeed,
  dailyAvailable,
  deepCooldownWindow,
  tierPlan,
  eraPlan,
  dayLineups,
  lineupFor,
} from './daily'
import { type Filter, GENRES, NO_FILTER, genreOf, matches } from './filter'
import { decades, freePool } from './freeplay'
import { isClean } from './lyrics'
import { PINNED_LINEUPS, pinnedLineup } from './pins'
import { boardId, parseBoard } from './board'
import { buildQuestion } from './question'
import { matchKey } from './text'

const catalog = JSON.parse(
  readFileSync(new URL('../../public/catalog.json', import.meta.url), 'utf8'),
) as Catalog
const ix = buildIndex(catalog)

// These walk the whole catalogue, some of them for a simulated year. That is
// seconds on a slow CI runner, and grows with the catalogue: the default
// five-second limit is for unit tests, not for these.
// (Raised from one minute on 2026-12-04: at 7,000 songs "builds every
// question in every pool" took longer than that on a deploy runner, and two
// deploys failed at their test gate after PR CI had passed. The limit is
// there to stop a hang; fifteen minutes is far from any real run, where the
// slowest of these takes about twenty-three seconds on a GitHub runner.)
vi.setConfig({ testTimeout: 900_000 })

describe('catalog.json', () => {
  it('is a real catalogue, not a stub', () => {
    expect(catalog.albums.length).toBeGreaterThanOrEqual(250)
    expect(catalog.artists.length).toBeGreaterThanOrEqual(180)
    expect(catalog.songs.length).toBeGreaterThanOrEqual(600)
  })

  it('has well-formed, unique ids and resolvable references', () => {
    const unique = (ids: string[]) => expect(new Set(ids).size).toBe(ids.length)
    unique(catalog.artists.map((a) => a.id))
    unique(catalog.albums.map((a) => a.id))
    unique(catalog.songs.map((s) => s.id))
    for (const a of catalog.artists) {
      expect(a.id).toMatch(/^[a-z0-9-]+$/)
      expect(a.n.trim()).toBe(a.n)
      expect(a.n).not.toBe('')
    }
    for (const al of catalog.albums) {
      // "al" + the iTunes collection — and, for a songs-only record, the
      // artist it is for (two acts' hits can sit on one compilation).
      expect(al.id).toMatch(al.so ? /^al\d+-[a-z0-9-]+$/ : /^al\d+$/)
      expect(ix.artist.has(al.a), `${al.n}: artist`).toBe(true)
      expect(al.y).toBeGreaterThanOrEqual(1950)
      expect(al.y).toBeLessThanOrEqual(new Date().getFullYear() + 1)
      expect(['easy', 'medium', 'hard']).toContain(al.t)
      expect(al.g).not.toBe('')
      // An album has at least five tracks; a songs-only record lists its
      // hits only, and every one of them is a hit.
      expect(al.tr.length, `${al.n}: tracks`).toBeGreaterThanOrEqual(
        al.so ? 1 : 5,
      )
      if (al.so) expect(al.h, `${al.n}: hits`).toEqual(al.tr.map((_, i) => i))
      expect(al.tr.length).toBeLessThanOrEqual(40)
      for (const i of al.h) expect(al.tr[i], `${al.n}: hit ${i}`).toBeTruthy()
      // Unique track names (the list is also the autocomplete source).
      expect(new Set(al.tr.map(matchKey)).size, `${al.n}: dup tracks`).toBe(
        al.tr.length,
      )
    }
    for (const s of catalog.songs) {
      expect(s.id).toMatch(/^s\d+$/)
      const al = ix.album.get(s.al)
      expect(al, `${s.n}: album`).toBeTruthy()
      // A song is one of its album's hits, under the same name.
      expect(al!.h.map((i) => al!.tr[i])).toContain(s.n)
    }
  })

  it('only ever points at Apple for artwork and previews, and holds no lyrics', () => {
    for (const al of catalog.albums)
      expect(al.art, al.n).toMatch(
        /^is\d-ssl\.mzstatic\.com\/image\/thumb\/[\w./-]+$/,
      )
    for (const s of catalog.songs) {
      if (s.p !== undefined)
        // Apple's preview paths: AudioPreview…/…, or Music…/… on older uploads.
        expect(s.p, s.n).toMatch(/^(AudioPreview|Music)[\w./-]+\.m4a$/)
      if (s.ly !== undefined) {
        expect(Number.isInteger(s.ly) && s.ly > 0).toBe(true)
        expect(s.lm).toMatch(/^(f|o|fo)$/)
      } else expect(s.lm).toBeUndefined()
      // A rating of its own is a tier, and its flags come only with one.
      if (s.t !== undefined) expect(['easy', 'medium', 'hard']).toContain(s.t)
      else expect([s.de, s.ge]).toEqual([undefined, undefined])
      for (const flag of [s.de, s.ge]) expect([undefined, 1]).toContain(flag)
      // Nothing but the documented fields: a lyric line can't hide in a row.
      expect(
        Object.keys(s).filter(
          (k) =>
            !['id', 'n', 'al', 'p', 'ly', 'lm', 't', 'de', 'ge'].includes(k),
        ),
      ).toEqual([])
    }
  })

  it('keeps slurs out of anything shown as an answer (profanity is fine)', () => {
    for (const a of catalog.artists) expect(isClean(a.n), a.n).toBe(true)
    for (const al of catalog.albums) {
      expect(isClean(al.n), al.n).toBe(true)
      for (const i of al.h) expect(isClean(al.tr[i]), al.tr[i]).toBe(true)
    }
  })

  it('pins.json holds ids only, and every lyric in the catalogue is pinned', () => {
    const pins = JSON.parse(
      readFileSync(new URL('../../data/pins.json', import.meta.url), 'utf8'),
    ) as { albums: Record<string, unknown>; lyrics: Record<string, unknown> }
    const isId = (v: unknown) => Number.isInteger(v) && (v as number) > 0
    expect(Object.keys(pins).sort()).toEqual(['albums', 'lyrics'])
    expect(Object.values(pins.albums).every(isId)).toBe(true)
    expect(Object.values(pins.lyrics).every(isId)).toBe(true)
    for (const s of catalog.songs)
      if (s.ly !== undefined) expect(pins.lyrics[s.id.slice(1)], s.n).toBe(s.ly)
    for (const al of catalog.albums)
      // The collection: all of a normal id, the digits of a songs-only one.
      expect(Object.values(pins.albums), al.n).toContain(
        Number(/^al(\d+)/.exec(al.id)?.[1]),
      )
  })

  it('carries every genre override of data/genres.json (rebuild after editing it)', () => {
    const read = (file: string) =>
      JSON.parse(
        readFileSync(new URL(`../../data/${file}`, import.meta.url), 'utf8'),
      ) as Record<string, unknown>
    const overrides = read('genres.json') as Record<string, string>
    const pinned = read('pins.json').albums as Record<string, number>
    expect(Object.keys(overrides).length).toBeGreaterThan(0)
    for (const [key, group] of Object.entries(overrides)) {
      const albums = catalog.albums.filter(
        (al) => Number(/^al(\d+)/.exec(al.id)?.[1]) === pinned[key],
      )
      expect(albums.length, key).toBeGreaterThan(0)
      for (const al of albums) expect(genreOf(al.g), key).toBe(group)
    }
  })

  it('has a deep enough easy pool for every game', () => {
    for (const kind of KINDS) {
      const easy = ix.pools[kind].filter((it) => it.tier === 'easy').length
      expect(easy, kind).toBeGreaterThanOrEqual(80)
      // At least a week before a game repeats a question.
      expect(cooldownFor(easy, QUESTIONS_PER_DAY), kind).toBeGreaterThanOrEqual(
        7,
      )
    }
  })

  it('can date every song: three years to choose from, the right one among them, none in the future', () => {
    const newest = Math.max(...catalog.albums.map((al) => al.y))
    expect(ix.pools.year).toHaveLength(catalog.songs.length)
    for (const item of ix.pools.year) {
      const q = buildQuestion(ix, item.key)
      expect(q, item.key).not.toBeNull()
      expect(q!.choices, item.key).toHaveLength(3)
      expect(q!.choices, item.key).toContain(q!.answer)
      expect(Number(q!.choices[2]), item.key).toBeLessThanOrEqual(newest)
    }
  })

  it('has a deep enough easy pool of every kind the Mixtape draws from', () => {
    for (const kind of MIX_KINDS) {
      const easy = ix.pools[kind].filter((it) => it.tier === 'easy').length
      expect(cooldownFor(easy, 1), kind).toBe(COOLDOWN_DAYS)
    }
  })

  it('builds every question in every pool, with four distinct choices', () => {
    for (const kind of KINDS)
      for (const item of ix.pools[kind]) {
        const q = buildQuestion(ix, item.key)
        expect(q, item.key).not.toBeNull()
        if (kind === 'finish') continue
        expect(q!.choices, item.key).toHaveLength(4)
        expect(new Set(q!.choices.map(matchKey)).size, item.key).toBe(4)
        expect(q!.choices).toContain(q!.answer)
      }
  })

  it('offers every answer in its autocomplete list', () => {
    // Each list's keys once: with thousands of titles, comparing every
    // answer with every title is too slow for a CI runner.
    const keys = (list: string[]) => new Set(list.map(matchKey))
    const missing = (list: string[], names: string[]) => {
      const known = keys(list)
      return names.filter((n) => !known.has(matchKey(n)))
    }
    expect(
      missing(
        ix.albumTitles,
        // A songs-only record is never an album to answer with.
        catalog.albums.filter((al) => !al.so).map((al) => al.n),
      ),
    ).toEqual([])
    expect(
      missing(
        ix.artistNames,
        catalog.artists.map((a) => a.n),
      ),
    ).toEqual([])
    expect(
      missing(
        ix.songTitles,
        catalog.songs.map((x) => x.n),
      ),
    ).toEqual([])
  })

  it('free play reaches the whole catalogue', () => {
    expect(new Set(freePool(ix, 'tracks').map((i) => i.tier)).size).toBe(3)
    expect(freePool(ix, 'mix').length).toBeGreaterThan(1500)
  })
})

describe('a year of dailies on the real catalogue', () => {
  const DAYS = 366
  const days = Array.from({ length: DAYS }, (_, n) =>
    dayLineups(ix, addDays(EPOCH_DATE_KEY, n)),
  )

  it('every game gets five easy questions of the right kinds, every day', () => {
    for (const day of days)
      for (const mode of MODES) {
        expect(day[mode]).toHaveLength(QUESTIONS_PER_DAY)
        expect(day[mode].every((it) => it.tier === 'easy')).toBe(true)
        if (isMixed(mode))
          expect(new Set(day[mode].map((it) => it.kind)).size).toBe(5)
        else expect(day[mode].every((it) => it.kind === mode)).toBe(true)
      }
  })

  it('the decade games always ask from the era their slot planned', () => {
    days.forEach((day, n) => {
      const date = addDays(EPOCH_DATE_KEY, n)
      for (const mode of ['eras', 'spin'] as const)
        expect(day[mode].map((it) => it.era)).toEqual(
          eraPlan(mode, dateSeed(mode, date)),
        )
    })
  })

  it('no game repeats a question inside its cooldown window', () => {
    for (const mode of MODES) {
      const last = new Map<string, number>()
      days.forEach((day, n) => {
        // The day's own window: the Mixtape's changed when it was shuffled.
        const window = cooldownWindow(ix, mode, addDays(EPOCH_DATE_KEY, n))
        for (const it of day[mode]) {
          const before = last.get(it.key)
          if (before !== undefined)
            expect(n - before, `${mode} ${it.key}`).toBeGreaterThan(window)
          last.set(it.key, n)
        }
      })
    }
  })

  it('a day almost never asks about the same artist twice across its six games', () => {
    let clashes = 0
    for (const day of days) {
      const artists = MODES.flatMap((m) => day[m].map((it) => it.artist))
      clashes += artists.length - new Set(artists).size
    }
    // 30 questions a day; allow a stray repeat on fewer than 1 day in 10.
    expect(clashes).toBeLessThan(DAYS / 10)
  })

  it('within one game, a day never asks about the same artist twice', () => {
    for (const day of days)
      for (const mode of MODES) {
        const artists = day[mode].map((it) => it.artist)
        expect(new Set(artists).size, mode).toBe(artists.length)
      }
  })

  it('spreads a year over the easy catalogue: no favourites, nothing left out', () => {
    for (const kind of KINDS) {
      const draws = days.flatMap((d) => d[kind].map((it) => it.key))
      const asked = new Set(draws)
      const easy = ix.pools[kind].filter((it) => it.tier === 'easy').length
      // Nine in ten of the pool — or, once the pool is too big for a year of
      // questions to get round (five a day is 1,830), at least what picking
      // at random each day would reach. The cooldown should beat that. (For
      // a big pool this only catches a draw that is worse than random —
      // part of the pool starved, or favourites — not one short of ideal.)
      const atRandom = 1 - Math.exp(-draws.length / easy)
      expect(asked.size / easy, kind).toBeGreaterThan(Math.min(0.9, atRandom))
    }
  })
})

describe('a year of Deep Cuts dailies on the real catalogue', () => {
  const DAYS = 366
  const date = (n: number) => addDays(DEEP_START_DATE_KEY, n)
  const year = (mode: (typeof MODES)[number]) =>
    Array.from({ length: DAYS }, (_, n) =>
      lineupFor(ix, mode, NO_FILTER, date(n), true)!,
    )

  it('every game has one, from the start date and not a day before', () => {
    for (const mode of MODES) {
      expect(dailyAvailable(ix, mode, NO_FILTER, true), mode).toBe(true)
      expect(lineupFor(ix, mode, NO_FILTER, date(-1), true)).toBeNull()
      expect(lineupFor(ix, mode, NO_FILTER, date(0), true)).toHaveLength(5)
    }
  })

  it('every game gets five questions of the right kinds, by five artists, every day: three planned for medium and hard, never easy', () => {
    const asked = new Set<string>()
    for (const mode of MODES)
      year(mode).forEach((lineup, n) => {
        const at = `${mode} day ${n}`
        expect(lineup, at).toHaveLength(QUESTIONS_PER_DAY)
        expect(new Set(lineup.map((it) => it.key)).size, at).toBe(5)
        const plan = tierPlan(`${mode}~deep:${date(n)}`)
        lineup.forEach((it, slot) => {
          if (plan[slot]) expect(it.tier, at).not.toBe('easy')
        })
        expect(new Set(lineup.map((it) => it.artist)).size, at).toBe(5)
        if (isMixed(mode))
          expect(new Set(lineup.map((it) => it.kind)).size, at).toBe(5)
        else expect(lineup.every((it) => it.kind === mode)).toBe(true)
        for (const it of lineup) asked.add(it.key)
      })
    for (const key of asked) expect(buildQuestion(ix, key), key).toBeTruthy()
  })

  it('no game repeats a question inside its cooldown window — at least a week', () => {
    for (const mode of MODES) {
      const window = deepCooldownWindow(ix, mode)
      expect(window, mode).toBeGreaterThanOrEqual(7)
      const last = new Map<string, number>()
      year(mode).forEach((lineup, n) => {
        for (const it of lineup) {
          const before = last.get(it.key)
          if (before !== undefined)
            expect(n - before, `${mode} ${it.key}`).toBeGreaterThan(window)
          last.set(it.key, n)
        }
      })
    }
  })

  it('the decade games always ask from the era their slot planned', () => {
    for (const mode of ['eras', 'spin'] as const)
      year(mode).forEach((lineup, n) =>
        expect(lineup.map((it) => it.era)).toEqual(
          eraPlan(mode, `${mode}~deep:${date(n)}`),
        ),
      )
  })

  it('never asks what an official daily asks that day, whichever game', () => {
    for (let n = 0; n < 60; n++) {
      const official = new Set(
        MODES.flatMap((m) => dayLineups(ix, date(n))[m].map((it) => it.key)),
      )
      for (const mode of MODES)
        for (const it of lineupFor(ix, mode, NO_FILTER, date(n), true)!)
          expect(official.has(it.key)).toBe(false)
    }
  })
})

describe('filtered Deep Cuts dailies on the real catalogue', () => {
  const date = (n: number) => addDays(DEEP_START_DATE_KEY, n)
  // Everything one tick can ask for.
  const filters: Filter[] = [
    ...decades(ix, 5).map((d) => ({ decades: [d], genres: [] })),
    ...GENRES.map((g) => ({ decades: [], genres: [g] })),
  ]

  it('where one is offered: that music only, planned slots never easy, nothing back inside its window', () => {
    let offered = 0
    for (const f of filters)
      for (const mode of MODES) {
        if (!dailyAvailable(ix, mode, f, true)) {
          expect(lineupFor(ix, mode, f, date(0), true)).toBeNull()
          continue
        }
        offered++
        const board = boardId(mode, f, true)
        const window = deepCooldownWindow(ix, mode, f)
        expect(window, board).toBeGreaterThanOrEqual(MIN_FILTERED_WINDOW)
        const last = new Map<string, number>()
        for (let n = 0; n < 45; n++) {
          const lineup = lineupFor(ix, mode, f, date(n), true)!
          const own = lineupFor(ix, mode, f, date(n)) ?? []
          const plan = tierPlan(`${board}:${date(n)}`)
          expect(lineup, board).toHaveLength(QUESTIONS_PER_DAY)
          lineup.forEach((it, slot) => {
            expect(matches(f, it), board).toBe(true)
            if (plan[slot])
              expect(it.tier, `${board} day ${n}`).not.toBe('easy')
            expect(own.some((o) => o.key === it.key)).toBe(false)
            const before = last.get(it.key)
            if (before !== undefined)
              expect(n - before, `${board} ${it.key}`).toBeGreaterThan(window)
            last.set(it.key, n)
          })
        }
      }
    // Most one-tick filters have a Deep Cuts daily for most games.
    expect(offered).toBeGreaterThan((filters.length * MODES.length) / 2)
  })

  it('everyone’s Deep Cuts asks a hard question every day', () => {
    for (const mode of ['mix', 'clip', 'tracks'] as const)
      for (let n = 0; n < 60; n++)
        expect(
          lineupFor(ix, mode, NO_FILTER, date(n), true)!.some(
            (it) => it.tier === 'hard',
          ),
          `${mode} day ${n}`,
        ).toBe(true)
  })
})

describe('filtered dailies on the real catalogue', () => {
  const day = (n: number) => addDays(EPOCH_DATE_KEY, n)
  // Everything one tick can ask for, and a few two-tick mixes.
  const filters: Filter[] = [
    ...decades(ix, 5).map((d) => ({ decades: [d], genres: [] })),
    ...GENRES.map((g) => ({ decades: [], genres: [g] })),
    { decades: [1980, 1990], genres: [] },
    { decades: [2000, 2010], genres: ['Pop'] },
    { decades: [1970, 1980], genres: ['Rock'] },
  ]

  it('every daily on offer is five easy questions that fit, none of them asked in the week before, for 120 days', () => {
    let offered = 0
    let days = 0
    let fiveArtists = 0
    const asked = new Set<string>()
    // Collected, then checked once: tens of thousands of questions.
    const wrong: string[] = []
    for (const f of filters)
      for (const mode of MODES) {
        if (!dailyAvailable(ix, mode, f)) {
          expect(lineupFor(ix, mode, f, day(0))).toBeNull()
          continue
        }
        offered++
        // The lineups of the last seven days (MIN_FILTERED_WINDOW).
        const week: string[][] = []
        for (let n = 0; n < 120; n++) {
          const lineup = lineupFor(ix, mode, f, day(n))!
          const at = `${JSON.stringify(f)} ${mode} day ${n}`
          if (new Set(lineup.map((it) => it.key)).size !== QUESTIONS_PER_DAY)
            wrong.push(`${at}: not five different questions`)
          // Different artists are a preference, not a promise: nearly always
          // five, never fewer than four.
          const artists = new Set(lineup.map((it) => it.artist)).size
          if (artists < 4) wrong.push(`${at}: ${artists} artists`)
          days++
          if (artists === 5) fiveArtists++
          const before = new Set(week.flat())
          for (const it of lineup) {
            if (!matches(f, it)) wrong.push(`${at}: ${it.key} does not fit`)
            if (!easyUnder(f, it)) wrong.push(`${at}: ${it.key} is not easy`)
            if (before.has(it.key)) wrong.push(`${at}: ${it.key} again`)
            asked.add(it.key)
          }
          week.push(lineup.map((it) => it.key))
          if (week.length > MIN_FILTERED_WINDOW) week.shift()
        }
      }
    expect(wrong).toEqual([])
    for (const key of asked) expect(buildQuestion(ix, key), key).toBeTruthy()
    expect(offered).toBeGreaterThan(40)
    expect(fiveArtists / days).toBeGreaterThan(0.97)
  })

  // Every decade, every genre, and every decade-and-genre pair.
  const everyDecade = decades(ix, 1)
  const ticks: Filter[] = [
    ...everyDecade.map((d) => ({ decades: [d], genres: [] })),
    ...GENRES.map((g) => ({ decades: [], genres: [g] })),
    ...everyDecade.flatMap((d) =>
      GENRES.map((g) => ({ decades: [d], genres: [g] })),
    ),
  ]

  it('a daily is on offer exactly when its pool can rest a question for a week, by ten artists', () => {
    expect(MIN_FILTERED_WINDOW).toBe(7)
    let offered = 0
    let refused = 0
    for (const f of ticks)
      for (const mode of MODES) {
        const pools = (isMixed(mode) ? KINDS : [mode]).map((k) =>
          ix.pools[k].filter((it) => easyUnder(f, it) && matches(f, it)),
        )
        // Five a day from one pool (67 questions for a week), or one a day
        // from each kind's (14 of each).
        const window = Math.min(
          ...pools.map((p) =>
            cooldownFor(p.length, isMixed(mode) ? 1 : QUESTIONS_PER_DAY),
          ),
        )
        const artists = Math.min(
          ...pools.map((p) => new Set(p.map((it) => it.artist)).size),
        )
        const at = JSON.stringify(f) + mode
        const enough =
          window >= MIN_FILTERED_WINDOW && artists >= MIN_FILTERED_ARTISTS
        expect(dailyAvailable(ix, mode, f), at).toBe(enough)
        if (enough) {
          offered++
          const least = Math.min(...pools.map((p) => p.length))
          expect(least, at).toBeGreaterThanOrEqual(isMixed(mode) ? 14 : 67)
        } else {
          refused++
          expect(lineupFor(ix, mode, f, day(0)), at).toBeNull()
        }
      }
    expect(offered).toBeGreaterThan(100)
    expect(refused).toBeGreaterThan(100)
  })

  // What players can tick and still get a daily, as measured on 2026-12-03
  // (after the 1960s came in from the year-end charts)
  // (docs/PLAN.md §Filtered dailies, BACKLOG "Still more music"). Each line
  // only says a daily EXISTS: more music can add dailies, never fail this.
  // Losing one of these means a rebuild took music away from players who
  // had a daily under that filter — they would see "Not enough music".
  const SONG_GAMES = ['clip', 'finish', 'lyric'] as const
  const MIXED_GAMES = ['mix', 'eras', 'spin'] as const
  const decade = (d: number): Filter => ({ decades: [d], genres: [] })
  const genre = (g: (typeof GENRES)[number]): Filter => ({
    decades: [],
    genres: [g],
  })
  const has = (f: Filter, modes: readonly (typeof MODES)[number][]) => {
    for (const mode of modes)
      expect(dailyAvailable(ix, mode, f), JSON.stringify(f) + mode).toBe(true)
  }

  it('the big decades and genres have a daily for every game', () => {
    for (const f of [
      // 52 albums easy everywhere and 103 easy within the decade (`de`).
      decade(1960),
      decade(1990),
      decade(2000),
      decade(2010),
      // The current decade must never be the thin one.
      decade(2020),
      genre('Pop'),
      genre('Rock'),
      genre('Hip-Hop'),
      // 100 albums easy within the genre (2026-12).
      genre('Gospel & Worship'),
      // With the chart songs of 2020–2026 (2026-12-04).
      genre('Country'),
      { decades: [2020], genres: ['Pop'] } as Filter,
      { decades: [2020], genres: ['Country'] } as Filter,
    ])
      has(f, MODES)
  })

  it('the 80s, Alternative, R&B and 60s Rock have every daily but Cover Story; the 70s and two decade-and-genre mixes have the song games and the mixed ones', () => {
    for (const f of [decade(1980), genre('Alternative'), genre('R&B')])
      has(
        f,
        MODES.filter((m) => m !== 'cover'),
      )
    // 60s Rock is thick with self-titled debuts, which Whose Album? leaves
    // out (the title is the answer): too few albums left for its daily.
    has(
      { decades: [1960], genres: ['Rock'] } as Filter,
      MODES.filter((m) => m !== 'cover' && m !== 'whose'),
    )
    for (const f of [
      decade(1970),
      { decades: [2010], genres: ['Pop'] } as Filter,
      { decades: [2010], genres: ['Gospel & Worship'] } as Filter,
      { decades: [2020], genres: ['Hip-Hop'] } as Filter,
    ])
      has(f, [...SONG_GAMES, ...MIXED_GAMES])
  })

  it('the fuller decade-and-genre mixes have the Mixtape and the decade games', () => {
    for (const [d, g] of [
      [2000, 'Gospel & Worship'],
      [1960, 'Pop'],
      [1960, 'R&B'],
      [2020, 'Hip-Hop'],
      [2020, 'Country'],
      [1970, 'Rock'],
      [1980, 'Pop'],
      [1980, 'Rock'],
      [1990, 'Rock'],
      [1990, 'Hip-Hop'],
      [2000, 'Pop'],
      [2000, 'Rock'],
      [2000, 'Alternative'],
      [2000, 'Hip-Hop'],
      [2010, 'Pop'],
      [2010, 'Alternative'],
      [2010, 'Hip-Hop'],
    ] as const)
      has({ decades: [d], genres: [g] }, MIXED_GAMES)
  })
})

describe('pinned lineups against the real catalogue', () => {
  it('every pin can be played whole', () => {
    const ix = buildIndex(
      JSON.parse(readFileSync('public/catalog.json', 'utf8')) as Catalog,
    )
    for (const key of Object.keys(PINNED_LINEUPS)) {
      const lineup = pinnedLineup(ix, key.slice(11), key.slice(0, 10))
      expect(lineup, key).not.toBeNull()
      expect(lineup!.map((it) => it.key)).toEqual(PINNED_LINEUPS[key])
      // ...and is what the game itself plays: the board still has a daily.
      const board = parseBoard(key.slice(11))!
      expect(
        lineupFor(
          ix,
          board.mode,
          board.filter,
          key.slice(0, 10),
          !!board.deep,
        )!.map((it) => it.key),
      ).toEqual(PINNED_LINEUPS[key])
    }
  })
})
