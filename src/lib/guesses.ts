/**
 * A finished daily's guesses, as they travel to the leaderboard and back:
 * what a player's row opens to show the others who finished that daily
 * (docs/PLAN.md §API, "Guesses"). Pure, no DOM.
 *
 * One entry per question, in the order asked: the question's key (a game's
 * lineup can differ from player to player: a swapped lyric, a pinned day)
 * and what the results recap lists under it (`recapSteps`) — each wrong
 * guess as entered, and `null` for a hint taken without guessing. The worker
 * checks the same shape (`validateGuesses` in worker/api-lib.mjs).
 */
import { type RecapStep, LAST_STAGE, ladder, recapSteps } from './game'
import type { DailyGame } from './storage'

/** The wire form: `k` the question's key, `s` its steps. */
export type Guesses = { k: string; s: (string | null)[] }[]

/** A guess is kept this long at most (the worker refuses a longer one). */
export const MAX_GUESS = 80
/** Most steps one question can have: one per stage of the ladder. */
const MAX_STEPS = LAST_STAGE + 1

/**
 * What to send with a finished day's score. Null when there is nothing true
 * to send: a day still being played, one rebuilt from another device (its
 * guesses were made there), or an old save whose hints cannot be placed.
 */
export function guessesOf(game: DailyGame): Guesses | null {
  const { lineup, questions } = game
  if (game.synced || lineup.length !== questions.length) return null
  if (!questions.every((q) => q.done && ladder(q))) return null
  return questions.map((q, i) => ({
    k: lineup[i],
    s: recapSteps(q).map((step) =>
      step.kind === 'hint' ? null : step.text.slice(0, MAX_GUESS),
    ),
  }))
}

/** One question of another player's day. */
export interface Played {
  key: string
  steps: RecapStep[]
}

/**
 * A leaderboard row's guesses as the worker served them — untrusted, so
 * anything but one well-formed entry per mark reads as none at all.
 */
export function readGuesses(raw: unknown, marks: string): Played[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length !== marks.length)
    return null
  const out: Played[] = []
  for (const entry of raw as { k?: unknown; s?: unknown }[]) {
    if (!entry || typeof entry.k !== 'string' || !Array.isArray(entry.s))
      return null
    if (entry.s.length > MAX_STEPS) return null
    const steps: RecapStep[] = []
    for (const step of entry.s as unknown[]) {
      if (step === null) steps.push({ kind: 'hint' })
      else if (typeof step === 'string')
        steps.push({ kind: 'wrong', text: step })
      else return null
    }
    out.push({ key: entry.k, steps })
  }
  return out
}
