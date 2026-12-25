/**
 * Build public/catalog.json from data/albums.psv (docs/DATA.md).
 *
 *   npm run build-catalog              # uses the cache in data/raw/
 *   npm run build-catalog -- --refresh # re-download everything
 *   npm run build-catalog -- --offline # cache only, no network
 *
 * Sources, both free and keyless:
 *   - the iTunes Search API: the album, its track list, artwork and the
 *     30-second preview of each hit;
 *   - LRCLIB: WHICH lyrics record belongs to each hit. Only the record's id
 *     and "can it be asked" flags are written out — never the lyrics. The
 *     downloaded lyrics stay in data/raw/ (gitignored) and are only read to
 *     run the same line-picking code the browser runs.
 *
 * No audio and no artwork is downloaded: the site links to Apple's own files.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  PREVIEW_PREFIX,
  albumGenre,
  albumTracks,
  artworkBase,
  cleanName,
  matchHit,
  songRating,
  parseGenreOverrides,
  parseSeed,
  pickLyrics,
  rankCollections,
  artistIdFrom,
  seedKey,
  slug,
} from './lib/catalog.mjs'
import { pickFinish, pickOpening } from '../src/lib/lyrics.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RAW = path.join(root, 'data/raw')
const refresh = process.argv.includes('--refresh')
// Build from the cache alone: anything not downloaded yet is left out.
const offline = process.argv.includes('--offline')
const UA = { 'User-Agent': 'catalog-build/1.0' }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const lastCall = new Map()

/** GET JSON with an on-disk cache and a per-host minimum gap between calls. */
async function cached(file, url, gapMs) {
  const full = path.join(RAW, file)
  if (!refresh && existsSync(full)) return JSON.parse(await readFile(full))
  if (offline) return null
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
    if (res.status === 404) {
      await mkdir(path.dirname(full), { recursive: true })
      await writeFile(full, 'null')
      return null
    }
    if (!res.ok) {
      if (attempt >= 4) throw new Error(`${url}: HTTP ${res.status}`)
      // iTunes answers 403/429 when the ~20 calls/minute budget is spent.
      await sleep(30_000 * (attempt + 1))
      continue
    }
    const data = await res.json()
    await mkdir(path.dirname(full), { recursive: true })
    await writeFile(full, JSON.stringify(data))
    return data
  }
}

// The documented budget is "about 20 calls a minute"; staying well under it
// is faster than being throttled.
const ITUNES_GAP = 4200
const LRCLIB_GAP = 250
const q = encodeURIComponent

const albumLookup = (id) =>
  cached(
    `itunes/album-${id}.json`,
    `https://itunes.apple.com/lookup?id=${id}&entity=song&limit=200&country=US`,
    ITUNES_GAP,
  )

/**
 * The album's iTunes record and tracks. The album search alone often returns
 * the wrong edition (or not the album at all), so unless it is a confident
 * match the artist's whole discography is consulted too, and of the best few
 * candidates the one that actually has the seed's hits on it wins.
 */
async function findAlbum(seed, pinned) {
  if (pinned) {
    const lookup = await albumLookup(pinned)
    return { lookup, tracks: albumTracks(lookup?.results ?? []) }
  }
  const term = `${seed.artist} ${cleanName(seed.album).replace(/[()]/g, ' ')}`
  const search = await cached(
    `itunes/search-${slug(seed.artist)}--${slug(seed.album)}.json`,
    `https://itunes.apple.com/search?term=${q(term)}&entity=album&limit=50&country=US`,
    ITUNES_GAP,
  )
  let results = search?.results ?? []
  let ranked = rankCollections(seed, results)
  if (ranked[0]?.score !== 0) {
    let artistId = artistIdFrom(seed, results)
    if (!artistId) {
      const found = await cached(
        `itunes/artist-search-${slug(seed.artist)}.json`,
        `https://itunes.apple.com/search?term=${q(seed.artist)}&entity=musicArtist&limit=10&country=US`,
        ITUNES_GAP,
      )
      artistId = artistIdFrom(seed, found?.results ?? [])
    }
    if (artistId) {
      const all = await cached(
        `itunes/artist-${artistId}.json`,
        `https://itunes.apple.com/lookup?id=${artistId}&entity=album&limit=200&country=US`,
        ITUNES_GAP,
      )
      results = [...results, ...(all?.results ?? [])]
      ranked = rankCollections(seed, results)
    }
  }
  let best = null
  for (const candidate of ranked.slice(0, 4)) {
    const lookup = await albumLookup(candidate.collectionId)
    const tracks = albumTracks(lookup?.results ?? [])
    const hits = seed.hits.filter((h) => matchHit(h, tracks)).length
    if (tracks.length >= 5 && (!best || hits > best.hits))
      best = { lookup, tracks, hits }
    if (best && best.hits === seed.hits.length) break
  }
  return best
}

async function findLyrics(seed, track, pinned) {
  const seconds = Math.round((track.trackTimeMillis ?? 0) / 1000)
  if (pinned) {
    // The pinned record is usually in the search already downloaded.
    const searchFile = path.join(RAW, `lrclib/search-${track.trackId}.json`)
    if (!refresh && existsSync(searchFile)) {
      const hit = JSON.parse(await readFile(searchFile))?.find?.(
        (r) => r.id === pinned,
      )
      if (hit?.plainLyrics) return hit
    }
    const one = await cached(
      `lrclib/id-${pinned}.json`,
      `https://lrclib.net/api/get/${pinned}`,
      LRCLIB_GAP,
    )
    return one?.plainLyrics ? one : null
  }
  const found = await cached(
    `lrclib/search-${track.trackId}.json`,
    `https://lrclib.net/api/search?track_name=${q(track.name)}&artist_name=${q(seed.artist)}`,
    LRCLIB_GAP,
  )
  return pickLyrics(Array.isArray(found) ? found : [], seconds)
}

const seeds = parseSeed(
  await readFile(path.join(root, 'data/albums.psv'), 'utf8'),
)
const pinsFile = path.join(root, 'data/pins.json')
const pins = existsSync(pinsFile)
  ? JSON.parse(await readFile(pinsFile))
  : { albums: {}, lyrics: {} }

// The albums iTunes files under the wrong genre (docs/DATA.md §Genres).
const genresFile = path.join(root, 'data/genres.json')
const genreOverrides = parseGenreOverrides(
  existsSync(genresFile) ? JSON.parse(await readFile(genresFile)) : {},
  seeds,
)

const artists = new Map()
const albums = []
const songs = []
const problems = []
let done = 0

for (const seed of seeds) {
  done++
  const key = seedKey(seed)
  // A songs-only row names whatever record carries its hit — a one-track
  // single will do — and is always pinned: no search would settle on a
  // single, so none is made.
  if (seed.songsOnly && !pins.albums[key]) {
    problems.push(
      `a songs-only row needs its pin: ${seed.artist} — ${seed.album}`,
    )
    continue
  }
  const found = await findAlbum(seed, pins.albums[key])
  const head = found?.lookup?.results?.find(
    (r) => r.wrapperType === 'collection',
  )
  const tracks = found?.tracks ?? []
  // An album has at least five tracks; a songs-only record, one.
  if (!head || tracks.length < (seed.songsOnly ? 1 : 5)) {
    problems.push(`no iTunes album: ${seed.artist} — ${seed.album}`)
    continue
  }
  const col = head
  // A pin is permanent, so only pin a choice the hits vouch for.
  const vouched =
    seed.hits.length === 0 || seed.hits.some((h) => matchHit(h, tracks))
  if (vouched) pins.albums[key] = col.collectionId
  else {
    problems.push(`none of the hits are on: ${seed.artist} — ${seed.album}`)
    // A songs-only record is nothing but its hits: without them, no record.
    if (seed.songsOnly) continue
  }

  const artistId = slug(seed.artist)
  artists.set(artistId, { id: artistId, n: seed.artist })
  // A songs-only row is not the record it is pinned to: two acts' hits can
  // sit on one compilation, and a real album row may name the same record.
  // Its id is its own (the artist's slug keeps it apart), and it lists its
  // hits only.
  const albumId = seed.songsOnly
    ? `al${col.collectionId}-${artistId}`
    : `al${col.collectionId}`
  // Two rows that come to one id (the same act's songs-only rows on one
  // record, written apart): the second would shadow the first.
  if (albums.some((a) => a.id === albumId)) {
    problems.push(
      `two rows are one record (${albumId}): ${seed.artist} — ${seed.album}. Put the hits on one row`,
    )
    continue
  }
  const hitIndexes = []
  for (const hit of seed.hits) {
    const track = matchHit(hit, tracks)
    if (!track) {
      problems.push(`hit not on album: ${seed.artist} — ${seed.album}: ${hit}`)
      continue
    }
    if (songs.some((x) => x.id === `s${track.trackId}`)) {
      problems.push(`two hits name one track: ${seed.artist} — ${hit}`)
      continue
    }
    hitIndexes.push(tracks.indexOf(track))
    const song = {
      id: `s${track.trackId}`,
      n: track.name,
      al: albumId,
      ...songRating(seed, seed.marks?.[hit]),
    }
    if (track.previewUrl?.startsWith(PREVIEW_PREFIX))
      song.p = track.previewUrl.slice(PREVIEW_PREFIX.length)
    else problems.push(`no preview: ${seed.artist} — ${track.name}`)
    const lyr = await findLyrics(seed, track, pins.lyrics[track.trackId])
    if (lyr) {
      const modes =
        (pickFinish(lyr.plainLyrics, track.name) ? 'f' : '') +
        (pickOpening(lyr.plainLyrics, seed.artist) ? 'o' : '')
      if (modes) {
        song.ly = lyr.id
        song.lm = modes
        pins.lyrics[track.trackId] = lyr.id
      }
    }
    songs.push(song)
  }
  const hitTracks = [...new Set(hitIndexes)].sort((a, b) => a - b)
  albums.push({
    id: albumId,
    n: seed.album,
    a: artistId,
    y: seed.year,
    g: albumGenre(seed, head.primaryGenreName, genreOverrides),
    t: seed.tier,
    ...(seed.decadeEasy ? { de: 1 } : {}),
    ...(seed.genreEasy ? { ge: 1 } : {}),
    ...(seed.songsOnly ? { so: 1 } : {}),
    art: artworkBase(head.artworkUrl100).replace(/^https:\/\//, ''),
    // A songs-only record lists its hits only, in the record's order: every
    // entry of `tr` is a hit.
    ...(seed.songsOnly
      ? {
          tr: hitTracks.map((i) => tracks[i].name),
          h: hitTracks.map((_, i) => i),
        }
      : {
          tr: tracks.map((t) => t.name),
          h: [...new Set(hitIndexes)].sort((a, b) => a - b),
        }),
  })
  if (done % 20 === 0) console.log(`  ${done}/${seeds.length} albums…`)
}

const line = (o) => JSON.stringify(o)
const out =
  '{\n' +
  `"artists":[\n${[...artists.values()].map(line).join(',\n')}\n],\n` +
  `"albums":[\n${albums.map(line).join(',\n')}\n],\n` +
  `"songs":[\n${songs.map(line).join(',\n')}\n]\n` +
  '}\n'
await writeFile(path.join(root, 'public/catalog.json'), out)
const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort())
// An offline build only saw part of the picture: its choices are not pinned.
if (!offline)
  await writeFile(
    pinsFile,
    JSON.stringify(
      { albums: sortKeys(pins.albums), lyrics: sortKeys(pins.lyrics) },
      null,
      1,
    ) + '\n',
  )
else
  console.log(
    'OFFLINE build: catalog.json may be PARTIAL and pins.json was not updated. Do not commit it as the real catalogue.',
  )

const withLyrics = (m) => songs.filter((s) => s.lm?.includes(m)).length
console.log(
  `catalog.json: ${artists.size} artists, ${albums.length} albums, ${songs.length} songs ` +
    `(${songs.filter((s) => s.p).length} with a clip, ${withLyrics('f')} finish-the-lyric, ${withLyrics('o')} who-sang-it)`,
)
if (problems.length) {
  console.log(`\n${problems.length} thing(s) to look at:`)
  for (const p of problems) console.log('  - ' + p)
}
