/**
 * Deterministic daily question selection — the same five questions for
 * everyone on a given day and game, with no backend.
 *
 * Each item gets a per-day rank, hash(`<game>:<date>|<key>`); a slot takes
 * the best-ranked item it may use. Ranks are per item, NOT a shuffle of the
 * pool, so a catalogue rebuild that adds albums leaves everything else's rank
 * untouched.
 *
 * A day's six games are drawn together, in MODES order, so that they can stay
 * out of each other's way: a game prefers an artist no other game has used
 * that day (playing all six never asks about the same artist twice while the
 * catalogue allows it).
 *
 * Recency cooldown: an item that appeared in that game's previous lineups is
 * skipped — up to 30 days, fewer while the pool is small (cooldownFor). The lineups
 * are computed by walking the days from EPOCH_DATE_KEY, so the result is a
 * pure function of (catalogue, date) — no storage, identical in every
 * browser.
 *
 * Dailies are drawn from the EASY tier only (household names). Medium and
 * hard albums are played in free play.
 *
 * The day rolls over at the PLAYER'S local midnight (Wordle-style).
 */
import type { Kind, Mode } from '../types'
import { KINDS, MODES } from '../types'
import type { Index, Item } from './catalog'

export const QUESTIONS_PER_DAY = 5
/**
 * Puzzle #1. Two days before the site opened (2026-12-03), so that no player
 * in any time zone could ever be on a day before it.
 */
export const EPOCH_DATE_KEY = '2026-12-01'
export const COOLDOWN_DAYS = 30

export function addDays(dateKey: string, n: number): string {
  return new Date(Date.parse(dateKey + 'T00:00:00Z') + n * 86_400_000)
    .toISOString()
    .slice(0, 10)
}

/** Calendar day "YYYY-MM-DD" in `timeZone` (default: the player's own). */
export function getDateKey(now: Date = new Date(), timeZone?: string): string {
  // Built from numeric parts: a locale's short-date pattern is not stable.
  const parts = new Intl.DateTimeFormat('en-US', {
    ...(timeZone ? { timeZone } : {}),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** True for a REAL calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isValidDateKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false
  const d = new Date(key + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === key
}

/** Wordle-style puzzle number: days since the epoch, 1-based. */
export function puzzleNumber(dateKey: string): number {
  const ms =
    Date.parse(dateKey + 'T00:00:00Z') -
    Date.parse(EPOCH_DATE_KEY + 'T00:00:00Z')
  return Math.round(ms / 86_400_000) + 1
}

/** cyrb53 string hash → unsigned 32-bit. https://stackoverflow.com/a/52171480 */
export function hashString(str: string): number {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return ((h2 >>> 0) ^ (h1 >>> 0)) >>> 0
}

export function dateSeed(mode: Mode, dateKey: string): string {
  return `${mode}:${dateKey}`
}

/**
 * The kind of question in each slot. A single-kind game: that kind, five
 * times. The Mixtape: one of each, in an order decided by the day.
 */
export function kindPlan(mode: Mode, seed: string): Kind[] {
  if (mode !== 'mix')
    return Array.from({ length: QUESTIONS_PER_DAY }, () => mode)
  return [...KINDS].sort(
    (a, b) =>
      hashString(`${seed}|${a}`) - hashString(`${seed}|${b}`) ||
      (a < b ? -1 : 1),
  )
}

/** The share of a game's easy pool the cooldown may lock away at most. */
export const COOLDOWN_SHARE = 0.6

/**
 * How many past lineups a game keeps out: COOLDOWN_DAYS, or fewer while the
 * catalogue is small — the window never locks away more than COOLDOWN_SHARE
 * of the easy pool, so every day still has room to choose (and to keep the
 * day's artists different from each other).
 */
export function cooldownFor(easyCount: number, perDay: number): number {
  return Math.max(
    0,
    Math.min(
      COOLDOWN_DAYS,
      Math.floor((easyCount * COOLDOWN_SHARE) / perDay) - 1,
    ),
  )
}

/**
 * Pick one game's five for `seed`. Skips keys in `recent`; prefers an artist
 * not in `usedArtists` (which it adds to). Falls back step by step — a used
 * artist, then a harder tier, then a recent item — so a full lineup comes
 * back for any pool that has enough items of each kind.
 */
export function selectBoard(
  pools: Record<Kind, Item[]>,
  mode: Mode,
  seed: string,
  recent: ReadonlySet<string>,
  usedArtists: Set<string>,
): Item[] {
  const chosen: Item[] = []
  const used = new Set<string>()
  const ranks = new Map<Kind, number[]>()
  for (const kind of kindPlan(mode, seed)) {
    const pool = pools[kind]
    let rank = ranks.get(kind)
    if (!rank)
      ranks.set(
        kind,
        (rank = pool.map((it) => hashString(`${seed}|${it.key}`))),
      )
    const best = (ok: (it: Item) => boolean): Item | undefined => {
      let at = -1
      for (let i = 0; i < pool.length; i++) {
        if (!ok(pool[i])) continue
        if (
          at === -1 ||
          rank[i] < rank[at] ||
          (rank[i] === rank[at] && pool[i].key < pool[at].key)
        )
          at = i
      }
      return at === -1 ? undefined : pool[at]
    }
    const free = (it: Item) => !used.has(it.key)
    const fresh = (it: Item) => free(it) && !recent.has(it.key)
    const easy = (it: Item) => fresh(it) && it.tier === 'easy'
    const pick =
      best((it) => easy(it) && !usedArtists.has(it.artist)) ??
      best(easy) ??
      best(fresh) ??
      best(free)
    if (!pick) throw new Error(`Not enough ${kind} questions for ${mode}.`)
    used.add(pick.key)
    usedArtists.add(pick.artist)
    chosen.push(pick)
  }
  return chosen
}

export type DayLineups = Record<Mode, Item[]>

function drawDay(
  ix: Index,
  dateKey: string,
  history: DayLineups[],
): DayLineups {
  const usedArtists = new Set<string>()
  const day = {} as DayLineups
  for (const mode of MODES) {
    const perDay = mode === 'mix' ? 1 : QUESTIONS_PER_DAY
    const kinds = mode === 'mix' ? KINDS : [mode]
    const window = Math.min(
      ...kinds.map((k) =>
        cooldownFor(
          ix.pools[k].filter((it) => it.tier === 'easy').length,
          perDay,
        ),
      ),
    )
    const recent = new Set(
      (window > 0 ? history.slice(-window) : []).flatMap((d) =>
        d[mode].map((it) => it.key),
      ),
    )
    day[mode] = selectBoard(
      ix.pools,
      mode,
      dateSeed(mode, dateKey),
      recent,
      usedArtists,
    )
  }
  return day
}

/** One walk per catalogue index. */
const walks = new WeakMap<Index, DayLineups[]>()

/** Every game's official lineup for a day. */
export function dayLineups(ix: Index, dateKey: string): DayLineups {
  // Days before the epoch (only reachable in tests) get a plain draw.
  if (dateKey < EPOCH_DATE_KEY) return drawDay(ix, dateKey, [])
  let history = walks.get(ix)
  if (!history) walks.set(ix, (history = []))
  const index = puzzleNumber(dateKey) - 1
  while (history.length <= index)
    history.push(drawDay(ix, addDays(EPOCH_DATE_KEY, history.length), history))
  return history[index]
}

/** The official lineup of one game on one day. */
export function dailyLineup(ix: Index, mode: Mode, dateKey: string): Item[] {
  return dayLineups(ix, dateKey)[mode]
}
