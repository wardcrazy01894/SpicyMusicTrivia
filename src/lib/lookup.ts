/**
 * "Is it in the game?" — look an album or artist up in the catalogue, and
 * decide whether what was typed can be sent as a request. Pure.
 *
 * A hit says only that an album is in the catalogue: never its tier, nor
 * which game or day it is asked on — that would spoil a daily.
 */
import type { Index } from './catalog'
import { searchNames } from './search'
import { matchKey, normalize } from './text'

/** An album in the catalogue, as the search lists it. */
export interface AlbumHit {
  id: string
  title: string
  artist: string
  year: number
}

/** "Album — Artist (year)". */
export function hitLabel(hit: AlbumHit): string {
  return `${hit.title} — ${hit.artist} (${hit.year})`
}

/**
 * Albums matching `query`, best first:
 *  1. the title matches (ranked as the answer box ranks it — `searchNames`),
 *  2. the artist matches: all their albums, oldest first,
 *  3. every word typed starts a word of "title artist" — so "album artist"
 *     typed together, in either order, is found too.
 * Each album once. Empty query → [].
 */
export function searchAlbums(ix: Index, query: string): AlbumHit[] {
  const words = normalize(query).split(' ').filter(Boolean)
  if (words.length === 0) return []
  const rank = (names: string[]) =>
    new Map(searchNames(names, query, Infinity).map((n, i) => [matchKey(n), i]))
  const byTitle = rank(ix.albumTitles)
  const byArtist = rank(ix.artistNames)

  const found: { hit: AlbumHit; tier: number; at: number }[] = []
  for (const al of ix.catalog.albums) {
    const by = ix.artist.get(al.a)
    // A songs-only record is not an album that is "in the game".
    if (!by || al.so === 1) continue
    const title = byTitle.get(matchKey(al.n))
    const artist = byArtist.get(matchKey(by.n))
    let tier: number
    let at = 0
    if (title !== undefined) [tier, at] = [0, title]
    else if (artist !== undefined) [tier, at] = [1, artist]
    else {
      const have = normalize(`${al.n} ${by.n}`).split(' ')
      if (!words.every((w) => have.some((h) => h.startsWith(w)))) continue
      tier = 2
    }
    found.push({
      hit: { id: al.id, title: al.n, artist: by.n, year: al.y },
      tier,
      at,
    })
  }
  return found
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        a.at - b.at ||
        a.hit.year - b.hit.year ||
        a.hit.title.localeCompare(b.hit.title, 'en', { sensitivity: 'base' }),
    )
    .map((f) => f.hit)
}

/** Fewest characters worth sending ("U2" is a real request; "q" is not). */
export const MIN_REQUEST_CHARS = 2
/** Most the search box takes — far under the worker's own cap. */
export const MAX_REQUEST_CHARS = 100

/** The typed text as a request names it: no quotes, single spaces. */
const requestName = (text: string) =>
  text.replace(/"/g, '').replace(/\s+/g, ' ').trim()

/** Is there enough typed to send as a request? */
export function canRequest(text: string): boolean {
  return Array.from(requestName(text)).length >= MIN_REQUEST_CHARS
}

/** Two requests with the same key are the same request (sent once). */
export function requestKey(text: string): string {
  return matchKey(requestName(text))
}
