/**
 * What the record player says when a preview won't play. The previews are
 * streamed straight from Apple, so when they don't come it is almost never
 * the player's doing, and the card says so.
 */

/**
 * How long a tapped record may sit silent before it counts as stalled. A
 * preview server that hangs never sends an error, so without this the
 * record would spin in silence for good (issues #64–#66).
 */
export const CLIP_STALL_MS = 3000

/** `stall`: no sound yet, may come back. `gone`: failed even after a retry. */
export type ClipTrouble = 'stall' | 'gone'

export function clipTrouble(why: ClipTrouble, online: boolean): string {
  if (!online)
    return why === 'stall'
      ? 'You’re offline. Reconnect, then tap the record to try again.'
      : 'You’re offline, so this clip won’t load. The answer still counts with the hints.'
  return why === 'stall'
    ? 'Apple’s song previews aren’t responding right now. That’s on their side, not something you did. Tap the record to try again, or play on with the hints.'
    : 'This clip won’t load from Apple right now. That’s not something you did, and the answer still counts with the hints.'
}
