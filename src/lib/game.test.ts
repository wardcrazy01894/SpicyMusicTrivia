import { describe, expect, it } from 'vitest'
import {
  type QuestionState,
  type Stage,
  STAGE_POINTS,
  giveUp,
  guess,
  ladder,
  mark,
  newQuestion,
  recapSteps,
  takeHint,
  totalPoints,
  untouched,
} from './game'

describe('the hint ladder', () => {
  it('pays 100 / 75 / 50 / 25 by stage (the worker has the same table)', () => {
    expect([...STAGE_POINTS]).toEqual([100, 75, 50, 25])
  })
  it('a right answer ends the question for the stage it was given at', () => {
    const q = guess(takeHint(newQuestion()), true, 'x')
    expect(q).toMatchObject({ done: true, correct: true, points: 75, stage: 1 })
    expect(mark(q)).toBe('3')
  })
  it('a wrong typed guess costs a stage and is remembered', () => {
    const q = guess(newQuestion(), false, 'Wrong One')
    expect(q).toMatchObject({ done: false, stage: 1, wrong: ['Wrong One'] })
  })
  it('a wrong multiple-choice pick ends it with nothing', () => {
    let q = newQuestion()
    for (let i = 0; i < 3; i++) q = takeHint(q)
    expect(q.stage).toBe(3)
    expect(takeHint(q)).toBe(q)
    q = guess(q, false, 'Nope')
    expect(q).toMatchObject({ done: true, correct: false, points: 0 })
    expect(mark(q)).toBe('0')
  })
  it('"I don\'t know" ends it for 0; nothing changes a finished question', () => {
    const q = giveUp(newQuestion())
    expect(q).toMatchObject({ done: true, gaveUp: true, points: 0 })
    expect(guess(q, true, 'x')).toBe(q)
    expect(takeHint(q)).toBe(q)
    expect(giveUp(q)).toBe(q)
  })
  it('totals and marks a day', () => {
    const qs = [
      guess(newQuestion(), true, 'a'),
      guess(takeHint(takeHint(newQuestion())), true, 'a'),
      giveUp(newQuestion()),
    ]
    expect(totalPoints(qs)).toBe(150)
    expect(qs.map(mark).join('')).toBe('420')
  })
  it('remembers the stage of each wrong guess, and the right one as entered', () => {
    // Wrong at 100, a hint taken at 75, wrong at 50, right at 25.
    let q = guess(newQuestion(), false, 'First')
    q = takeHint(q)
    q = guess(q, false, 'Second')
    q = guess(q, true, 'the answer')
    expect(q).toMatchObject({
      wrong: ['First', 'Second'],
      wrongAt: [0, 2],
      right: 'the answer',
    })
  })
  it('a question is untouched until it is guessed at, hinted or ended', () => {
    expect(untouched(newQuestion())).toBe(true)
    expect(untouched(takeHint(newQuestion()))).toBe(false)
    expect(untouched(guess(newQuestion(), false, 'nope'))).toBe(false)
    expect(untouched(guess(newQuestion(), true, 'yes'))).toBe(false)
    expect(untouched(giveUp(newQuestion()))).toBe(false)
  })
})

describe('the ladder as it was climbed (results recap)', () => {
  it('says what happened at each stage reached, in order', () => {
    let q = guess(newQuestion(), false, 'First')
    q = takeHint(q)
    q = guess(q, false, 'Second')
    q = guess(q, true, 'the answer')
    expect(ladder(q)).toEqual([
      { stage: 0, outcome: 'wrong', entered: 'First' },
      { stage: 1, outcome: 'hint' },
      { stage: 2, outcome: 'wrong', entered: 'Second' },
      { stage: 3, outcome: 'right', entered: 'the answer' },
    ])
  })
  it('right first time is one rung', () => {
    expect(ladder(guess(newQuestion(), true, 'Yes'))).toEqual([
      { stage: 0, outcome: 'right', entered: 'Yes' },
    ])
  })
  it('ends on "I don’t know" at the stage it was said', () => {
    const q = giveUp(guess(takeHint(newQuestion()), false, 'Nope'))
    expect(ladder(q)).toEqual([
      { stage: 0, outcome: 'hint' },
      { stage: 1, outcome: 'wrong', entered: 'Nope' },
      { stage: 2, outcome: 'pass' },
    ])
  })
  it('ends on the wrong tap of a missed multiple choice', () => {
    let q = newQuestion()
    for (let i = 0; i < 3; i++) q = takeHint(q)
    q = guess(q, false, 'Wrong Tap')
    expect(ladder(q)).toEqual([
      { stage: 0, outcome: 'hint' },
      { stage: 1, outcome: 'hint' },
      { stage: 2, outcome: 'hint' },
      { stage: 3, outcome: 'wrong', entered: 'Wrong Tap' },
    ])
  })
  it('has nothing to say about a question still being played', () => {
    expect(ladder(newQuestion())).toBeNull()
    expect(ladder(guess(newQuestion(), false, 'x'))).toBeNull()
  })

  describe('a save from before the stages were recorded', () => {
    const old = (over: Partial<QuestionState>): QuestionState => ({
      ...newQuestion(),
      done: true,
      ...over,
    })
    it('is read exactly when there is only one way it can have gone', () => {
      // No wrong guesses: every stage climbed was a hint.
      expect(ladder(old({ stage: 2, correct: true, points: 50 }))).toEqual([
        { stage: 0, outcome: 'hint' },
        { stage: 1, outcome: 'hint' },
        { stage: 2, outcome: 'right' },
      ])
      // As many wrong guesses as stages climbed: one at each.
      expect(
        ladder(old({ stage: 2, wrong: ['a', 'b'], gaveUp: true })),
      ).toEqual([
        { stage: 0, outcome: 'wrong', entered: 'a' },
        { stage: 1, outcome: 'wrong', entered: 'b' },
        { stage: 2, outcome: 'pass' },
      ])
      // Hints all the way, then the wrong tap.
      expect(ladder(old({ stage: 3, wrong: ['tap'] }))).toEqual([
        { stage: 0, outcome: 'hint' },
        { stage: 1, outcome: 'hint' },
        { stage: 2, outcome: 'hint' },
        { stage: 3, outcome: 'wrong', entered: 'tap' },
      ])
    })
    it('is not guessed at when a wrong guess could have been at either stage', () => {
      expect(
        ladder(old({ stage: 2, wrong: ['a'], correct: true, points: 50 })),
      ).toBeNull()
    })
    it('keeps playing: a guess made after an update does not misplace the old ones', () => {
      // One wrong guess and one hint before the update; which came first is
      // not known, so the new guess's stage is not recorded against it.
      const before: QuestionState = {
        ...newQuestion(),
        stage: 2,
        wrong: ['a'],
      }
      const q = guess(guess(before, false, 'b'), true, 'c')
      expect(q.wrong).toEqual(['a', 'b'])
      expect(ladder(q)).toBeNull()
    })
  })
  it('has nothing to say about a save whose guesses are not a list', () => {
    for (const wrong of [undefined, 'junk', null])
      expect(
        ladder({
          ...newQuestion(),
          stage: 3,
          done: true,
          wrong: wrong as unknown as string[],
        }),
      ).toBeNull()
  })
  it('treats a stage list that does not fit the guesses as absent', () => {
    const q = {
      ...guess(newQuestion(), true, 'Yes'),
      wrongAt: 'junk' as unknown as Stage[],
    }
    expect(ladder(q)).toEqual([{ stage: 0, outcome: 'right', entered: 'Yes' }])
  })
})

describe('the steps shown under a question in the recap', () => {
  const wrong = (text: string) => ({ kind: 'wrong', text })
  const hint = { kind: 'hint' }

  it('lists wrong guesses and hints taken in the order they happened', () => {
    let q = guess(newQuestion(), false, 'No')
    q = takeHint(q)
    q = guess(q, false, 'Nope')
    q = guess(q, true, 'Yes')
    expect(recapSteps(q)).toEqual([wrong('No'), hint, wrong('Nope')])
  })
  it('shows a hint taken on a question with no wrong guess', () => {
    const q = guess(takeHint(newQuestion()), true, 'Yes')
    expect(recapSteps(q)).toEqual([hint])
  })
  it('has nothing for a first-time right answer, nor for "I don’t know" alone', () => {
    expect(recapSteps(guess(newQuestion(), true, 'Yes'))).toEqual([])
    expect(recapSteps(giveUp(newQuestion()))).toEqual([])
  })
  it('includes the wrong guess a question ended on', () => {
    let q = newQuestion()
    for (const g of ['a', 'b', 'c', 'd']) q = guess(q, false, g)
    expect(q.done).toBe(true)
    expect(recapSteps(q)).toEqual(['a', 'b', 'c', 'd'].map(wrong))
  })
  it('places hints before a wrong guess the question ended on', () => {
    let q = newQuestion()
    for (let i = 0; i < 3; i++) q = takeHint(q)
    q = guess(q, false, 'd')
    expect(q.done).toBe(true)
    expect(recapSteps(q)).toEqual([hint, hint, hint, wrong('d')])
  })
  it('keeps the order when it ended in "I don’t know"', () => {
    const q = giveUp(takeHint(guess(newQuestion(), false, 'No')))
    expect(recapSteps(q)).toEqual([wrong('No'), hint])
  })
  it('an older save whose hints cannot be placed shows its wrong guesses only', () => {
    const q: QuestionState = {
      ...newQuestion(),
      stage: 2,
      done: true,
      correct: true,
      points: 50,
      wrong: ['river'],
    }
    expect(recapSteps(q)).toEqual([wrong('river')])
  })
  it('has nothing to say about a save whose guesses are not a list', () => {
    expect(
      recapSteps({
        ...newQuestion(),
        done: true,
        wrong: 'junk' as unknown as string[],
      }),
    ).toEqual([])
  })
})
