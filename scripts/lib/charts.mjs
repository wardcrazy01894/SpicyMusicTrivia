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

/**
 * The tier rule. An album is easy (E) when one of its songs finished its
 * year in the top EASY_TOP_RANK of the year-end chart, or when at least
 * EASY_MIN_HITS of its songs made a year-end chart at all; otherwise medium
 * (M). A chart never makes an album hard: every candidate had a hit.
 */
export const EASY_TOP_RANK = 10
export const EASY_MIN_HITS = 2
/** Fewer tracks than this is a single or an EP, not an album (as the build). */
export const MIN_TRACKS = 5

/** The Wikipedia article that lists a year's year-end chart. */
export function chartPage(year) {
  return `Billboard Year-End Hot 100 singles of ${year}`
}

/** "{{sortname|A|B}}" → "A B"; a wrapper → what it wraps; the rest vanish. */
function template(body) {
  const [name, ...args] = body.split('|').map((s) => s.trim())
  const plain = args.filter((a) => !/^[a-z0-9_ ]+=/i.test(a))
  switch (name.toLowerCase()) {
    case 'sortname':
      return plain.slice(0, 2).join(' ')
    case "'":
      return "'"
    case "'s":
      return "'s"
    case 'nowrap':
    case 'center':
    case 'small':
    case 'abbr':
    case 'lang':
    case 'nobr':
      return plain[name.toLowerCase() === 'lang' ? 1 : 0] ?? ''
    default:
      return ''
  }
}

/** Wikitext without references, templates, links and emphasis. */
function plainText(wikitext) {
  let s = wikitext
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
  // Innermost templates first, until none are left.
  for (let i = 0; i < 20 && /\{\{[^{}]*\}\}/.test(s); i++)
    s = s.replace(/\{\{([^{}]*)\}\}/g, (_, body) => template(body))
  return s
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/'{2,}/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[“”]/g, '"')
}

const tidy = (s) => s.replace(/\s+/g, ' ').trim()

/** One table row → its cells: { text, rowspan }. */
function cells(row) {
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

/**
 * A year-end chart article → [{ year, rank, title, artist }], in chart
 * order. Reads the first table that has a "Title" and an "Artist" column and
 * nothing else on the page. A double A-side ("A" / "B") gives two entries
 * with the same rank.
 */
export function parseChart(wikitext, year) {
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
    const rankAt = Math.max(
      0,
      header.findIndex((h) => /^(no\.?|№|#|rank|pos)/i.test(h)),
    )
    const entries = []
    /** Cells still spanning down from a row above, by column. */
    const spans = []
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
      const rank = Number(/\d+/.exec(full[rankAt])?.[0])
      const artist = tidy(full[artistAt])
      if (!rank || !artist) continue
      const quoted = [...full[titleAt].matchAll(/"([^"]+)"/g)].map((m) => m[1])
      for (const title of quoted.length ? quoted : [full[titleAt]])
        if (tidy(title))
          entries.push({ year, rank, title: tidy(title), artist })
    }
    return entries
  }
  return []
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

const artistKey = (name) => matchKey(leadArtist(name)).replace(/^the /, '')
/** Whole words of `inner` appear, in order and together, in `outer`. */
const hasWords = (outer, inner) =>
  inner !== '' && ` ${outer} `.includes(` ${inner} `)

/**
 * Is an iTunes artist name the act a credit names? The same name, one of a
 * joint credit ("A and B" ↔ "A"), or the act under a longer name ("A" ↔
 * "A & The Band"). Whole words only: "Yes" is not "Yesterday's Men".
 */
function sameAct(credit, itunesName) {
  const lead = artistKey(credit)
  const whole = matchKey(credit).replace(/^the /, '')
  const theirs = artistKey(itunesName)
  return hasWords(whole, theirs) || hasWords(theirs, lead)
}

/** The same song title, give or take edition noise and a subtitle. */
function sameTitle(a, b) {
  const x = cleanName(a)
  const y = cleanName(b)
  return (
    normalize(x) === normalize(y) || matchKey(bare(x)) === matchKey(bare(y))
  )
}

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
const REASONS = ['soundtrack', 'single', 'compilation', 'live or tribute']

/**
 * The albums a charting song could be on, among the results of an iTunes
 * song search, the likeliest studio album first: `{ albums }`, and
 * `skip: reason` when there are none.
 *
 * Never a compilation, a various-artists set, a live set, a tribute or
 * karaoke record, a single or an EP; a soundtrack only with
 * `soundtracks: true`, and then only one credited to the artist. Among what
 * is left: the plain edition before a deluxe one, the original before a
 * bleeped copy or a later re-release, then the shorter record (a studio
 * album runs shorter than the career-spanning set its name does not give
 * away). The names cannot settle it alone: see vetAlbum.
 */
export function rankAlbums(entry, results, { soundtracks = false } = {}) {
  const turnedDown = new Set()
  const scored = []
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
    else if (VARIOUS.test(albumArtist) || !sameAct(entry.artist, albumArtist))
      reason = 'compilation'
    else if (COMPILATION.test(name) && !SOUNDTRACK.test(name))
      reason = 'compilation'
    if (
      !reason &&
      (/-\s*(single|ep)\s*$/i.test(name) || (r.trackCount ?? 0) < MIN_TRACKS)
    )
      reason = 'single'
    if (reason) {
      turnedDown.add(reason)
      continue
    }
    const released = Number(String(r.releaseDate ?? '').slice(0, 4)) || null
    let score = 0
    if (cleanName(name) !== name.trim()) score += 10
    if (r.collectionExplicitness === 'cleaned') score += 40
    if (normalize(cleanName(r.trackName)) !== normalize(cleanName(entry.title)))
      score += 5
    if (artistKey(r.artistName) !== artistKey(entry.artist)) score += 8
    if (released && released > entry.year) score += 15
    scored.push({ r, score, released, albumArtist })
  }
  if (!scored.length)
    return {
      albums: [],
      skip: REASONS.find((x) => turnedDown.has(x)) ?? 'not found',
    }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      (a.r.trackCount ?? 0) - (b.r.trackCount ?? 0) ||
      a.r.collectionId - b.r.collectionId,
  )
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
  return { albums }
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
 */
export function vetAlbum(entry, lookupResults) {
  const no = (reason) => ({ ok: false, reason })
  const head = lookupResults.find((r) => r.wrapperType === 'collection')
  const tracks = lookupResults.filter(
    (r) => r.wrapperType === 'track' && r.kind === 'song',
  )
  if (!head || !tracks.some((t) => sameTitle(t.trackName ?? '', entry.title)))
    return no('not found')
  if (tracks.length < MIN_TRACKS) return no('single')
  const yearOf = (r) => Number(String(r.releaseDate ?? '').slice(0, 4)) || null
  const year = yearOf(head)
  if (year && year > entry.year) return no('reissue')
  const years = tracks.map(yearOf).filter(Boolean)
  const count = new Map()
  for (const y of years) count.set(y, (count.get(y) ?? 0) + 1)
  const common = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]
  const near = years.filter((y) => Math.abs(y - common) <= 1).length
  if (years.length && near / years.length < STUDIO_SHARE)
    return no('compilation')
  return { ok: true, year: year ?? Math.min(common ?? entry.year, entry.year) }
}

const albumKey = (a) => `${artistKey(a.artist)}|${matchKey(bare(a.album))}`

/**
 * [{ entry, album }] (a chart entry and what pickAlbum chose for it) →
 * albums, each with its charting songs best rank first. Two editions of an
 * album are one album; a song that charted in two years counts once.
 */
export function groupAlbums(picks) {
  const byKey = new Map()
  const ordered = [...picks].sort(
    (a, b) => a.entry.rank - b.entry.rank || a.entry.year - b.entry.year,
  )
  for (const { entry, album } of ordered) {
    const key = albumKey(album)
    let group = byKey.get(key)
    if (!group) {
      const { track: _track, ...rest } = album
      group = { ...rest, hits: [], bestRank: entry.rank, bestYear: entry.year }
      byKey.set(key, group)
    }
    group.year = Math.min(group.year, album.year)
    if (!group.hits.some((h) => normalize(h) === normalize(album.track)))
      group.hits.push(album.track)
  }
  return [...byKey.values()]
}

/** 'E' or 'M', by the rule at the top of this file. */
export function tierOf(album) {
  return album.bestRank <= EASY_TOP_RANK || album.hits.length >= EASY_MIN_HITS
    ? 'E'
    : 'M'
}

/** Split albums into those the seed lacks and those it already has. */
export function dropKnown(albums, seedRows) {
  const fresh = []
  const known = []
  for (const album of albums) {
    const title = matchKey(bare(album.album))
    const there = seedRows.some(
      (row) =>
        matchKey(bare(row.album)) === title &&
        (sameAct(row.artist, album.artist) ||
          sameAct(album.artist, row.artist)),
    )
    ;(there ? known : fresh).push(album)
  }
  return { fresh, known }
}

/** A value that cannot break the row: no field or hit separators. */
const field = (s) => tidy(s.replace(/\|/g, '/'))

/**
 * Candidate rows in the seed's format, oldest first, under `header` (comment
 * lines). After the hits comes one more field the seed parser ignores: where
 * the row comes from (the best year-end rank, how many songs charted, the
 * iTunes collection it was matched to).
 */
export function formatCandidates(albums, header = []) {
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
        tierOf(a),
        field(a.artist),
        field(a.album),
        a.year,
        hits.join('; '),
        `# ${a.bestYear} #${a.bestRank}${more}; itunes ${a.collectionId}`,
      ].join('|')
    })
  return [...header.map((h) => `# ${h}`), ...rows].join('\n') + '\n'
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
export function cellReport(candidates, existing, { genreOf, genres, need }) {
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
    const easy = tierOf(c) === 'E'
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
