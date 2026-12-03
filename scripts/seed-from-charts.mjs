/**
 * Turn public year-end chart lists into CANDIDATE seed rows (docs/DATA.md
 * §Candidates from the charts). Writes data/candidates.psv — never the seed.
 *
 *   npm run seed-from-charts -- --from 1980 --to 1989
 *   npm run seed-from-charts -- --years 1984,2014 --top 25 --report
 *
 *   --from Y --to Y   the years to read (or --years Y,Y,…)
 *   --top N           only the top N of each year's list (default: all 100)
 *   --soundtracks     also take a soundtrack credited to the artist
 *   --report          print what the candidates would do to filtered dailies
 *   --replace         write the file anew (default: merge into what it holds)
 *   --max-calls N     stop after N iTunes calls; run again to carry on
 *   --offline         cache only, no network        --refresh  ignore the cache
 *   --out FILE        where to write (default data/candidates.psv)
 *   --raw DIR         the cache (default data/raw)
 *
 * Sources, both free and keyless:
 *   - Wikipedia (the MediaWiki API): each year's year-end chart list — rank,
 *     title, artist. One call a year.
 *   - the iTunes Search API: which album a charting song is on. About two
 *     calls a song, 14 a minute; a song already in the seed costs none.
 *
 * Made to be left alone for half a day. Answers are cached in data/raw/
 * (gitignored) as they come, so nothing is asked twice. A refusal is waited
 * out and tried again; a song that keeps being refused is left PENDING and
 * the run goes on; a host that refuses everything is given up on. However
 * the run ends — finished, blocked, crashed, Ctrl-C, or killed outright —
 * the output file holds what was found by then and says at its head what is
 * missing. Exit code 0 only when nothing is: every chart read whole, every
 * song looked up. Run it again and only what is pending is asked.
 *
 * Only facts are written out: titles, artists, years, ranks, ids.
 */
import * as fsp from 'node:fs/promises'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import './lib/ts-imports.mjs'
import { parseSeed } from './lib/catalog.mjs'
import {
  EASY_MIN_HITS,
  EASY_TOP_RANK,
  cellReport,
  chartPage,
  dropKnown,
  formatCandidates,
  formatReport,
  groupAlbums,
  inSeed,
  mergeCandidates,
  originalsOf,
  parseCandidates,
  rankAlbums,
  readChart,
  runStatus,
  settleEdition,
  songFile,
  songTerm,
  tierOf,
  trimAlbums,
  trimSearch,
  vetAlbum,
} from './lib/charts.mjs'
import { ITUNES_POLICY, WIKI_POLICY, createFetcher } from './lib/fetcher.mjs'
import { albumLookups, notEmpty } from './lib/lookups.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name) => {
  const i = args.indexOf(`--${name}`)
  return i === -1 ? undefined : args[i + 1]
}
const fail = (message) => {
  console.error(message + '\nSee the top of scripts/seed-from-charts.mjs.')
  process.exit(2)
}
const whole = (name, fallback) => {
  const raw = option(name)
  if (raw === undefined) return fallback
  if (!/^\d+$/.test(raw)) fail(`--${name} wants a whole number, got "${raw}"`)
  return Number(raw)
}

const refresh = flag('refresh')
const offline = flag('offline')
const soundtracks = flag('soundtracks')
const replace = flag('replace')
const top = whole('top', Infinity)
const maxCalls = whole('max-calls', Infinity)
const RAW = path.resolve(root, option('raw') ?? 'data/raw')
const outFile = path.resolve(root, option('out') ?? 'data/candidates.psv')
const rel = outFile.startsWith(root + path.sep)
  ? path.relative(root, outFile)
  : outFile
const years = option('years')
  ? option('years').split(',').map(Number)
  : (() => {
      const from = whole('from')
      const to = whole('to', from)
      if (from === undefined) fail('Which years? --from 1980 --to 1989')
      return Array.from({ length: to - from + 1 }, (_, i) => from + i)
    })()
if (!years.length || years.some((y) => !(y >= 1946 && y <= 2100)))
  fail(`Bad years: ${years.join(', ')}`)

// What the file holds already is merged into, never silently lost.
let existing = []
if (!replace && existsSync(outFile)) {
  try {
    existing = parseCandidates(readFileSync(outFile, 'utf8'))
  } catch (e) {
    fail(
      `${rel}: ${e.message}\nIt cannot be merged into. Move it away, or pass --replace to write it anew.`,
    )
  }
}

const seed = parseSeed(
  await fsp.readFile(path.join(root, 'data/albums.psv'), 'utf8'),
)

const stamp = () => new Date().toTimeString().slice(0, 8)
const say = (line) => console.log(`[${stamp()}] ${line}`)

// A client name only, as the build sends: no personal detail belongs in the
// repository. Wikimedia asks for a contact address in it and throttles a
// client without one sooner; set SEED_USER_AGENT for a full run (DATA.md).
const fetcherFor = (policy, limit) =>
  createFetcher({
    fetch,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    fs: fsp,
    dir: RAW,
    headers: {
      'User-Agent': process.env.SEED_USER_AGENT ?? 'seed-from-charts/1.0',
    },
    policy,
    maxCalls: limit,
    offline,
    refresh,
    log: say,
  })
const wiki = fetcherFor(WIKI_POLICY, Infinity)
const itunes = fetcherFor(ITUNES_POLICY, maxCalls)

const q = encodeURIComponent
/** Everything the run knows; written out whenever and however it ends. */
const run = {
  /** [{ year, status, why, problems, songs, found }] */
  years: [],
  picks: [],
  /** reason → entries */
  skipped: new Map(),
  /** [{ entry, why }] */
  pending: [],
  /** "year#rank" of every song settled */
  settled: new Set(),
  songs: 0,
  /** Calls made, by kind, and the songs that needed any (none cached). */
  asks: { searches: 0, lookups: 0, artists: 0, songs: 0 },
}

/** A year's chart: one of run.years' records. */
async function chart(year) {
  const got = await wiki.get(
    `charts/wikipedia-${year}.json`,
    'https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext&format=json' +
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

/** How many of a song's possible albums are looked up before giving up. */
const MAX_VETTED = 3
const counted = { count: run.asks }

/**
 * The studio album a charting song is on: `{ album }`, `{ skip: reason }`,
 * or `{ pending: why }`. A song search names the albums it could be; each
 * one's own record then says whether it really is a studio album of that
 * time, and its year; the artist's album list says whether it is a reissue.
 */
async function resolve(entry) {
  const search = await itunes.get(
    songFile(entry),
    `https://itunes.apple.com/search?term=${q(songTerm(entry))}&entity=song&limit=50&country=US`,
    { trim: trimSearch, keep: notEmpty },
  )
  if (search.pending) return search
  if (!search.cached) run.asks.searches++
  const { albums, skip } = rankAlbums(entry, search.data?.results ?? [], {
    soundtracks,
  })
  if (!albums.length) return { skip }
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
      if (more.pending) return more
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
      return { album: chosen }
    const list = await itunes.get(
      `itunes/artist-${vet.artistId}.json`,
      `https://itunes.apple.com/lookup?id=${vet.artistId}&entity=album&limit=200&country=US`,
      { trim: trimAlbums, keep: notEmpty },
    )
    if (list.pending) return list
    if (!list.cached) run.asks.artists++
    const found = originalsOf(chosen, list.data?.results ?? [], vet)
    if (found.originals.length) {
      const more = await albumLookups(
        itunes,
        found.originals.map((o) => o.collectionId),
        counted,
      )
      if (more.pending) return more
      for (const [id, rows] of more) lookups.set(id, rows)
    }
    return {
      album: settleEdition(entry, chosen, vet, found, (id) => lookups.get(id)),
    }
  }
  return { skip: why }
}

const span =
  years.length > 1 && years.at(-1) - years[0] === years.length - 1
    ? `${years[0]}–${years.at(-1)}`
    : years.join(', ')

/** The albums as they stand, and how complete the run is. */
function standing(ending) {
  const { fresh, known } = dropKnown(groupAlbums(run.picks), seed)
  // A place is settled only if nothing at it (a double A-side) is pending.
  const open = new Set(
    run.pending.map((p) => `${p.entry.year}#${p.entry.rank}`),
  )
  const covered = new Set([...run.settled].filter((k) => !open.has(k)))
  const merged = mergeCandidates(existing, fresh, covered)
  const albums = dropKnown(merged.albums, seed).fresh
  const status = runStatus({
    years: run.years,
    pending: run.pending,
    blocked: [wiki.state.blocked, itunes.state.blocked].filter(Boolean),
    ending,
  })
  return { albums, kept: merged.kept, known, status }
}

/** Write the output file — synchronously and atomically, so it can be done
 *  from a signal handler and a kill mid-write leaves the old file whole. */
function writeOut(ending) {
  const now = standing(ending)
  const easy = now.albums.filter((a) => tierOf(a) === 'E').length
  const flagged = now.albums.filter(
    (a) => a.notes?.length && tierOf({ ...a, notes: [] }) !== tierOf(a),
  ).length
  const text = formatCandidates(now.albums, [
    'CANDIDATE albums, found by `npm run seed-from-charts` (docs/DATA.md).',
    'Not the seed: nothing here is in the game. A row is moved to',
    'data/albums.psv by hand, after a look, and only then built.',
    '  tier | artist | album | year | hit songs | # where it comes from',
    `tier: E when a song made the year-end top ${EASY_TOP_RANK} or ${EASY_MIN_HITS}+ songs charted, else M;`,
    'M at most for a row noted "reissue of …" or "repackage? …": look before using it.',
    'The last field (best year-end rank, the iTunes collection matched, its',
    'genre, notes) is ignored by the build.',
    `Year-end charts read: ${span}` +
      (top === Infinity ? '' : `, top ${top}`) +
      (soundtracks ? ', soundtracks allowed' : '') +
      `. ${now.albums.length} albums (${easy} E, ${now.albums.length - easy} M)` +
      (now.kept ? `, ${now.kept} of them kept from earlier runs` : '') +
      '.',
    ...(flagged
      ? [`${flagged} would be E but for a reissue or repackage note.`]
      : []),
    ...now.status.lines,
  ])
  const tmp = `${outFile}.${process.pid}.tmp`
  writeFileSync(tmp, text)
  renameSync(tmp, outFile)
  return { ...now, easy }
}

let ended = false
/** The one way out: write, say what is missing, exit. */
function finish(ending, code) {
  if (ended) return
  ended = true
  let now
  try {
    now = writeOut(ending)
  } catch (e) {
    console.error(`\nCould not write ${rel}: ${e.message}`)
    process.exit(1)
  }
  const { albums, easy, kept, known, status } = now
  console.log(
    `\n${rel}: ${albums.length} candidate albums (${easy} E, ${albums.length - easy} M) ` +
      `from ${run.songs} charting songs` +
      (kept ? `; ${kept} rows kept from earlier runs` : '') +
      `; ${known.length} more albums are in the seed already.`,
  )
  if (run.skipped.size) {
    console.log('\nSongs that gave no candidate:')
    for (const [reason, entries] of [...run.skipped].sort(
      (a, b) => b[1].length - a[1].length,
    )) {
      console.log(`  ${reason}: ${entries.length}`)
      if (reason !== 'already in the seed')
        for (const e of entries)
          console.log(`    - ${e.year} #${e.rank} ${e.artist} — ${e.title}`)
    }
  }
  const a = run.asks
  if (itunes.state.calls)
    console.log(
      `\niTunes: ${itunes.state.calls} calls (${a.searches} song searches, ${a.lookups} album lookups, ` +
        `${a.artists} artist lists) for ${a.songs} songs not answered from the cache: ` +
        `${(itunes.state.calls / a.songs).toFixed(2)} a song. ${itunes.state.failed} attempts failed and were retried.`,
    )
  if (status.complete) {
    console.log('\nCOMPLETE: every chart read whole, every song looked up.')
    process.exit(code ?? 0)
  }
  console.log('\nNOT COMPLETE:')
  for (const line of status.lines) console.log('  ' + line)
  if (run.pending.length) {
    console.log('  Pending songs:')
    for (const { entry: e, why } of run.pending.slice(0, 200))
      console.log(
        `    - ${e.year} #${e.rank} ${e.artist} — ${e.title} (${why})`,
      )
    if (run.pending.length > 200)
      console.log(`    … and ${run.pending.length - 200} more`)
  }
  console.log(
    `  ${rel} holds what is known so far, and says the same at its head.`,
  )
  process.exit(code ?? 1)
}

for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
  ['SIGHUP', 129],
])
  process.on(signal, () => finish(`interrupted (${signal})`, code))
const crash = (e) => {
  console.error(e)
  finish(`crashed: ${e?.message ?? e}`, 1)
}
process.on('uncaughtException', crash)
process.on('unhandledRejection', crash)

const skip = (reason, entry) =>
  run.skipped.set(reason, [...(run.skipped.get(reason) ?? []), entry])

for (const year of years) {
  const record = await chart(year)
  run.years.push(record)
  if (record.status !== 'ok') {
    say(`${year}: chart not read (${record.why})`)
    continue
  }
  for (const problem of record.problems)
    say(`${year}: CHART LOOKS WRONG: ${problem}`)
  const wanted = record.entries.filter((e) => e.rank <= top)
  let found = 0
  let waiting = 0
  for (const entry of wanted) {
    run.songs++
    const place = `${entry.year}#${entry.rank}`
    if (inSeed(entry, seed)) {
      skip('already in the seed', entry)
      run.settled.add(place)
      continue
    }
    const before = itunes.state.calls
    const got = await resolve(entry)
    if (itunes.state.calls > before) run.asks.songs++
    if (got.pending) {
      run.pending.push({ entry, why: got.pending })
      waiting++
      continue
    }
    run.settled.add(place)
    if (got.skip) skip(got.skip, entry)
    else {
      run.picks.push({ entry, album: got.album })
      found++
    }
  }
  say(
    `${year}: ${record.entries.length} chart entries, ${wanted.length} songs wanted, ` +
      `${found} matched to an album` +
      (waiting ? `, ${waiting} PENDING` : '') +
      ` (${itunes.state.calls} iTunes calls so far)`,
  )
  // A checkpoint: a kill that cannot be caught still leaves the file.
  writeOut('running')
}

// The report is an extra: failing at it must not undo a finished run.
if (flag('report'))
  try {
    const { genreOf, GENRES } = await import('../src/lib/filter.ts')
    const daily = await import('../src/lib/daily.ts')
    // The smallest pool that can rest a question for MIN_FILTERED_WINDOW days.
    const depth = (perDay) => {
      let n = 1
      while (daily.cooldownFor(n, perDay) < daily.MIN_FILTERED_WINDOW) n++
      return n
    }
    const need = {
      single: depth(daily.QUESTIONS_PER_DAY),
      mixed: depth(1),
      artists: daily.MIN_FILTERED_ARTISTS,
    }
    const catalog = JSON.parse(
      await fsp.readFile(path.join(root, 'public/catalog.json'), 'utf8'),
    )
    const inCatalog = catalog.albums.map((a) => ({
      artist: a.a,
      year: a.y,
      genre: a.g,
      tier: a.t,
    }))
    const { albums: fresh } = standing('finished')
    const rows = cellReport(fresh, inCatalog, { genreOf, genres: GENRES, need })
    console.log('\n' + formatReport(rows, need))
    const other = fresh.filter((a) => genreOf(a.genre) === 'Other')
    if (other.length)
      console.log(
        '\niTunes genres that land in "Other": ' +
          [...new Set(other.map((a) => a.genre))].sort().join(', '),
      )
  } catch (e) {
    console.error(`\nNo report: ${e.message}`)
  }

finish('finished')
