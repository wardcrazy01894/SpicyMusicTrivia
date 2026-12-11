/**
 * Board ids. A board is one daily: a game, optionally narrowed by the
 * player's music preferences (src/lib/filter.ts). Its id keys that daily's
 * save, streak and leaderboard — so the spelling is fixed for good:
 *
 *   mix                        the Daily Mixtape, everyone's
 *   mix~d1980.1990             … of the 80s and 90s
 *   mix~d1980.1990~gpop.rock   … and only Pop or Rock
 *   mix~ghiphop                … any decade, only Hip-Hop
 *   mix~deep                   the Mixtape's Deep Cuts daily (medium and hard
 *                              questions every day), everyone's
 *   mix~deep~d1980~grock       … of the 80s, only Rock: `~deep` comes first,
 *                              then the filter (`mix~d1980~deep` is not a
 *                              board)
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
export const MAX_BOARD_ID = 200

/** How a Deep Cuts board is marked. Never rename it (it keys saves). */
export const DEEP_SUFFIX = 'deep'

export function boardId(
  mode: Mode,
  filter: Filter = NO_FILTER,
  deep = false,
): BoardId {
  const f = canonical(filter)
  const d = f.decades.length ? `~d${f.decades.join('.')}` : ''
  const g = f.genres.length
    ? `~g${f.genres.map((x) => GENRE_SLUG[x]).join('.')}`
    : ''
  // Deep Cuts: `~deep`, then the music — a filtered Deep Cuts board.
  return `${mode}${deep ? `~${DEEP_SUFFIX}` : ''}${d}${g}` as BoardId
}

/**
 * The game and filter behind an id, or null unless it is exactly canonical.
 * `deep` is there (and true) only for a Deep Cuts board.
 */
export function parseBoard(
  id: unknown,
): { mode: Mode; filter: Filter; deep?: true } | null {
  if (typeof id !== 'string' || id.length > MAX_BOARD_ID) return null
  const [mode, ...parts] = id.split('~')
  if (!isMode(mode)) return null
  // Deep Cuts: `~deep` straight after the game (anywhere else, or twice, it
  // is no board at all: it is no `d` or `g` part below).
  const deep = parts[0] === DEEP_SUFFIX
  if (deep) parts.shift()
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
  if (boardId(mode, filter, deep) !== id) return null
  return deep ? { mode, filter, deep } : { mode, filter }
}

export function isBoardId(id: unknown): id is BoardId {
  return parseBoard(id) !== null
}

/** One chip on the leaderboard screen: a board of the game being looked at. */
export interface BoardChoice {
  id: BoardId
  /** "Everyone", "Deep Cuts", the filter in words ("80s · Rock"), or a
   *  filtered Deep Cuts board ("Deep Cuts · 80s · Rock"). */
  label: string
  /** Players that day; null when the worker could not say. */
  total: number | null
}

/**
 * The boards to offer for a game, in order: Everyone (the game's own board),
 * then the player's own music if any is ticked — there even with nobody on
 * it yet — then the game's Deep Cuts board (everyone's) once it has a result,
 * then every other board the worker listed, filtered Deep Cuts boards among
 * them, most players first (ties by id).
 *
 * `listed` is `/boards`' answer and is not trusted: an id this build cannot
 * read (a kind of board added later), another game's, a repeat or a bad
 * count is skipped. Anything but a list — an older worker without the route,
 * or a failure — leaves Everyone and the player's music, without counts.
 */
export function boardChoices(
  mode: Mode,
  mine: Filter,
  listed: unknown,
): BoardChoice[] {
  const known = Array.isArray(listed)
  const totals = new Map<BoardId, number>()
  for (const row of known ? (listed as unknown[]) : []) {
    const { board, total } = (row ?? {}) as { board?: unknown; total?: unknown }
    if (parseBoard(board)?.mode !== mode) continue
    if (typeof total !== 'number' || !Number.isInteger(total) || total < 1)
      continue
    if (!totals.has(board as BoardId)) totals.set(board as BoardId, total)
  }
  const own = boardId(mode, mine)
  const first: BoardId[] = own === mode ? [mode] : [mode, own]
  const deep = boardId(mode, NO_FILTER, true)
  if (totals.has(deep)) first.push(deep)
  const rest = [...totals.keys()]
    .filter((id) => !first.includes(id))
    .sort(
      (a, b) => totals.get(b)! - totals.get(a)! || (a < b ? -1 : a > b ? 1 : 0),
    )
  const label = (id: BoardId) => {
    if (id === mode) return 'Everyone'
    const b = parseBoard(id)!
    const music = isActive(b.filter) ? describe(b.filter) : ''
    return b.deep ? ['Deep Cuts', music].filter(Boolean).join(' · ') : music
  }
  return [...first, ...rest].map((id) => ({
    id,
    label: label(id),
    total: known ? (totals.get(id) ?? 0) : null,
  }))
}

/**
 * The music half of an id (`~d1980~grock`; `~deep` or `~deep~d1980` for
 * Deep Cuts; '' for the game's own board).
 */
export function boardSuffix(id: BoardId): string {
  const at = id.indexOf('~')
  return at < 0 ? '' : id.slice(at)
}

/**
 * Which board is showing. Until the player picks one (`picked` null) it is
 * their own music's, or Everyone with nothing ticked. A pick is remembered as
 * its music (`boardSuffix`) so it carries from game to game: the same music
 * (or Deep Cuts) if this game offers it, else Everyone.
 */
export function chooseBoard(
  choices: readonly BoardChoice[],
  mode: Mode,
  mine: Filter,
  picked: string | null,
): BoardId {
  if (picked === null) return boardId(mode, mine)
  const wanted = mode + picked
  return choices.find((c) => c.id === wanted)?.id ?? mode
}

/** "Needle Drop", "Needle Drop · 80s · Rock", "Needle Drop · Deep Cuts" or
 *  "Needle Drop · Deep Cuts · 80s · Rock". */
export function boardLabel(id: BoardId): string {
  const b = parseBoard(id)
  if (!b) return ''
  return [
    MODE_LABEL[b.mode],
    b.deep ? 'Deep Cuts' : '',
    isActive(b.filter) ? describe(b.filter) : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
