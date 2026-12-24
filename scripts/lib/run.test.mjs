/**
 * The run itself — charts read, songs resolved, what is left over — over the
 * real fetcher with the network, the clock and the file system stood in for.
 * Every act, song and album here is invented.
 */
import { describe, expect, it } from 'vitest'
import { NO_COPY, runStatus, songFile, titleFile } from './charts.mjs'
import { createFetcher } from './fetcher.mjs'
import {
  CANARY_ROUNDS,
  CANARY_SEARCH_URL,
  CANARY_URL,
  SAME_ERROR_STOP,
  createRun,
} from './run.mjs'
import { CHARTS } from './number-ones.mjs'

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
const CANARY_SONG = { resultCount: 1, results: [{ wrapperType: 'track' }] }
const SONGS = ['Zzyx One', 'Zzyx Two', 'Zzyx Three', 'Zzyx Four', 'Zzyx Five']
const ALBUM = album(7, [...SONGS, 'Filler A', 'Filler B', 'Filler C'])

/**
 * A run on a fake clock. `net` says what the network answers:
 *   charts   year → body
 *   search   song title → body, or a list of bodies given in turn (the last
 *            one from then on)
 *            one from then on); `elseSearch` for any other song
 *   titles   song title → body (or a list): the search by title alone, the
 *            last resort; `elseTitle` for any other song (if not said:
 *            the store has no song of that title)
 *   lookup   "7" or "7,8" → body (or a list)        artist   id → body
 *   canary   what the lookup canary gets (or a list); `searchCanary` the
 *            search one: a proper answer each, if not said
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
    if (url === CANARY_SEARCH_URL)
      return next('canary', 'search', {
        search: net.searchCanary ?? CANARY_SONG,
      })
    if (u.pathname === '/search') {
      const term = u.searchParams.get('term')
      if (u.searchParams.get('attribute') === 'songTerm')
        return term in (net.titles ?? {})
          ? next('title', term, net.titles)
          : 'elseTitle' in net
            ? net.elseTitle
            : EMPTY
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
    preflight: options.preflight,
    source: options.source,
  })
  const searchesOf = (byTitle) => (title) =>
    asked.filter(
      (a) =>
        a.url.includes('/search?') &&
        a.url.includes('attribute=songTerm') === byTitle &&
        decodeURIComponent(a.url).includes(title),
    ).length
  const searches = searchesOf(false)
  const count = (test) => asked.filter((a) => test(a.url)).length
  return {
    ...made,
    itunes,
    wiki,
    asked,
    files,
    lines,
    searches,
    /** How many times a song was searched for by its title alone. */
    titleSearches: searchesOf(true),
    canaries: () => asked.filter((a) => a.url === CANARY_URL),
    searchCanaries: () => asked.filter((a) => a.url === CANARY_SEARCH_URL),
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
      titles: 0,
      songs: 5,
    })
    expect(years).toEqual([1984])
  })
})

describe('an empty iTunes answer', () => {
  it('to a song search is "iTunes had nothing" only between two good answers: the search canary answers, and the search, asked again, is empty again', async () => {
    const h = harness({
      ...NET,
      search: { ...NET.search, 'Zzyx Two': EMPTY },
    })
    await h.readYears([1984])
    expect(titles(h.run.nothing)).toEqual(['Zzyx Two'])
    expect(h.searches('Zzyx Two')).toBe(2)
    expect(titles(h.run.picks)).toHaveLength(4)
    expect(h.run.skipped.size).toBe(0)
    expect(h.run.pending).toEqual([])
    // A search is checked against a search, not against an album lookup.
    expect(h.searchCanaries()).toHaveLength(1)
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

  it('that was a short spell of throttling — over by the time the canary is asked — is not believed: the search, asked again, finds the song', async () => {
    const h = harness({
      ...NET,
      // Empty once, while every other answer (the canary's too) is fine.
      search: { ...NET.search, 'Zzyx Two': [EMPTY, found('Zzyx Two')] },
    })
    await h.readYears([1984])
    expect(titles(h.run.picks)).toEqual(SONGS)
    expect(h.run.nothing).toEqual([])
    expect(h.run.pending).toEqual([])
    expect(h.searches('Zzyx Two')).toBe(2)
    expect(h.searchCanaries()).toHaveLength(1)
    expect(h.backoffs()).toEqual([])
    expect(h.covered().size).toBe(5)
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

  it('on a rerun — the cache answers hundreds of songs, iTunes has nothing for a hundred — never backs off, is never called blocked, and completes', async () => {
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
    expect(h.itunes.state.failures).toBe(0)
    expect(h.backoffs()).toEqual([])
    expect(h.run.pending).toEqual([])
    expect(titles(h.run.nothing)).toEqual(all.filter(absent))
    expect(h.run.nothing).toHaveLength(100)
    expect(titles(h.run.picks)).toEqual(there)
    expect(h.status()).toMatchObject({ complete: true, lines: [] })
    expect(h.status().notes[0]).toMatch(/^ITUNES HAD NOTHING: 100 songs/)
    // Each absent song: its search, one canary, its search again — and the
    // search by title, which has no canary of its own.
    expect(h.searchCanaries()).toHaveLength(100)
    expect(h.run.asks).toMatchObject({
      searches: 100,
      canaries: 100,
      titles: 100,
    })
    expect(h.itunes.state.calls).toBe(400)
  })

  it('while the canary comes back empty too is throttling: backed off, asked again, and nothing lost', async () => {
    const h = harness({
      ...NET,
      // iTunes answers "no results" for a while, to everything.
      charts: { 1984: chartOf(['Zzyx Two', 'Zzyx Three']) },
      search: { ...NET.search, 'Zzyx Two': [EMPTY, found('Zzyx Two')] },
      searchCanary: [EMPTY, EMPTY, CANARY_SONG],
    })
    await h.readYears([1984])
    expect(titles(h.run.picks)).toEqual(['Zzyx Two', 'Zzyx Three'])
    expect(h.run.nothing).toEqual([])
    expect(h.run.pending).toEqual([])
    expect(h.covered().size).toBe(2)
    expect(h.searches('Zzyx Two')).toBe(2)
    expect(h.searchCanaries()).toHaveLength(3)
    expect(h.backoffs()).toEqual([10_000, 20_000])
    // The failures were the canary's — and its answer cleared them.
    expect(h.itunes.state.failed).toBe(2)
    expect(h.itunes.state.failures).toBe(0)
  })

  it('after throttling is only believed once the canary has answered at once and the search is empty again', async () => {
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(['Zzyx Two', 'Zzyx Three']) },
      // iTunes really has nothing for it — and throttled on top of that.
      search: { ...NET.search, 'Zzyx Two': EMPTY },
      searchCanary: [EMPTY, CANARY_SONG],
    })
    await h.readYears([1984])
    expect(titles(h.run.nothing)).toEqual(['Zzyx Two'])
    expect(titles(h.run.picks)).toEqual(['Zzyx Three'])
    expect(h.run.pending).toEqual([])
    // Empty; canary (waited for); empty; canary (at once); empty: genuine.
    expect(h.searches('Zzyx Two')).toBe(3)
    expect(h.searchCanaries()).toHaveLength(3)
    expect(h.backoffs()).toEqual([10_000])
  })

  it(`that stays empty through ${CANARY_ROUNDS} spells of throttling is left pending, not guessed at`, async () => {
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(['Zzyx Two']) },
      search: { 'Zzyx Two': EMPTY },
      // Every canary has to be waited for: iTunes keeps throttling.
      searchCanary: Array.from({ length: CANARY_ROUNDS }).flatMap(() => [
        EMPTY,
        CANARY_SONG,
      ]),
    })
    await h.readYears([1984])
    expect(h.run.nothing).toEqual([])
    expect(h.run.pending).toMatchObject([
      { why: 'still empty while iTunes was throttling' },
    ])
    expect(h.covered().size).toBe(0)
  })

  it('ends in iTunes being called blocked when the canary never answers — the failures are its own', async () => {
    const many = Array.from({ length: 12 }, (_, i) => `Zzyx Song ${i + 1}x`)
    const h = harness({
      charts: { 1984: chartOf(many) },
      elseSearch: EMPTY,
      searchCanary: EMPTY,
    })
    await h.readYears([1984])
    expect(h.itunes.state.blocked).toMatch(
      /looks blocked: 6 failures in a row, the last throttling/,
    )
    expect(h.searchCanaries()).toHaveLength(POLICY.blockedAfter)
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
    // Asked alone, the canary, asked alone again: then gone, for the run.
    expect(h.lookups('7')).toBe(2)
    expect(h.canaries()).toHaveLength(1)
    expect(h.searchCanaries()).toEqual([])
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

  it("to the lookup of a song's only album — its record without its tracks counts — is an album gone from the store: the song is searched for by title, and settled", async () => {
    const bare = { resultCount: 1, results: [ALBUM.results[0]] }
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(SONGS.slice(0, 1)) },
      lookup: { 7: bare },
    })
    await h.readYears([1984])
    expect(h.run.picks).toEqual([])
    expect(h.run.gone.map((g) => g.id)).toEqual([7])
    // The one copy the searches name is on the record that is gone.
    expect(titles(h.run.skipped.get(NO_COPY))).toEqual(['Zzyx One'])
    expect(h.titleSearches('Zzyx One')).toBe(2)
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

describe('before anything is asked', () => {
  it('both canaries are asked, and a run goes on when they answer', async () => {
    const h = harness(NET, { preflight: true })
    await h.readYears([1984])
    expect(h.asked.slice(0, 2).map((a) => a.url)).toEqual([
      CANARY_SEARCH_URL,
      CANARY_URL,
    ])
    expect(titles(h.run.picks)).toEqual(SONGS)
    expect(h.run.stopped).toBe(null)
  })

  it('a canary that does not answer stops the run there, saying which — not hours later, song by song', async () => {
    for (const net of [{ searchCanary: EMPTY }, { canary: EMPTY }]) {
      const h = harness({ ...NET, ...net }, { preflight: true })
      await h.readYears([1984])
      expect(h.run.stopped).toMatch(
        /canary did not answer before anything was asked/,
      )
      expect(h.run.stopped).toMatch(net.canary ? /^the lookup/ : /^the search/)
      expect(h.run.years).toEqual([])
      expect(h.searches('Zzyx')).toBe(0)
      expect(h.status().complete).toBe(false)
    }
  })

  it('nothing is asked — and nothing stopped — when no call may be made', async () => {
    for (const fetcher of [{ offline: true }, { maxCalls: 0 }]) {
      const h = harness(NET, { preflight: true, fetcher })
      await h.readYears([1984])
      expect(h.run.stopped).toBe(null)
      expect(h.searchCanaries()).toEqual([])
      expect(h.run.years).toHaveLength(1)
    }
  })
})

describe('a song with no studio album', () => {
  /** A search row: the song on a single of its own. */
  const single = (trackName, collectionId) => ({
    ...found(trackName, collectionId).results[0],
    collectionName: `${trackName} - Single`,
    trackCount: 1,
  })
  const search = (...results) => ({ resultCount: results.length, results })
  const later = (a) => ({
    ...a,
    results: a.results.map((r) =>
      r.wrapperType === 'collection'
        ? { ...r, releaseDate: '1990-05-01T07:00:00Z' }
        : r,
    ),
  })

  it('becomes a songs-only pick on the record that carries it, for no call but its search', async () => {
    const h = harness({
      ...NET,
      search: { ...NET.search, 'Zzyx Two': search(single('Zzyx Two', 21)) },
    })
    await h.readYears([1984])
    expect(titles(h.run.picks)).toEqual(SONGS.filter((t) => t !== 'Zzyx Two'))
    expect(h.run.songsOnly).toEqual([
      {
        entry: { year: 1984, rank: 2, title: 'Zzyx Two', artist: ACT },
        album: {
          collectionId: 21,
          artist: ACT,
          album: 'Zzyx Two - Single',
          year: 1983,
          genre: 'Pop',
          track: 'Zzyx Two',
        },
        why: 'single',
      },
    ])
    expect(h.run.skipped.size).toBe(0)
    expect(h.run.pending).toEqual([])
    // A settled place, like any other.
    expect(h.covered().size).toBe(5)
    expect(h.covered().has('1984#2')).toBe(true)
    // The same calls as a run without it, less nothing and plus nothing.
    expect(h.run.asks).toEqual({
      searches: 5,
      lookups: 1,
      artists: 1,
      canaries: 0,
      titles: 0,
      songs: 5,
    })
    expect(h.asked.filter((a) => a.url.includes('21'))).toEqual([])
    expect(h.lines.join('\n')).toMatch(
      /1984: .*4 matched to an album, 1 songs only/,
    )
  })

  it('whose album turns out a reissue becomes songs-only on that very record', async () => {
    const h = harness({
      ...NET,
      search: { ...NET.search, 'Zzyx Two': found('Zzyx Two', 8) },
      lookup: {
        ...NET.lookup,
        8: later(album(8, ['Zzyx Two', ...SONGS.slice(2), 'Filler A'])),
      },
    })
    await h.readYears([1984])
    expect(titles(h.run.picks)).toHaveLength(4)
    expect(h.run.songsOnly).toMatchObject([
      {
        entry: { rank: 2, title: 'Zzyx Two' },
        album: { collectionId: 8, artist: ACT, album: 'Record 8', year: 1983 },
        why: 'reissue',
      },
    ])
    expect(h.run.skipped.size).toBe(0)
    expect(h.covered().has('1984#2')).toBe(true)
  })

  it('is never carried by a record its own lookup says the song is not on, nor by one gone from the store', async () => {
    const h = harness({
      ...NET,
      charts: { 1984: chartOf(SONGS.slice(0, 2)) },
      search: {
        'Zzyx One': search(
          found('Zzyx One', 8).results[0],
          single('Zzyx One', 21),
        ),
        'Zzyx Two': search(
          found('Zzyx Two', 9).results[0],
          single('Zzyx Two', 22),
        ),
      },
      lookup: {
        8: album(8, ['Other A', 'Other B', 'Other C', 'Other D', 'Other E']),
        9: EMPTY,
      },
    })
    await h.readYears([1984])
    expect(h.run.picks).toEqual([])
    expect(h.run.songsOnly.map((s) => [s.album.collectionId, s.why])).toEqual([
      [21, 'not found'],
      [22, 'gone from the store'],
    ])
  })

  it('and no record that carries the hit itself goes to the search by title: another take if the act has one, else "no copy by the act"', async () => {
    const h = harness({
      ...NET,
      search: {
        ...NET.search,
        'Zzyx Two': found('Somebody Else Entirely', 9),
        'Zzyx Three': search({
          ...single('Zzyx Three', 23),
          trackName: 'Zzyx Three (Live)',
        }),
      },
    })
    await h.readYears([1984])
    expect(h.run.songsOnly.map((s) => [s.album.collectionId, s.why])).toEqual([
      [23, 'found by title, a live take (no studio copy in the store)'],
    ])
    expect(titles(h.run.skipped.get(NO_COPY))).toEqual(['Zzyx Two'])
    expect(h.run.skipped.size).toBe(1)
    expect(h.covered().size).toBe(5)
  })
})

describe('a song no album and no record was found for', () => {
  const OTHERS = {
    resultCount: 1,
    results: [{ ...found('Zzyx Two').results[0], artistName: 'Somebody Else' }],
  }
  /** A copy of `trackName` by the act on record `collectionId`. */
  const copy = (trackName, collectionId, more = {}) => ({
    ...found(trackName, collectionId).results[0],
    ...more,
  })
  const answer = (...results) => ({ resultCount: results.length, results })
  const two = (h) => h.run.songsOnly.find((s) => s.entry.title === 'Zzyx Two')

  it('is searched for by its title, and proposed on the copy by the act: a songs-only row pinned to that record', async () => {
    const h = harness({
      ...NET,
      search: { ...NET.search, 'Zzyx Two': OTHERS },
      titles: {
        'Zzyx Two': answer(
          copy('Zzyx Two', 40, { artistName: 'A Karaoke Band' }),
          copy('Zzyx Two (Live)', 41),
          copy('Zzyx Two', 42, { collectionName: 'Qvarn Harbors Gold' }),
        ),
      },
    })
    await h.readYears([1984])
    expect(two(h)).toEqual({
      entry: { year: 1984, rank: 2, title: 'Zzyx Two', artist: ACT },
      album: {
        collectionId: 42,
        artist: ACT,
        album: 'Qvarn Harbors Gold',
        year: 1983,
        genre: 'Pop',
        track: 'Zzyx Two',
      },
      why: 'found by title',
    })
    expect(h.run.skipped.size).toBe(0)
    expect(h.covered().has('1984#2')).toBe(true)
    expect(h.titleSearches('Zzyx Two')).toBe(1)
    expect(h.titleSearches('Zzyx One')).toBe(0)
    expect(h.run.asks).toMatchObject({ searches: 5, titles: 1 })
    // By title alone, two hundred at once, and kept like any other search.
    const url = new URL(
      h.asked.find((a) => a.url.includes('attribute=songTerm')).url,
    )
    expect(Object.fromEntries(url.searchParams)).toEqual({
      term: 'Zzyx Two',
      entity: 'song',
      attribute: 'songTerm',
      limit: '200',
      country: 'US',
    })
    const file = '/raw/' + titleFile({ title: 'Zzyx Two' })
    expect(JSON.parse(h.files.get(file)).resultCount).toBe(3)
  })

  it('takes another take when that is all there is, a live one last — and the row says so', async () => {
    const h = harness({
      ...NET,
      // The usual search names a live take only: no album, no record.
      search: {
        ...NET.search,
        'Zzyx Two': answer(copy('Zzyx Two (Live)', 41)),
        'Zzyx Four': answer(copy('Zzyx Four (Live)', 43)),
      },
      titles: { 'Zzyx Four': answer(copy('Zzyx Four (Club Remix)', 44)) },
    })
    await h.readYears([1984])
    // Nothing by title: the live take the first search named is the copy.
    expect(two(h)).toMatchObject({
      album: { collectionId: 41, track: 'Zzyx Two' },
      why: 'found by title, a live take (no studio copy in the store)',
    })
    expect(h.run.songsOnly[1]).toMatchObject({
      album: { collectionId: 44, track: 'Zzyx Four' },
      why: 'found by title, a remix (no plain copy in the store)',
    })
    expect(h.run.skipped.size).toBe(0)
  })

  it('with no copy by the act is listed as just that, and settled', async () => {
    const h = harness({
      ...NET,
      search: { ...NET.search, 'Zzyx Two': OTHERS, 'Zzyx Four': OTHERS },
      // One title the store has by others only, one it has not at all.
      titles: { 'Zzyx Two': OTHERS },
    })
    await h.readYears([1984])
    expect(titles(h.run.skipped.get(NO_COPY))).toEqual([
      'Zzyx Two',
      'Zzyx Four',
    ])
    expect(h.run.skipped.size).toBe(1)
    expect(h.run.songsOnly).toEqual([])
    expect(h.run.nothing).toEqual([])
    expect(h.covered().has('1984#2')).toBe(true)
    // An empty answer by title is believed like any other: the canary, and
    // the question again.
    expect(h.titleSearches('Zzyx Two')).toBe(1)
    expect(h.titleSearches('Zzyx Four')).toBe(2)
    expect(h.searchCanaries()).toHaveLength(1)
  })

  it('when iTunes has nothing for the song is searched for by title too, at the cost of one call: found, or "iTunes had nothing" as before', async () => {
    const h = harness({
      ...NET,
      search: { ...NET.search, 'Zzyx Two': EMPTY, 'Zzyx Four': EMPTY },
      titles: { 'Zzyx Two': answer(copy('Zzyx Two', 42)) },
    })
    await h.readYears([1984])
    expect(two(h)).toMatchObject({ album: { collectionId: 42 } })
    expect(titles(h.run.nothing)).toEqual(['Zzyx Four'])
    expect(h.covered().has('1984#2')).toBe(true)
    expect(h.covered().has('1984#4')).toBe(false)
    expect(h.titleSearches('Zzyx Four')).toBe(1)
    // One canary a song for the usual search; none for the one by title.
    expect(h.searchCanaries()).toHaveLength(2)
  })

  it('is pending when the search by title is refused, or may not be made', async () => {
    const refused = harness({
      ...NET,
      search: { ...NET.search, 'Zzyx Two': OTHERS },
      elseTitle: undefined,
    })
    await refused.readYears([1984])
    expect(titles(refused.run.pending)).toEqual(['Zzyx Two'])
    expect(refused.run.skipped.size).toBe(0)
    expect(refused.covered().has('1984#2')).toBe(false)

    const offline = harness(
      { ...NET, search: { ...NET.search, 'Zzyx Two': OTHERS } },
      {
        fetcher: { offline: true },
        files: {
          '/raw/charts/wikipedia-1984.json': NET.charts[1984],
          ['/raw/' + songFile({ title: 'Zzyx Two', artist: ACT })]: OTHERS,
        },
      },
    )
    await offline.readYears([1984])
    expect(
      offline.run.pending.find((p) => p.entry.title === 'Zzyx Two'),
    ).toMatchObject({ why: 'offline' })
  })

  it('passes over a record the run has learned does not carry the song', async () => {
    const h = harness({
      ...NET,
      // The search names album 8 for the song; album 8's own record lacks it.
      search: { ...NET.search, 'Zzyx Two': found('Zzyx Two', 8) },
      lookup: { ...NET.lookup, 8: album(8, ['A', 'B', 'C', 'D', 'E', 'F']) },
      titles: {
        'Zzyx Two': answer(copy('Zzyx Two', 8), copy('Zzyx Two', 45)),
      },
    })
    await h.readYears([1984])
    expect(two(h)).toMatchObject({ album: { collectionId: 45 } })
  })
})

describe('a run over a genre chart', () => {
  /** A decade's number ones: [title, date, weeks]. */
  const numberOnes = (rows) => ({
    parse: {
      wikitext:
        '{| class="wikitable"\n! Song !! Artist !! Reached number one !! Weeks at number one\n' +
        rows
          .map(
            ([t, date, weeks]) =>
              `|-\n! scope="row"| "[[${t}]]"\n| [[${ACT}]]\n| {{dts|format=mdy|${date}}}\n| ${weeks}\n`,
          )
          .join('') +
        '|}\n',
    },
  })
  const DECADE = numberOnes([
    ['Zzyx One', '2004|01|03', 2],
    ['Zzyx Two', '2004|02|07', 9],
    ['Zzyx Three', '2005|03|05', 4],
    ['Zzyx Four', '2005|06|04', 1],
  ])
  const net = { ...NET, charts: { 2000: DECADE } }

  it("reads a year's number ones off the decade's page, and the page once for all its years", async () => {
    const h = harness(net, { source: CHARTS.alternative })
    await h.readYears([2004, 2005])
    expect(h.run.years).toMatchObject([
      { year: 2004, status: 'ok', problems: [] },
      { year: 2005, status: 'ok', problems: [] },
    ])
    // The most weeks at the top first, within each year.
    expect(titles(h.run.picks)).toEqual([
      'Zzyx Two',
      'Zzyx One',
      'Zzyx Three',
      'Zzyx Four',
    ])
    expect([...h.covered()].sort()).toEqual([
      '2004#1',
      '2004#2',
      '2005#1',
      '2005#2',
    ])
    expect(h.asked.filter((a) => a.url.includes('wikipedia'))).toHaveLength(1)
    expect([...h.files.keys()]).toContain(
      '/raw/charts/wikipedia-alternative-2000s.json',
    )
    expect(decodeURIComponent(h.asked[0].url)).toContain(
      'page=List of Billboard Modern Rock Tracks number ones of the 2000s',
    )
  })

  it('does not ask Wikipedia for a year the chart has no list for', async () => {
    const h = harness(net, { source: CHARTS.alternative })
    await h.readYears([1975])
    expect(h.run.years).toEqual([
      { year: 1975, status: 'absent', why: 'no alternative list for 1975' },
    ])
    expect(h.asked).toEqual([])
    expect(h.status().complete).toBe(false)
  })
})
