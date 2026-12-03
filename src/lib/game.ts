/**
 * The question state machine — pure, no DOM. The same ladder for every kind
 * of question; the earlier you answer, the more it is worth:
 *   stage 0  the bare question           100
 *   stage 1  + a hint                     75
 *   stage 2  + a bigger hint              50
 *   stage 3  multiple choice (4 taps)     25
 * A wrong typed guess costs the stage (it advances the ladder); a wrong
 * multiple-choice pick, or "I don't know" at any stage, ends it with 0.
 * What counts as right is the question's business (src/lib/question.ts).
 */

export const STAGE_POINTS = [100, 75, 50, 25] as const
export const LAST_STAGE = 3
export const MAX_QUESTION_POINTS = STAGE_POINTS[0]

export type Stage = 0 | 1 | 2 | 3

export interface QuestionState {
  stage: Stage
  /** Wrong guesses so far, as they were entered, in order. */
  wrong: string[]
  done: boolean
  correct: boolean
  gaveUp: boolean
  points: number
}

export function newQuestion(): QuestionState {
  return {
    stage: 0,
    wrong: [],
    done: false,
    correct: false,
    gaveUp: false,
    points: 0,
  }
}

/** Submit an answer (typed at stages 0–2, tapped at stage 3). */
export function guess(
  q: QuestionState,
  right: boolean,
  entered: string,
): QuestionState {
  if (q.done) return q
  if (right)
    return { ...q, done: true, correct: true, points: STAGE_POINTS[q.stage] }
  const wrong = [...q.wrong, entered]
  if (q.stage === LAST_STAGE) return { ...q, wrong, done: true }
  return { ...q, wrong, stage: (q.stage + 1) as Stage }
}

/** Ask for the next hint without guessing. No-op at the last stage. */
export function takeHint(q: QuestionState): QuestionState {
  if (q.done || q.stage === LAST_STAGE) return q
  return { ...q, stage: (q.stage + 1) as Stage }
}

/** "I don't know" — reveal the answer for 0. */
export function giveUp(q: QuestionState): QuestionState {
  if (q.done) return q
  return { ...q, done: true, gaveUp: true }
}

/**
 * Nobody has guessed at it, taken a hint on it or ended it — the only state
 * in which a question may still be swapped for another.
 */
export function untouched(q: QuestionState): boolean {
  return !q.done && q.stage === 0 && q.wrong.length === 0
}

export function totalPoints(qs: QuestionState[]): number {
  return qs.reduce((sum, q) => sum + q.points, 0)
}

/**
 * One character per question for the share card / leaderboard:
 * '4' no hints … '1' multiple choice, '0' missed.
 */
export function mark(q: QuestionState): string {
  return q.correct ? String(4 - q.stage) : '0'
}
