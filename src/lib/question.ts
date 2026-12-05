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
  /** Four options for the last stage (empty for finish until lyrics load). */
  choices: string[]
}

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
}

export const PROMPT: Record<Kind, string> = {
  tracks: 'Which album is this?',
  cover: 'Who made this album?',
  clip: 'What song is this?',
  finish: 'How does the line end?',
  lyric: 'Who sang it?',
  whose: 'Whose album is this?',
}

export const PLACEHOLDER: Record<Kind, string> = {
  tracks: 'Type an album…',
  cover: 'Type an artist…',
  clip: 'Type a song title…',
  finish: 'Type the missing words…',
  lyric: 'Type an artist…',
  whose: 'Type an artist…',
}

/** The button that buys the next hint, by kind and current stage. */
export const NEXT_HINT: Record<Kind, [string, string, string]> = {
  tracks: ['Show the hits', 'Show the artist', 'Show 4 choices'],
  cover: ['Sharpen it + year', 'Sharpen it + songs', 'Show 4 choices'],
  clip: ['Play 6 seconds', 'Play 15 + the artist', 'Show 4 choices'],
  finish: ['Show the artist', 'Show the song', 'Show 4 choices'],
  lyric: ['Show two more lines', 'Show the song', 'Show 4 choices'],
  whose: ['Show the hits', 'Show the album', 'Show 4 choices'],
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
