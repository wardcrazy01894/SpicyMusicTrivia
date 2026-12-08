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
  /** The stage each of `wrong` was entered at (a hint can be taken without
   *  guessing, so it is not the guess's place in the list). Absent in saves
   *  from before it was recorded (2026-12-08). */
  wrongAt?: Stage[]
  /** The right answer as it was entered, once given. Absent as `wrongAt` is. */
  right?: string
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
    return {
      ...q,
      done: true,
      correct: true,
      points: STAGE_POINTS[q.stage],
      right: entered,
    }
  const wrong = [...q.wrong, entered]
  // A game begun before stages were recorded has guesses with no stage: its
  // list is left absent rather than filled in out of step.
  const at = stagesOf(q)
  const next = { ...q, wrong, ...(at ? { wrongAt: [...at, q.stage] } : {}) }
  if (q.stage === LAST_STAGE) return { ...next, done: true }
  return { ...next, stage: (q.stage + 1) as Stage }
}

/** The recorded stage of each wrong guess, or null if it is not all there. */
function stagesOf(q: QuestionState): Stage[] | null {
  const at = q.wrongAt ?? []
  return Array.isArray(at) && at.length === q.wrong.length ? at : null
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

/** What happened at one stage of a finished question. */
export interface Rung {
  stage: Stage
  /** right / wrong: a guess; hint: moved on without guessing; pass: "I
   *  don't know". */
  outcome: 'right' | 'wrong' | 'hint' | 'pass'
  /** The guess as entered (absent for a right answer from an older save). */
  entered?: string
}

/**
 * A finished question as it was played: one rung per stage reached, in
 * order, for the results recap. Null while it is still being played, and for
 * a save from before the stages were recorded whose wrong guesses could have
 * been made at more than one stage — the recap lists those without a stage
 * rather than invent one.
 */
export function ladder(q: QuestionState): Rung[] | null {
  // A save is read back unchecked (src/lib/storage.ts): a bad one says nothing.
  if (!q.done || !Array.isArray(q.wrong)) return null
  const missedTap = !q.correct && !q.gaveUp
  let at = q.wrong.length ? stagesOf(q) : []
  if (!at) {
    // Only one way it can have gone: every stage climbed was a wrong guess.
    const typed = q.wrong.length - (missedTap ? 1 : 0)
    if (typed === q.stage) at = q.wrong.map((_, i) => i as Stage)
    else if (typed === 0) at = [q.stage]
    else return null
  }
  const rungs: Rung[] = []
  for (let s = 0 as Stage; s < q.stage; s++) {
    const i = at.indexOf(s)
    rungs.push(
      i === -1
        ? { stage: s, outcome: 'hint' }
        : { stage: s, outcome: 'wrong', entered: q.wrong[i] },
    )
  }
  if (q.correct)
    rungs.push({
      stage: q.stage,
      outcome: 'right',
      ...(typeof q.right === 'string' ? { entered: q.right } : {}),
    })
  else if (q.gaveUp) rungs.push({ stage: q.stage, outcome: 'pass' })
  else
    rungs.push({
      stage: q.stage,
      outcome: 'wrong',
      entered: q.wrong[q.wrong.length - 1],
    })
  return rungs
}

/** A wrong guess, or a hint taken without guessing. */
export type RecapStep = { kind: 'wrong'; text: string } | { kind: 'hint' }

/**
 * What the results recap lists under a finished question: its wrong guesses
 * and the hints taken, in the order they happened. An older save whose hints
 * cannot be placed (see `ladder`) gives its wrong guesses alone.
 */
export function recapSteps(q: QuestionState): RecapStep[] {
  const rungs = ladder(q)
  if (!rungs)
    return Array.isArray(q.wrong)
      ? q.wrong.map((text) => ({ kind: 'wrong', text }))
      : []
  const steps: RecapStep[] = []
  for (const r of rungs) {
    if (r.outcome === 'wrong')
      steps.push({ kind: 'wrong', text: r.entered ?? '' })
    else if (r.outcome === 'hint') steps.push({ kind: 'hint' })
  }
  return steps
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
