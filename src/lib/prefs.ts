/**
 * Music preferences saved on the account, so they follow a player from one
 * device to the next (worker `/prefs`, and `prefs` in `/me`).
 *
 * `planPrefs` is pure (which side wins); `pushPrefs` sends the device's to
 * the account. A signed-out device never talks to the server about its
 * music, and nothing here ever shows an error: the device's own copy
 * (`prefs` in storage) always works.
 */
import { savePrefs } from './api'
import { type Filter, canonical, isActive, sanitize } from './filter'
import { loadFilter, loadPrefsUnsent, savePrefsUnsent } from './storage'

/** The same music ticked, in whatever order. */
export function sameFilter(a: Filter, b: Filter): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
}

export type PrefsPlan =
  | { do: 'nothing' }
  /** The account's replace the device's. */
  | { do: 'adopt'; prefs: Filter }
  /** The device's are saved to the account. */
  | { do: 'upload'; prefs: Filter }

/** The filter in a server value, or null when it is not one at all. */
function accountFilter(raw: unknown): Filter | null {
  const r = raw as { decades?: unknown; genres?: unknown } | null
  if (!r || typeof r !== 'object') return null
  if (!Array.isArray(r.decades) || !Array.isArray(r.genres)) return null
  return canonical(sanitize(r))
}

/**
 * Which side wins when the server says who this is (on sign-in and on every
 * sync):
 *
 * - signed out: nothing — the device keeps its own;
 * - a worker that predates preferences (`account` undefined: no `prefs` in
 *   `/me`): nothing — it has nowhere to keep them;
 * - a change made on this device while signed in that the account has not
 *   confirmed (`pending` is that account's username): the device's are sent
 *   again, rather than undone by what the account still holds;
 * - the account has preferences ("everything" counts, once saved): they
 *   replace the device's;
 * - the account has none: the device's are uploaded, if it has any ticked.
 */
export function planPrefs(input: {
  username: string | null
  /** `prefs` from `/me`: a filter, null (none saved) or undefined (old worker). */
  account: unknown
  device: Filter
  /** The account an unconfirmed change on this device was made under. */
  pending?: string
}): PrefsPlan {
  const { username, account, pending } = input
  if (!username || account === undefined) return { do: 'nothing' }
  const device = canonical(input.device)
  if (pending === username) return { do: 'upload', prefs: device }
  const theirs = accountFilter(account)
  if (theirs)
    return sameFilter(theirs, device)
      ? { do: 'nothing' }
      : { do: 'adopt', prefs: theirs }
  return isActive(device) ? { do: 'upload', prefs: device } : { do: 'nothing' }
}

/** Saves go out one at a time, in the order they were made. */
let queue: Promise<unknown> = Promise.resolve()

/**
 * Save the device's music to the account. Until the server confirms it the
 * change is remembered as unsent (per account), so the next sync sends it
 * again instead of taking the account's older choice. Never throws and never
 * reports: a failure (offline, a worker without `/prefs`) costs nothing here.
 */
export function pushPrefs(
  token: string,
  username: string,
  prefs: Filter,
): Promise<boolean> {
  savePrefsUnsent(username)
  const sent = canonical(prefs)
  const result = queue.then(async () => {
    const r = await savePrefs(token, sent)
    // Confirmed — unless the music has been changed again since (that
    // change has its own save on the way) or the device changed hands.
    if (
      r.ok &&
      loadPrefsUnsent() === username &&
      sameFilter(loadFilter(), sent)
    )
      savePrefsUnsent(undefined)
    return r.ok
  })
  queue = result
  return result
}
