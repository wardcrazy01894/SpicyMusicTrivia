/**
 * Pure helpers for scripts/seed-from-charts.mjs: read a year-end chart out
 * of a Wikipedia article's wikitext, pick the studio album a charting song
 * is on among iTunes search results, group songs into albums, tier them,
 * and write candidate seed rows and the report.
 * No network, no file system — tested in charts.test.mjs.
 *
 * Only facts leave this file: titles, artists, years, ranks, ids.
 */
import { matchKey, normalize } from '../../src/lib/text.ts'
import { NOT_THE_ALBUM, bare, cleanName, slug } from './catalog.mjs'
import { actKey, sameAct, sameTitle } from './match.mjs'

/**
 * The tier rule. An album is easy (E) when one of its songs finished its
 * year in the top EASY_TOP_RANK of the year-end chart, or when at least
 * EASY_MIN_HITS of its songs made a year-end chart at all; otherwise medium
 * (M). A chart never makes an album hard: every candidate had a hit.
 */
export const EASY_TOP_RANK = 10
export const EASY_MIN_HITS = 2
/**
 * That rule as tierOf takes it. Another chart has its own (`easy` of a
 * chart in number-ones.mjs): on a list of number ones every song is rank
 * one of some week, so only the year's first is easy and a second hit says
 * nothing.
 */
export const YEAR_END_EASY = { top: EASY_TOP_RANK, minHits: EASY_MIN_HITS }
/** Fewer tracks than this is a single or an EP, not an album (as the build). */
export const MIN_TRACKS = 5

/** The Wikipedia article that lists a year's year-end chart. */
export function chartPage(year) {
  return `Billboard Year-End Hot 100 singles of ${year}`
}

/** Templates that only dress what they wrap: the first argument is the text. */
const WRAPPERS = new Set([
  'nowrap',
  'nobr',
  'nobreak',
  'center',
  'small',
  'smaller',
  'big',
  'abbr',
  'tooltip',
  'no italic',
  'noitalic',
  'nobold',
  'normal',
  'not a typo',
  'as written',
  'proper name',
  'sic',
  'ill',
  'illm',
  'interlanguage link',
  'interlanguage link multi',
  'linktext',
  'nihongo',
])
const LISTS = new Set([
  'hlist',
  'flatlist',
  'plainlist',
  'ubl',
  'ublist',
  'unbulleted list',
  'plain list',
])
const SYMBOLS = {
  "'": "'",
  "'s": "'s",
  '"': '"',
  '!': '|',
  snd: ' – ',
  spnd: ' – ',
  'spaced ndash': ' – ',
  'spaced en dash': ' – ',
  ndash: '–',
  'en dash': '–',
  mdash: '—',
  'em dash': '—',
  nbsp: ' ',
  space: ' ',
  spaces: ' ',
  amp: '&',
  '&': '&',
  and: 'and',
}

/**
 * A template → the text it shows. The display templates a chart table uses
 * ("{{sort|Beatles, The|The Beatles}}", "{{sortname|A|B}}", "{{ill|Zed|fr}}",
 * wrappers, lists) give their display argument; the rest (references,
 * notes, flags) vanish — and a cell left empty by that is caught by
 * readChart's sanity check, not silently lost.
 */
function template(body) {
  const [rawName, ...args] = body.split('|').map((s) => s.trim())
  const name = rawName.toLowerCase().replace(/_/g, ' ')
  const named = Object.fromEntries(
    args
      .filter((a) => /^[a-z0-9_ ]+=/i.test(a))
      .map((a) => [
        a.slice(0, a.indexOf('=')).trim(),
        a.slice(a.indexOf('=') + 1).trim(),
      ]),
  )
  const plain = args.filter((a) => !/^[a-z0-9_ ]+=/i.test(a))
  if (name in SYMBOLS) return SYMBOLS[name]
  if (WRAPPERS.has(name)) return named.lt ?? plain[0] ?? ''
  if (LISTS.has(name))
    return plain
      .flatMap((a) => a.split(/\n?\s*\*\s*/))
      .filter(Boolean)
      .join(', ')
  switch (name) {
    case 'sortname':
      return plain.slice(0, 2).join(' ')
    case 'sort':
    case 'sort by':
    case 'hs':
      return plain[1] ?? (name === 'hs' ? '' : (plain[0] ?? ''))
    case 'lang':
    case 'langx':
    case 'transliteration':
    case 'transl':
    case 'resize':
    case 'font':
      return named.text ?? plain.at(-1) ?? ''
    default:
      return ''
  }
}

/** Wikitext without references, templates, links and emphasis. */
export function plainText(wikitext) {
  let s = wikitext
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
  // Innermost templates first, until none are left.
  for (let i = 0; i < 20 && /\{\{[^{}]*\}\}/.test(s); i++)
    s = s.replace(/\{\{([^{}]*)\}\}/g, (_, body) => template(body))
  return s
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/'{2,}/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[“”]/g, '"')
}

const tidy = (s) => s.replace(/\s+/g, ' ').trim()

/** One table row → its cells: { text, rowspan }. */
export function cells(row) {
  const out = []
  for (const line of row.split('\n')) {
    const lead = line[0]
    if ((lead !== '|' && lead !== '!') || line.startsWith('|+')) {
      // A continuation of the cell above (or the table's own attributes).
      if (out.length && line.trim()) out[out.length - 1].raw += ' ' + line
      continue
    }
    for (const raw of line.slice(1).split(lead === '!' ? /!!|\|\|/ : /\|\|/))
      out.push({ raw })
  }
  return out.map(({ raw }) => {
    // `style="…" | text`: what precedes the bar is the cell's attributes.
    const bar = raw.indexOf('|')
    const attrs = bar === -1 ? '' : raw.slice(0, bar)
    return {
      text: tidy(bar === -1 ? raw : raw.slice(bar + 1)),
      rowspan: Number(/rowspan\s*=\s*"?(\d+)/i.exec(attrs)?.[1] ?? 1),
    }
  })
}

/** How many ranks a year-end chart has (every year since 1959). */
export const CHART_RANKS = 100

/**
 * A year-end chart article → `{ entries, problems }`.
 *
 * `entries` is [{ year, rank, title, artist }] in chart order, read from the
 * first table that has a "Title" and an "Artist" column and from nothing
 * else on the page. A double A-side ("A" / "B") gives two entries with the
 * same rank.
 *
 * `problems` is the sanity check — plain sentences, empty when the table
 * read cleanly: no table, no rank column, fewer than `expected` ranks (with
 * the missing ones), rows dropped for an empty title or artist, a rank that
 * is there twice without being a tie (a real tie skips the rank after it).
 * A run prints them and writes them into the output file: a year that reads
 * short must never pass for a whole one.
 */
export function readChart(wikitext, year, { expected = CHART_RANKS } = {}) {
  const tables = plainText(wikitext)
    .split(/^\{\|/m)
    .slice(1)
    .map((t) => t.split(/^\|\}/m)[0])
  for (const table of tables) {
    const rows = table.split(/^\|-.*$/m).map(cells)
    const head = rows.findIndex(
      (r) =>
        r.some((c) => /^title/i.test(c.text)) &&
        r.some((c) => /^artist/i.test(c.text)),
    )
    if (head === -1) continue
    const header = rows[head].map((c) => c.text)
    const titleAt = header.findIndex((h) => /^title/i.test(h))
    const artistAt = header.findIndex((h) => /^artist/i.test(h))
    const rankAt = header.findIndex((h) =>
      /^(no\.?|№|#|rank|pos|number)/i.test(h),
    )
    const problems = []
    if (rankAt === -1) problems.push('the table has no rank column')
    const entries = []
    /** How many table rows carry each rank (a double A-side is one row). */
    const rowsAt = new Map()
    const dropped = []
    /** Cells still spanning down from a row above, by column. */
    const spans = []
    let position = 0
    for (const row of rows.slice(head + 1)) {
      if (!row.length) continue
      const full = []
      let next = 0
      for (let col = 0; col < header.length; col++) {
        if (spans[col]?.left > 0) {
          full.push(spans[col].text)
          spans[col].left--
          continue
        }
        const cell = row[next++]
        full.push(cell?.text ?? '')
        if (cell?.rowspan > 1)
          spans[col] = { text: cell.text, left: cell.rowspan - 1 }
      }
      position++
      // Without a rank column the order is all there is (and is reported).
      const rank =
        rankAt === -1 ? position : Number(/\d+/.exec(full[rankAt])?.[0])
      if (!rank) continue
      const artist = tidy(full[artistAt])
      const quoted = [...full[titleAt].matchAll(/"([^"]+)"/g)].map((m) => m[1])
      const titles = (quoted.length ? quoted : [full[titleAt]])
        .map(tidy)
        .filter(Boolean)
      if (!artist || !titles.length) {
        dropped.push(rank)
        continue
      }
      rowsAt.set(rank, (rowsAt.get(rank) ?? 0) + 1)
      for (const title of titles) entries.push({ year, rank, title, artist })
    }
    // A tie of k at rank r stands in for ranks r … r+k−1.
    const stoodFor = new Set()
    const twice = []
    for (const [rank, count] of rowsAt) {
      if (count === 1) continue
      const after = Array.from({ length: count - 1 }, (_, i) => rank + 1 + i)
      if (after.some((r) => rowsAt.has(r))) twice.push(rank)
      else for (const r of after) stoodFor.add(r)
    }
    const missing = []
    for (let r = 1; r <= expected; r++)
      if (!rowsAt.has(r) && !stoodFor.has(r)) missing.push(r)
    if (missing.length)
      problems.push(
        `${expected - missing.length} of ${expected} ranks read; missing ` +
          missing.slice(0, 12).join(', ') +
          (missing.length > 12 ? ', …' : ''),
      )
    if (dropped.length)
      problems.push(
        `${dropped.length} row${dropped.length > 1 ? 's' : ''} dropped for an empty title or artist: rank ` +
          dropped.slice(0, 12).join(', '),
      )
    for (const rank of twice.sort((a, b) => a - b))
      problems.push(`rank ${rank} is there twice, and it is not a tie`)
    return { entries, problems }
  }
  return { entries: [], problems: ['no chart table found on the page'] }
}

/** The entries of readChart alone. */
export function parseChart(wikitext, year) {
  return readChart(wikitext, year).entries
}

/** "A featuring B" → "A". A joint credit ("A and B") stays whole. */
export function leadArtist(credit) {
  return credit.split(/\s+(?:featuring|feat\.?|ft\.?)\s+/i)[0].trim()
}

/** What to ask the iTunes song search for a chart entry. */
export function songTerm(entry) {
  return tidy(
    `${leadArtist(entry.artist)} ${cleanName(entry.title).replace(/[()[\]]/g, ' ')}`,
  )
}

/** The cache file of that search, under data/raw/. */
export function songFile(entry) {
  return `itunes/song-search-${slug(leadArtist(entry.artist))}--${slug(entry.title)}.json`
}

/**
 * What to ask the iTunes song search for a chart entry's TITLE alone
 * (`attribute=songTerm`): the search of last resort, when the act and the
 * title together found no record that carries the song.
 */
export function titleTerm(entry) {
  return tidy(cleanName(entry.title).replace(/[()[\]]/g, ' '))
}

/** The cache file of that search, under data/raw/. */
export function titleFile(entry) {
  return `itunes/title-search-${slug(titleTerm(entry))}.json`
}

/** An act's key: rows are keyed by it (match.mjs). */
const artistKey = actKey

/** Is the chart's song a hit of a seed row by that act already? */
export function inSeed(entry, seedRows) {
  return seedRows.some(
    (row) =>
      sameAct(entry.artist, row.artist) &&
      row.hits.some((hit) => sameTitle(hit, entry.title)),
  )
}

/**
 * Collections that gather songs from elsewhere. Deliberately broad: a studio
 * album wrongly skipped is listed in the run's summary and costs nothing; a
 * greatest-hits set let through would become a seed row.
 */
const COMPILATION =
  /\b(greatest|hits|best|essentials?|collection|anthology|singles|ultimate|definitive|number ones?|playlist|icon|masters|retrospective|box set)\b|#1/i
const SOUNDTRACK =
  /\b(soundtrack|motion picture|original score|music from|original cast)\b/i
const VARIOUS = /^various\b/i
const RERECORDED = /\bre-?record(ed|ings?)\b/i
/** A take that is not the hit itself: "(Live)", "- Club Remix", "[Demo]". */
const VARIANT =
  /[([-][^)\]]*\b(live|remix|mix|karaoke|instrumental|acoustic|demo|re-?recorded)\b/i

/** Which skip reason to report when several albums were turned down. */
const REASONS = [
  'soundtrack',
  'single',
  'compilation',
  'live or tribute',
  "another act's album",
]

/**
 * The albums a charting song could be on, among the results of an iTunes
 * song search, the likeliest studio album first: `{ albums }`, and
 * `skip: reason` when there are none.
 *
 * Never a compilation, a various-artists set, a live set, a tribute or
 * karaoke record, a single or an EP, nor an album by somebody the credit
 * only features ("A featuring B" is on A's album, never B's); a soundtrack only with
 * `soundtracks: true`, and then only one credited to the artist. Among what
 * is left: the plain edition before a deluxe one, the original before a
 * bleeped copy or a later re-release, then the shorter record (a studio
 * album runs shorter than the career-spanning set its name does not give
 * away). The names cannot settle it alone: see vetAlbum.
 *
 * And, album or none, `carrier`: the best record that carries THE HIT ITSELF
 * — what a songs-only row is pinned to when no studio album can be had —
 * or null; `carriers` is every such record, best first, one a collection.
 * Among all the rows that match title and act, the turned-down ones too:
 * an album that passed the checks above (in `albums`' order), then the act's
 * own single or EP, a soundtrack (whoever it is credited to), the act's own
 * compilation, another act's album, a various-artists set; within a class
 * the earliest release, then the lowest id. Never another take (live, remix,
 * karaoke, re-recorded: what is turned down as 'live or tribute'), and never
 * a cleaned copy when an original is among them. A carrier is
 * `{ collectionId, artist, album, year, genre, track }` like an album, but
 * `artist` is the HIT's act as iTunes writes it on the track (never the
 * compilation's, or the other act's), `album` is the record's name as it
 * stands unless it is one of `albums` ("X - Single" is not the album "X"),
 * and `year` is the SONG's: the track's own, at most the chart's.
 */
export function rankAlbums(entry, results, { soundtracks = false } = {}) {
  const turnedDown = new Set()
  const scored = []
  /** Every row with the hit itself on it: { r, cls, released, order }. */
  const carrying = []
  const lead = leadArtist(entry.artist)
  for (const r of results) {
    if (r.wrapperType !== 'track' || r.kind !== 'song') continue
    if (!r.trackName || !r.collectionName || !r.collectionId) continue
    if (!sameTitle(r.trackName, entry.title)) continue
    if (!sameAct(entry.artist, r.artistName ?? '')) continue
    const name = r.collectionName
    const albumArtist = r.collectionArtistName ?? r.artistName
    let reason = null
    if (VARIANT.test(r.trackName) && !VARIANT.test(entry.title))
      reason = 'live or tribute'
    else if (NOT_THE_ALBUM.test(name) && !/-\s*single\s*$/i.test(name))
      reason = 'live or tribute'
    else if (RERECORDED.test(name) || RERECORDED.test(r.trackName))
      reason = 'live or tribute'
    else if (SOUNDTRACK.test(name) && !soundtracks) reason = 'soundtrack'
    else if (VARIOUS.test(albumArtist)) reason = 'compilation'
    // The album must be the lead act's (either act of a joint credit): a
    // guest's own record is another album, whatever is on it.
    else if (!sameAct(lead, albumArtist)) reason = "another act's album"
    else if (COMPILATION.test(name) && !SOUNDTRACK.test(name))
      reason = 'compilation'
    if (
      !reason &&
      (/-\s*(single|ep)\s*$/i.test(name) || (r.trackCount ?? 0) < MIN_TRACKS)
    )
      reason = 'single'
    const released = Number(String(r.releaseDate ?? '').slice(0, 4)) || null
    const carries = { r, released, order: 0 }
    if (reason !== 'live or tribute') carrying.push(carries)
    if (reason) {
      turnedDown.add(reason)
      carries.cls = SOUNDTRACK.test(name)
        ? 2
        : VARIOUS.test(albumArtist)
          ? 5
          : !sameAct(lead, albumArtist)
            ? 4
            : COMPILATION.test(name)
              ? 3
              : 1
      continue
    }
    carries.cls = 0
    let score = 0
    if (cleanName(name) !== name.trim()) score += 10
    if (r.collectionExplicitness === 'cleaned') score += 40
    if (normalize(cleanName(r.trackName)) !== normalize(cleanName(entry.title)))
      score += 5
    if (artistKey(r.artistName) !== artistKey(entry.artist)) score += 8
    if (released && released > entry.year) score += 15
    scored.push({ r, score, released, albumArtist, carries })
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      (a.r.trackCount ?? 0) - (b.r.trackCount ?? 0) ||
      a.r.collectionId - b.r.collectionId,
  )
  scored.forEach((x, i) => (x.carries.order = i))
  const cleaned = (x) => x.r.collectionExplicitness === 'cleaned'
  const had = new Set()
  const carriers = (
    carrying.some((x) => !cleaned(x))
      ? carrying.filter((x) => !cleaned(x))
      : carrying
  )
    .sort(
      (a, b) =>
        a.cls - b.cls ||
        a.order - b.order ||
        (a.released ?? Infinity) - (b.released ?? Infinity) ||
        a.r.collectionId - b.r.collectionId,
    )
    .filter(({ r }) => !had.has(r.collectionId) && had.add(r.collectionId))
    .map(({ r, cls, released }) => ({
      collectionId: r.collectionId,
      artist: leadArtist(r.artistName),
      album: cls === 0 ? cleanName(r.collectionName) : tidy(r.collectionName),
      year: Math.min(released ?? entry.year, entry.year),
      genre: r.primaryGenreName ?? 'Music',
      track: cleanName(r.trackName),
    }))
  const carrier = carriers[0] ?? null
  if (!scored.length)
    return {
      albums: [],
      skip: REASONS.find((x) => turnedDown.has(x)) ?? 'not found',
      carrier,
      carriers,
    }
  const seen = new Set()
  const albums = []
  for (const { r, released, albumArtist } of scored) {
    if (seen.has(r.collectionId)) continue
    seen.add(r.collectionId)
    albums.push({
      collectionId: r.collectionId,
      artist: leadArtist(albumArtist),
      album: cleanName(r.collectionName),
      // A reissue carries its own date; the album cannot be younger than
      // the chart its song is on.
      year: Math.min(released ?? entry.year, entry.year),
      genre: r.primaryGenreName ?? 'Music',
      track: cleanName(r.trackName),
    })
  }
  return { albums, carrier, carriers }
}

/** Somebody else's rendering, or no song at all: never a copy of the hit. */
const NOT_A_COPY =
  /\b(karaoke|tributes?|originally performed|made famous|in the style of|lullab\w*|instrumentals?|backing tracks?|cover versions?)\b/i
const LIVE = /\b(live|in concert|unplugged)\b/i
/** Takes that are the act's own but not the record that charted. */
const TAKES = [
  ['re-recording', /\bre-?record(ed|ings?)?\b|\b(new|\d{4}) version\b/i],
  ['remix', /\bremix(es|ed)?\b|\brework(ed)?\b/i],
  // "Mono Mix", "Single Mix": the record itself, as it was pressed.
  ['remix', /\b(?!(?:mono|stereo|single|album|original) mix\b)\w+ mix\b/i],
  ['edit', /\bedit\b/i],
  ['another take', /\b(acoustic|demo|alternate|stripped)\b/i],
]
const A_TAKE = {
  remix: 'a remix',
  edit: 'an edit',
  're-recording': 'a re-recording',
  'another take': 'another take',
  live: 'a live take',
}

/**
 * The best copy of a charting song BY THE ACT among iTunes song-search
 * results — a search by title, when no album and no record of the usual
 * search carries it: `{ copy, take, why }`, or null when there is none.
 *
 * Kept: a song with that title (sameTitle) whose artist is the act
 * (sameAct). Dropped: karaoke, a tribute, "originally performed by", a
 * lullaby or instrumental version — in the track's, the record's or either
 * artist's name (a word of the song's own title apart: "Lullaby" is a
 * song). Then, in this order: a plain studio copy (`take` 'studio'); a
 * remix, an edit, a re-recording or another take, when that is all there
 * is; a live take only last. Within one kind: an original before a bleeped
 * copy, the act's own record before somebody else's or a various-artists
 * set, the earliest release, the lowest id.
 *
 * `copy` is a carrier as rankAlbums gives one (the record's name as it
 * stands, the hit's act, the song's year: at most the chart's), and `why`
 * what its songs-only row says of it: "found by title", and what kind of
 * take it is when it is not the plain one. `without`: collection ids known
 * not to carry the song.
 */
export function pickCopy(entry, results, { without = new Set() } = {}) {
  // A name without the song's own title: "Live and Learn" is not live.
  const title = new RegExp(
    (bare(entry.title) || cleanName(entry.title)).replace(
      /[.*+?^${}()|[\]\\]/g,
      '\\$&',
    ),
    'gi',
  )
  const apart = (s) => String(s ?? '').replace(title, ' ')
  const found = []
  for (const r of results) {
    if (r.wrapperType !== 'track' || r.kind !== 'song') continue
    if (!r.trackName || !r.collectionName || !r.collectionId) continue
    if (without.has(r.collectionId)) continue
    if (!sameTitle(r.trackName, entry.title)) continue
    if (!sameAct(entry.artist, r.artistName ?? '')) continue
    const names = [r.trackName, r.collectionName].map(apart).join(' / ')
    const albumArtist = r.collectionArtistName ?? r.artistName
    // The song's own title is no mark against its track ("Lullaby" is a
    // song), nor against a record named after the song (its single); any
    // other record's name is read as it stands ("Karaoke Hits Vol 1").
    const record = sameTitle(cleanName(r.collectionName), entry.title)
      ? apart(r.collectionName)
      : r.collectionName
    if (
      [apart(r.trackName), record, r.artistName, albumArtist].some((s) =>
        NOT_A_COPY.test(s),
      )
    )
      continue
    const take = LIVE.test(names)
      ? 'live'
      : (TAKES.find(([, test]) => test.test(names))?.[0] ?? 'studio')
    found.push({
      r,
      take,
      cls: take === 'studio' ? 0 : take === 'live' ? 2 : 1,
      // The act alone before a credit it shares.
      joint: actKey(r.artistName ?? '') === actKey(entry.artist) ? 0 : 1,
      cleaned: r.collectionExplicitness === 'cleaned' ? 1 : 0,
      others:
        !VARIOUS.test(albumArtist) && sameAct(entry.artist, albumArtist)
          ? 0
          : 1,
      released: yearOfRow(r),
    })
  }
  if (!found.length) return null
  found.sort(
    (a, b) =>
      a.cls - b.cls ||
      a.joint - b.joint ||
      a.cleaned - b.cleaned ||
      a.others - b.others ||
      (a.released ?? Infinity) - (b.released ?? Infinity) ||
      a.r.collectionId - b.r.collectionId,
  )
  const [{ r, take, released }] = found
  return {
    copy: {
      collectionId: r.collectionId,
      artist: leadArtist(r.artistName),
      album: tidy(r.collectionName),
      year: Math.min(released ?? entry.year, entry.year),
      genre: r.primaryGenreName ?? 'Music',
      track: cleanName(r.trackName),
    },
    take,
    why:
      take === 'studio'
        ? 'found by title'
        : `found by title, ${A_TAKE[take]} (no ${take === 'live' ? 'studio' : 'plain'} copy in the store)`,
  }
}

/** The likeliest album of rankAlbums: `{ album }`, or `{ skip: reason }`. */
export function pickAlbum(entry, results, options) {
  const { albums, skip } = rankAlbums(entry, results, options)
  return albums.length ? { album: albums[0] } : { skip }
}

/**
 * How many of an album's tracks must date from within a year of its
 * commonest year. A studio album is recorded in one go (a single or two may
 * be a year older); a compilation's songs span a career.
 */
export const STUDIO_SHARE = 0.75

/**
 * Is a collection the studio album a charting song came out on? Judged on
 * the album's own iTunes record (a lookup: the collection and its tracks),
 * which says what a name cannot: `{ ok: true, year }` with the album's
 * release year, or `{ ok: false, reason }` —
 *
 *   'reissue'      released after the year the song charted;
 *   'compilation'  its tracks date from many different years;
 *   'single'       fewer than MIN_TRACKS tracks;
 *   'not found'    the song is not on it.
 *
 * With `ok` come `artistId` (whose album list to check for an original),
 * `mostlyFrom`: the year most of its tracks date from when at least half are
 * OLDER than the album itself — an earlier album put out again under a new
 * name — else null; and `hitYear`, the year the hit's own track dates from
 * (null when iTunes gives none).
 */
export function vetAlbum(entry, lookupResults) {
  const no = (reason) => ({ ok: false, reason })
  const head = lookupResults.find((r) => r.wrapperType === 'collection')
  const tracks = lookupResults.filter(
    (r) => r.wrapperType === 'track' && r.kind === 'song',
  )
  const yearOf = (r) => Number(String(r.releaseDate ?? '').slice(0, 4)) || null
  const theHit = tracks.filter((t) => sameTitle(t.trackName ?? '', entry.title))
  if (!head || !theHit.length) return no('not found')
  if (tracks.length < MIN_TRACKS) return no('single')
  const hitYears = theHit.map(yearOf).filter(Boolean)
  const year = yearOf(head)
  if (year && year > entry.year) return no('reissue')
  const years = tracks.map(yearOf).filter(Boolean)
  const count = new Map()
  for (const y of years) count.set(y, (count.get(y) ?? 0) + 1)
  const common = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]
  const near = years.filter((y) => Math.abs(y - common) <= 1).length
  if (years.length && near / years.length < STUDIO_SHARE)
    return no('compilation')
  const older = year ? years.filter((y) => y < year) : []
  const mostlyFrom =
    years.length && older.length / years.length >= REPACKAGE_SHARE
      ? [...count]
          .filter(([y]) => y < year)
          .sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
      : null
  return {
    ok: true,
    year: year ?? Math.min(common ?? entry.year, entry.year),
    ...(head.artistId ? { artistId: head.artistId } : {}),
    mostlyFrom,
    hitYear: hitYears.length ? Math.min(...hitYears) : null,
  }
}

/** This share of tracks older than the album: an earlier album, repackaged. */
export const REPACKAGE_SHARE = 0.5
/** An earlier edition under the same title dates the album if this close. */
export const EDITION_YEARS = 2
/** This share of an album's tracks on a later record: that is its reissue. */
export const REISSUE_SHARE = 0.6

const yearOfRow = (r) => Number(String(r.releaseDate ?? '').slice(0, 4)) || null
const titleKey = (name) => matchKey(bare(name))

/**
 * Which of an artist's other albums could be what `album` (a rankAlbums
 * album) really is: `{ earlier, originals }`.
 *
 *   earlier    `{ collectionId, year }`: the earliest edition under the same
 *              title, at most EDITION_YEARS before — the album's own first
 *              release ("Break Out (1984 Version)" came out in 1983). A
 *              namesake from long before is another album.
 *   originals  up to two `{ collectionId, name, year }` to look up: an album
 *              whose title this one extends ("Global Warming" for "Global
 *              Warming: Meltdown"), or — when most tracks are older than the
 *              album (`mostlyFrom`) — an album of that year.
 *
 * `artistAlbums` is the artist's iTunes album list. A name proves nothing
 * ("Led Zeppelin II" extends "Led Zeppelin"): settleEdition compares tracks.
 */
export function originalsOf(album, artistAlbums, { mostlyFrom = null } = {}) {
  const mine = titleKey(album.album)
  const rows = artistAlbums
    .filter(
      (r) =>
        r.wrapperType === 'collection' &&
        r.collectionName &&
        r.collectionId !== album.collectionId &&
        (r.trackCount ?? 0) >= MIN_TRACKS &&
        !NOT_THE_ALBUM.test(r.collectionName) &&
        !COMPILATION.test(r.collectionName) &&
        !/-\s*(single|ep)\s*$/i.test(r.collectionName) &&
        yearOfRow(r) &&
        (sameAct(album.artist, r.artistName ?? '') ||
          sameAct(r.artistName ?? '', album.artist)),
    )
    .map((r) => ({ r, key: titleKey(r.collectionName), year: yearOfRow(r) }))

  const editions = rows
    .filter(
      (x) =>
        x.key === mine &&
        x.year < album.year &&
        x.year >= album.year - EDITION_YEARS,
    )
    .sort((a, b) => a.year - b.year || a.r.collectionId - b.r.collectionId)
  const earlier = editions.length
    ? { collectionId: editions[0].r.collectionId, year: editions[0].year }
    : null

  // One edition of each: the plain one, then the shorter.
  const best = new Map()
  const plain = (x) =>
    cleanName(x.r.collectionName) === x.r.collectionName.trim() ? 0 : 1
  for (const x of rows) {
    const extends_ = mine.startsWith(x.key + ' ') && x.year <= album.year
    const dated = mostlyFrom !== null && x.year === mostlyFrom && x.key !== mine
    if (!extends_ && !dated) continue
    const rank = [extends_ ? 0 : 1, -x.key.length]
    const had = best.get(x.key)
    const better =
      !had ||
      plain(x) - plain(had.x) ||
      (x.r.trackCount ?? 0) - (had.x.r.trackCount ?? 0) ||
      x.r.collectionId - had.x.r.collectionId
    if (!had || better < 0) best.set(x.key, { x, rank })
  }
  const originals = [...best.values()]
    .sort(
      (a, b) =>
        a.rank[0] - b.rank[0] ||
        a.rank[1] - b.rank[1] ||
        a.x.r.collectionId - b.x.r.collectionId,
    )
    .slice(0, 2)
    .map(({ x }) => ({
      collectionId: x.r.collectionId,
      name: x.r.collectionName,
      year: x.year,
    }))
  return { earlier, originals }
}

const songsOf = (rows) =>
  (rows ?? []).filter((r) => r.wrapperType === 'track' && r.kind === 'song')

/**
 * Settle which edition a charting song's row is about. `album` is what
 * rankAlbums chose and `vet` what vetAlbum said of it; `found` is
 * originalsOf's answer and `lookupOf(id)` an album's iTunes lookup rows.
 *
 *   - An original (most of whose tracks are on this record too) that HAS
 *     the hit: the original is the album — returned in its place.
 *   - One that LACKS the hit: this record is its reissue with the hit added.
 *     The row stays (the hit is on no other album) with the note
 *     "reissue of <title>", which caps its tier at M.
 *   - Most tracks older than the album, the hit among them (`vet.hitYear`
 *     before `vet.year`, or unknown) and no original to be found: the note
 *     "repackage? most tracks date from <year>", capped the same. A hit that
 *     dates from the album's own year is new on it: an ordinary album, whose
 *     other tracks iTunes dates early (singles that came first, or — it
 *     happens — dates that are simply wrong), and no note.
 *   - An earlier edition under the same title: its year is the album's,
 *     with a note saying where the year came from.
 *
 * Returns the album, with `notes` when there is something to say.
 */
export function settleEdition(entry, album, vet, found, lookupOf) {
  const mine = new Set(
    songsOf(lookupOf(album.collectionId)).map((t) =>
      matchKey(bare(t.trackName ?? '')),
    ),
  )
  const notes = []
  for (const original of found.originals) {
    const rows = lookupOf(original.collectionId)
    const theirs = songsOf(rows)
    if (theirs.length < MIN_TRACKS) continue
    const shared = theirs.filter((t) =>
      mine.has(matchKey(bare(t.trackName ?? ''))),
    ).length
    if (shared / theirs.length < REISSUE_SHARE) continue
    const own = vetAlbum(entry, rows)
    if (own.ok) {
      const { notes: _notes, ...rest } = album
      return {
        ...rest,
        collectionId: original.collectionId,
        album: cleanName(original.name),
        year: own.year,
      }
    }
    notes.push(`reissue of ${cleanName(original.name)}`)
    break
  }
  const hitIsNew = Boolean(vet.hitYear && vet.year && vet.hitYear >= vet.year)
  if (!notes.length && vet.mostlyFrom && !hitIsNew)
    notes.push(`repackage? most tracks date from ${vet.mostlyFrom}`)
  let year = album.year
  if (found.earlier && found.earlier.year < year) {
    year = found.earlier.year
    notes.push(
      `year from an earlier edition (itunes ${found.earlier.collectionId})`,
    )
  }
  return notes.length ? { ...album, year, notes } : album
}

/** The most tracks one album lookup returns (the API's own cap, per album). */
export const LOOKUP_LIMIT = 200
/**
 * A batched album with this many tracks short of the cap, or more, is not
 * trusted to be whole: it is asked for alone, as the build would ask.
 */
export const BATCH_MARGIN = 20

/**
 * The iTunes lookup of one album or several: the collection and its tracks.
 * For one id it is the very URL the build asks for. Several ids come back
 * in one answer, each album's rows together, and `limit` counts per album —
 * measured on 2026-12-03: limit=5 over three albums gave five tracks each,
 * and limit=200 over albums of 203, 165, 79 and 10 tracks gave 457 rows,
 * 200 + 165 + 78 + 10 tracks, the long ones row for row what a lookup of
 * each alone gave. splitLookup does not lean on it all the same.
 */
export function lookupUrl(ids) {
  return `https://itunes.apple.com/lookup?id=${ids.join(',')}&entity=song&limit=${LOOKUP_LIMIT}&country=US`
}

/**
 * A batched lookup's rows → Map(id → that album's rows, as a lookup of it
 * alone would give them). `null` — not proof the album is absent: ask for it
 * alone — for an id whose collection row or tracks are missing, whose tracks
 * come within BATCH_MARGIN of the cap, or whose tracks are not as many as
 * its own collection row counts (`trackCount`; an album with a video or a
 * track not sold in the US is short of it asked alone too, about one in
 * ten — that costs a call, never a cut-off album in the build's cache).
 */
export function splitLookup(results, ids) {
  const out = new Map()
  for (const id of ids) {
    const rows = results.filter((r) => r?.collectionId === id)
    const head = rows.find((r) => r.wrapperType === 'collection')
    const tracks = rows.filter((r) => r.wrapperType === 'track')
    const whole =
      head !== undefined &&
      tracks.length > 0 &&
      tracks.length < LOOKUP_LIMIT - BATCH_MARGIN &&
      tracks.length === head.trackCount
    out.set(id, whole ? rows : null)
  }
  return out
}

/**
 * The rows of an iTunes answer — none when it is not shaped like one (a
 * `results` that is no list, a row that is no object): never a throw.
 */
export function rowsOf(data) {
  const results = data?.results
  return Array.isArray(results)
    ? results.filter((r) => r !== null && typeof r === 'object')
    : []
}

const only = (fields) => (data) => {
  const results = rowsOf(data).map((r) =>
    Object.fromEntries(fields.filter((f) => f in r).map((f) => [f, r[f]])),
  )
  return { resultCount: results.length, results }
}

/**
 * What is kept of each answer in data/raw/: a full run asks ten thousand
 * questions, and most of an answer is prices and store links. A song search
 * keeps what rankAlbums reads. An answer of the wrong shape trims to an
 * empty one (`resultCount` is the rows kept).
 */
export const trimSearch = only([
  'wrapperType',
  'kind',
  'artistId',
  'collectionId',
  'artistName',
  'collectionArtistName',
  'collectionName',
  'trackName',
  'trackCount',
  'releaseDate',
  'collectionExplicitness',
  'primaryGenreName',
])

/**
 * An album lookup is the BUILD's cache file too (itunes/album-<id>.json):
 * it keeps what vetAlbum reads and everything scripts/build-catalog.mjs
 * reads — ids, names, order, the preview and artwork URLs, the duration.
 */
export const trimLookup = only([
  'wrapperType',
  'kind',
  'collectionType',
  'artistId',
  'collectionId',
  'trackId',
  'artistName',
  'collectionName',
  'trackName',
  'collectionExplicitness',
  'trackExplicitness',
  'trackCount',
  'discCount',
  'discNumber',
  'trackNumber',
  'trackTimeMillis',
  'releaseDate',
  'primaryGenreName',
  'previewUrl',
  'artworkUrl100',
])

/** An artist's album list (the build's itunes/artist-<id>.json too). */
export const trimAlbums = only([
  'wrapperType',
  'collectionType',
  'artistId',
  'collectionId',
  'artistName',
  'collectionName',
  'collectionExplicitness',
  'trackCount',
  'releaseDate',
])

/** A chart place as it is written: "1984#3". */
export const placeOf = (entry) => `${entry.year}#${entry.rank}`
const placed = (place) => {
  const [year, rank] = place.split('#').map(Number)
  return { year, rank }
}
/** Best rank first, then the earlier year. */
const byPlace = (a, b) =>
  placed(a).rank - placed(b).rank || placed(a).year - placed(b).year

const albumKey = (a) => `${artistKey(a.artist)}|${matchKey(bare(a.album))}`
/**
 * What makes two rows one row: an album by its act and title (two editions
 * are one album), a songs-only row by its collection and act.
 */
const rowKey = (a) =>
  a.songsOnly ? `*${a.collectionId}|${artistKey(a.artist)}` : albumKey(a)

/** How a songs-only row's note starts: "songs only: reissue". */
const SONGS_ONLY = 'songs only'
/** The note of a songs-only candidate whose record the seed has (dropKnown). */
const inSeedNote = (row) =>
  `in the seed as ${row.songsOnly ? 'a songs-only row' : 'an album'}: add the hit there`
const IN_SEED_NOTE = /^in the seed as .*: add the hit there$/

/**
 * [{ entry, album }] (a chart entry and what pickAlbum chose for it) →
 * albums, each with its charting songs best rank first. Two editions of an
 * album are one album; a song that charted in two years counts once.
 * `places[i]` lists every chart place ("year#rank") that makes `hits[i]` a
 * hit, best first: what a later merge needs to know what it may remove.
 *
 * A pick with `songsOnly: true` (its `album` is a carrier of rankAlbums, its
 * `why` the reason there is no album) makes a songs-only row, `songsOnly:
 * true` and noted "songs only: <why>": one for each collection and act — two
 * acts on one compilation are two rows, each under its own name — and never
 * one with the album of the same name ("X - Single" and "X"). A collection
 * is never both: when it is some other pick's album, that row stands as an
 * album row and the song is one more hit on it.
 */
export function groupAlbums(picks) {
  const byKey = new Map()
  const ordered = [...picks].sort(
    (a, b) => a.entry.rank - b.entry.rank || a.entry.year - b.entry.year,
  )
  /** collection → the key of the album row it is, and that row's first pick. */
  const asAlbum = new Map()
  const first = new Map()
  for (const pick of ordered) {
    if (pick.songsOnly) continue
    const key = albumKey(pick.album)
    asAlbum.set(pick.album.collectionId, key)
    if (!first.has(key)) first.set(key, pick.album)
  }
  for (const { entry, album, songsOnly, why } of ordered) {
    const joins = songsOnly && asAlbum.has(album.collectionId)
    const alone = songsOnly && !joins
    const key = joins
      ? asAlbum.get(album.collectionId)
      : alone
        ? rowKey({ ...album, songsOnly })
        : albumKey(album)
    let group = byKey.get(key)
    if (!group) {
      const { track: _track, notes: _notes, ...rest } = first.get(key) ?? album
      group = {
        ...rest,
        hits: [],
        places: [],
        bestRank: entry.rank,
        bestYear: entry.year,
        ...(alone ? { songsOnly: true } : {}),
      }
      byKey.set(key, group)
    }
    if (!joins) group.year = Math.min(group.year, album.year)
    for (const note of alone
      ? [`${SONGS_ONLY}: ${why}`]
      : joins
        ? []
        : (album.notes ?? []))
      if (!(group.notes ??= []).includes(note)) group.notes.push(note)
    let at = group.hits.findIndex(
      (h) => normalize(h) === normalize(album.track),
    )
    if (at === -1) {
      at = group.hits.push(album.track) - 1
      group.places.push([])
    }
    const place = placeOf(entry)
    if (!group.places[at].includes(place)) group.places[at].push(place)
  }
  return [...byKey.values()]
}

/** Notes that say a row is not a new studio album: never easy. */
const CAPPED = /^(reissue of|repackage)/

/**
 * 'E' or 'M', by the rule at the top of this file (or `easy`, the rule of
 * another chart: `{ top, minHits }`) — and never 'E' for a row noted as a
 * reissue or a repackage: a person decides what that one is.
 */
export function tierOf(album, easy = YEAR_END_EASY) {
  if (album.notes?.some((n) => CAPPED.test(n))) return 'M'
  return album.bestRank <= easy.top || album.hits.length >= easy.minHits
    ? 'E'
    : 'M'
}

/**
 * Split albums into those the seed lacks and those it already has.
 *
 * A songs-only row is never dropped — its hit is not in the seed, or it
 * would not have been asked about. When the seed has its record (the very
 * name: the single "X - Single" is not the album "X"), it stays `fresh` with
 * a note for whoever promotes it: "in the seed as an album: add the hit
 * there" (or "… as a songs-only row: …").
 */
export function dropKnown(albums, seedRows) {
  const fresh = []
  const known = []
  for (const album of albums) {
    const row = seedRowOf(album, seedRows)
    if (!album.songsOnly) {
      ;(row ? known : fresh).push(album)
      continue
    }
    const notes = [
      ...(album.notes ?? []).filter((n) => !IN_SEED_NOTE.test(n)),
      ...(row ? [inSeedNote(row)] : []),
    ]
    const { notes: _notes, ...rest } = album
    fresh.push(notes.length ? { ...rest, notes } : rest)
  }
  return { fresh, known }
}

/**
 * The seed row an album (or a songs-only row's record) is, or undefined: by
 * act and title, however the names are dressed — but a songs-only row's
 * record by its very name (the single "X - Single" is not the album "X").
 */
function seedRowOf(album, seedRows) {
  const title = matchKey(bare(album.album))
  const plain = cleanName(album.album) === album.album.trim()
  return seedRows.find(
    (row) =>
      (album.songsOnly
        ? matchKey(row.album) === matchKey(album.album) ||
          (plain && matchKey(bare(row.album)) === title)
        : matchKey(bare(row.album)) === title) &&
      (sameAct(row.artist, album.artist) || sameAct(album.artist, row.artist)),
  )
}

/**
 * The charting songs to ADD to rows the seed already has: an album the seed
 * has (dropKnown's `known`) is no candidate, but a song of it that charted
 * and is not among its row's hits is never asked in the song games — so it
 * is named, for a person to add to that row. (The seed is never edited by
 * the script.) The same for a songs-only row whose record the seed has.
 *
 * `albums` is every row a run knows (groupAlbums', and a merged file's);
 * the answer is [{ artist, album, hit, places }] — the SEED row's artist
 * and album as it writes them, the hit as the store names it, its chart
 * places best first — one a song, best place first. A seed hit is compared
 * by its plain name (parseSeed keeps a "+" or "-" mark apart).
 */
export function hitsToAdd(albums, seedRows) {
  const byKey = new Map()
  for (const album of albums) {
    const row = seedRowOf(album, seedRows)
    if (!row) continue
    album.hits.forEach((hit, i) => {
      if (row.hits.some((had) => sameTitle(had, hit))) return
      const key = `${seedRows.indexOf(row)}|${normalize(hit)}`
      const add = byKey.get(key) ?? {
        artist: row.artist,
        album: row.album,
        hit,
        places: [],
      }
      for (const place of album.places?.[i] ?? [])
        if (!add.places.includes(place)) add.places.push(place)
      byKey.set(key, add)
    })
  }
  const adds = [...byKey.values()]
  for (const add of adds) add.places.sort(byPlace)
  const best = (add) => add.places[0] ?? '9999#999'
  return adds.sort((a, b) => byPlace(best(a), best(b)))
}

/** A value that cannot break the row: no field or hit separators. */
const field = (s) => tidy(s.replace(/\|/g, '/'))
/** A provenance note: no separators of its own list either. */
const note = (s) => field(s).replace(/;/g, ',')

/** How the section of hitsToAdd is headed, in the file and in the summary. */
export const HITS_TO_ADD = 'hits to add to rows already in the seed'
/** A skip reason, and the section it heads: the title search found none. */
export const NO_COPY = 'no copy by the act in the store'

/**
 * hitsToAdd's answer as the lines a person works from — a heading with the
 * count, then "  Artist | Album: Title (1984 #3)" a song — or no lines.
 */
export function hitsToAddLines(adds) {
  if (!adds.length) return []
  return [
    `${HITS_TO_ADD}: ${adds.length}`,
    ...adds.map(({ artist, album, hit, places }) => {
      const at = places.map((p) => p.replace('#', ' #')).join(', ')
      return `  ${field(artist)} | ${field(album)}: ${field(hit)}${at ? ` (${at})` : ''}`
    }),
  ]
}

/** The songs with no copy by the act (chart entries), one a line. */
export function noCopyLines(entries) {
  if (!entries.length) return []
  return [
    `${NO_COPY}: ${entries.length}`,
    ...entries.map(
      (e) => `  ${e.year} #${e.rank} ${field(e.artist)} — ${field(e.title)}`,
    ),
  ]
}

/**
 * Candidate rows in the seed's format, oldest first, under `header` (comment
 * lines). After the hits comes one more field the seed parser ignores: where
 * the row comes from — the best year-end rank, how many songs charted, the
 * iTunes collection it was matched to, its iTunes genre, the chart places
 * behind each hit in the hits' order ("at 1984#3 1985#9+1984#60 ?": one
 * word a hit, `+` between the places of a song that charted twice, `?` for
 * a place an older file did not record), and any notes ("reissue of …",
 * see settleEdition).
 *
 * A songs-only row has a star after its tier ("M*", the tier being tierOf's
 * as for an album) and says why in its notes ("songs only: single").
 */
export function formatCandidates(albums, header = [], easy = YEAR_END_EASY) {
  const rows = [...albums]
    .sort(
      (a, b) =>
        a.year - b.year ||
        a.bestRank - b.bestRank ||
        albumKey(a).localeCompare(albumKey(b)),
    )
    .map((a) => {
      const hits = a.hits.map((h) => field(h).replace(/;/g, ','))
      const more = hits.length > 1 ? `, ${hits.length} charting songs` : ''
      return [
        tierOf(a, easy) + (a.songsOnly ? '*' : ''),
        field(a.artist),
        field(a.album),
        a.year,
        hits.join('; '),
        [
          `# ${a.bestYear} #${a.bestRank}${more}`,
          `itunes ${a.collectionId}`,
          `genre ${note(a.genre ?? 'Music')}`,
          ...(a.places?.some((p) => p.length)
            ? [
                `at ${a.hits.map((_, i) => a.places[i]?.join('+') || '?').join(' ')}`,
              ]
            : []),
          ...(a.notes ?? []).map(note),
        ].join('; '),
      ].join('|')
    })
  return [...header.map((h) => `# ${h}`), ...rows].join('\n') + '\n'
}

const PLACES = String.raw`(?:\d{4}#\d+(?:\+\d{4}#\d+)*|\?)`
const PROVENANCE = new RegExp(
  String.raw`^# (\d{4}) #(\d+)(?:, \d+ charting songs)?; itunes (\d+)(?:; genre ([^;]+))?` +
    `(?:; at (${PLACES}(?: ${PLACES})*))?((?:; [^;]+)*)$`,
)

/**
 * A candidates file → the albums formatCandidates wrote into it (comment
 * lines apart). Throws, naming the line, on a row it did not write: a file
 * somebody edited by hand is not merged into or overwritten unasked.
 *
 * A row written before places were recorded (no "at …") still reads: its
 * first hit is at the best place — all that was written down — and the
 * places of its other hits are unknown (`[]`).
 */
export function parseCandidates(text) {
  const albums = []
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    const [tier, artist, album, year, hits, ...rest] = line.split('|')
    const from = PROVENANCE.exec(rest.join('|').trim())
    if (
      !/^[EM]\*?$/.test(tier) ||
      !artist ||
      !album ||
      !/^\d{4}$/.test(year) ||
      !from
    )
      throw new Error(`line ${i + 1} is not a row this script wrote: "${line}"`)
    const notes = from[6]
      .split('; ')
      .map((n) => n.trim())
      .filter(Boolean)
    const hitList = hits
      .split(';')
      .map((h) => h.trim())
      .filter(Boolean)
    const places = from[5]
      ? from[5].split(' ').map((p) => (p === '?' ? [] : p.split('+')))
      : hitList.map((_, at) => (at === 0 ? [`${from[1]}#${from[2]}`] : []))
    if (places.length !== hitList.length)
      throw new Error(
        `line ${i + 1} has ${hitList.length} hits and ${places.length} places: "${line}"`,
      )
    albums.push({
      collectionId: Number(from[3]),
      artist,
      album,
      year: Number(year),
      genre: from[4]?.trim() ?? 'Music',
      hits: hitList,
      places,
      bestRank: Number(from[2]),
      bestYear: Number(from[1]),
      ...(tier.endsWith('*') ? { songsOnly: true } : {}),
      ...(notes.length ? { notes } : {}),
    })
  })
  return albums
}

/**
 * Put a run's albums into what the file already held: `{ albums, kept }`.
 *
 * `covered` is the set of "year#rank" chart places this run settled (found
 * an album for, or a reason there is none): for those, this run's answer
 * stands. So an old row loses exactly the places among them — a hit goes
 * when every place it is known by is gone, a row when no hit is left — and
 * nothing else: a hit from a year this run did not read, a place still
 * pending, and a hit whose place an older file never recorded all stay
 * (the last until a `--replace` run). What is left of an old row is joined
 * with this run's row for the same album: this run's year, collection and
 * notes; the hits of both, best place first; the best rank among the places
 * that stand. `kept` counts old rows this run had no row for.
 */
export function mergeCandidates(existing, fresh, covered) {
  const byKey = new Map(fresh.map((a) => [rowKey(a), a]))
  let kept = 0
  for (const old of existing) {
    const hits = []
    old.hits.forEach((hit, i) => {
      const known = old.places?.[i] ?? []
      const stand = known.filter((p) => !covered.has(p))
      if (known.length && !stand.length) return
      hits.push({ hit, places: stand })
    })
    if (!hits.length) continue
    const key = rowKey(old)
    const now = byKey.get(key)
    if (!now) kept++
    ;(now?.hits ?? []).forEach((hit, i) => {
      const places = now.places?.[i] ?? []
      const same = hits.find((h) => normalize(h.hit) === normalize(hit))
      if (!same) return void hits.push({ hit, places: [...places] })
      for (const p of places) if (!same.places.includes(p)) same.places.push(p)
    })
    for (const h of hits) h.places.sort(byPlace)
    // Best place first; a hit whose place is unknown keeps its turn after.
    const known = hits.filter((h) => h.places.length)
    known.sort((a, b) => byPlace(a.places[0], b.places[0]))
    const ordered = [...known, ...hits.filter((h) => !h.places.length)]
    const best = known.length ? placed(known[0].places[0]) : null
    byKey.set(key, {
      ...(now ?? old),
      hits: ordered.map((h) => h.hit),
      places: ordered.map((h) => h.places),
      bestRank: best?.rank ?? old.bestRank,
      bestYear: best?.year ?? old.bestYear,
    })
  }
  return { albums: [...byKey.values()], kept }
}

/**
 * What the candidates would do to the filtered dailies. One row per cell
 * that gets a candidate — a decade and genre, a whole decade (`genre` null)
 * or a whole genre (`decade` null):
 *
 *   have     easy albums there today        easy / medium   candidates
 *   then     easy albums with the easy candidates added
 *   artists  different artists behind `then`
 *   reaches  'single' | 'mixed' | null: a depth the cell lacks today and
 *            would have then (`need.single` / `need.mixed` easy albums, by
 *            `need.artists` artists)
 *
 * `existing` is the live catalogue: [{ artist (id), year, genre (iTunes
 * label), tier }]. `genreOf` is the app's own grouping (src/lib/filter.ts).
 */
export function cellReport(
  candidates,
  existing,
  { genreOf, genres, need, easy: rule = YEAR_END_EASY },
) {
  const order = genres ?? [
    ...new Set([
      ...existing.map((x) => genreOf(x.genre)),
      ...candidates.map((x) => genreOf(x.genre)),
    ]),
  ]
  const decadeOf = (year) => Math.floor(year / 10) * 10
  const cellsOf = (x) => {
    const d = decadeOf(x.year)
    const g = genreOf(x.genre)
    return [`${d}|`, `${d}|${g}`, `|${g}`]
  }
  const table = new Map()
  const at = (key) => {
    if (!table.has(key))
      table.set(key, {
        have: 0,
        easy: 0,
        medium: 0,
        before: new Set(),
        after: new Set(),
      })
    return table.get(key)
  }
  for (const x of existing) {
    if (x.tier !== 'easy') continue
    for (const key of cellsOf(x)) {
      const cell = at(key)
      cell.have++
      cell.before.add(x.artist)
      cell.after.add(x.artist)
    }
  }
  for (const c of candidates) {
    // A songs-only row is no album: it adds to no album count.
    if (c.songsOnly) continue
    const easy = tierOf(c, rule) === 'E'
    for (const key of cellsOf(c)) {
      const cell = at(key)
      if (easy) {
        cell.easy++
        cell.after.add(slug(c.artist))
      } else cell.medium++
    }
  }
  const deep = (albums, artists, min) =>
    albums >= min && artists >= need.artists
  const rows = []
  for (const [key, cell] of table) {
    if (cell.easy + cell.medium === 0) continue
    const [d, g] = key.split('|')
    const then = cell.have + cell.easy
    const newly = (min) =>
      !deep(cell.have, cell.before.size, min) &&
      deep(then, cell.after.size, min)
    rows.push({
      decade: d ? Number(d) : null,
      genre: g || null,
      have: cell.have,
      easy: cell.easy,
      medium: cell.medium,
      then,
      artists: cell.after.size,
      reaches: newly(need.single)
        ? 'single'
        : newly(need.mixed)
          ? 'mixed'
          : null,
    })
  }
  const rank = (g) => (g === null ? -1 : order.indexOf(g))
  return rows.sort(
    (a, b) =>
      (a.decade ?? Infinity) - (b.decade ?? Infinity) ||
      rank(a.genre) - rank(b.genre),
  )
}

const decadeLabel = (d) => (d < 2000 ? `${String(d).slice(2)}s` : `${d}s`)

/** The report as a Markdown table, with what the last column means. */
export function formatReport(rows, need) {
  const name = (r) =>
    r.decade === null
      ? `${r.genre} (all decades)`
      : r.genre === null
        ? `${decadeLabel(r.decade)} (all genres)`
        : `${decadeLabel(r.decade)} ${r.genre}`
  const reach = { single: need.single, mixed: need.mixed }
  return [
    '| cell | easy now | + easy | + medium | easy then | artists then | newly reaches |',
    '| --- | --: | --: | --: | --: | --: | --- |',
    ...rows.map(
      (r) =>
        `| ${name(r)} | ${r.have} | ${r.easy} | ${r.medium} | ${r.then} | ${r.artists} | ${
          r.reaches ? `${reach[r.reaches]} easy albums` : ''
        } |`,
    ),
    '',
    `Albums only, by at least ${need.artists} artists: ${need.single} easy albums give a filter its own Track List or Cover Story daily, ${need.mixed} is what the mixed games ask of each kind of question. The song games count songs and Cover Story cannot ask every album, so the build's own numbers decide: this is the estimate before one.`,
  ].join('\n')
}

/**
 * Is a run complete, and if not, what is missing — in plain sentences, for
 * the console and for the head of the output file alike:
 * `{ complete, lines, notes }` — `notes` are worth saying and do not make a
 * run incomplete.
 *
 *   years    [{ year, status, why, problems }] — status 'ok' (problems:
 *            readChart's), 'absent' (no such page), 'refused' (the request
 *            failed), 'uncached' (not asked: offline or the call limit),
 *            'error' (reading it threw)
 *   pending  [{ entry, why }] songs not looked up
 *   nothing  chart entries iTunes has nothing for: an empty answer to the
 *            search while it was answering other questions (a note)
 *   gone     [{ id, album }] albums a search named that the store no longer
 *            has (a note)
 *   blocked  hosts given up on, as the fetcher words it — and why the run
 *            itself gave up, if it did
 *   ending   'finished', 'running' (a checkpoint), 'interrupted (…)' or
 *            'crashed: …'
 */
export function runStatus({
  years,
  pending,
  nothing = [],
  gone = [],
  blocked,
  ending,
}) {
  const lines = []
  const notes = []
  if (ending === 'running')
    lines.push(
      'INCOMPLETE: written while the run was still going. If it is not running now, it was killed: run it again.',
    )
  else if (ending.startsWith('crashed'))
    lines.push(
      `INCOMPLETE: the run crashed (${ending.replace(/^crashed:\s*/, '')}). Run it again: what is cached is not asked twice.`,
    )
  else if (ending !== 'finished')
    lines.push(
      `INCOMPLETE: the run was ${ending} before it finished. Run it again: what is cached is not asked twice.`,
    )
  for (const stop of blocked) lines.push(`STOPPED ASKING: ${stop}.`)
  for (const y of years) {
    if (y.status === 'absent')
      lines.push(
        `CHART NOT READ, ${y.year}: Wikipedia has no such page (${y.why}).`,
      )
    else if (y.status === 'refused')
      lines.push(
        `CHART NOT READ, ${y.year}: the request was refused (${y.why}). Run it again later; see SEED_USER_AGENT in docs/DATA.md.`,
      )
    else if (y.status === 'uncached')
      lines.push(`CHART NOT READ, ${y.year}: not fetched (${y.why}).`)
    else if (y.status === 'error')
      lines.push(
        `CHART NOT READ, ${y.year}: reading it failed (${y.why}). That is a fault in the script: the other years are not affected.`,
      )
  }
  for (const y of years)
    if (y.status === 'ok' && y.problems?.length)
      lines.push(
        `CHART LOOKS WRONG, ${y.year}: ${y.problems.join('; ')}. Its songs may be missing below: check the page and the parser.`,
      )
  if (pending.length) {
    const tally = (keyOf) => {
      const count = new Map()
      for (const p of pending)
        count.set(keyOf(p), (count.get(keyOf(p)) ?? 0) + 1)
      return [...count].map(([k, n]) => `${k}: ${n}`).join(', ')
    }
    const why = tally((p) =>
      p.why.replace(/^.* looks blocked.*$/, 'host blocked'),
    )
    lines.push(
      `PENDING: ${pending.length} song${pending.length > 1 ? 's were' : ' was'} not looked up (${why}) — ` +
        `${tally((p) => p.entry.year)}. Run it again: only these are asked.`,
    )
  }
  if (nothing.length) {
    const count = new Map()
    for (const e of nothing) count.set(e.year, (count.get(e.year) ?? 0) + 1)
    const byYear = [...count].map(([y, n]) => `${y}: ${n}`).join(', ')
    notes.push(
      `ITUNES HAD NOTHING: ${nothing.length} song${nothing.length > 1 ? 's' : ''} got an empty answer to the search while iTunes was answering other questions — ${byYear}. They are no candidates, and are asked again on every run.`,
    )
  }
  if (gone.length)
    notes.push(
      `GONE FROM THE STORE: ${gone.length} album${gone.length > 1 ? 's' : ''} a search named ${gone.length > 1 ? 'have' : 'has'} no record on iTunes any more — ` +
        `${gone.map((g) => `${g.album} (itunes ${g.id})`).join(', ')}. The song went to the next album the search named, if there was one.`,
    )
  return {
    complete: ending === 'finished' && lines.length === 0,
    lines,
    notes,
  }
}
