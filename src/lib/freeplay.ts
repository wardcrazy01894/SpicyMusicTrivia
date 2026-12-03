/** Free play: an endless shuffled run through a game's pool — pure given `rand`. */
import type { Mode } from '../types'
import { KINDS } from '../types'
import type { Index, Item } from './catalog'

/** How many recent questions are kept out of the next draw. */
export const RECENT_WINDOW = 150

/** Everything a game can ask in free play: every tier, not just the easy one. */
export function freePool(ix: Index, mode: Mode): Item[] {
  return mode === 'mix' ? KINDS.flatMap((k) => ix.pools[k]) : ix.pools[mode]
}

/** Next question, never one of the `recent` keys (unless the pool is tiny). */
export function nextFreeItem(
  ix: Index,
  mode: Mode,
  recent: readonly string[],
  rand: () => number = Math.random,
): Item {
  const pool = freePool(ix, mode)
  if (!pool.length) throw new Error(`No questions for ${mode}.`)
  const skip = new Set(recent.slice(-Math.min(RECENT_WINDOW, pool.length - 1)))
  const eligible = pool.filter((it) => !skip.has(it.key))
  const from = eligible.length ? eligible : pool
  return from[Math.min(from.length - 1, Math.floor(rand() * from.length))]
}
