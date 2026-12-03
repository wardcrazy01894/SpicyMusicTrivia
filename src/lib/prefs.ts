/**
 * Music preferences saved on the account, so they follow a player from one
 * device to the next (worker `/prefs`, and `prefs` in `/me`).
 *
 * `planPrefs` is pure (which side wins); `queuePrefs` / `pushPrefs` send the
 * device's to the account. A signed-out device never talks to the server
 * about its music, and nothing here ever shows an error: the device's own
 * copy (`prefs` in storage) always works.
 *
 * The music follows the ACCOUNT. The device remembers whose its music is
 * (`prefs:owner`: the account it was last set or adopted under, or nobody's
 * — ticked while never signed in), so one account's music is never handed
 * to the next account to sign in on a shared browser.
 */
import type { Mode } from '../types'
import { MODES } from '../types'
import { savePrefs } from './api'
import { boardId } from './board'
import { type Filter, NO_FILTER, canonical, isActive, sanitize } from './filter'
import { isWhole } from './resume'
import {
  type DailyGame,
  loadDaily,
  loadFilter,
  loadPrefsOwner,
  loadPrefsUnsent,
  saveFilter,
  savePrefsOwner,
  savePrefsUnsent,
} from './storage'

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
  /** The device's belong to an account that is not here any more: back to
   *  "everything" (`releasePrefs`). */
  | { do: 'reset' }
  /** The account's would replace the device's, but a daily is under way on
   *  the device's: not now — a later sync adopts them. */
  | { do: 'wait' }

/** The filter in a server value, or null when it is not one at all. */
function accountFilter(raw: unknown): Filter | null {
  const r = raw as { decades?: unknown; genres?: unknown } | null
  if (!r || typeof r !== 'object') return null
  if (!Array.isArray(r.decades) || !Array.isArray(r.genres)) return null
  return canonical(sanitize(r))
}

/**
 * An unsent change counts only for the account it was made under, and only
 * while that account is the one signed in. Once the server says otherwise
 * (signed out — a session ended from another device — or someone else) the
 * marker is stale: left behind, a later sign-in would send this device's old
 * music over a newer choice on the account.
 */
export function unsentIsStale(
  pending: string | undefined,
  username: string | null,
): boolean {
  return !!pending && pending !== username
}

/**
 * A daily started (an answer given or a hint taken) and not finished. A
 * malformed save, which the game would not resume, is not one.
 */
export function inProgress(
  g: Pick<DailyGame, 'lineup' | 'questions'> | undefined,
): boolean {
  return (
    !!g &&
    isWhole(g) &&
    g.questions.some((q) => q.done || q.stage > 0) &&
    !g.questions.every((q) => q.done)
  )
}

/** Is one of that day's dailies for this music (its boards) under way? */
export function playingToday(filter: Filter, dateKey: string): boolean {
  return MODES.some((mode: Mode) =>
    inProgress(loadDaily(boardId(mode, filter), dateKey)),
  )
}

/**
 * Which side wins when the server says who this is (on sign-in and on every
 * sync):
 *
 * - signed out: the device keeps its own — but music that belonged to an
 *   account (`owner`) leaves with it (reset), also when the server is the
 *   one saying the session is gone;
 * - a worker that predates preferences (`account` undefined: no `prefs` in
 *   `/me`): nothing — it has nowhere to keep them;
 * - the device's music is another account's (`owner` is not this one): it is
 *   never uploaded. This account's replace it, or it is reset;
 * - a change made on this device while signed in that the account has not
 *   confirmed (`pending` is that account's username): the device's are sent
 *   again, rather than undone by what the account still holds;
 * - the account has preferences ("everything" counts, once saved): they
 *   replace the device's — unless one of today's dailies for the device's
 *   music is under way (`busy`): adopting would change the board and leave
 *   that game looking unstarted, so it waits for a later sync;
 * - the account has none: the device's are uploaded, if it has any ticked.
 */
export function planPrefs(input: {
  username: string | null
  /** `prefs` from `/me`: a filter, null (none saved) or undefined (old worker). */
  account: unknown
  device: Filter
  /** The account an unconfirmed change on this device was made under. */
  pending?: string
  /** The account the device's music belongs to; undefined: nobody's (ticked
   *  while never signed in). */
  owner?: string
  /** One of today's dailies for the device's music is started, unfinished. */
  busy?: boolean
}): PrefsPlan {
  const { username, account, pending, owner, busy } = input
  if (!username) return owner ? { do: 'reset' } : { do: 'nothing' }
  if (account === undefined) return { do: 'nothing' }
  const device = canonical(input.device)
  const foreign = !!owner && owner !== username
  if (!foreign && pending === username) return { do: 'upload', prefs: device }
  const theirs = accountFilter(account)
  // (Not held back by `busy`: a daily under way was the other account's.)
  if (foreign) return theirs ? { do: 'adopt', prefs: theirs } : { do: 'reset' }
  if (theirs) {
    if (sameFilter(theirs, device)) return { do: 'nothing' }
    return busy ? { do: 'wait' } : { do: 'adopt', prefs: theirs }
  }
  return isActive(device) ? { do: 'upload', prefs: device } : { do: 'nothing' }
}

/**
 * How many times the music has been changed by hand in this tab. A sync
 * notes it before asking the server and again when the answer comes: if it
 * moved, the answer is from before a tick (which may already be saved and
 * confirmed) and must not be allowed to undo it — the next sync decides.
 */
let edits = 0
export const prefsEdits = (): number => edits

/** Saves go out one at a time, in the order they were made. */
let queue: Promise<unknown> = Promise.resolve()

/** A burst of ticks is one save: how long a change waits for the next. */
export const PUSH_DELAY_MS = 1000

/** The change waiting to be sent, with the account it was made under. */
let waiting: {
  token: string
  username: string
  prefs: Filter
  timer: ReturnType<typeof setTimeout>
} | null = null

/** The device's music is this account's, and the account has not got it yet. */
function mark(username: string): void {
  savePrefsUnsent(username)
  savePrefsOwner(username)
}

function send(token: string, username: string, prefs: Filter) {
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

/**
 * Forget the save that is waiting, without sending it. It stays marked
 * unsent, so that account's next sync sends the device's music again.
 */
export function dropQueuedPrefs(): void {
  if (!waiting) return
  clearTimeout(waiting.timer)
  waiting = null
}

/**
 * Save the device's music to the account, now. Until the server confirms it
 * the change is remembered as unsent (per account), so the next sync sends
 * it again instead of taking the account's older choice. Never throws and
 * never reports: a failure (offline, a worker without `/prefs`) costs
 * nothing here. Replaces a save that was waiting (this one is newer).
 */
export function pushPrefs(
  token: string,
  username: string,
  prefs: Filter,
): Promise<boolean> {
  dropQueuedPrefs()
  mark(username)
  return send(token, username, prefs)
}

/**
 * A change made by hand (a tick): saved to the account once the ticking
 * stops for `PUSH_DELAY_MS`, the latest value only — one request for a burst
 * of ticks, not one each. Marked unsent from the first moment, so a change
 * that never gets sent (the page closed, the network gone) is retried by the
 * next sync. The save keeps the token and account it was ticked under: it is
 * sent as that account or not at all.
 */
export function queuePrefs(
  token: string,
  username: string,
  prefs: Filter,
): void {
  edits++
  // (A save still waiting for another account is dropped, never re-addressed.)
  dropQueuedPrefs()
  mark(username)
  waiting = {
    token,
    username,
    prefs,
    timer: setTimeout(() => void flushPrefs(), PUSH_DELAY_MS),
  }
}

/**
 * Send the waiting save now — the player is leaving the page, or about to
 * sign out (while the token still works). False when there was none.
 */
export function flushPrefs(): Promise<boolean> {
  const w = waiting
  if (!w) return Promise.resolve(false)
  dropQueuedPrefs()
  return send(w.token, w.username, w.prefs)
}

/**
 * The account has left this device (signed out here, or the server says the
 * session is gone): nothing more is sent for it, and music that was its own
 * goes back to "everything" — returned, for the caller to show. Null when
 * nothing changes: music ticked while never signed in is the device's and
 * stays, and an account with nothing ticked had nothing to take away.
 */
export function releasePrefs(): Filter | null {
  dropQueuedPrefs()
  savePrefsUnsent(undefined)
  if (!loadPrefsOwner()) return null
  savePrefsOwner(undefined)
  // Nothing was ticked: no board changes, so there is nothing to show (and
  // a daily on screen stays where it is).
  if (!isActive(canonical(loadFilter()))) return null
  saveFilter(NO_FILTER)
  return NO_FILTER
}
