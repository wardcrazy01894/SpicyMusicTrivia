import { describe, expect, it } from 'vitest'
import {
  STAGE_POINTS,
  giveUp,
  guess,
  mark,
  newQuestion,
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
  it('a question is untouched until it is guessed at, hinted or ended', () => {
    expect(untouched(newQuestion())).toBe(true)
    expect(untouched(takeHint(newQuestion()))).toBe(false)
    expect(untouched(guess(newQuestion(), false, 'nope'))).toBe(false)
    expect(untouched(guess(newQuestion(), true, 'yes'))).toBe(false)
    expect(untouched(giveUp(newQuestion()))).toBe(false)
  })
})
