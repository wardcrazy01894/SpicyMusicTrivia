/** Free play: an endless shuffled run through a game's pool — pure given `rand`. */
import type { Mode } from '../types'
import { KINDS, MIX_KINDS, isMixed } from '../types'
import type { Index, Item } from './catalog'

/** How many recent questions are kept out of the next draw. */
export const RECENT_WINDOW = 150

/** Everything a game can ask in free play: every tier, not just the easy one. */
export function freePool(ix: Index, mode: Mode): Item[] {
  if (!isMixed(mode)) return ix.pools[mode]
  // The Mixtape deals from every kind it can be made of; the decade games
  // from their five.
  return (mode === 'mix' ? MIX_KINDS : KINDS).flatMap((k) => ix.pools[k])
}

/**
 * Next question, never one of the `recent` keys (unless the pool is tiny).
 * `only` narrows the pool (an era, a decade); if nothing passes it, it is
 * ignored rather than leaving the player with no question.
 */
export function nextFreeItem(
  ix: Index,
  mode: Mode,
  recent: readonly string[],
  rand: () => number = Math.random,
  only?: (it: Item) => boolean,
): Item {
  const all = freePool(ix, mode)
  const narrowed = only ? all.filter(only) : all
  const pool = narrowed.length ? narrowed : all
  if (!pool.length) throw new Error(`No questions for ${mode}.`)
  const skip = new Set(recent.slice(-Math.min(RECENT_WINDOW, pool.length - 1)))
  const eligible = pool.filter((it) => !skip.has(it.key))
  const from = eligible.length ? eligible : pool
  return from[Math.min(from.length - 1, Math.floor(rand() * from.length))]
}

/** The decades (1970, 1980, …) with enough albums to be worth a crate of their own. */
export function decades(ix: Index, min = 10): number[] {
  const count = new Map<number, number>()
  for (const al of ix.catalog.albums) {
    // A songs-only record is no album.
    if (al.so === 1) continue
    const d = Math.floor(al.y / 10) * 10
    count.set(d, (count.get(d) ?? 0) + 1)
  }
  return [...count.entries()]
    .filter(([, n]) => n >= min)
    .map(([d]) => d)
    .sort((a, b) => a - b)
}

/** 1980 → "80s", 2000 → "2000s", 2010 → "2010s". */
export function decadeLabel(decade: number): string {
  return decade < 2000 ? `${String(decade).slice(2)}s` : `${decade}s`
}
