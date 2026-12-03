/**
 * Can a saved daily be opened as it is? One rule, shared by the home screen
 * (which decides whether a daily's button works) and the game (which decides
 * whether to resume the save or start afresh) — so the button never opens a
 * game the save cannot supply. Pure.
 */
import type { Index } from './catalog'
import { QUESTIONS_PER_DAY } from './daily'
import { buildQuestion } from './question'
import type { DailyGame } from './storage'

type Saved = Pick<DailyGame, 'lineup' | 'questions'>

/** The right shape: a full lineup, and an answer slot for each question. */
export function isWhole(g: Saved): boolean {
  return (
    g.lineup.length === QUESTIONS_PER_DAY &&
    g.questions.length === QUESTIONS_PER_DAY
  )
}

/**
 * A catalogue update may have changed today's lineup after this player
 * started: they keep THEIR lineup as long as every question in it still
 * exists. A FINISHED day is kept whatever happened to the catalogue: its
 * result stands (the recap just leaves out a question that no longer exists).
 */
export function resumable(ix: Index, g: Saved): boolean {
  return (
    isWhole(g) &&
    (g.questions.every((q) => q.done) ||
      g.lineup.every((key) => !!buildQuestion(ix, key)))
  )
}
