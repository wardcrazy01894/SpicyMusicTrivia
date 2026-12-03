/**
 * Board ids. A board is one daily: a game, optionally narrowed by the
 * player's music preferences (src/lib/filter.ts). Its id keys that daily's
 * save, streak and leaderboard — so the spelling is fixed for good:
 *
 *   mix                        the Daily Mixtape, everyone's
 *   mix~d1980.1990             … of the 80s and 90s
 *   mix~d1980.1990~gpop.rock   … and only Pop or Rock
 *   mix~ghiphop                … any decade, only Hip-Hop
 *
 * Decades ascending, genres in GENRES order, by their GENRE_SLUG. One filter
 * has exactly one id (`canonical`), and an unfiltered daily keeps the plain
 * game id, so nothing played before filters existed moves. The worker checks
 * the same grammar (`isBoard` in worker/api-lib.mjs); worker/api.test.mjs
 * holds the two to each other.
 */
import type { Mode } from '../types'
import { MODE_LABEL, isMode } from '../types'
import {
  type Filter,
  type Genre,
  GENRES,
  GENRE_SLUG,
  NO_FILTER,
  canonical,
  describe,
  isActive,
  sanitize,
} from './filter'

export type BoardId = Mode | `${Mode}~${string}`

/** Longer than any canonical id (every decade sanitize allows, six genres). */
export const MAX_BOARD_ID = 160

export function boardId(mode: Mode, filter: Filter = NO_FILTER): BoardId {
  const f = canonical(filter)
  const d = f.decades.length ? `~d${f.decades.join('.')}` : ''
  const g = f.genres.length
    ? `~g${f.genres.map((x) => GENRE_SLUG[x]).join('.')}`
    : ''
  return `${mode}${d}${g}` as BoardId
}

/** The game and filter behind an id, or null unless it is exactly canonical. */
export function parseBoard(id: unknown): { mode: Mode; filter: Filter } | null {
  if (typeof id !== 'string' || id.length > MAX_BOARD_ID) return null
  const [mode, ...parts] = id.split('~')
  if (!isMode(mode)) return null
  let decades: number[] = []
  let genres: Genre[] = []
  for (const part of parts) {
    const values = part.slice(1).split('.')
    if (part[0] === 'd') decades = values.map(Number)
    else if (part[0] === 'g')
      genres = GENRES.filter((g) => values.includes(GENRE_SLUG[g]))
    else return null
  }
  // Anything sloppy (an unknown genre, a repeat, the wrong order, a part
  // given twice) does not survive being written out again.
  const filter = canonical(sanitize({ decades, genres }))
  return boardId(mode, filter) === id ? { mode, filter } : null
}

export function isBoardId(id: unknown): id is BoardId {
  return parseBoard(id) !== null
}

/** "Needle Drop", or "Needle Drop · 80s · Rock". */
export function boardLabel(id: BoardId): string {
  const b = parseBoard(id)
  if (!b) return ''
  return isActive(b.filter)
    ? `${MODE_LABEL[b.mode]} · ${describe(b.filter)}`
    : MODE_LABEL[b.mode]
}
