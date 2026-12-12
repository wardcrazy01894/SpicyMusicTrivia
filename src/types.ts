export type Tier = 'easy' | 'medium' | 'hard'

/** One row of `artists` in public/catalog.json (short keys keep it small). */
export interface Artist {
  id: string
  /** Display name. */
  n: string
}

/** One row of `albums`. */
export interface Album {
  /** "al" + the iTunes collection id. */
  id: string
  /** Title. */
  n: string
  /** Artist id. */
  a: string
  /** Release year. */
  y: number
  /** Genre, as iTunes files it. */
  g: string
  t: Tier
  /**
   * 1: easy within its decade — a hit of its time that is no household name
   * today. `t` is its tier everywhere else (medium); a daily for decades
   * the player picked counts it as easy (src/lib/daily.ts).
   */
  de?: 1
  /**
   * 1: easy within its genre — known to anyone who picks that genre, no
   * household name beyond it (worship songs). Medium by tier; a daily for
   * genres the player picked counts it as easy.
   */
  ge?: 1
  /**
   * 1: a songs-only record — whatever carries a hit that has no album to
   * be matched to (a single, a soundtrack, a compilation, a reissue). Its
   * songs are asked in the song games; it is never asked as an album
   * (Track List, Cover Story), suggested as one or offered as a wrong
   * answer, and `tr` holds its hits only.
   */
  so?: 1
  /** Artwork URL without "https://" and without the "/<n>x<n>bb.jpg" size. */
  art: string
  /** Track names, in order. */
  tr: string[]
  /** Indexes into `tr` of the hits (hidden first in the track-list mode). */
  h: number[]
}

/** One row of `songs`: a hit, asked in the clip and lyric modes. */
export interface Song {
  /** "s" + the iTunes track id. */
  id: string
  n: string
  /** Album id. */
  al: string
  /** 30-second preview URL, without the common prefix (PREVIEW_PREFIX). */
  p?: string
  /** LRCLIB record id of its lyrics (fetched at play time, never stored). */
  ly?: number
  /** Which lyric modes it can be asked in: 'f' finish, 'o' who sang it. */
  lm?: string
  /**
   * Its own rating in the song games, when it is not its album's (a lesser
   * single on a famous album; a famous song on a lesser record). With `t`
   * the song speaks for itself entirely: `de` and `ge` are its own too, and
   * absent means no. Without `t` the album's `t`, `de` and `ge` apply.
   */
  t?: Tier
  de?: 1
  ge?: 1
}

export interface Catalog {
  artists: Artist[]
  albums: Album[]
  songs: Song[]
}

/**
 * A kind of question:
 *   tracks  the track list            → name the album
 *   cover   the album's cover, pixelated → name the artist
 *   clip    a few seconds of a song   → name the song
 *   finish  a lyric with a gap        → type the missing words
 *   lyric   the opening lines         → name the artist
 *   whose   the track list            → name the artist
 *   year    a song's title and artist → name the year it came out
 *
 * KINDS is the one-of-each plan of the decade games (and of the Mixtape
 * until it was shuffled), so it stays these five: adding to it would
 * re-roll every one of those dailies. "Whose Album?" (whose) and "What
 * Year?" (year) have games of their own and are in ALL_KINDS — the pools,
 * the index.
 *
 * MIX_KINDS is what the Mixtape picks its five from, from
 * MIX_SHUFFLE_START_DATE_KEY (src/lib/daily.ts): a Needle Drop always, and
 * four of the other six. It decides those days' puzzles: a new kind does
 * NOT join it by being added to ALL_KINDS, and adding one needs a start
 * date of its own.
 */
export type Kind =
  'tracks' | 'cover' | 'clip' | 'finish' | 'lyric' | 'whose' | 'year'
export const KINDS: Kind[] = ['tracks', 'cover', 'clip', 'finish', 'lyric']
export const ALL_KINDS: Kind[] = [...KINDS, 'whose', 'year']
export const MIX_KINDS: readonly Kind[] = [
  'tracks',
  'cover',
  'clip',
  'finish',
  'lyric',
  'whose',
  'year',
]

/**
 * An era: the five stretches of time the decade games are played over. The
 * 60s share a bucket with the 70s, and the 2020s with the 2010s, so that
 * every era has enough household-name albums to draw a daily from.
 */
export type Era = 'classic' | '80s' | '90s' | '00s' | 'now'
export const ERAS: Era[] = ['classic', '80s', '90s', '00s', 'now']
export const ERA_LABEL: Record<Era, string> = {
  classic: '60s & 70s',
  '80s': 'The 80s',
  '90s': 'The 90s',
  '00s': 'The 2000s',
  now: '2010s & 20s',
}
export function eraOf(year: number): Era {
  if (year < 1980) return 'classic'
  if (year < 1990) return '80s'
  if (year < 2000) return '90s'
  if (year < 2010) return '00s'
  return 'now'
}

/**
 * A game: the Mixtape (five questions of five kinds), five of one kind, or one
 * of the two decade games — the Time Machine (one question per era, oldest
 * first) and Decade Roulette (five spins of the wheel). The id keys
 * everything a daily owns — its save, streak and leaderboard (the worker's
 * BOARDS) — so NEVER rename one. New games go at the END of MODES: a day's
 * games are drawn in this order, so appending never changes the others.
 */
export type Mode = 'mix' | Kind | 'eras' | 'spin'
export const MODES: Mode[] = ['mix', ...KINDS, 'eras', 'spin', 'whose', 'year']
/** The games whose five questions are of five different kinds. */
export const isMixed = (mode: Mode): mode is 'mix' | 'eras' | 'spin' =>
  mode === 'mix' || mode === 'eras' || mode === 'spin'

export function isMode(s: unknown): s is Mode {
  return typeof s === 'string' && (MODES as string[]).includes(s)
}

export const MODE_LABEL: Record<Mode, string> = {
  mix: 'Daily Mixtape',
  tracks: 'Track List',
  cover: 'Cover Story',
  clip: 'Needle Drop',
  finish: 'Finish the Lyric',
  lyric: 'Who Sang It?',
  eras: 'Time Machine',
  spin: 'Decade Roulette',
  whose: 'Whose Album?',
  year: 'What Year?',
}
export const MODE_EMOJI: Record<Mode, string> = {
  mix: '📼',
  tracks: '💿',
  cover: '🖼️',
  clip: '🎧',
  finish: '🎤',
  lyric: '✍️',
  eras: '⏳',
  spin: '🎰',
  whose: '📀',
  year: '📅',
}
export const MODE_BLURB: Record<Mode, string> = {
  mix: 'Five different games a day: a clip always, the rest a surprise.',
  tracks: 'Here’s the track list. Name the album.',
  cover: 'A pixelated album cover, and nothing else. Name the artist.',
  clip: 'A couple of seconds of a song. Name that tune.',
  finish: 'The line stops short. Type how it ends.',
  lyric: 'The opening lines. Who’s singing?',
  eras: 'Five questions, five eras: start in the 60s and ride to today.',
  spin: 'Spin the wheel. Wherever it stops, that’s your decade.',
  whose: 'Here’s the track list. Name the artist.',
  year: 'Here’s a song, and its clip. What year did it come out?',
}

/**
 * The attribution Apple's Search API terms ask for wherever a song preview
 * is played ("provided courtesy of iTunes").
 */
export const PREVIEW_COURTESY = 'Song previews provided courtesy of iTunes.'

/** Where a hotlinked iTunes preview lives (Song.p is the rest). */
export const PREVIEW_PREFIX =
  'https://audio-ssl.itunes.apple.com/itunes-assets/'
