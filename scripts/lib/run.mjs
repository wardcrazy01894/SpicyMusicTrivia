/**
 * The run of scripts/seed-from-charts.mjs: read each year's chart, find each
 * song's album, and keep count of what could not be settled. It asks through
 * the two fetchers it is given (fetcher.mjs) and touches nothing else — no
 * network, clock or file system of its own; tested in run.test.mjs.
 *
 * Nothing a song or a year does stops the run: a refusal, an empty answer
 * and a thrown error each leave that one thing pending, with the reason.
 */
import {
  chartPage,
  dropKnown,
  inSeed,
  originalsOf,
  placeOf,
  rankAlbums,
  readChart,
  rowsOf,
  settleEdition,
  songFile,
  songTerm,
  trimAlbums,
  trimSearch,
  vetAlbum,
} from './charts.mjs'
import { albumLookups, emptyAnswer, notEmpty } from './lookups.mjs'

/** How many of a song's possible albums are looked up before giving up. */
export const MAX_VETTED = 3

/**
 * A song search may rightly come back empty — iTunes does not have every
 * song — so one empty answer is not retried. But iTunes also answers 200
 * and nothing when it throttles, and then every answer is empty: this many
 * in a row (cached answers apart) are taken for that. The fetcher is told
 * (its back-off, and at last its "blocked"), and those songs are asked
 * again, up to EMPTY_REASKS times; still empty, they are left as "iTunes
 * had nothing" — never as a song looked up and found on no album.
 */
export const EMPTY_RUN = 3
export const EMPTY_REASKS = 2

/** The MediaWiki API the chart pages are read through. */
export const WIKI_API = 'https://en.wikipedia.org/w/api.php'

const q = encodeURIComponent
const message = (e) => String(e?.message ?? e)

/**
 * `{ run, readYears, chart, resolve, covered }` for one run.
 *
 *   wiki, itunes   a fetcher each (createFetcher)
 *   seed           the seed's rows (parseSeed): their songs are not asked
 *   top            only the top N of each chart
 *   soundtracks    also take a soundtrack credited to the artist
 *   say(line)      progress, for the console
 *   onYear(year)   after each year: the checkpoint
 *   wikiApi        where chart pages are asked for (the script's own tests
 *                  point it at a server of theirs)
 *
 * `run` is everything known so far, live — so it can be written out
 * whenever and however the process ends.
 */
export function createRun({
  wiki,
  itunes,
  seed,
  top = Infinity,
  soundtracks = false,
  say = () => {},
  onYear = () => {},
  wikiApi = WIKI_API,
}) {
  const run = {
    /** [{ year, status, why, problems, entries }] */
    years: [],
    /** [{ entry, album }] */
    picks: [],
    /** reason → entries */
    skipped: new Map(),
    /** [{ entry, why }] */
    pending: [],
    /** entries whose search came back empty: "iTunes had nothing" */
    nothing: [],
    /** "year#rank" of every song settled: an album, or a reason for none */
    settled: new Set(),
    /** chart entries wanted */
    songs: 0,
    /** the songs a search was answered for, empty or not */
    searched: new Set(),
    /** Calls made, by kind, and the songs that needed any (none cached). */
    asks: { searches: 0, lookups: 0, artists: 0, songs: 0 },
  }
  const counted = { count: run.asks }

  /** A year's chart: one of run.years' records. */
  async function chart(year) {
    const got = await wiki.get(
      `charts/wikipedia-${year}.json`,
      `${wikiApi}?action=parse&prop=wikitext&format=json` +
        `&formatversion=2&redirects=1&maxlag=5&page=${q(chartPage(year))}`,
      {
        retry: (d) => ['maxlag', 'ratelimited'].includes(d?.error?.code),
        // An error answer (a list not written yet) is not kept: ask next run.
        keep: (d) => !d?.error,
      },
    )
    if (got.pending)
      return ['offline', 'call limit'].includes(got.pending)
        ? { year, status: 'uncached', why: got.pending }
        : { year, status: 'refused', why: got.pending }
    const wikitext = got.data?.parse?.wikitext
    if (typeof wikitext !== 'string') {
      const code = got.data?.error?.code ?? 'no wikitext in the answer'
      return code === 'missingtitle'
        ? { year, status: 'absent', why: code }
        : { year, status: 'refused', why: `Wikipedia: ${code}` }
    }
    // The table only: the article's prose is never read.
    return { year, status: 'ok', ...readChart(wikitext, year) }
  }

  /**
   * The studio album a charting song is on: `{ album }`, `{ skip: reason }`,
   * `{ pending: why }`, or `{ nothing: true }` when the search came back
   * empty. A song search names the albums it could be; each one's own
   * record then says whether it really is a studio album of that time, and
   * its year; the artist's album list says whether it is a reissue. Those
   * two are asked by ids the search gave, so an empty answer to either is
   * a refusal (emptyAnswer), never "not there". `fresh` is set when the
   * search was answered by iTunes just now, not by the cache.
   */
  async function resolve(entry) {
    const search = await itunes.get(
      songFile(entry),
      `https://itunes.apple.com/search?term=${q(songTerm(entry))}&entity=song&limit=50&country=US`,
      { trim: trimSearch, keep: notEmpty },
    )
    if (search.pending) return search
    const fresh = !search.cached
    if (fresh) run.asks.searches++
    run.searched.add(`${placeOf(entry)} ${entry.title}`)
    const results = rowsOf(search.data)
    if (!results.length) return { nothing: true, fresh }
    const { albums, skip } = rankAlbums(entry, results, { soundtracks })
    if (!albums.length) return { skip, fresh }
    const tops = albums.slice(0, MAX_VETTED)
    const ids = tops.map((a) => a.collectionId)
    // What the cache has first: when the likeliest album is there and passes,
    // the others are never asked for. Otherwise all that is missing, at once.
    const lookups = await albumLookups(itunes, ids, { cacheOnly: true })
    let why = null
    for (const album of tops) {
      if (!lookups.has(album.collectionId)) {
        const more = await albumLookups(
          itunes,
          ids.filter((id) => !lookups.has(id)),
          counted,
        )
        if (more.pending) return { pending: more.pending, fresh }
        for (const [id, rows] of more) lookups.set(id, rows)
      }
      const vet = vetAlbum(entry, lookups.get(album.collectionId) ?? [])
      if (!vet.ok) {
        why ??= vet.reason
        continue
      }
      const chosen = { ...album, year: vet.year }
      // An album the seed has needs no second look; nor one without an artist id.
      if (!vet.artistId || dropKnown([chosen], seed).known.length)
        return { album: chosen, fresh }
      const list = await itunes.get(
        `itunes/artist-${vet.artistId}.json`,
        `https://itunes.apple.com/lookup?id=${vet.artistId}&entity=album&limit=200&country=US`,
        { trim: trimAlbums, keep: notEmpty, retry: emptyAnswer },
      )
      if (list.pending) return { pending: list.pending, fresh }
      if (!list.cached) run.asks.artists++
      const found = originalsOf(chosen, rowsOf(list.data), vet)
      if (found.originals.length) {
        const more = await albumLookups(
          itunes,
          found.originals.map((o) => o.collectionId),
          counted,
        )
        if (more.pending) return { pending: more.pending, fresh }
        for (const [id, rows] of more) lookups.set(id, rows)
      }
      return {
        album: settleEdition(entry, chosen, vet, found, (id) =>
          lookups.get(id),
        ),
        fresh,
      }
    }
    return { skip: why, fresh }
  }

  /** resolve, with a thrown error made that one song's pending answer. */
  async function attempt(entry) {
    const before = itunes.state.calls
    let got
    try {
      got = await resolve(entry)
    } catch (e) {
      say(
        `${entry.year} #${entry.rank} ${entry.artist} — ${entry.title}: ERROR, left pending: ${message(e)}`,
      )
      got = { pending: `error: ${message(e)}` }
    }
    if (itunes.state.calls > before) run.asks.songs++
    return got
  }

  /** Put a song's answer where it belongs. */
  function file(entry, got) {
    if (got.pending) run.pending.push({ entry, why: got.pending })
    else if (got.nothing) run.nothing.push(entry)
    else {
      run.settled.add(placeOf(entry))
      if (got.skip)
        run.skipped.set(got.skip, [...(run.skipped.get(got.skip) ?? []), entry])
      else run.picks.push({ entry, album: got.album })
    }
  }

  /** The songs whose fresh searches came back empty, one after the other. */
  let streak = []

  /** EMPTY_RUN empties in a row: back off and ask those songs again. */
  async function askAgain() {
    for (let round = 1; round <= EMPTY_REASKS; round++) {
      const blocked = itunes.penalize(`${streak.length} empty answers in a row`)
      const again = streak
      streak = []
      const unfile = (entry) =>
        run.nothing.splice(run.nothing.indexOf(entry), 1)
      if (blocked) {
        // Throttled to the end: these were never really answered.
        for (const entry of again) {
          unfile(entry)
          run.pending.push({ entry, why: blocked })
        }
        return
      }
      say(
        `iTunes: ${again.length} songs in a row got an empty answer — taken for throttling; asking them again (${round} of ${EMPTY_REASKS})`,
      )
      const still = []
      for (const entry of again) {
        const got = await attempt(entry)
        if (got.nothing) {
          still.push(entry)
          continue
        }
        unfile(entry)
        file(entry, got)
      }
      // An answer among them: the rest are believed for now.
      if (still.length < again.length) return
      streak = still
    }
    streak = []
  }

  async function song(entry) {
    run.songs++
    if (inSeed(entry, seed)) {
      file(entry, { skip: 'already in the seed' })
      return
    }
    const got = await attempt(entry)
    file(entry, got)
    if (got.nothing && got.fresh) {
      streak.push(entry)
      if (streak.length >= EMPTY_RUN) await askAgain()
    } else if (got.fresh && !got.pending) streak = []
  }

  /** Read `years` in turn; `run` fills as it goes. Never throws. */
  async function readYears(years) {
    for (const year of years) {
      let record
      try {
        record = await chart(year)
      } catch (e) {
        record = { year, status: 'error', why: message(e) }
      }
      run.years.push(record)
      if (record.status !== 'ok') {
        say(`${year}: chart not read (${record.why})`)
        continue
      }
      for (const problem of record.problems)
        say(`${year}: CHART LOOKS WRONG: ${problem}`)
      const wanted = record.entries.filter((e) => e.rank <= top)
      for (const entry of wanted) await song(entry)
      const of = (list) =>
        list.filter((x) => (x.entry ?? x).year === year).length
      const waiting = of(run.pending)
      const none = of(run.nothing)
      say(
        `${year}: ${record.entries.length} chart entries, ${wanted.length} songs wanted, ` +
          `${of(run.picks)} matched to an album` +
          (waiting ? `, ${waiting} PENDING` : '') +
          (none ? `, ${none} iTunes had nothing for` : '') +
          ` (${itunes.state.calls} iTunes calls so far)`,
      )
      // A checkpoint: a kill that cannot be caught still leaves the file.
      try {
        await onYear(year)
      } catch (e) {
        say(`${year}: the checkpoint failed: ${message(e)}`)
      }
    }
  }

  /**
   * The chart places this run really settled: a merge may replace what an
   * older file says of these, and of no others. Not a place with a song
   * still pending (a double A-side shares one), nor one iTunes had nothing
   * for.
   */
  function covered() {
    const open = new Set([
      ...run.pending.map((p) => placeOf(p.entry)),
      ...run.nothing.map(placeOf),
    ])
    return new Set([...run.settled].filter((place) => !open.has(place)))
  }

  return { run, chart, resolve, readYears, covered }
}
