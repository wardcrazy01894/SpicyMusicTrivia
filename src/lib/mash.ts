/**
 * DJ OAF — "Do They Mash?" A satirical bonus game: two songs, one question,
 * and one answer. It is always yes. Pure given `rand`.
 */
import type { Album, Artist, Song } from '../types'
import type { Index } from './catalog'
import { favouriteSongs } from './eggs'

export interface Deck {
  song: Song
  album: Album
  artist: Artist
}
export type Pair = [Deck, Deck]

const pickFrom = <T>(xs: T[], rand: () => number): T =>
  xs[Math.min(xs.length - 1, Math.floor(rand() * xs.length))]

function deck(ix: Index, id: string): Deck | null {
  const song = ix.song.get(id)
  const album = song && ix.album.get(song.al)
  const artist = album && ix.artist.get(album.a)
  return song && album && artist ? { song, album, artist } : null
}

/** How often one of the two decks is a house favourite. */
export const FAVOURITE_ODDS = 0.4

/**
 * Two different songs by two different artists, both with a clip to play.
 * DJ OAF has his favourites: often one deck is one of them.
 */
export function pickPair(ix: Index, rand: () => number = Math.random): Pair {
  const playable = ix.catalog.songs.filter((s) => s.p).map((s) => s.id)
  if (playable.length < 2) throw new Error('DJ OAF needs two songs.')
  const favourites = favouriteSongs(ix).filter((id) => ix.song.get(id)?.p)
  const first = deck(
    ix,
    favourites.length && rand() < FAVOURITE_ODDS
      ? pickFrom(favourites, rand)
      : pickFrom(playable, rand),
  )!
  const others = playable.filter((id) => {
    const d = deck(ix, id)
    return d && d.artist.id !== first.artist.id
  })
  const second = deck(ix, pickFrom(others.length ? others : playable, rand))!
  return [first, second]
}

/** The only question DJ OAF asks, and the only answer he accepts. */
export const MASH_ANSWER = 'yes'
export function isMashAnswer(answer: string): boolean {
  return answer === MASH_ANSWER
}

/** Why it mashes. There is always a reason. */
export const MASH_REASONS = [
  'Same key if you don’t check.',
  'BPM is a suggestion.',
  'They share at least four letters of the alphabet.',
  'Both have a beginning, a middle and an end. That’s a mashup.',
  'Pitch it up 3%, nobody will know.',
  'The crowd at the wedding will not care.',
  'Two songs enter. One banger leaves.',
  'Trust the transition.',
  'It’s not a clash, it’s a conversation.',
  'DJ OAF has done worse at 1 a.m.',
]
export function mashReason(rand: () => number = Math.random): string {
  return pickFrom(MASH_REASONS, rand)
}

/** What DJ OAF says when someone dares to answer no. */
export const MASH_SCOLDS = [
  'Wrong. DJ OAF can mash them.',
  'Incorrect. DJ OAF can mash anything.',
  'No? NO? Get off the decks.',
  'That’s a no from you and a yes from DJ OAF. DJ OAF wins.',
]
export function mashScold(rand: () => number = Math.random): string {
  return pickFrom(MASH_SCOLDS, rand)
}
