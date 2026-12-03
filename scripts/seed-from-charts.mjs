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
 *   --max-calls N     stop after N iTunes calls; run again to carry on
 *   --offline         cache only, no network        --refresh  ignore the cache
 *   --out FILE        where to write (default data/candidates.psv)
 *
 * Sources, both free and keyless:
 *   - Wikipedia (the MediaWiki API): each year's year-end chart list — rank,
 *     title, artist. One call a year.
 *   - the iTunes Search API: which album a charting song is on. One call a
 *     song, about 14 a minute; a song already in the seed costs none.
 *
 * Responses are cached in data/raw/ (gitignored), so a run can be stopped
 * and started again, and a second run costs nothing. Only facts are written
 * out: titles, artists, years, ranks, ids.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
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
  parseChart,
  rankAlbums,
  songFile,
  songTerm,
  tierOf,
  vetAlbum,
} from './lib/charts.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RAW = path.join(root, 'data/raw')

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
const top = whole('top', Infinity)
const maxCalls = whole('max-calls', Infinity)
const outFile = path.resolve(root, option('out') ?? 'data/candidates.psv')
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

// A client name only, as the build sends. Wikimedia would rather have a
// contact address in it too; set SEED_USER_AGENT to add one for a long run.
const UA = {
  'User-Agent': process.env.SEED_USER_AGENT ?? 'seed-from-charts/1.0',
}
// The documented iTunes budget is "about 20 calls a minute" (as the build).
const ITUNES_GAP = 4200
// Wikipedia sets no rate for reads; it asks for one request at a time.
const WIKI_GAP = 1000

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const lastCall = new Map()
let itunesCalls = 0

/**
 * GET JSON with an on-disk cache and a per-host minimum gap between calls.
 * `retry(data)` says the answer is a "come back later" and must not be kept.
 */
async function cached(file, url, gapMs, retry = () => false) {
  const full = path.join(RAW, file)
  if (!refresh && existsSync(full)) return JSON.parse(await readFile(full))
  if (offline) return undefined
  const host = new URL(url).host
  for (let attempt = 0; ; attempt++) {
    const wait = (lastCall.get(host) ?? 0) + gapMs - Date.now()
    if (wait > 0) await sleep(wait)
    lastCall.set(host, Date.now())
    let res
    try {
      res = await fetch(url, { headers: UA })
    } catch (e) {
      if (attempt >= 4) throw e
      await sleep(5000 * (attempt + 1))
      continue
    }
    const data = res.ok ? await res.json() : null
    if (!res.ok || retry(data)) {
      if (attempt >= 4) throw new Error(`${url}: HTTP ${res.status}`)
      // iTunes answers 403/429 when the budget is spent; Wikipedia answers
      // "maxlag" when its databases are behind.
      await sleep(30_000 * (attempt + 1))
      continue
    }
    // An error answer (a list not written yet) is not kept: ask again next run.
    if (data?.error) return data
    await mkdir(path.dirname(full), { recursive: true })
    await writeFile(full, JSON.stringify(data))
    return data
  }
}

const q = encodeURIComponent

/** A year's chart entries, or null when the list cannot be had. */
async function chart(year) {
  const data = await cached(
    `charts/wikipedia-${year}.json`,
    'https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext&format=json' +
      `&formatversion=2&redirects=1&maxlag=5&page=${q(chartPage(year))}`,
    WIKI_GAP,
    (d) => d?.error?.code === 'maxlag',
  )
  const wikitext = data?.parse?.wikitext
  if (typeof wikitext !== 'string') return null
  // The table only: the article's prose is never read.
  return parseChart(wikitext, year)
}

const PENDING = Symbol('not looked up yet')
/** How many of a song's possible albums are looked up before giving up. */
const MAX_VETTED = 3

/** An iTunes call through the cache; PENDING when it may not be made now. */
async function itunes(file, url) {
  const have = !refresh && existsSync(path.join(RAW, file))
  if (!have && (offline || itunesCalls >= maxCalls)) return PENDING
  if (!have) itunesCalls++
  return cached(file, url, ITUNES_GAP)
}

/**
 * The studio album a charting song is on: `{ album }`, `{ skip: reason }`,
 * or PENDING. A song search names the albums it could be; each one's own
 * record (the same lookup, and cache file, the build uses) then says
 * whether it really is a studio album of that time, and its year.
 */
async function resolve(entry) {
  const search = await itunes(
    songFile(entry),
    `https://itunes.apple.com/search?term=${q(songTerm(entry))}&entity=song&limit=50&country=US`,
  )
  if (search === PENDING) return PENDING
  const { albums, skip } = rankAlbums(entry, search?.results ?? [], {
    soundtracks,
  })
  if (!albums.length) return { skip }
  let why = null
  for (const album of albums.slice(0, MAX_VETTED)) {
    const lookup = await itunes(
      `itunes/album-${album.collectionId}.json`,
      `https://itunes.apple.com/lookup?id=${album.collectionId}&entity=song&limit=200&country=US`,
    )
    if (lookup === PENDING) return PENDING
    const vet = vetAlbum(entry, lookup?.results ?? [])
    if (vet.ok) return { album: { ...album, year: vet.year } }
    why ??= vet.reason
  }
  return { skip: why }
}

const seed = parseSeed(
  await readFile(path.join(root, 'data/albums.psv'), 'utf8'),
)

const picks = []
const skipped = new Map()
const skip = (reason, entry) =>
  skipped.set(reason, [...(skipped.get(reason) ?? []), entry])
let pending = 0
let songs = 0

for (const year of years) {
  const entries = await chart(year)
  if (!entries?.length) {
    console.log(`${year}: no chart list ${offline ? 'in the cache' : 'found'}`)
    continue
  }
  const wanted = entries.filter((e) => e.rank <= top)
  let found = 0
  for (const entry of wanted) {
    songs++
    if (inSeed(entry, seed)) {
      skip('already in the seed', entry)
      continue
    }
    const got = await resolve(entry)
    if (got === PENDING) pending++
    else if (got.skip) skip(got.skip, entry)
    else {
      picks.push({ entry, album: got.album })
      found++
    }
  }
  console.log(
    `${year}: ${wanted.length} songs, ${found} matched to an album` +
      (itunesCalls ? ` (${itunesCalls} iTunes calls so far)` : ''),
  )
}

const { fresh, known } = dropKnown(groupAlbums(picks), seed)
const easy = fresh.filter((a) => tierOf(a) === 'E').length
const span =
  years.length > 1 && years.at(-1) - years[0] === years.length - 1
    ? `${years[0]}–${years.at(-1)}`
    : years.join(', ')

await writeFile(
  outFile,
  formatCandidates(fresh, [
    'CANDIDATE albums, found by `npm run seed-from-charts` (docs/DATA.md).',
    'Not the seed: nothing here is in the game. A row is moved to',
    'data/albums.psv by hand, after a look, and only then built.',
    '  tier | artist | album | year | hit songs | # where it comes from',
    `tier: E when a song made the year-end top ${EASY_TOP_RANK} or ${EASY_MIN_HITS}+ songs charted, else M.`,
    'The last field (best year-end rank, the iTunes collection matched) is',
    'ignored by the build.',
    `Year-end charts read: ${span}` +
      (top === Infinity ? '' : `, top ${top}`) +
      (soundtracks ? ', soundtracks allowed' : '') +
      `. ${fresh.length} albums (${easy} E, ${fresh.length - easy} M).`,
    ...(pending
      ? [`INCOMPLETE: ${pending} songs were not looked up yet. Run it again.`]
      : []),
  ]),
)

const rel = path.relative(root, outFile)
console.log(
  `\n${rel}: ${fresh.length} candidate albums (${easy} E, ${fresh.length - easy} M) ` +
    `from ${songs} charting songs; ${known.length} more albums are in the seed already.`,
)
if (skipped.size) {
  console.log('\nSongs that gave no candidate:')
  for (const [reason, entries] of [...skipped].sort(
    (a, b) => b[1].length - a[1].length,
  )) {
    console.log(`  ${reason}: ${entries.length}`)
    if (reason !== 'already in the seed')
      for (const e of entries)
        console.log(`    - ${e.year} #${e.rank} ${e.artist} — ${e.title}`)
  }
}
if (pending)
  console.log(
    `\nINCOMPLETE: ${pending} songs were not looked up (${offline ? '--offline' : '--max-calls'}). ` +
      'Run again to carry on; the file above holds only what is known so far.',
  )

if (flag('report')) {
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
    await readFile(path.join(root, 'public/catalog.json'), 'utf8'),
  )
  const existing = catalog.albums.map((a) => ({
    artist: a.a,
    year: a.y,
    genre: a.g,
    tier: a.t,
  }))
  const rows = cellReport(fresh, existing, { genreOf, genres: GENRES, need })
  console.log('\n' + formatReport(rows, need))
  const other = fresh.filter((a) => genreOf(a.genre) === 'Other')
  if (other.length)
    console.log(
      '\niTunes genres that land in "Other": ' +
        [...new Set(other.map((a) => a.genre))].sort().join(', '),
    )
}
