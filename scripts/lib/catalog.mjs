/**
 * Pure helpers for scripts/build-catalog.mjs: parse the seed, pick the right
 * iTunes album among search results, clean track names, match the hits.
 * No network, no file system — tested in catalog.test.mjs.
 */
import { matchKey, normalize } from '../../src/lib/text.ts'

// D: easy within its decade, G: easy within its genre, B: both — a medium
// album everywhere else (types.ts, `de` and `ge`).
const TIERS = {
  E: 'easy',
  M: 'medium',
  H: 'hard',
  D: 'medium',
  G: 'medium',
  B: 'medium',
}

/** data/albums.psv → [{ tier, artist, album, year, hits }]. Throws on a bad row. */
export function parseSeed(text) {
  const rows = []
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    const [t, artist, album, year, hits = ''] = line
      .split('|')
      .map((s) => s.trim())
    // A starred tier (E*, M*, …) is a songs-only row: its hits are played,
    // the record that carries them is never asked as an album.
    const songsOnly = /^[A-Z]\*$/.test(t)
    const letter = songsOnly ? t.slice(0, -1) : t
    const tier = TIERS[letter]
    if (!tier || !artist || !album || !/^\d{4}$/.test(year ?? ''))
      throw new Error(`albums.psv line ${i + 1}: bad row "${line}"`)
    // A hit can carry a rating of its own: "+Title" is easy everywhere,
    // "-Title" one notch below its row (songRating). The names stay plain.
    const names = []
    const marks = {}
    for (const h of hits.split(';').map((x) => x.trim())) {
      if (!h) continue
      const mark = h[0] === '+' || h[0] === '-' ? h[0] : ''
      const name = mark ? h.slice(1).trim() : h
      if (!name || names.includes(name))
        throw new Error(`albums.psv line ${i + 1}: bad hit "${h}" in "${line}"`)
      names.push(name)
      if (mark) marks[name] = mark
    }
    rows.push({
      tier,
      ...(letter === 'D' || letter === 'B' ? { decadeEasy: true } : {}),
      ...(letter === 'G' || letter === 'B' ? { genreEasy: true } : {}),
      ...(songsOnly ? { songsOnly: true } : {}),
      artist,
      album,
      year: Number(year),
      hits: names,
      ...(Object.keys(marks).length ? { marks } : {}),
    })
  })
  const seen = new Set()
  for (const r of rows) {
    const key = seedKey(r)
    if (seen.has(key)) throw new Error(`albums.psv: duplicate album ${key}`)
    seen.add(key)
  }
  return rows
}

/**
 * What a marked hit's song says about itself in the catalogue (`t`, `de`,
 * `ge` on the song: its own rating in the song games, in place of its
 * album's). No mark: nothing, the song has its row's rating.
 *   "+"  easy everywhere, whatever the row is.
 *   "-"  one notch below the row: easy everywhere → easy within its decade
 *        and genre; easy within either → plain medium; plain medium → hard.
 */
export function songRating(row, mark) {
  if (!mark) return {}
  if (mark === '+') return { t: 'easy' }
  if (row.tier === 'easy') return { t: 'medium', de: 1, ge: 1 }
  if (row.tier === 'hard')
    throw new Error(
      `albums.psv: nothing is below hard (${row.artist} — ${row.album})`,
    )
  return row.decadeEasy || row.genreEasy ? { t: 'medium' } : { t: 'hard' }
}

/** Stable id of a seed row (keys data/pins.json). */
export function seedKey(row) {
  return `${matchKey(row.artist)}|${matchKey(row.album)}`
}

/**
 * The label the catalogue carries for an album that data/genres.json moves
 * into a genre group. An album's `g` is an iTunes label, which the app
 * groups with `genreOf` (src/lib/filter.ts), so an override is written as
 * the label that reads back as the group asked for (a test holds the two
 * together). "Other" is not here on purpose: an override says where an
 * album belongs.
 */
export const GROUP_LABEL = {
  Pop: 'Pop',
  Rock: 'Rock',
  Alternative: 'Alternative',
  'Hip-Hop': 'Hip-Hop/Rap',
  'R&B': 'R&B/Soul',
  Country: 'Country',
  'Gospel & Worship': 'Christian & Gospel',
}

/**
 * data/genres.json: `{ "<artist>|<album>": "<group>" }`, keyed like the pins
 * (`seedKey`). For the album iTunes files under the wrong genre: the group
 * here wins over the store's label. Returns Map(key -> catalogue label).
 * Throws on a group the app does not have and on a key that is no row of
 * the seed: an override that stopped matching must not pass in silence.
 */
export function parseGenreOverrides(json, seeds) {
  if (!json || typeof json !== 'object' || Array.isArray(json))
    throw new Error(
      'genres.json: expected an object of "artist|album": "group"',
    )
  const rows = new Set(seeds.map(seedKey))
  const out = new Map()
  for (const [key, group] of Object.entries(json)) {
    if (typeof group !== 'string' || !Object.hasOwn(GROUP_LABEL, group))
      throw new Error(
        `genres.json: ${JSON.stringify(group)} is not a genre group (${Object.keys(GROUP_LABEL).join(', ')}): ${key}`,
      )
    if (!rows.has(key))
      throw new Error(`genres.json: no album in albums.psv has the key ${key}`)
    out.set(key, GROUP_LABEL[group])
  }
  return out
}

/**
 * An album's id in the catalogue: its iTunes collection. A songs-only row is
 * not the record it is pinned to — two acts' hits can sit on one
 * compilation, and a real album row may name the same record — so its id is
 * its own: the artist's slug keeps it apart.
 */
export function albumIdFor(seed, collectionId) {
  return seed.songsOnly
    ? `al${collectionId}-${slug(seed.artist)}`
    : `al${collectionId}`
}

/** An album's `g`: its override if it has one, else what iTunes says. */
export function albumGenre(seed, itunesGenre, overrides) {
  return overrides.get(seedKey(seed)) ?? itunesGenre ?? 'Music'
}

const EDITION =
  /\b(remaster(ed)?|deluxe|edition|version|expanded|anniversary|bonus|mono|stereo|explicit|clean|legacy|special|platinum|collectors?|reissue|remix|mix|live|digital|single|edit|demo|super|complete|original|soundtrack)\b/i
const GUEST = /^\s*(feat\.?|featuring|with|ft\.?)\s/i

/**
 * A track or album name without edition noise: "(Remastered 2011)",
 * "[Deluxe Edition]", "(feat. X)", " - 2009 Remaster", " - Single Version".
 * Parentheses that are part of the title ("(Who Loves Me)") stay.
 */
export function cleanName(name) {
  let s = name
  s = s.replace(/\s*[([]([^)\]]*)[)\]]/g, (whole, inner) =>
    EDITION.test(inner) || GUEST.test(inner) ? '' : whole,
  )
  // " - Remastered 2011", " - 2011 Remaster", " - Single Version", " - EP"
  s = s.replace(/\s+[-–—]\s+[^-–—]*$/, (tail) =>
    EDITION.test(tail) || /\bEP\b/.test(tail) ? '' : tail,
  )
  return s.replace(/\s+/g, ' ').trim()
}

/** Every parenthetical dropped — the loosest album comparison. */
export const bare = (name) =>
  cleanName(name)
    .replace(/\s*[([][^)\]]*[)\]]/g, '')
    .trim()

const sameArtist = (a, b) => {
  const x = matchKey(a).replace(/^the /, '')
  const y = matchKey(b).replace(/^the /, '')
  return x === y || x.includes(y) || y.includes(x)
}

/** Collections that are never the album itself. */
export const NOT_THE_ALBUM =
  /\b(instrumentals?|karaoke|tribute|remixes|remixed|b[- ]sides|commentary|lullab\w*|parody|string quartet|performs|interview|live)\b|-\s*single\s*$/i

/**
 * The iTunes collections that could be a seed row's album, best first. Among
 * the albums by that artist whose cleaned title matches: the plain edition
 * (no "Deluxe"), not a bleeped one, the original year, an ordinary length.
 * `score` 0 means a confident match.
 */
export function rankCollections(seed, results) {
  const want = matchKey(cleanName(seed.album))
  const wantBare = matchKey(bare(seed.album))
  const seen = new Set()
  const scored = []
  for (const r of results) {
    if (r.wrapperType !== 'collection' || !r.collectionName) continue
    if (seen.has(r.collectionId)) continue
    seen.add(r.collectionId)
    if (!sameArtist(seed.artist, r.artistName ?? '')) continue
    if ((r.trackCount ?? 0) < 5) continue
    if (NOT_THE_ALBUM.test(r.collectionName) && !NOT_THE_ALBUM.test(seed.album))
      continue
    const exact = matchKey(cleanName(r.collectionName)) === want
    const loose = matchKey(bare(r.collectionName)) === wantBare
    if (!exact && !loose) continue
    let score = exact ? 0 : 20
    if (/\bEP\s*$/.test(r.collectionName)) score += 30
    else if (cleanName(r.collectionName) !== r.collectionName.trim())
      score += 10
    if (r.collectionExplicitness === 'cleaned') score += 40
    if (String(r.releaseDate ?? '').slice(0, 4) !== String(seed.year))
      score += 15
    scored.push({ r, score })
  }
  // An ordinary album is around a dozen tracks: closer to that wins a tie
  // (a remix EP has fewer, a box set more).
  const odd = (x) => Math.abs((x.r.trackCount ?? 0) - 13)
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      odd(a) - odd(b) ||
      a.r.collectionId - b.r.collectionId,
  )
  return scored.map((x) => ({ ...x.r, score: x.score }))
}

/** The best candidate, or null. */
export function pickCollection(seed, results) {
  return rankCollections(seed, results)[0] ?? null
}

/** The iTunes artist id behind a seed row, read off any search result. */
export function artistIdFrom(seed, results) {
  const count = new Map()
  for (const r of results) {
    if (!r.artistId || !r.artistName) continue
    const exact =
      matchKey(r.artistName).replace(/^the /, '') ===
      matchKey(seed.artist).replace(/^the /, '')
    if (!exact) continue
    count.set(r.artistId, (count.get(r.artistId) ?? 0) + 1)
  }
  return (
    [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ??
    null
  )
}

/** The album's songs in order, names cleaned, no duplicates, capped. */
export function albumTracks(lookupResults, cap = 40) {
  const seen = new Set()
  return lookupResults
    .filter((r) => r.wrapperType === 'track' && r.kind === 'song')
    .sort(
      (a, b) =>
        (a.discNumber ?? 1) - (b.discNumber ?? 1) ||
        (a.trackNumber ?? 0) - (b.trackNumber ?? 0),
    )
    .map((r) => ({ ...r, name: cleanName(r.trackName ?? '') }))
    .filter((r) => {
      const key = matchKey(r.name)
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, cap)
}

/** The track a seed hit names: exact title first, then a contained one. */
export function matchHit(hit, tracks) {
  const want = normalize(cleanName(hit))
  if (!want) return null
  const keys = tracks.map((t) => normalize(t.name))
  let i = keys.indexOf(want)
  if (i === -1)
    i = keys.findIndex(
      (k) => k.startsWith(want + ' ') || want.startsWith(k + ' '),
    )
  if (i === -1) i = keys.findIndex((k) => ` ${k} `.includes(` ${want} `))
  return i === -1 ? null : tracks[i]
}

/** "Michael Jackson" → "michael-jackson" (artist ids). */
export function slug(name) {
  return (
    normalize(name).replace(/ /g, '-') ||
    'x' + [...name].map((c) => c.codePointAt(0).toString(16)).join('')
  )
}

/** Artwork URL without its size suffix ("…/100x100bb.jpg"). */
export function artworkBase(url) {
  return String(url ?? '').replace(/\/\d+x\d+bb\.(jpg|png)$/, '')
}

export const PREVIEW_PREFIX =
  'https://audio-ssl.itunes.apple.com/itunes-assets/'
export const ART_PREFIX = 'https://'

/**
 * The best LRCLIB record for a track among search results: real lyrics, not
 * an instrumental, the closest duration (within 8 seconds).
 */
export function pickLyrics(records, seconds) {
  const ok = records.filter(
    (r) =>
      r &&
      !r.instrumental &&
      typeof r.plainLyrics === 'string' &&
      r.plainLyrics.trim().length > 200 &&
      Math.abs((r.duration ?? 0) - seconds) <= 8,
  )
  ok.sort(
    (a, b) =>
      Math.abs(a.duration - seconds) - Math.abs(b.duration - seconds) ||
      a.id - b.id,
  )
  return ok[0] ?? null
}
