/**
 * What a lineup key turns into: the question, its hints, its accepted answers
 * and its four multiple-choice options. Pure — everything is derived from the
 * catalogue (and, for "Finish the lyric", from the lyrics once fetched), so a
 * saved game only has to remember keys.
 */
import type { Album, Artist, Kind, Song } from '../types'
import type { Index } from './catalog'
import { hashString } from './daily'
import { type Finish, isLyricAnswer } from './lyrics'
import { matchKey } from './text'

export interface Question {
  key: string
  kind: Kind
  album: Album
  artist: Artist
  /** The song, for the clip and lyric kinds. */
  song?: Song
  /** The right answer as shown in the reveal ('' for finish until lyrics load). */
  answer: string
  /** matchKeys that count as right. */
  accept: string[]
  /** The options for the last stage: four (three years for What Year?;
   *  none for finish until its lyrics load). */
  choices: string[]
  /** What Year?: the ten-, five- and three-year windows its hints narrow
   *  to, each `[first, last]` (yearWindows). */
  windows?: YearWindow[]
}

/** A run of years, first and last included. */
export type YearWindow = [number, number]

/** Which autocomplete list a kind's answer box uses (null: free text). */
export const ANSWER_LIST: Record<
  Kind,
  'albumTitles' | 'artistNames' | 'songTitles' | null
> = {
  tracks: 'albumTitles',
  cover: 'artistNames',
  clip: 'songTitles',
  finish: null,
  lyric: 'artistNames',
  whose: 'artistNames',
  year: null,
}

export const PROMPT: Record<Kind, string> = {
  tracks: 'Which album is this?',
  cover: 'Who made this album?',
  clip: 'What song is this?',
  finish: 'How does the line end?',
  lyric: 'Who sang it?',
  whose: 'Whose album is this?',
  year: 'What year did it come out?',
}

export const PLACEHOLDER: Record<Kind, string> = {
  tracks: 'Type an album…',
  cover: 'Type an artist…',
  clip: 'Type a song title…',
  finish: 'Type the missing words…',
  lyric: 'Type an artist…',
  whose: 'Type an artist…',
  year: 'Type a year…',
}

/** The button that buys the next hint, by kind and current stage. */
export const NEXT_HINT: Record<Kind, [string, string, string]> = {
  tracks: ['Show the hits', 'Show the artist', 'Show 4 choices'],
  cover: ['Sharpen it + year', 'Sharpen it + songs', 'Show 4 choices'],
  clip: ['Play 6 seconds', 'Play 15 + the artist', 'Show 4 choices'],
  finish: ['Show the artist', 'Show the song', 'Show 4 choices'],
  lyric: ['Show two more lines', 'Show the song', 'Show 4 choices'],
  whose: ['Show the hits', 'Show the album', 'Show 4 choices'],
  year: [
    'Narrow it to 10 years',
    'Narrow it to 5 years',
    'Narrow it to 3 years',
  ],
}

/** How many years wide What Year?'s window is after each hint. */
export const YEAR_SPANS = [10, 5, 3] as const

/**
 * What Year?'s hints: a ten-year window, a five-year one inside it and a
 * three-year one inside that (the last stage's three choices), each holding
 * the year.
 *
 * Where the windows fall must say nothing about where the year is in them:
 *   - the ten: the year is at any of its ten places, as the question's key
 *     decides (the same for everyone);
 *   - the five: the half of the ten the year is in — so, seeing both, the
 *     year is as likely at any of the five. (Any other way of placing a
 *     five inside the ten leans the year to its middle: summing offsets,
 *     the first way this was written, made the middle three times as
 *     likely as an end.)
 *   - the three: the first or the last three of the five, whichever holds
 *     the year (the key decides for the middle year, which both hold).
 *     Three cannot be cut evenly out of five; this is the flattest there
 *     is — the shared year is half as likely as the other two.
 *
 * None reaches past `newest` (the newest year in the catalogue): a window
 * running into years that have not happened would give those away, so it
 * slides back and keeps its width.
 *
 * Part of the puzzle, like a question's choices: never change it casually.
 */
export function yearWindows(
  key: string,
  year: number,
  newest: number,
): YearWindow[] {
  const [TEN, FIVE, THREE] = YEAR_SPANS
  const inTen = hashString(`${key}|ten`) % TEN
  const ten = year - inTen
  const five = ten + (inTen < FIVE ? 0 : FIVE)
  const inFive = year - five
  const last = FIVE - THREE
  const three =
    five +
    (inFive < last
      ? 0
      : inFive >= THREE
        ? last
        : hashString(`${key}|three`) % 2 === 0
          ? 0
          : last)
  return [
    [ten, TEN],
    [five, FIVE],
    [three, THREE],
  ].map(([lo, span]): YearWindow => {
    const over = Math.max(0, lo + span - 1 - newest)
    return [lo - over, lo - over + span - 1]
  })
}

/** The newest release year in a catalogue (worked out once per index). */
const newestYears = new WeakMap<Index, number>()
function newestYear(ix: Index): number {
  let y = newestYears.get(ix)
  if (y === undefined) {
    y = ix.catalog.albums.reduce((max, al) => Math.max(max, al.y), 0)
    newestYears.set(ix, y)
  }
  return y
}

/** Seconds of the clip you may hear at each stage. */
export const CLIP_SECONDS = [2, 6, 15, 30] as const
/** Pixels (per side) of cover art fetched at each stage, then blown up. */
export const COVER_PIXELS = [16, 32, 72, 300] as const

/** Deterministic order for a question's options (a reload can't reshuffle). */
function ordered(key: string, options: string[]): string[] {
  return [...options].sort(
    (a, b) =>
      hashString(`${key}|${a}`) - hashString(`${key}|${b}`) || (a < b ? -1 : 1),
  )
}

/**
 * Three believable wrong answers: labels of other albums, nearest first —
 * same genre, then close in time — with the day's hash breaking ties.
 *
 * Nearness comes in buckets (eight years wide, another genre a hundred
 * years away), shuffled inside by the hash, so the options differ per
 * question instead of always being the same neighbours. Only the nearest
 * buckets are ever looked into: three answers are nearly always found in
 * the first, and labelling, hashing and sorting the whole catalogue for
 * each question made the dataset guard (every question of the real
 * catalogue) too slow to deploy on (2026-12-04). The answers are exactly
 * those of sorting everything by (bucket, hash, label): question.test.ts
 * pins them.
 */
function decoys(
  ix: Index,
  key: string,
  album: Album,
  right: string,
  label: (a: Album) => string[],
): string[] {
  const buckets = new Map<number, Album[]>()
  for (const other of ix.catalog.albums) {
    // A songs-only record is never an album (or its artist) to choose from.
    if (other.id === album.id || other.so === 1) continue
    const distance =
      (other.g === album.g ? 0 : 100) + Math.abs(other.y - album.y)
    const bucket = Math.floor(distance / 8)
    const list = buckets.get(bucket)
    if (list) list.push(other)
    else buckets.set(bucket, [other])
  }
  const taken = new Set([matchKey(right)])
  const out: string[] = []
  for (const bucket of [...buckets.keys()].sort((a, b) => a - b)) {
    const scored: { label: string; score: number }[] = []
    for (const other of buckets.get(bucket)!)
      for (const l of label(other))
        scored.push({ label: l, score: hashString(`${key}|${l}`) })
    scored.sort((a, b) => a.score - b.score || (a.label < b.label ? -1 : 1))
    for (const s of scored) {
      const k = matchKey(s.label)
      if (taken.has(k)) continue
      taken.add(k)
      out.push(s.label)
      if (out.length === 3) return out
    }
  }
  return out
}

/** The question behind a lineup key, or null if the catalogue lost it. */
export function buildQuestion(ix: Index, key: string): Question | null {
  const item = ix.item.get(key)
  if (!item) return null
  const { kind } = item
  const song =
    kind === 'tracks' || kind === 'cover' || kind === 'whose'
      ? undefined
      : ix.song.get(item.id)
  const album = ix.album.get(song ? song.al : item.id)
  const artist = album && ix.artist.get(album.a)
  if (!album || !artist) return null
  const base = { key, kind, album, artist, song }
  const artistOf = (a: Album) => {
    const by = ix.artist.get(a.a)
    return by ? [by.n] : []
  }

  if (kind === 'tracks') {
    const bare = album.n.replace(/\s*\([^)]*\)\s*$/, '')
    return {
      ...base,
      answer: album.n,
      accept: [...new Set([matchKey(album.n), matchKey(bare)])],
      choices: ordered(key, [
        album.n,
        ...decoys(ix, key, album, album.n, (a) =>
          // Never offer another album by the same artist once the artist
          // hint is out — it would be a coin flip, not a clue.
          a.a === album.a ? [] : [a.n],
        ),
      ]),
    }
  }
  if (kind === 'cover' || kind === 'lyric' || kind === 'whose')
    return {
      ...base,
      answer: artist.n,
      accept: [matchKey(artist.n)],
      choices: ordered(key, [
        artist.n,
        ...decoys(ix, key, album, artist.n, artistOf),
      ]),
    }
  if (!song) return null
  if (kind === 'year') {
    const windows = yearWindows(key, album.y, newestYear(ix))
    const [first, last] = windows[windows.length - 1]
    return {
      ...base,
      answer: String(album.y),
      accept: [matchKey(String(album.y))],
      // The three years left, in order: a shuffle would only hide the window.
      choices: Array.from({ length: last - first + 1 }, (_, i) =>
        String(first + i),
      ),
      windows,
    }
  }
  if (kind === 'clip')
    return {
      ...base,
      answer: song.n,
      accept: [matchKey(song.n)],
      choices: ordered(key, [
        song.n,
        ...decoys(ix, key, album, song.n, (a) => a.h.map((i) => a.tr[i])),
      ]),
    }
  // finish: the answer lives in the lyrics (withFinish).
  return { ...base, answer: '', accept: [], choices: [] }
}

/** A "Finish the lyric" question once its lyrics have been picked. */
export function withFinish(q: Question, finish: Finish): Question {
  return {
    ...q,
    answer: finish.answer,
    accept: [matchKey(finish.answer)],
    choices: ordered(q.key, [finish.answer, ...finish.decoys]),
  }
}

/**
 * Is this entry right? A TYPED lyric ending gets a little slack (a typo, or
 * more of the line than was asked). A tapped choice never does: the wrong
 * options come from the same song and may be one letter away.
 */
export function isRight(q: Question, entered: string, tapped = false): boolean {
  if (q.kind === 'finish' && !tapped) return isLyricAnswer(entered, q.answer)
  return q.accept.includes(matchKey(entered))
}

/** One line naming what the question was about (results recap). */
export function recapLabel(q: Question): string {
  return q.song
    ? `“${q.song.n}” — ${q.artist.n}`
    : `${q.album.n} — ${q.artist.n}`
}
