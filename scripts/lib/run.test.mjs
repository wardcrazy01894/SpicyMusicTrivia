/**
 * The run itself — charts read, songs resolved, what is left over — over the
 * real fetcher with the network, the clock and the file system stood in for.
 * Every act, song and album here is invented.
 */
import { describe, expect, it } from 'vitest'
import { runStatus, songFile } from './charts.mjs'
import { createFetcher } from './fetcher.mjs'
import {
  CANARY_URL,
  CANARY_WINDOW_MS,
  SAME_ERROR_STOP,
  createRun,
} from './run.mjs'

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
const CANARY = { resultCount: 1, results: [{ wrapperType: 'collection' }] }
const SONGS = ['Zzyx One', 'Zzyx Two', 'Zzyx Three', 'Zzyx Four', 'Zzyx Five']
const ALBUM = album(7, [...SONGS, 'Filler A', 'Filler B', 'Filler C'])

/**
 * A run on a fake clock. `net` says what the network answers:
 *   charts   year → body
 *   search   song title → body, or a list of bodies given in turn (the last
 *            one from then on)
 *            one from then on); `elseSearch` for any other song
 *   lookup   "7" or "7,8" → body (or a list)        artist   id → body
 *   canary   what the canary gets (or a list): a proper answer, if not said
 * A body that is missing is an HTTP 500.
 *
 * `options`: `files` (path → JSON) is the cache as an older run left it,
 * `fetcher` goes to the iTunes fetcher (maxCalls, offline), `seed` to the run.
 */
function harness(net, options = {}) {
  let clock = 1_000_000
  const sleeps = []
  const asked = []
  const files = new Map(
    Object.entries(options.files ?? {}).map(([p, d]) => [p, JSON.stringify(d)]),
  )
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
      return title === undefined
        ? net.elseSearch
        : next('search', title, net.search)
    }
    if (url === CANARY_URL)
      return next('canary', 'is', { is: net.canary ?? CANARY })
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
  const fetcher = (more) =>
    createFetcher({
      ...more,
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
  const itunes = fetcher(options.fetcher)
  const made = createRun({
    wiki: options.wiki?.(wiki) ?? wiki,
    itunes: options.itunes?.(itunes) ?? itunes,
    seed: options.seed ?? [],
    say: (line) => lines.push(line),
    onYear: options.onYear,
  })
  const searches = (title) =>
    asked.filter(
      (a) =>
        a.url.includes('/search?') && decodeURIComponent(a.url).includes(title),
    ).length
  const count = (test) => asked.filter((a) => test(a.url)).length
  return {
    ...made,
    itunes,
    wiki,
    asked,
    files,
    lines,
    searches,
    canaries: () => asked.filter((a) => a.url === CANARY_URL),
    lookups: (ids) =>
      count((url) => url.includes(`/lookup?id=${ids}&entity=song`)),
    /** The waits that were a back-off, not the plain gap between calls. */
    backoffs: () => sleeps.filter((ms) => ms >= POLICY.baseDelayMs),
    status: () =>
      runStatus({
        years: made.run.years,
        pending: made.run.pending,
        nothing: made.run.nothing,
        gone: made.run.gone,
        blocked: [itunes.state.blocked, made.run.stopped].filter(Boolean),
        ending: 'finished',
      }),
  }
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
    expect([...h.covered()].sort()).toEqual(
      ['1984#1', '1984#2', '1984#3', '1984#4', '1984#5'].sort(),
    )
    expect(h.run.asks).toEqual({
      searches: 5,
      lookups: 1,
      artists: 1,
      canaries: 0,
      songs: 5,
    })
    expect(years).toEqual([1984])
  })
})

describe('an empty iTunes answer', () => {
  it('to a song search, while iTunes answers the others, is "iTunes had nothing": no canary, no back-off, not cached', async () => {
    const h = harness({
      ...NET,
      search: { ...NET.search, 'Zzyx Two': EMPTY },
    })
    await h.readYears([1984])
    expect(titles(h.run.nothing)).toEqual(['Zzyx Two'])
    expect(h.searches('Zzyx Two')).toBe(1)
    expect(titles(h.run.picks)).toHaveLength(4)
    expect(h.run.skipped.size).toBe(0)
    expect(h.run.pending).toEqual([])
    // The answers just before it vouch for iTunes: nothing more is asked.
    expect(h.canaries()).toEqual([])
    expect(h.backoffs()).toEqual([])
    expect(h.itunes.state.failed).toBe(0)
    expect(h.covered().has('1984#2')).toBe(false)
    expect(
      [...h.files.keys()].filter((f) => f.includes('song-search')),
    ).toHaveLength(4)
    expect(h.status().complete).toBe(false) // 5 of 100 ranks: the chart, not the song
    expect(h.status().lines).toHaveLength(1)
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

  it('on a rerun — the cache answers hundreds of songs, iTunes has nothing for a hundred — asks one canary a window, never backs off, and completes', async () => {
    const YEARS = [1984, 1985, 1986, 1987]
    const all = Array.from({ length: 400 }, (_, i) => `Zzyx Song ${i + 1}x`)
    const absent = (title) => all.indexOf(title) % 4 === 1
    const there = all.filter((t) => !absent(t))
    const h = harness(
      {
        charts: Object.fromEntries(
          YEARS.map((y, i) => [y, chartOf(all.slice(i * 100, i * 100 + 100))]),
        ),
        // The network has nothing to say but "no results".
        elseSearch: EMPTY,
      },
      {
        files: {
          ...Object.fromEntries(
            there.map((title) => [
              `/raw/${songFile({ artist: ACT, title })}`,
              found(title),
            ]),
          ),
          '/raw/itunes/album-7.json': album(7, there),
          '/raw/itunes/artist-55.json': ARTIST,
        },
      },
    )
    await h.readYears(YEARS)
    expect(h.itunes.state.blocked).toBe(null)
    expect(h.itunes.state.failed).toBe(0)
    expect(h.backoffs()).toEqual([])
    expect(h.run.pending).toEqual([])
    expect(titles(h.run.nothing)).toEqual(all.filter(absent))
    expect(h.run.nothing).toHaveLength(100)
    expect(titles(h.run.picks)).toEqual(there)
    expect(h.status()).toMatchObject({ complete: true, lines: [] })
    expect(h.status().notes[0]).toMatch(/^ITUNES HAD NOTHING: 100 songs/)
    // A hundred searches, a second apart: two windows, two canaries.
    const at = h.canaries().map((a) => a.at)
    expect(at).toHaveLength(2)
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(CANARY_WINDOW_MS)
    expect(h.run.asks).toMatchObject({ searches: 100, canaries: 2 })
  })

  it('while the canary comes back empty too is throttling: backed off, asked again, and nothing lost', async () => {
    const h = harness({
      ...NET,
      // iTunes answers "no results" for a while, to everything.
      charts: { 1984: chartOf(['Zzyx Two', 'Zzyx Three']) },
      search: { ...NET.search, 'Zzyx Two': [EMPTY, found('Zzyx Two')] },
      canary: [EMPTY, EMPTY, CANARY],
    })
    await h.readYears([1984])
    expect(titles(h.run.picks)).toEqual(['Zzyx Two', 'Zzyx Three'])
    expect(h.run.nothing).toEqual([])
    expect(h.run.pending).toEqual([])
    expect(h.covered().size).toBe(2)
    expect(h.searches('Zzyx Two')).toBe(2)
    expect(h.canaries()).toHaveLength(3)
    expect(h.backoffs()).toEqual([10_000, 20_000])
    // The failures were the canary's — and its answer cleared them.
    expect(h.itunes.state.failed).toBe(2)
    expect(h.itunes.state.failures).toBe(0)
  })

  it('believed on the word of an earlier answer is taken back when the next canary finds iTunes throttling — unless a real answer came after it', async () => {
    const many = Array.from({ length: 80 }, (_, i) => `Zzyx Song ${i + 1}x`)
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(many) },
      // iTunes has nothing for the second song, and finds the third. Then
      // "no results" to everything, a canary included, until it is noticed.
      search: { [many[0]]: found(many[0]), [many[2]]: found(many[2]) },
      lookup: { 7: album(7, [many[0], many[2], ...SONGS]) },
      elseSearch: EMPTY,
      canary: [EMPTY, CANARY],
    })
    await h.readYears([1984])
    expect(titles(h.run.picks)).toEqual([many[0], many[2]])
    // Every song between the last real answer and the canary: asked again
    // next run, not "iTunes had nothing".
    const back = h.run.pending.length
    expect(back).toBeGreaterThan(50)
    expect(titles(h.run.pending)).toEqual(many.slice(3, 3 + back))
    expect(new Set(h.run.pending.map((p) => p.why))).toEqual(
      new Set(['iTunes began throttling']),
    )
    // The one the canary was asked for was asked again once it answered.
    expect(titles(h.run.nothing)).toEqual([many[1], ...many.slice(3 + back)])
    expect(h.searches(many[3 + back])).toBe(2)
    expect(h.backoffs()).toEqual([10_000])
    expect(h.status().complete).toBe(false)
  })

  it('ends in iTunes being called blocked when the canary never answers — the failures are its own', async () => {
    const many = Array.from({ length: 12 }, (_, i) => `Zzyx Song ${i + 1}x`)
    const h = harness({
      charts: { 1984: chartOf(many) },
      elseSearch: EMPTY,
      canary: EMPTY,
    })
    await h.readYears([1984])
    expect(h.itunes.state.blocked).toMatch(
      /looks blocked: 6 failures in a row, the last throttling/,
    )
    expect(h.canaries()).toHaveLength(POLICY.blockedAfter)
    expect(h.itunes.state.failed).toBe(POLICY.blockedAfter)
    expect(h.run.nothing).toEqual([])
    expect(h.run.pending).toHaveLength(12)
    expect(h.run.pending[0].why).toMatch(/^throttling/)
    expect(h.run.pending.at(-1).why).toMatch(/looks blocked/)
    expect(h.covered().size).toBe(0)
  })

  it('to an album lookup, with the canary well, is an album gone from the store: the next one is tried, and it is not asked for twice', async () => {
    const both = (title) => ({
      resultCount: 2,
      results: [...found(title, 7).results, ...found(title, 8).results],
    })
    const on8 = album(8, [...SONGS, 'Filler A'])
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(SONGS.slice(0, 2)) },
      search: { 'Zzyx One': both('Zzyx One'), 'Zzyx Two': both('Zzyx Two') },
      // The search still names album 7; the store no longer has it.
      lookup: { '7,8': on8, 7: EMPTY },
    })
    await h.readYears([1984])
    expect(h.run.picks.map((p) => p.album.collectionId)).toEqual([8, 8])
    expect(h.run.gone).toMatchObject([
      { id: 7, album: 'Record 7', entry: { title: 'Zzyx One' } },
    ])
    expect(h.lookups('7')).toBe(1)
    expect(h.canaries()).toHaveLength(1)
    expect(h.backoffs()).toEqual([])
    expect(h.run.pending).toEqual([])
    expect(h.covered().size).toBe(2)
    // Nothing empty goes into the cache the build shares.
    expect(h.files.has('/raw/itunes/album-7.json')).toBe(false)
    expect(h.files.has('/raw/itunes/album-8.json')).toBe(true)
    expect(h.status().notes[0]).toMatch(
      /^GONE FROM THE STORE: 1 album .*Record 7 \(itunes 7\)/,
    )
  })

  it('to the lookup of a song\'s only album — its record without its tracks counts — settles the song as "gone from the store"', async () => {
    const bare = { resultCount: 1, results: [ALBUM.results[0]] }
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(SONGS.slice(0, 1)) },
      lookup: { 7: bare },
    })
    await h.readYears([1984])
    expect(h.run.picks).toEqual([])
    expect(titles(h.run.skipped.get('gone from the store'))).toEqual([
      'Zzyx One',
    ])
    expect(h.covered().has('1984#1')).toBe(true)
    expect(h.files.has('/raw/itunes/album-7.json')).toBe(false)
  })

  it('to an album lookup while iTunes throttles is waited out and asked again, never "the song is not on it"', async () => {
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(SONGS.slice(0, 1)) },
      lookup: { 7: [EMPTY, ALBUM] },
      canary: [EMPTY, CANARY],
    })
    await h.readYears([1984])
    expect(titles(h.run.picks)).toEqual(['Zzyx One'])
    expect(h.run.gone).toEqual([])
    expect(h.run.skipped.size).toBe(0)
    expect(h.backoffs()).toEqual([10_000])
  })

  it('to an artist list, with the canary well, leaves the row without its reissue check — and says so', async () => {
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(SONGS.slice(0, 1)) },
      artist: { 55: EMPTY },
    })
    await h.readYears([1984])
    expect(h.run.picks).toMatchObject([
      {
        entry: { title: 'Zzyx One' },
        album: {
          collectionId: 7,
          notes: ['no album list on iTunes: not checked for a reissue'],
        },
      },
    ])
    expect(h.canaries()).toHaveLength(1)
    expect(h.files.has('/raw/itunes/artist-55.json')).toBe(false)
  })

  it('to an artist list while iTunes throttles is asked again: the row gets its check', async () => {
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(SONGS.slice(0, 1)) },
      artist: { 55: [EMPTY, ARTIST] },
      canary: [EMPTY, CANARY],
    })
    await h.readYears([1984])
    expect(h.run.picks).toHaveLength(1)
    expect(h.run.picks[0].album.notes).toBeUndefined()
    expect(h.backoffs()).toEqual([10_000])
    expect(h.files.has('/raw/itunes/artist-55.json')).toBe(true)
  })

  it('is not settled by a canary the call limit forbids, or with the network off', async () => {
    const net = {
      ...NET,
      charts: { 1984: chartOf(SONGS.slice(0, 2)) },
      search: { 'Zzyx One': EMPTY, 'Zzyx Two': EMPTY },
    }
    const limited = harness(net, { fetcher: { maxCalls: 1 } })
    await limited.readYears([1984])
    expect(limited.canaries()).toEqual([])
    expect(limited.itunes.state.calls).toBe(1)
    expect(limited.run.nothing).toEqual([])
    expect(limited.run.pending.map((p) => p.why)).toEqual([
      'call limit',
      'call limit',
    ])
    // Offline, an empty answer an older run cached is a miss: nothing is asked.
    const off = harness(net, {
      fetcher: { offline: true },
      files: {
        [`/raw/${songFile({ artist: ACT, title: 'Zzyx One' })}`]: EMPTY,
      },
    })
    await off.readYears([1984])
    expect(off.asked.filter((a) => a.url.includes('itunes'))).toEqual([])
    expect(off.run.pending.map((p) => p.why)).toEqual(['offline', 'offline'])
  })

  it('in the cache (an older run wrote them) is not believed: asked again', async () => {
    const h = harness(NET, {
      files: {
        '/raw/itunes/song-search-qvarn-harbors--zzyx-two.json': EMPTY,
        '/raw/itunes/artist-55.json': EMPTY,
      },
    })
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

  it("anywhere in a song's turn — the seed check too — is that song pending, never the end of the run", async () => {
    let asked = 0
    const row = {
      artist: ACT,
      album: 'Another Record',
      get hits() {
        if (++asked === 2) throw new Error('bad seed row')
        return []
      },
    }
    const h = harness(NET, { seed: [row] })
    await h.readYears([1984])
    expect(h.run.pending).toMatchObject([
      { entry: { title: 'Zzyx Two' }, why: 'error: bad seed row' },
    ])
    expect(titles(h.run.picks)).toHaveLength(4)
    expect(h.run.stopped).toBe(null)
  })

  it(`the same for ${SAME_ERROR_STOP} songs in a row stops the run, saying so, before hours of calls are made`, async () => {
    const row = {
      artist: ACT,
      album: 'Another Record',
      get hits() {
        throw new Error('bad seed row')
      },
    }
    const many = Array.from({ length: 30 }, (_, i) => `Zzyx Song ${i + 1}x`)
    const h = harness(
      { charts: { 1984: chartOf(many), 1985: chartOf(many) } },
      { seed: [row] },
    )
    await h.readYears([1984, 1985])
    expect(h.run.pending).toHaveLength(SAME_ERROR_STOP)
    expect(h.run.songs).toBe(SAME_ERROR_STOP)
    expect(h.run.years.map((y) => y.year)).toEqual([1984])
    expect(h.run.stopped).toBe(
      `the same error from ${SAME_ERROR_STOP} songs in a row (error: bad seed row) is a fault in the script, not in the answers: fix it and run again`,
    )
    expect(h.status().lines[0]).toMatch(/^STOPPED ASKING: the same error/)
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
