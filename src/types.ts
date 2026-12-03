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
}

export interface Catalog {
  artists: Artist[]
  albums: Album[]
  songs: Song[]
}

/**
 * A kind of question:
 *   tracks  the track list            → name the album
 *   cover   the album, cover pixelated → name the artist
 *   clip    a few seconds of a song   → name the song
 *   finish  a lyric with a gap        → type the missing words
 *   lyric   the opening lines         → name the artist
 */
export type Kind = 'tracks' | 'cover' | 'clip' | 'finish' | 'lyric'
export const KINDS: Kind[] = ['tracks', 'cover', 'clip', 'finish', 'lyric']

/**
 * A game: the Mixtape (one question of each kind) or five of one kind. The
 * id keys everything a daily owns — its save, streak and leaderboard (the
 * worker's BOARDS) — so NEVER rename one.
 */
export type Mode = 'mix' | Kind
export const MODES: Mode[] = ['mix', ...KINDS]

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
}
export const MODE_EMOJI: Record<Mode, string> = {
  mix: '📼',
  tracks: '💿',
  cover: '🖼️',
  clip: '🎧',
  finish: '🎤',
  lyric: '✍️',
}
export const MODE_BLURB: Record<Mode, string> = {
  mix: 'One of everything: an album, a cover, a clip and two lyrics.',
  tracks: 'Here’s the track list. Name the album.',
  cover: 'A pixelated cover and a title. Name the artist.',
  clip: 'A couple of seconds of a song. Name that tune.',
  finish: 'The line stops short. Type how it ends.',
  lyric: 'The opening lines. Who’s singing?',
}

/** Where a hotlinked iTunes preview lives (Song.p is the rest). */
export const PREVIEW_PREFIX =
  'https://audio-ssl.itunes.apple.com/itunes-assets/'
