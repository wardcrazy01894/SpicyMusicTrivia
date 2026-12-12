/**
 * The catalogue, indexed: lookups by id, the autocomplete lists and the pool
 * of things each kind of question can ask about. Pure.
 */
import type { Album, Artist, Catalog, Era, Kind, Song, Tier } from '../types'
import { ALL_KINDS, eraOf } from '../types'
import { type Genre, genreOf } from './filter'
import { matchKey } from './text'

/** Something a question can be about: an album or a song, for one kind. */
export interface Item {
  /** `<kind>:<album or song id>` — what a saved lineup stores. */
  key: string
  kind: Kind
  /** Album id (tracks, cover, whose) or song id (clip, finish, lyric, year). */
  id: string
  tier: Tier
  /** Easy within its decade (Album.de): easy where the player picked decades. */
  decadeEasy: boolean
  /** Easy within its genre (Album.ge): easy where the player picked genres. */
  genreEasy: boolean
  /** Artist id — a day avoids asking about the same artist twice. */
  artist: string
  /** Release year of the album, and the era it falls in. */
  year: number
  era: Era
  /** The genre group free play filters by (src/lib/filter.ts). */
  genre: Genre
}

export interface Index {
  catalog: Catalog
  artist: Map<string, Artist>
  album: Map<string, Album>
  song: Map<string, Song>
  /** Autocomplete lists: unique by matchKey, sorted. */
  albumTitles: string[]
  artistNames: string[]
  songTitles: string[]
  pools: Record<Kind, Item[]>
  item: Map<string, Item>
}

function unique(names: Iterable<string>): string[] {
  const seen = new Map<string, string>()
  for (const n of names) {
    const k = matchKey(n)
    if (k && !seen.has(k)) seen.set(k, n)
  }
  return [...seen.values()].sort((a, b) =>
    a.localeCompare(b, 'en', { sensitivity: 'base' }),
  )
}

const words = (s: string) => ` ${matchKey(s)} `

/** Does this track give the album away (it carries the album's title)? */
export function isTitleTrack(album: Album, track: string): boolean {
  const title = matchKey(album.n.replace(/\s*\([^)]*\)\s*$/, '')) || album.n
  return words(track).includes(` ${title} `)
}

/** An album whose title names its artist — no good for "name the artist". */
/**
 * Does this title name the artist: the whole name (less a leading "The"), or
 * any distinctive word of it ("Whitney" gives Whitney Houston away)?
 */
export function namesArtist(text: string, artist: Pick<Artist, 'n'>): boolean {
  const title = words(text)
  const a = matchKey(artist.n).replace(/^the /, '')
  return (
    title.includes(` ${a} `) ||
    a.split(' ').some((w) => w.length >= 4 && title.includes(` ${w} `))
  )
}

export function isSelfTitled(album: Album, artist: Artist): boolean {
  return namesArtist(album.n, artist)
}

/** Track indexes hidden at the first stage of the track-list mode. */
export function hiddenTracks(album: Album): Set<number> {
  const hidden = new Set(album.h)
  album.tr.forEach((t, i) => {
    if (isTitleTrack(album, t)) hidden.add(i)
  })
  return hidden
}

/**
 * Track indexes hidden at the first stage of "Whose Album?": the hits (back
 * at hint 1) and any track that names the artist (kept back until the
 * reveal). The title track is no clue to the artist and stays on show.
 */
export function whoseHidden(
  album: Album,
  artist: Pick<Artist, 'n'>,
): Set<number> {
  const hidden = new Set(album.h)
  album.tr.forEach((t, i) => {
    if (namesArtist(t, artist)) hidden.add(i)
  })
  return hidden
}

/**
 * Three songs to name as Cover Story's last hint: the hits, then the opening
 * tracks — never one that carries the album's title, which the game keeps
 * back until the reveal.
 */
export function coverSongs(album: Album): string[] {
  const order = [...album.h, ...album.tr.keys()]
  const out: string[] = []
  for (const i of order) {
    const name = album.tr[i]
    if (!name || out.includes(name) || isTitleTrack(album, name)) continue
    out.push(name)
    if (out.length === 3) break
  }
  return out
}

/**
 * A track that is not a song: a skit, an interlude, an intro or outro, a
 * snippet named in double brackets ("((home movie: 1994))"), or a title with
 * no letter or digit in it. They are part of an album's track list, but
 * nobody is ever asked to name one, so they do not belong among the songs the
 * answer box suggests (issue #13).
 */
export function isFiller(track: string): boolean {
  return (
    /\b(skit|interlude|intro|outro)\b/i.test(track) ||
    /^\s*\(\(.*\)\)\s*$/.test(track) ||
    !/[\p{L}\p{N}]/u.test(track)
  )
}

/** Fewest tracks left on show at stage 0 for an album to be askable. */
export const MIN_VISIBLE_TRACKS = 4

export function buildIndex(catalog: Catalog): Index {
  const artist = new Map(catalog.artists.map((a) => [a.id, a]))
  const album = new Map(catalog.albums.map((a) => [a.id, a]))
  const song = new Map(catalog.songs.map((s) => [s.id, s]))
  const pools: Record<Kind, Item[]> = {
    tracks: [],
    cover: [],
    clip: [],
    finish: [],
    lyric: [],
    whose: [],
    year: [],
  }
  // `own` is a song: one with a rating of its own (Song.t) is asked at it,
  // flags and all; any other song, and every album, at the album's.
  const add = (kind: Kind, id: string, al: Album, own?: Song) => {
    const rated = own?.t ? own : al
    pools[kind].push({
      key: `${kind}:${id}`,
      kind,
      id,
      tier: rated.t as Tier,
      decadeEasy: rated.de === 1,
      genreEasy: rated.ge === 1,
      artist: al.a,
      year: al.y,
      era: eraOf(al.y),
      genre: genreOf(al.g),
    })
  }
  for (const al of catalog.albums) {
    const by = artist.get(al.a)
    // A songs-only record is no album: only its songs are asked (below).
    if (!by || al.so === 1) continue
    if (al.tr.length - hiddenTracks(al).size >= MIN_VISIBLE_TRACKS)
      add('tracks', al.id, al)
    if (al.art && !isSelfTitled(al, by)) add('cover', al.id, al)
    if (
      !isSelfTitled(al, by) &&
      al.tr.length - whoseHidden(al, by).size >= MIN_VISIBLE_TRACKS
    )
      add('whose', al.id, al)
  }
  for (const s of catalog.songs) {
    const al = album.get(s.al)
    if (!al || !artist.has(al.a)) continue
    if (s.p) add('clip', s.id, al, s)
    if (s.ly && s.lm?.includes('f')) add('finish', s.id, al, s)
    if (s.ly && s.lm?.includes('o')) add('lyric', s.id, al, s)
    // Its title and artist are the whole question: every song can be dated
    // (a songs-only record's year is the song's own, docs/DATA.md).
    add('year', s.id, al, s)
  }
  const item = new Map<string, Item>()
  for (const kind of ALL_KINDS)
    for (const it of pools[kind]) item.set(it.key, it)
  return {
    catalog,
    artist,
    album,
    song,
    albumTitles: unique(catalog.albums.filter((a) => !a.so).map((a) => a.n)),
    artistNames: unique(catalog.artists.map((a) => a.n)),
    // Every track that is a song, plus every song that is asked (a hit is
    // an answer whatever it is called).
    songTitles: unique([
      ...catalog.songs.map((s) => s.n),
      ...catalog.albums.flatMap((a) => a.tr).filter((t) => !isFiller(t)),
    ]),
    pools,
    item,
  }
}

/** Artwork at `size` pixels square (Apple serves any size on request). */
export function artUrl(album: Album, size: number): string {
  return `https://${album.art}/${size}x${size}bb.jpg`
}

/** The album (or one song on it) on Apple Music. */
export function appleUrl(album: Album, song?: Song): string {
  // "al" + the collection — and, on a songs-only record, "-" + its artist.
  const base = `https://music.apple.com/us/album/${/^al(\d+)/.exec(album.id)?.[1] ?? ''}`
  return song ? `${base}?i=${song.id.slice(1)}` : base
}
