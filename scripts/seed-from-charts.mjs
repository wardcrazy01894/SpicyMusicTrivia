/**
 * Turn public year-end chart lists into CANDIDATE seed rows (docs/DATA.md
 * §Candidates from the charts). Writes data/candidates.psv — never the seed.
 *
 *   npm run seed-from-charts -- --from 1980 --to 1989
 *   npm run seed-from-charts -- --years 1984,2014 --top 25 --report
 *
 *   --from Y --to Y   the years to read (or --years Y,Y,…)
 *   --chart NAME      which chart: hot100 (the year-end Hot 100, the default),
 *                     alternative or rock — the songs that reached number one
 *                     on Billboard's alternative and mainstream rock radio
 *                     charts (lib/number-ones.mjs), 1990 on. A genre chart
 *                     writes to data/candidates-NAME.psv
 *   --top N           only the top N of each year's list (default: all 100)
 *   --soundtracks     also take a soundtrack credited to the artist
 *   --report          print what the candidates would do to filtered dailies
 *   --replace         write the file anew (default: merge into what it holds);
 *                     the old one stays until the run has been through
 *                     every year (a run cut short leaves it, and its own
 *                     rows in FILE.partial)
 *   --max-calls N     stop after N iTunes calls; run again to carry on
 *   --offline         cache only, no network        --refresh  ignore the cache
 *   --out FILE        where to write (default data/candidates.psv; for a
 *                     genre chart data/candidates-NAME.psv)
 *   --raw DIR         the cache (default data/raw)
 *   --seed FILE       the seed to compare with (default data/albums.psv);
 *                     read, never written
 *
 * Sources, both free and keyless:
 *   - Wikipedia (the MediaWiki API): each year's year-end chart list — rank,
 *     title, artist. One call a year.
 *   - the iTunes Search API: which album a charting song is on. About two
 *     calls a song, 14 a minute; a song already in the seed costs none, and
 *     one no record was found for costs a search by its title more.
 *
 * Made to be left alone for half a day. Answers are cached in data/raw/
 * (gitignored) as they come, so nothing is asked twice. A refusal is waited
 * out and tried again; a song that keeps being refused is left PENDING and
 * the run goes on; so is a song the script itself trips over; a host that
 * refuses everything is given up on. An empty answer is what iTunes gives
 * when it has nothing and also when it throttles: which, is settled by
 * asking it for something known to be there, then the question again
 * (the canaries, lib/run.mjs) —
 * so a song it does not have and an album gone from the store are said to
 * be just that, and throttling is waited out. However the run ends —
 * finished, blocked, crashed, Ctrl-C, or killed outright — the output file
 * holds what was found by then and says at its head what is missing. Exit
 * code 0 only when nothing is: every chart read whole, every song looked
 * up. Run it again and only what is pending is asked.
 *
 * (SEED_WIKI_API in the environment moves the chart requests to a server on
 * this machine: the script's own tests use it, nothing else should.)
 *
 * A song with no studio album to be had — iTunes has it as a single, on a
 * compilation, a soundtrack, a reissue or somebody else's record only — is
 * proposed all the same, as a SONGS-ONLY row on the record that carries it:
 * a star after the tier ("M*"), for the build to make the hit playable
 * without ever asking the record as an album. It costs no call.
 *
 * What used to be done by hand after a run, the script does itself:
 *   - Acts and titles are matched forgivingly (lib/match.mjs): "P!nk" is
 *     "Pink", "Pt. 2" is "Part II", a parenthetical is optional.
 *   - A charting song whose album is a seed row ALREADY, but which is not
 *     among that row's hits, is proposed for it: the section "hits to add to
 *     rows already in the seed", in the file's head and the summary. The
 *     seed is still never edited.
 *   - A song no album and no record was found for is searched for by its
 *     title alone, and proposed as a songs-only row on whatever copy by the
 *     act the store has — the plain one, else a remix, an edit or a
 *     re-recording, a live take last (the row says which). A song with none
 *     is named under "no copy by the act in the store".
 *
 * Only facts are written out: titles, artists, years, ranks, ids.
 */
import * as fsp from 'node:fs/promises'
import {
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import './lib/ts-imports.mjs'
import { parseSeed } from './lib/catalog.mjs'
import {
  NO_COPY,
  cellReport,
  dropKnown,
  formatCandidates,
  formatReport,
  groupAlbums,
  hitsToAdd,
  hitsToAddLines,
  mergeCandidates,
  noCopyLines,
  parseCandidates,
  runStatus,
  tierOf,
} from './lib/charts.mjs'
import { ITUNES_POLICY, WIKI_POLICY, createFetcher } from './lib/fetcher.mjs'
import { CHARTS, chartNamed } from './lib/number-ones.mjs'
import { WIKI_API, createRun } from './lib/run.mjs'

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
const chart = chartNamed(option('chart'))
if (!chart)
  fail(
    `--chart wants one of ${Object.keys(CHARTS).join(', ')}, got "${option('chart')}"`,
  )
const yearEnd = chart === CHARTS.hot100
const RAW = path.resolve(root, option('raw') ?? 'data/raw')
// A genre chart's places ("2004#1") are its own: never the year-end file.
const outFile = path.resolve(
  root,
  option('out') ??
    (yearEnd ? 'data/candidates.psv' : `data/candidates-${chart.id}.psv`),
)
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

// A hook for the script's own tests, and only that: never another host.
const wikiApi = process.env.SEED_WIKI_API ?? WIKI_API
if (
  wikiApi !== WIKI_API &&
  !(
    URL.canParse(wikiApi) &&
    ['127.0.0.1', 'localhost'].includes(new URL(wikiApi).hostname)
  )
)
  fail(
    `SEED_WIKI_API is for tests and may only name 127.0.0.1 or localhost, not "${wikiApi}"`,
  )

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
  await fsp.readFile(
    path.resolve(root, option('seed') ?? 'data/albums.psv'),
    'utf8',
  ),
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

/** Everything the run knows (`run`); written out whenever and however it ends. */
const { run, readYears, covered } = createRun({
  wiki,
  itunes,
  seed,
  top,
  soundtracks,
  say,
  onYear: () => void writeOut('running'),
  wikiApi,
  preflight: true,
  source: chart,
})

const span =
  years.length > 1 && years.at(-1) - years[0] === years.length - 1
    ? `${years[0]}–${years.at(-1)}`
    : years.join(', ')

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * The rows as they stand — `albums`, and `songs`: the songs-only rows, which
 * are counted apart everywhere — and how complete the run is. And what is
 * no row: `adds`, the charting songs to add to rows the seed already has
 * (this run's, and those of rows the file held), and `noCopy`, the songs
 * the store has no copy of by the act.
 */
function standing(ending) {
  const found = groupAlbums([
    ...run.picks,
    ...run.songsOnly.map((pick) => ({ ...pick, songsOnly: true })),
  ])
  const { fresh, known } = dropKnown(found, seed)
  const merged = mergeCandidates(existing, fresh, covered())
  const adds = hitsToAdd([...found, ...merged.albums], seed)
  const noCopy = run.skipped.get(NO_COPY) ?? []
  const rows = dropKnown(merged.albums, seed).fresh
  const albums = rows.filter((a) => !a.songsOnly)
  const songs = rows.filter((a) => a.songsOnly)
  const status = runStatus({
    years: run.years,
    pending: run.pending,
    nothing: run.nothing,
    gone: run.gone,
    blocked: [wiki.state.blocked, itunes.state.blocked, run.stopped].filter(
      Boolean,
    ),
    ending,
  })
  return {
    rows,
    albums,
    songs,
    kept: merged.kept,
    known,
    status,
    adds,
    noCopy,
  }
}

/** Where a `--replace` run keeps what it has: the file it replaces holds a
 *  whole earlier run, and is only replaced by a run that went through every
 *  year it was asked for. One that was interrupted, crashed, blocked or
 *  stopped leaves its rows here and the earlier file as it was. (Songs left
 *  pending do not hold it back: the file's header says what is missing.) */
const partial = `${outFile}.partial`
/** Did the last write go to the real file? */
let replaced = false

/** Write the output file — synchronously and atomically, so it can be done
 *  from a signal handler and a kill mid-write leaves the old file whole. */
function writeOut(ending) {
  const now = standing(ending)
  const easy = now.albums.filter((a) => tierOf(a, chart.easy) === 'E').length
  const flagged = now.albums.filter(
    (a) =>
      a.notes?.length &&
      tierOf({ ...a, notes: [] }, chart.easy) !== tierOf(a, chart.easy),
  ).length
  const text = formatCandidates(
    now.rows,
    [
      'CANDIDATE albums, found by `npm run seed-from-charts` (docs/DATA.md).',
      'Not the seed: nothing here is in the game. A row is moved to',
      'data/albums.psv by hand, after a look, and only then built.',
      '  tier | artist | album | year | hit songs | # where it comes from',
      ...(yearEnd
        ? [
            `tier: E when a song made the year-end top ${chart.easy.top} or ${chart.easy.minHits}+ songs charted, else M;`,
          ]
        : [
            `A GENRE chart: every song here reached number one on it. A place "2004 #2"`,
            `is the year the song first got there and its turn among that year's number`,
            `ones, the most weeks at the top first.`,
            `tier: E for a year's longest run, else M — and an M here is a hit of its genre:`,
            'in the seed it is usually a B (easy for its decade or its genre);',
          ]),
      'M at most for a row noted "reissue of …" or "repackage? …": look before using it.',
      'A star after the tier (E*, M*) is a SONGS-ONLY row: no studio album could',
      'be matched ("songs only: <why>"), so the row names the record that carries',
      'the hit — a single, a compilation — for the song games alone. The record is',
      'never asked as an album.',
      'A row noted "songs only: found by title…" was found by a search for the',
      'title alone, on whatever copy by the act the store has; the note says so',
      'when that copy is a remix, an edit, a re-recording or a live take.',
      'The last field (best year-end rank, the iTunes collection matched, its',
      'genre, "at": the chart place of each hit as year#rank, notes) is ignored',
      'by the build.',
      `${chart.label} read: ${span}` +
        (top === Infinity ? '' : `, top ${top}`) +
        (soundtracks ? ', soundtracks allowed' : '') +
        `. ${count(now.albums.length, 'album')} (${easy} E, ${now.albums.length - easy} M)` +
        ` and ${count(now.songs.length, 'songs-only row')}` +
        (now.kept ? `, ${now.kept} of them kept from earlier runs` : '') +
        '.',
      ...(flagged
        ? [`${flagged} would be E but for a reissue or repackage note.`]
        : []),
      ...now.status.notes,
      ...now.status.lines,
      // No rows, and nothing the seed parser reads: work for a person.
      ...hitsToAddLines(now.adds),
      ...noCopyLines(now.noCopy),
    ],
    chart.easy,
  )
  const tmp = `${outFile}.${process.pid}.tmp`
  writeFileSync(tmp, text)
  replaced =
    !replace || (ending === 'finished' && !itunes.state.blocked && !run.stopped)
  renameSync(tmp, replaced ? outFile : partial)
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
    if (replace && replaced) rmSync(partial, { force: true })
  } catch (e) {
    console.error(`\nCould not write ${rel}: ${e.message}`)
    process.exit(1)
  }
  const { albums, songs, easy, kept, known, status, adds, noCopy } = now
  if (replace && !replaced)
    console.log(
      `\nThe run did not get through every year, so ${rel} was left as it was. This run's rows are in ${rel}.partial; ` +
        `run the same command again to finish (what is cached is not asked twice), ` +
        `or move that file over ${rel} to take it as it is.`,
    )
  console.log(
    `\n${replace && !replaced ? `${rel}.partial` : rel}: ${count(albums.length, 'candidate album')} (${easy} E, ${albums.length - easy} M) ` +
      `and ${count(songs.length, 'songs-only row')} ` +
      `from ${run.songs} charting songs` +
      (kept ? `; ${kept} rows kept from earlier runs` : '') +
      `; ${known.length} more albums are in the seed already.`,
  )
  if (run.songsOnly.length) {
    const why = new Map()
    for (const s of run.songsOnly) why.set(s.why, (why.get(s.why) ?? 0) + 1)
    console.log(
      `\nSongs with no studio album, proposed on the record that carries them as songs-only rows: ${run.songsOnly.length}`,
    )
    for (const [reason, n] of [...why].sort((a, b) => b[1] - a[1]))
      console.log(`  ${reason}: ${n}`)
  }
  // Add each to its row's hits in data/albums.psv by hand: the seed is
  // never edited from here.
  if (adds.length) console.log('\n' + hitsToAddLines(adds).join('\n'))
  if (noCopy.length) console.log('\n' + noCopyLines(noCopy).join('\n'))
  const others = [...run.skipped].filter(([reason]) => reason !== NO_COPY)
  if (others.length) {
    console.log('\nSongs that gave no candidate:')
    for (const [reason, entries] of others.sort(
      (a, b) => b[1].length - a[1].length,
    )) {
      console.log(`  ${reason}: ${entries.length}`)
      if (reason !== 'already in the seed')
        for (const e of entries)
          console.log(`    - ${e.year} #${e.rank} ${e.artist} — ${e.title}`)
    }
  }
  if (run.nothing.length) {
    console.log(
      `\niTunes had nothing — an empty answer to the search, while it was answering other questions: ` +
        `${run.nothing.length} songs. No candidates, asked again next run:`,
    )
    for (const e of run.nothing.slice(0, 200))
      console.log(`    - ${e.year} #${e.rank} ${e.artist} — ${e.title}`)
    if (run.nothing.length > 200)
      console.log(`    … and ${run.nothing.length - 200} more`)
  }
  if (run.gone.length) {
    console.log(
      `\nGone from the store — albums a search named that iTunes has no record of: ${run.gone.length}`,
    )
    for (const { id, album, entry: e } of run.gone)
      console.log(
        `    - ${album} (itunes ${id}), for ${e.year} #${e.rank} ${e.artist} — ${e.title}`,
      )
  }
  const a = run.asks
  if (itunes.state.calls)
    console.log(
      `\niTunes: ${itunes.state.calls} calls (${a.searches} song searches, ${a.titles} searches by title, ${a.lookups} album lookups, ` +
        `${a.artists} artist lists, ${a.canaries} canaries) for ${a.songs} songs not answered from the cache: ` +
        `${(itunes.state.calls / Math.max(a.songs, 1)).toFixed(2)} a song. ${itunes.state.failed} attempts failed or came back empty and were waited out.`,
    )
  if (status.complete) {
    console.log(
      '\nCOMPLETE: every chart read whole, every song looked up' +
        (run.nothing.length
          ? ` — iTunes has nothing for ${run.nothing.length} of them.`
          : '.'),
    )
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

await readYears(years)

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
    const rows = cellReport(fresh, inCatalog, {
      genreOf,
      genres: GENRES,
      need,
      easy: chart.easy,
    })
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
