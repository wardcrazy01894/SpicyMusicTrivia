/**
 * The run itself — charts read, songs resolved, what is left over — over the
 * real fetcher with the network, the clock and the file system stood in for.
 * Every act, song and album here is invented.
 */
import { describe, expect, it } from 'vitest'
import { createFetcher } from './fetcher.mjs'
import { EMPTY_REASKS, EMPTY_RUN, createRun } from './run.mjs'

const POLICY = {
  gapMs: 1000,
  attempts: 3,
  blockedAfter: 6,
  baseDelayMs: 10_000,
  maxDelayMs: 600_000,
  timeoutMs: 5000,
}
const EMPTY = { resultCount: 0, results: [] }
const date = '1983-05-01T07:00:00Z'
const ACT = 'Qvarn Harbors'

/** A chart page of `titles`, ranks 1…n, all by one invented act. */
const chartOf = (titles) => ({
  parse: {
    wikitext:
      '{| class="wikitable"\n! No. !! Title !! Artist(s)\n' +
      titles
        .map((t, i) => `|-\n| ${i + 1} || "[[${t}]]" || [[${ACT}]]\n`)
        .join('') +
      '|}\n',
  },
})
/** A song search that finds `trackName` on album `collectionId`. */
const found = (trackName, collectionId = 7) => ({
  resultCount: 1,
  results: [
    {
      wrapperType: 'track',
      kind: 'song',
      artistName: ACT,
      trackName,
      collectionName: `Record ${collectionId}`,
      collectionId,
      trackCount: 8,
      releaseDate: date,
      primaryGenreName: 'Pop',
    },
  ],
})
const album = (collectionId, names) => ({
  resultCount: names.length + 1,
  results: [
    {
      wrapperType: 'collection',
      collectionId,
      artistId: 55,
      artistName: ACT,
      trackCount: names.length,
      releaseDate: date,
    },
    ...names.map((trackName) => ({
      wrapperType: 'track',
      kind: 'song',
      collectionId,
      trackName,
      releaseDate: date,
    })),
  ],
})
const ARTIST = {
  resultCount: 1,
  results: [{ wrapperType: 'artist', artistId: 55, artistName: ACT }],
}
const SONGS = ['Zzyx One', 'Zzyx Two', 'Zzyx Three', 'Zzyx Four', 'Zzyx Five']
const ALBUM = album(7, [...SONGS, 'Filler A', 'Filler B', 'Filler C'])

/**
 * A run on a fake clock. `net` says what the network answers:
 *   charts   year → body
 *   search   song title → body, or a list of bodies given in turn (the last
 *            one from then on)
 *   lookup   "7" or "7,8" → body (or a list)        artist   id → body
 * A body that is missing is an HTTP 500.
 */
function harness(net, options = {}) {
  let clock = 1_000_000
  const sleeps = []
  const asked = []
  const files = new Map()
  const fs = {
    readFile: async (p) => {
      if (!files.has(p)) throw new Error('ENOENT')
      return files.get(p)
    },
    writeFile: async (p, text) => void files.set(p, text),
    rename: async (from, to) => {
      files.set(to, files.get(from))
      files.delete(from)
    },
    mkdir: async () => {},
    rm: async (p) => void files.delete(p),
  }
  const turn = new Map()
  const next = (kind, key, table) => {
    const have = table?.[key]
    if (!Array.isArray(have)) return have
    const at = turn.get(kind + key) ?? 0
    turn.set(kind + key, at + 1)
    return have[Math.min(at, have.length - 1)]
  }
  const answer = (url) => {
    const u = new URL(url)
    if (u.host.includes('wikipedia'))
      return next(
        'chart',
        /\d{4}/.exec(u.searchParams.get('page'))[0],
        net.charts,
      )
    if (u.pathname === '/search') {
      const term = u.searchParams.get('term')
      const title = Object.keys(net.search ?? {}).find((t) => term.endsWith(t))
      return next('search', title, net.search)
    }
    return u.searchParams.get('entity') === 'album'
      ? next('artist', u.searchParams.get('id'), net.artist)
      : next('lookup', u.searchParams.get('id'), net.lookup)
  }
  const fetch = async (url) => {
    asked.push({ url, at: clock })
    const body = answer(url)
    return body === undefined
      ? { ok: false, status: 500, headers: new Headers(), text: async () => '' }
      : {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => JSON.stringify(body),
        }
  }
  const lines = []
  const fetcher = () =>
    createFetcher({
      fetch,
      sleep: async (ms) => {
        sleeps.push(ms)
        clock += ms
      },
      now: () => clock,
      fs,
      dir: '/raw',
      policy: POLICY,
      log: (line) => lines.push(line),
    })
  const wiki = fetcher()
  const itunes = fetcher()
  const made = createRun({
    wiki: options.wiki?.(wiki) ?? wiki,
    itunes: options.itunes?.(itunes) ?? itunes,
    seed: [],
    say: (line) => lines.push(line),
    onYear: options.onYear,
  })
  const searches = (title) =>
    asked.filter(
      (a) =>
        a.url.includes('/search?') && decodeURIComponent(a.url).includes(title),
    ).length
  return { ...made, itunes, wiki, sleeps, asked, files, lines, searches }
}

const titles = (list) => list.map((x) => (x.entry ?? x).title)
const NET = {
  charts: { 1984: chartOf(SONGS) },
  search: Object.fromEntries(SONGS.map((t) => [t, found(t)])),
  lookup: { 7: ALBUM },
  artist: { 55: ARTIST },
}

describe('a run', () => {
  it('reads the chart and puts every song on its album', async () => {
    const years = []
    const h = harness(NET, { onYear: (y) => years.push(y) })
    await h.readYears([1984])
    expect(h.run.years).toMatchObject([{ year: 1984, status: 'ok' }])
    expect(titles(h.run.picks)).toEqual(SONGS)
    expect(h.run.pending).toEqual([])
    expect(h.run.nothing).toEqual([])
    expect(h.run.songs).toBe(5)
    expect(h.run.searched.size).toBe(5)
    expect([...h.covered()].sort()).toEqual(
      ['1984#1', '1984#2', '1984#3', '1984#4', '1984#5'].sort(),
    )
    expect(h.run.asks).toEqual({
      searches: 5,
      lookups: 1,
      artists: 1,
      songs: 5,
    })
    expect(years).toEqual([1984])
  })
})

describe('an empty iTunes answer', () => {
  it('for an artist list is waited out and asked again — and pending if it stays empty', async () => {
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(SONGS.slice(0, 2)) },
      // Empty for the first song, every time; there for the second.
      artist: { 55: [EMPTY, EMPTY, EMPTY, ARTIST] },
    })
    await h.readYears([1984])
    // Not a row without its note: no row at all, and the song asked again.
    expect(titles(h.run.picks)).toEqual(['Zzyx Two'])
    expect(h.run.pending).toMatchObject([
      { entry: { title: 'Zzyx One' }, why: 'an empty answer' },
    ])
    expect(h.sleeps.filter((ms) => ms >= POLICY.baseDelayMs)).toEqual([
      10_000, 20_000, 40_000,
    ])
    expect([...h.covered()]).toEqual(['1984#2'])
    expect(h.itunes.state.failed).toBe(3)
  })

  it('for an album lookup is pending too, never "the song is not on it"', async () => {
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(SONGS.slice(0, 1)) },
      lookup: { 7: EMPTY },
    })
    await h.readYears([1984])
    expect(h.run.picks).toEqual([])
    expect(h.run.skipped.size).toBe(0)
    expect(h.run.pending).toMatchObject([{ why: 'an empty answer' }])
    expect(h.files.has('/raw/itunes/album-7.json')).toBe(false)
  })

  it('for one song search is "iTunes had nothing": not asked again, not settled, not cached', async () => {
    const h = harness({
      ...NET,
      search: { ...NET.search, 'Zzyx Two': EMPTY },
    })
    await h.readYears([1984])
    expect(titles(h.run.nothing)).toEqual(['Zzyx Two'])
    expect(h.searches('Zzyx Two')).toBe(1)
    expect(titles(h.run.picks)).toHaveLength(4)
    expect(h.run.skipped.size).toBe(0)
    expect(h.covered().has('1984#2')).toBe(false)
    expect(
      [...h.files.keys()].filter((f) => f.includes('song-search')),
    ).toHaveLength(4)
    expect(h.run.searched.size).toBe(5)
  })

  it('makes nothing — and no crash — of a search answer of the wrong shape', async () => {
    const h = harness({
      ...NET,
      search: {
        ...NET.search,
        'Zzyx Two': { results: { a: 1 } },
        'Zzyx Four': { results: [null] },
      },
    })
    await h.readYears([1984])
    expect(titles(h.run.nothing)).toEqual(['Zzyx Two', 'Zzyx Four'])
    expect(titles(h.run.picks)).toEqual(['Zzyx One', 'Zzyx Three', 'Zzyx Five'])
  })

  it(`${EMPTY_RUN} in a row are taken for throttling: backed off, and the songs asked again`, async () => {
    expect(EMPTY_RUN).toBeGreaterThanOrEqual(3)
    const h = harness({
      ...NET,
      search: {
        ...NET.search,
        // Throttled the first time round, answered the second.
        'Zzyx Two': [EMPTY, found('Zzyx Two')],
        'Zzyx Three': [EMPTY, found('Zzyx Three')],
        'Zzyx Four': [EMPTY, found('Zzyx Four')],
      },
    })
    await h.readYears([1984])
    expect(titles(h.run.picks).sort()).toEqual([...SONGS].sort())
    expect(h.run.nothing).toEqual([])
    expect(h.run.pending).toEqual([])
    expect(h.covered().size).toBe(5)
    expect(h.searches('Zzyx Three')).toBe(2)
    // A back-off, not the plain gap, before the first song is asked again.
    expect(h.sleeps.filter((ms) => ms >= POLICY.baseDelayMs)).toEqual([10_000])
    expect(h.itunes.state.failed).toBe(1)
    expect(h.run.searched.size).toBe(5)
  })

  it('stops asking a run of songs again after a few rounds, and backs off longer each time', async () => {
    const h = harness({
      ...NET,
      search: {
        ...NET.search,
        'Zzyx Two': EMPTY,
        'Zzyx Three': EMPTY,
        'Zzyx Four': EMPTY,
      },
    })
    await h.readYears([1984])
    expect(titles(h.run.nothing)).toEqual([
      'Zzyx Two',
      'Zzyx Three',
      'Zzyx Four',
    ])
    expect(h.searches('Zzyx Two')).toBe(1 + EMPTY_REASKS)
    expect(h.sleeps.filter((ms) => ms >= POLICY.baseDelayMs)).toEqual(
      Array.from({ length: EMPTY_REASKS }, (_, i) => 10_000 * 2 ** i),
    )
    // The run went on: the song after them was looked up.
    expect(titles(h.run.picks)).toEqual(['Zzyx One', 'Zzyx Five'])
    expect(h.covered().size).toBe(2)
  })

  it('ends in the host being called blocked when nothing but empties come', async () => {
    const many = Array.from({ length: 12 }, (_, i) => `Zzyx Song ${i + 1}x`)
    const h = harness({
      charts: { 1984: chartOf(many) },
      search: Object.fromEntries(many.map((t) => [t, EMPTY])),
    })
    await h.readYears([1984])
    expect(h.itunes.state.blocked).toMatch(
      /looks blocked.*empty answers in a row/,
    )
    // Blocked at the sixth back-off, in the third run of three: those three
    // and the three after are pending, not "iTunes had nothing".
    expect(h.run.nothing).toHaveLength(6)
    expect(h.run.pending).toHaveLength(6)
    expect(h.run.pending[0].why).toMatch(/looks blocked/)
    expect(h.run.picks).toEqual([])
    expect(h.covered().size).toBe(0)
  })

  it('in the cache (an older run wrote them) is not believed: asked again', async () => {
    const h = harness(NET)
    h.files.set(
      '/raw/itunes/song-search-qvarn-harbors--zzyx-two.json',
      JSON.stringify(EMPTY),
    )
    h.files.set('/raw/itunes/artist-55.json', JSON.stringify(EMPTY))
    await h.readYears([1984])
    expect(titles(h.run.picks)).toEqual(SONGS)
    expect(h.searches('Zzyx Two')).toBe(1)
  })
})

describe('an exception', () => {
  it('for one song is that song pending, with its message — and the run goes on', async () => {
    const h = harness(NET, {
      itunes: (real) => ({
        ...real,
        get: async (file, ...rest) => {
          if (file?.includes('zzyx-two'))
            throw new TypeError("Cannot use 'in' operator")
          return real.get(file, ...rest)
        },
      }),
    })
    await h.readYears([1984])
    expect(h.run.pending).toMatchObject([
      { entry: { title: 'Zzyx Two' }, why: "error: Cannot use 'in' operator" },
    ])
    expect(titles(h.run.picks)).toEqual([
      'Zzyx One',
      'Zzyx Three',
      'Zzyx Four',
      'Zzyx Five',
    ])
    expect(h.covered().has('1984#2')).toBe(false)
  })

  it('for one year is that chart not read, with its message — and the next year is', async () => {
    const h = harness(
      { ...NET, charts: { 1984: chartOf(SONGS), 1985: chartOf(SONGS) } },
      {
        wiki: (real) => ({
          ...real,
          get: async (file, ...rest) => {
            if (file.includes('1984')) throw new RangeError('bad table')
            return real.get(file, ...rest)
          },
        }),
      },
    )
    await h.readYears([1984, 1985])
    expect(h.run.years).toMatchObject([
      { year: 1984, status: 'error', why: 'bad table' },
      { year: 1985, status: 'ok' },
    ])
    expect(titles(h.run.picks)).toEqual(SONGS)
  })

  it('in the checkpoint after a year does not stop the years after it', async () => {
    const h = harness(
      { ...NET, charts: { 1984: chartOf(SONGS), 1985: chartOf(SONGS) } },
      {
        onYear: (year) => {
          if (year === 1984) throw new Error('disk full')
        },
      },
    )
    await h.readYears([1984, 1985])
    expect(h.run.years.map((y) => y.status)).toEqual(['ok', 'ok'])
    expect(h.lines.join('\n')).toMatch(/disk full/)
  })
})
