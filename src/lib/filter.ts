/**
 * Music preferences: "only these decades", "only these genres". Pure.
 *
 * One filter, set on the home screen, narrows free play and the dailies. A
 * filtered daily is a board of its own (src/lib/board.ts): the same five
 * questions for everyone with that filter, with its own streak and
 * leaderboard. So GENRES, GENRE_SLUG, GENRE_OF and `matches` decide those
 * days' puzzles — change them as carefully as the daily selection itself.
 */
import type { Item } from './catalog'
import { decadeLabel } from './freeplay'

/** The handful of genres players pick from (iTunes files albums under ~25). */
export const GENRES = [
  'Pop',
  'Rock',
  'Alternative',
  'Hip-Hop',
  'R&B',
  'Country',
  'Other',
] as const
export type Genre = (typeof GENRES)[number]

/** How a genre is spelled in a board id. Never rename one (it keys saves). */
export const GENRE_SLUG: Record<Genre, string> = {
  Pop: 'pop',
  Rock: 'rock',
  Alternative: 'alternative',
  'Hip-Hop': 'hiphop',
  'R&B': 'rnb',
  Country: 'country',
  Other: 'other',
}

const GENRE_OF: Record<string, Genre> = {
  Pop: 'Pop',
  Dance: 'Pop',
  House: 'Pop',
  Electronic: 'Pop',
  Rock: 'Rock',
  'Hard Rock': 'Rock',
  Metal: 'Rock',
  Punk: 'Rock',
  'New Wave': 'Rock',
  Alternative: 'Alternative',
  'Indie Rock': 'Alternative',
  'Singer/Songwriter': 'Alternative',
  Folk: 'Alternative',
  'Hip-Hop/Rap': 'Hip-Hop',
  'Hip-Hop': 'Hip-Hop',
  Rap: 'Hip-Hop',
  'R&B/Soul': 'R&B',
  Soul: 'R&B',
  Country: 'Country',
  // Finer labels iTunes files a few albums under. Add one only for a label
  // no album in the live catalogue carries yet: moving an album that is
  // already there into another group would change that group's dailies.
  'K-Pop': 'Pop',
  Disco: 'Pop',
  'Old School Rap': 'Hip-Hop',
  'Urban Cowboy': 'Country',
  'Folk-Rock': 'Alternative',
  'Contemporary Folk': 'Alternative',
  'West Coast Rap': 'Hip-Hop',
  Motown: 'R&B',
  'Neo-Soul': 'R&B',
  'Contemporary R&B': 'R&B',
  // The labels the 1960s albums brought (2026-12).
  'Rock & Roll': 'Rock',
  'British Invasion': 'Rock',
  Surf: 'Rock',
  'Soft Rock': 'Rock',
  Psychedelic: 'Rock',
  'Vocal Pop': 'Pop',
  'French Pop': 'Pop',
  Britpop: 'Alternative',
  'Alternative Folk': 'Alternative',
  'Celtic Folk': 'Alternative',
  'Doo Wop': 'R&B',
  Funk: 'R&B',
  'Traditional Country': 'Country',
}
/** The group an iTunes genre belongs to; anything unlisted is "Other". */
export function genreOf(itunesGenre: string): Genre {
  return GENRE_OF[itunesGenre] ?? 'Other'
}

export interface Filter {
  /** Decades to keep (1980, 1990, …). Empty: every decade. */
  decades: number[]
  /** Genres to keep. Empty: every genre. */
  genres: Genre[]
}
export const NO_FILTER: Filter = { decades: [], genres: [] }

export function isActive(f: Filter): boolean {
  return f.decades.length > 0 || f.genres.length > 0
}

/**
 * The one spelling of a filter: decades ascending, genres in GENRES order,
 * no repeats — and every genre ticked is the same as none.
 */
export function canonical(f: Filter): Filter {
  const genres = GENRES.filter((g) => f.genres.includes(g))
  return {
    decades: [...new Set(f.decades)].sort((a, b) => a - b),
    genres: genres.length === GENRES.length ? [] : genres,
  }
}

/** Does a question pass? Within a list it is "any of"; across lists, "and". */
export function matches(f: Filter, it: Pick<Item, 'year' | 'genre'>): boolean {
  return (
    (f.decades.length === 0 ||
      f.decades.includes(Math.floor(it.year / 10) * 10)) &&
    (f.genres.length === 0 || f.genres.includes(it.genre))
  )
}

/** `list` with `value` added if absent, removed if present. */
export function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value)
    ? list.filter((x) => x !== value)
    : [...list, value]
}

/** "80s, 90s · Rock", or "Everything". */
export function describe(f: Filter): string {
  if (!isActive(f)) return 'Everything'
  return [
    [...f.decades]
      .sort((a, b) => a - b)
      .map(decadeLabel)
      .join(', '),
    GENRES.filter((g) => f.genres.includes(g)).join(', '),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A filter read back from storage or a URL: junk is dropped, not trusted. */
export function sanitize(raw: unknown): Filter {
  const r = (raw ?? {}) as { decades?: unknown; genres?: unknown }
  const decades = Array.isArray(r.decades)
    ? r.decades.filter(
        (d): d is number =>
          Number.isInteger(d) && d % 10 === 0 && d >= 1900 && d <= 2100,
      )
    : []
  const genres = Array.isArray(r.genres)
    ? GENRES.filter((g) => (r.genres as unknown[]).includes(g))
    : []
  return { decades: [...new Set(decades)], genres }
}
