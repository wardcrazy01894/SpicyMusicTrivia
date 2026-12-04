/**
 * Lineups held as they were played. Pure.
 *
 * A day's catalogue normally cannot change under anyone (catalogDay.ts): a
 * refresh waits two days. On 2026-12-04, the day the catalogue grew by a
 * third with almost nobody playing yet, the owner let that day's refreshes
 * take effect at once (LOCK_START, scripts/lib/catalog-days.mjs) — on one
 * condition: a board somebody had already finished that day keeps the exact
 * questions they were asked, for everyone who plays it after them.
 *
 * So a pin is `<date>:<board id>` → that day's five question keys, in order.
 * lineupFor (daily.ts) plays a pinned board on its pin and draws every other
 * board as always. A pin whose questions the catalogue no longer has whole
 * is ignored rather than played short, and so is one for a board that has
 * no daily. docs/PLAN.md §A day's catalogue.
 *
 * What a pin does not change: the board's own history. The days after it
 * rest what the draw would have asked that day, not the pin, so a pinned
 * question can come back within the week (accepted: one day, a few boards).
 *
 * Adding a pin changes that board's puzzle for the day in progress: only
 * ever pin what was really played, taken from the catalogue it was played
 * on. Never remove or edit one whose day has been played.
 */
import type { Index, Item } from './catalog'

export type Pins = Readonly<Record<string, readonly string[]>>

export const PINNED_LINEUPS: Pins = {
  // Finished once, at 5:48AM US Eastern, before the day's refreshes.
  '2026-12-04:mix~d2010.2020~gcountry': [
    'clip:s1563946213',
    'tracks:al904056319',
    'finish:s1753232053',
    'lyric:s1689853043',
    'cover:al1677828191',
  ],
}

/** The pinned lineup of `board` on `dateKey`, or null: none, or not whole. */
export function pinnedLineup(
  ix: Index,
  board: string,
  dateKey: string,
  pins: Pins = PINNED_LINEUPS,
): Item[] | null {
  const key = `${dateKey}:${board}`
  if (!Object.prototype.hasOwnProperty.call(pins, key)) return null
  const items = pins[key].map((k) => ix.item.get(k))
  return items.every((it): it is Item => !!it) ? items : null
}
