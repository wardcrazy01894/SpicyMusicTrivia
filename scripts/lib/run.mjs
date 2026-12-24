/**
 * The run of scripts/seed-from-charts.mjs: read each year's chart, find each
 * song's album, and keep count of what could not be settled. It asks through
 * the two fetchers it is given (fetcher.mjs) and touches nothing else — no
 * network, clock or file system of its own; tested in run.test.mjs.
 *
 * Nothing a song or a year does stops the run: a refusal and a thrown error
 * each leave that one thing pending, with the reason.
 *
 * An empty answer is what iTunes gives when it has nothing — and when it
 * throttles. Which, is not guessed: iTunes is asked for something known to
 * be there, the canary, and then the question again (`sure`, below).
 */
import {
  NO_COPY,
  dropKnown,
  inSeed,
  originalsOf,
  pickCopy,
  placeOf,
  rankAlbums,
  rowsOf,
  settleEdition,
  songFile,
  songTerm,
  titleFile,
  titleTerm,
  trimAlbums,
  trimSearch,
  vetAlbum,
} from './charts.mjs'
import { albumLookups, notEmpty } from './lookups.mjs'
import { CHARTS } from './number-ones.mjs'

/** How many of a song's possible albums are looked up before giving up. */
export const MAX_VETTED = 3

/**
 * The canaries: things every store has had for years. An empty answer is
 * checked against the canary of its own kind — a search against a search, an
 * album or an artist list against a lookup — because nothing says iTunes
 * limits the two alike. The lookup is the seed's own first easy row (the
 * build pins the same id); the search is that album's best-known song.
 */
export const CANARY_URL =
  'https://itunes.apple.com/lookup?id=269572838&country=US'
export const CANARY_SEARCH_URL =
  'https://itunes.apple.com/search?term=michael+jackson+billie+jean&entity=song&limit=5&country=US'

/**
 * How many times an answer that stays empty is put to the canary while
 * iTunes keeps turning out to have been throttling, before the song is left
 * pending.
 */
export const CANARY_ROUNDS = 3

/** What the canary's failure is called, as a song's reason for pending. */
const throttling = (data) =>
  !notEmpty(data) && 'throttling (the canary came back empty)'

/**
 * The same error from this many songs in a row is the script's fault, not
 * one odd answer's: the run stops rather than make calls for hours.
 */
export const SAME_ERROR_STOP = 5

/** A skip reason: every album the search named has left the store. */
export const GONE = 'gone from the store'
/** A row's note when iTunes has no album list for its artist. */
export const NO_LIST = 'no album list on iTunes: not checked for a reissue'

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
 *   source         which chart is read (CHARTS in number-ones.mjs; the
 *                  year-end Hot 100 unless said)
 *   preflight      ask both canaries before anything else, and stop there if
 *                  either is not answered: a canary that has left the store
 *                  would otherwise make every absent song look like
 *                  throttling, hours later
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
  preflight = false,
  source = CHARTS.hot100,
}) {
  const run = {
    /** [{ year, status, why, problems, entries }] */
    years: [],
    /** [{ entry, album }] */
    picks: [],
    /**
     * [{ entry, album, why }] songs with no studio album to be had: `album`
     * is the record that carries the hit (rankAlbums' carrier), `why` the
     * reason there is no album. They become songs-only rows.
     */
    songsOnly: [],
    /** reason → entries; NO_COPY (charts.mjs) is the one the search by
     *  title leaves: the store has no copy of the song by the act */
    skipped: new Map(),
    /** [{ entry, why }] */
    pending: [],
    /** entries whose search came back empty with iTunes well: it had nothing */
    nothing: [],
    /** [{ id, album, entry }] albums a search named and the store has not */
    gone: [],
    /** why the run gave up before the end, or null */
    stopped: null,
    /** "year#rank" of every song settled: an album, a record that carries
     *  it, or a reason for neither */
    settled: new Set(),
    /** chart entries wanted */
    songs: 0,
    /** Calls made, by kind, and the songs that needed any (none cached). */
    asks: {
      searches: 0,
      lookups: 0,
      artists: 0,
      canaries: 0,
      titles: 0,
      songs: 0,
    },
  }
  const counted = { count: run.asks }

  /** A year's chart: one of run.years' records. */
  async function chart(year) {
    const page = source.page(year)
    if (page === null)
      return { year, status: 'absent', why: `no ${source.id} list for ${year}` }
    const got = await wiki.get(
      source.file(year),
      `${wikiApi}?action=parse&prop=wikitext&format=json` +
        `&formatversion=2&redirects=1&maxlag=5&page=${q(page)}`,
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
    return { year, status: 'ok', ...source.read(wikitext, year) }
  }

  /**
   * Is iTunes well, for this kind of question ('search', or a lookup)?
   * `{ again: false }` — the canary answered at once; `{ again: true }` — it
   * had to be waited for (the fetcher backed off and tried, as for any
   * refusal, and counts those failures toward "blocked"): iTunes was
   * throttling; `{ pending: why }` — it is throttling still, or the canary
   * could not be asked (offline, the call limit).
   */
  async function canary(kind) {
    const failed = itunes.state.failed
    const got = await itunes.get(
      null,
      kind === 'search' ? CANARY_SEARCH_URL : CANARY_URL,
      { retry: throttling },
    )
    if (got.pending) return { pending: got.pending }
    run.asks.canaries++
    return { again: itunes.state.failed > failed }
  }

  /**
   * `ask()`, and when `isEmpty(answer)`, the proof of why. An empty answer
   * is only believed between two good ones: the canary must answer at once,
   * and the question, asked again straight after it, must come back empty
   * again. (A spell of throttling that ended a moment before the canary was
   * asked would otherwise pass for "iTunes has nothing".) If the canary had
   * to be waited for, iTunes was throttling: the question is asked again and
   * its answer checked the same way, up to CANARY_ROUNDS times.
   *
   * Every genuinely absent song costs a canary and a second search: a few
   * hundred extra calls over a whole run, for never mistaking the two.
   */
  async function sure(ask, isEmpty, kind) {
    let got = await ask()
    for (let round = 0; ; round++) {
      if (got.pending || !isEmpty(got)) return got
      const well = await canary(kind)
      if (well.pending) return well
      got = await ask()
      if (got.pending || !isEmpty(got) || !well.again) return got
      if (round + 1 >= CANARY_ROUNDS)
        return { pending: 'still empty while iTunes was throttling' }
    }
  }
  const noRows = (got) => !rowsOf(got.data).length
  const isGone = (id) => run.gone.some((g) => g.id === id)

  /**
   * `albums`' iTunes records, asked for: Map(id → rows), or `{ pending }`.
   * An album iTunes — well, says the canary — has no record of is gone from
   * the store: left out, listed in run.gone, and not asked for again this
   * run. (Nor written to the cache: the next run asks, as it must.)
   */
  async function lookUp(entry, albums) {
    const want = albums.filter((a) => !isGone(a.collectionId))
    const ids = want.map((a) => a.collectionId)
    const got = await sure(
      () => albumLookups(itunes, ids, counted),
      (found) => ids.some((id) => !found.has(id)),
    )
    if (got.pending) return got
    for (const { collectionId: id, album } of want) {
      if (got.has(id)) continue
      run.gone.push({ id, album, entry })
      say(`${album} (itunes ${id}): gone from the store`)
    }
    return got
  }

  /**
   * The last resort, for a song the usual search found no album and no
   * record for: a search by its TITLE alone (`attribute=songTerm`, two
   * hundred results), for any copy by the act (pickCopy) — among what the
   * usual search named too (`results`: its other takes), less the records
   * known not to carry the song (`without`). `{ song, why }`: a songs-only
   * row pinned to that record; `{ skip: NO_COPY }` when the store has no
   * copy by the act; `{ nothing: true }` when neither search named
   * anything at all; or `{ pending }`.
   *
   * An empty answer here is put to the canary like any other — unless the
   * usual search has just been proved empty: then nothing rests on this
   * one (the song is "iTunes had nothing" either way, unsettled and asked
   * again next run), so it costs the one call.
   */
  async function byTitle(entry, results, without) {
    const ask = () =>
      itunes.get(
        titleFile(entry),
        `https://itunes.apple.com/search?term=${q(titleTerm(entry))}&entity=song&attribute=songTerm&limit=200&country=US`,
        { trim: trimSearch, keep: notEmpty },
      )
    const search = results.length
      ? await sure(ask, noRows, 'search')
      : await ask()
    if (search.pending) return search
    if (!search.cached) run.asks.titles++
    const rows = rowsOf(search.data)
    const got = pickCopy(entry, [...rows, ...results], { without })
    if (got) return { song: got.copy, why: got.why }
    return rows.length || results.length ? { skip: NO_COPY } : { nothing: true }
  }

  /**
   * The studio album a charting song is on: `{ album }`; `{ song, why }`
   * when there is none (`why`: the reason) but the search named a record
   * that carries the hit itself — a single, a compilation, the reissue that
   * failed the check: a songs-only row, and no call is made for it — or,
   * failing that, a search by title found a copy by the act (`byTitle`);
   * `{ skip: NO_COPY }` when there is not even that; `{ pending: why }`; or
   * `{ nothing: true }` when iTunes has nothing for the song.
   * A song search names the albums it could be; each one's own
   * record then says whether it really is a studio album of that time, and
   * its year; the artist's album list says whether it is a reissue. An
   * empty answer to any of the three is put to the canary (`sure`): a song
   * iTunes does not have, an album gone from the store (the next is tried),
   * an artist without a list (the row says so) — or throttling, which is
   * waited out and never read as any of those.
   */
  async function resolve(entry) {
    const search = await sure(
      () =>
        itunes.get(
          songFile(entry),
          `https://itunes.apple.com/search?term=${q(songTerm(entry))}&entity=song&limit=50&country=US`,
          { trim: trimSearch, keep: notEmpty },
        ),
      noRows,
      'search',
    )
    if (search.pending) return search
    if (!search.cached) run.asks.searches++
    const results = rowsOf(search.data)
    if (!results.length) return byTitle(entry, results, new Set())
    const { albums, skip, carriers } = rankAlbums(entry, results, {
      soundtracks,
    })
    // Records known NOT to carry the song: gone from the store, or without
    // it on their own track list.
    const without = new Set()
    const songOr = (why) => {
      const song = carriers.find(
        (c) => !without.has(c.collectionId) && !isGone(c.collectionId),
      )
      if (song) return { song, why }
      say(
        `${entry.year} #${entry.rank} ${entry.artist} — ${entry.title}: ${why}; searching by title`,
      )
      return byTitle(
        entry,
        results,
        new Set([...without, ...run.gone.map((g) => g.id)]),
      )
    }
    if (!albums.length) return songOr(skip)
    const tops = albums.slice(0, MAX_VETTED)
    // What the cache has first: when the likeliest album is there and passes,
    // the others are never asked for. Otherwise all that is missing, at once.
    const lookups = await albumLookups(
      itunes,
      tops.map((a) => a.collectionId),
      { cacheOnly: true },
    )
    let why = null
    for (const album of tops) {
      const id = album.collectionId
      if (!lookups.has(id) && !isGone(id)) {
        const more = await lookUp(
          entry,
          tops.filter((a) => !lookups.has(a.collectionId)),
        )
        if (more.pending) return more
        for (const [got, rows] of more) lookups.set(got, rows)
      }
      const vet = lookups.has(id)
        ? vetAlbum(entry, lookups.get(id))
        : { ok: false, reason: GONE }
      if (!vet.ok) {
        why ??= vet.reason
        if (vet.reason === GONE || vet.reason === 'not found') without.add(id)
        continue
      }
      const chosen = { ...album, year: vet.year }
      // An album the seed has needs no second look; nor one without an artist id.
      if (!vet.artistId || dropKnown([chosen], seed).known.length)
        return { album: chosen }
      const list = await sure(
        () =>
          itunes.get(
            `itunes/artist-${vet.artistId}.json`,
            `https://itunes.apple.com/lookup?id=${vet.artistId}&entity=album&limit=200&country=US`,
            { trim: trimAlbums, keep: notEmpty },
          ),
        noRows,
      )
      if (list.pending) return list
      if (!list.cached) run.asks.artists++
      const found = originalsOf(chosen, rowsOf(list.data), vet)
      if (found.originals.length) {
        const more = await lookUp(
          entry,
          found.originals.map((o) => ({ ...o, album: o.name })),
        )
        if (more.pending) return more
        for (const [got, rows] of more) lookups.set(got, rows)
      }
      const settled = settleEdition(entry, chosen, vet, found, (o) =>
        lookups.get(o),
      )
      return {
        album: noRows(list)
          ? { ...settled, notes: [...(settled.notes ?? []), NO_LIST] }
          : settled,
      }
    }
    return songOr(why)
  }

  /** Put a song's answer where it belongs. */
  function file(entry, got) {
    if (got.pending) run.pending.push({ entry, why: got.pending })
    else if (got.nothing) run.nothing.push(entry)
    else {
      run.settled.add(placeOf(entry))
      if (got.skip)
        run.skipped.set(got.skip, [...(run.skipped.get(got.skip) ?? []), entry])
      else if (got.song)
        run.songsOnly.push({ entry, album: got.song, why: got.why })
      else run.picks.push({ entry, album: got.album })
    }
  }

  /** The last song's error, and how many songs in a row have had it. */
  let lastError = null
  let sameErrors = 0

  /**
   * One song, start to finish. Whatever throws in here — the seed check and
   * the filing too — is that one song pending, with the error's message.
   */
  async function song(entry) {
    run.songs++
    const before = itunes.state.calls
    let error = null
    try {
      const got = inSeed(entry, seed)
        ? { skip: 'already in the seed' }
        : await resolve(entry)
      file(entry, got)
      if (got.pending?.startsWith('error:')) error = got.pending
    } catch (e) {
      error = `error: ${message(e)}`
      say(
        `${entry.year} #${entry.rank} ${entry.artist} — ${entry.title}: ERROR, left pending: ${message(e)}`,
      )
      run.pending.push({ entry, why: error })
    }
    if (itunes.state.calls > before) run.asks.songs++
    sameErrors = error && error === lastError ? sameErrors + 1 : error ? 1 : 0
    lastError = error
    if (sameErrors >= SAME_ERROR_STOP)
      run.stopped = `the same error from ${sameErrors} songs in a row (${error}) is a fault in the script, not in the answers: fix it and run again`
  }

  /**
   * Both canaries, before a single song: false (and run.stopped says why)
   * when one does not answer. Skipped, as true, when nothing may be asked.
   */
  async function canariesAnswer() {
    for (const kind of ['search', 'lookup']) {
      const well = await canary(kind)
      if (!well.pending) continue
      if (['offline', 'call limit'].includes(well.pending)) return true
      run.stopped = `the ${kind} canary did not answer before anything was asked (${well.pending}): either iTunes is refusing this connection, or the canary itself has left the store (CANARY_URL / CANARY_SEARCH_URL in scripts/lib/run.mjs)`
      say(`STOPPED: ${run.stopped}`)
      return false
    }
    return true
  }

  /**
   * Read `years` in turn; `run` fills as it goes. Never throws; ends early
   * only for run.stopped.
   */
  async function readYears(years) {
    if (preflight && !(await canariesAnswer())) return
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
      for (const entry of wanted) {
        await song(entry)
        if (run.stopped) return void say(`STOPPED: ${run.stopped}`)
      }
      const of = (list) =>
        list.filter((x) => (x.entry ?? x).year === year).length
      const waiting = of(run.pending)
      const none = of(run.nothing)
      const carried = of(run.songsOnly)
      say(
        `${year}: ${record.entries.length} chart entries, ${wanted.length} songs wanted, ` +
          `${of(run.picks)} matched to an album` +
          (carried ? `, ${carried} songs only` : '') +
          (waiting ? `, ${waiting} PENDING` : '') +
          (none ? `, ${none} iTunes has nothing for` : '') +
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
