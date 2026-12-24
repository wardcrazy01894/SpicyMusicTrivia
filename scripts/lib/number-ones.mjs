/**
 * The charts scripts/seed-from-charts.mjs can read (`--chart`), and the
 * reader of the genre ones.
 *
 * The year-end Hot 100 is a list of a hundred songs a year. For the genre
 * charts — rock and alternative radio, whose hits mostly never crossed to
 * the Hot 100 — Wikipedia has no year-end lists, but it has every song that
 * reached NUMBER ONE, a page a decade. readNumberOnes turns such a page into
 * a year's entries in the shape readChart gives, so the run that follows
 * (which album, which record, the candidates file) is the same.
 *
 * No network, no file system — tested in number-ones.test.mjs.
 */
import { matchKey } from '../../src/lib/text.ts'
import {
  EASY_MIN_HITS,
  EASY_TOP_RANK,
  cells,
  chartPage,
  plainText,
  readChart,
} from './charts.mjs'

const tidy = (s) => s.replace(/\s+/g, ' ').trim()
const YEAR = /\b(?:19|20)\d{2}\b/

/**
 * A decade's list of number ones → `{ entries, problems }` for one year.
 *
 * `entries` is [{ year, rank, title, artist, weeks, top? }]: the songs that
 * FIRST reached number one in `year` (a song belongs to one year, however
 * long it stayed or however often it came back). `weeks` is all its weeks at
 * number one on the page; `top` marks the song the page daggers as
 * Billboard's number one of a whole year — often the year AFTER the one it
 * is filed under, so the mark moves no rank. `rank` orders the year: the
 * most weeks at the top, then the earliest — so rank 1 is the year's
 * longest-running number one, and `--top N` its N longest.
 *
 * Two layouts are read, told apart by their columns alone: song, artist,
 * "reached number one" (a full date), weeks; and issue date (no year: a
 * heading row gives it), song, artist, weeks. In the second, the page's
 * very first row, when it is dated in the first week of a decade, is the
 * song still at the top as the decade began: it is taken for the year
 * before, as the first layout dates it, and so is on one decade's page for
 * the years asked of it, not two. (A song that truly first got there that
 * week would be lost with it. None has, on the pages read in 2026-12.)
 *
 * `problems` is the sanity check, as readChart's: no table, no number one
 * for the year, rows dropped for an empty song, artist or year.
 */
export function readNumberOnes(wikitext, year) {
  const text = plainText(
    wikitext
      // A date and the year-end mark are templates plainText would drop.
      .replace(/\{\{\s*dts\s*\|([^{}]*)\}\}/gi, (_, body) =>
        body
          .split('|')
          .filter((a) => !/^[a-z ]+=/i.test(a.trim()))
          .join(' '),
      )
      .replace(/\{\{\s*dagger[^{}]*\}\}/gi, '†'),
  )
  const tables = text
    .split(/^\{\|/m)
    .slice(1)
    .map((t) => t.split(/^\|\}/m)[0])
  for (const table of tables) {
    const rows = table.split(/^\|-.*$/m).map(cells)
    const head = rows.findIndex(
      (r) =>
        r.some((c) => /^song/i.test(c.text)) &&
        r.some((c) => /^artist/i.test(c.text)),
    )
    if (head === -1) continue
    const header = rows[head].map((c) => c.text)
    const songAt = header.findIndex((h) => /^song/i.test(h))
    const artistAt = header.findIndex((h) => /^artist/i.test(h))
    const weeksAt = header.findIndex((h) => /^weeks/i.test(h))
    const dateAt = header.findIndex((h) => /reached|date/i.test(h))
    /** song → { year, title, artist, weeks, top, order } */
    const songs = new Map()
    const dropped = []
    /** Cells still spanning down from a row above, by column. */
    const spans = []
    let heading = null
    let first = true
    for (const row of rows.slice(head + 1)) {
      if (!row.length) continue
      if (row.length === 1 && /^(?:19|20)\d{2}$/.test(row[0].text)) {
        heading = Number(row[0].text)
        continue
      }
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
      const song = full[songAt]
      const title = tidy(
        /"([^"]+)"/.exec(song)?.[1] ?? song.replace(/[†↑]/g, ''),
      )
      const artist = tidy(full[artistAt])
      const dated = YEAR.exec(full[dateAt] ?? '')?.[0]
      const held =
        first &&
        heading !== null &&
        heading % 10 === 0 &&
        !dated &&
        /^January\s+[1-7]$/i.test(tidy(full[dateAt] ?? ''))
      first = false
      const at = Number(dated ?? (held ? heading - 1 : heading))
      const weeks = Number(/\d+/.exec(full[weeksAt] ?? '')?.[0] ?? 0)
      if (!title || !artist || !at) {
        dropped.push(title || artist || '?')
        continue
      }
      const key = `${matchKey(artist)}|${matchKey(title)}`
      const known = songs.get(key)
      if (known) {
        known.weeks += weeks
        known.top ||= song.includes('†')
      } else
        songs.set(key, {
          year: at,
          title,
          artist,
          weeks,
          top: song.includes('†'),
          order: songs.size,
        })
    }
    const entries = [...songs.values()]
      .filter((s) => s.year === year)
      .sort((a, b) => b.weeks - a.weeks || a.order - b.order)
      .map(({ order: _order, top, ...s }, i) => ({
        year: s.year,
        rank: i + 1,
        title: s.title,
        artist: s.artist,
        weeks: s.weeks,
        ...(top ? { top } : {}),
      }))
    const problems = []
    if (dropped.length)
      problems.push(
        `${dropped.length} row${dropped.length > 1 ? 's' : ''} dropped for an empty song, artist or year: ` +
          dropped
            .slice(0, 12)
            .map((d) => `"${d}"`)
            .join(', '),
      )
    else if (!entries.length) problems.push(`no number one found for ${year}`)
    return { entries, problems }
  }
  return {
    entries: [],
    problems: ['no table of number ones found on the page'],
  }
}

const decade = (year) => Math.floor(year / 10) * 10

/** A chart of number ones, a Wikipedia page a decade. */
function numberOnes(id, label, pages) {
  return {
    id,
    label,
    page: (year) => pages[decade(year)] ?? null,
    file: (year) => `charts/wikipedia-${id}-${decade(year)}s.json`,
    read: readNumberOnes,
    easy: { top: 1, minHits: Infinity },
  }
}

const rockPage = (d) =>
  `List of Billboard Mainstream Rock number-one songs of the ${d}s`

/**
 * The charts, by the name `--chart` takes. Each says where a year's list is
 * (`page`: the Wikipedia article, or null when it has none for that year),
 * where it is cached under data/raw/ (`file`), how the article is read
 * (`read`: wikitext, year → { entries, problems }) and which of its songs
 * make a candidate row easy (`easy`, for tierOf).
 *
 * A genre chart's ranks are its own: its candidates go to a file of their
 * own (data/candidates-<id>.psv), never into the year-end chart's, where
 * "2004#1" is another song.
 */
export const CHARTS = {
  hot100: {
    id: 'hot100',
    label: 'Year-end charts',
    page: chartPage,
    file: (year) => `charts/wikipedia-${year}.json`,
    read: readChart,
    easy: { top: EASY_TOP_RANK, minHits: EASY_MIN_HITS },
  },
  // Billboard's alternative radio chart, under the three names it has had.
  alternative: numberOnes('alternative', 'Alternative number ones', {
    1990: 'List of Billboard Modern Rock Tracks number ones of the 1990s',
    2000: 'List of Billboard Modern Rock Tracks number ones of the 2000s',
    2010: 'List of Billboard Alternative Songs number ones of the 2010s',
    2020: 'List of Billboard Alternative Airplay number ones of the 2020s',
  }),
  rock: numberOnes('rock', 'Mainstream Rock number ones', {
    1990: rockPage(1990),
    2000: rockPage(2000),
    2010: rockPage(2010),
    2020: rockPage(2020),
  }),
}

/** The chart `--chart NAME` asks for (none named: the year-end Hot 100). */
export function chartNamed(name = 'hot100') {
  return Object.hasOwn(CHARTS, name) ? CHARTS[name] : undefined
}
