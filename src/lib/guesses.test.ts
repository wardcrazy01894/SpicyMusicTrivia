import { describe, expect, it } from 'vitest'
import {
  type QuestionState,
  giveUp,
  guess,
  newQuestion,
  takeHint,
} from './game'
import { MAX_GUESS, guessesOf, readGuesses } from './guesses'
import { marks } from './share'
import type { DailyGame } from './storage'

const right = (q: QuestionState) => guess(q, true, 'Right One')
const wrong = (q: QuestionState, text: string) => guess(q, false, text)

/** Five questions, each played a different way. */
const QUESTIONS: QuestionState[] = [
  right(newQuestion()),
  right(wrong(newQuestion(), 'Amber Nights')),
  right(wrong(takeHint(newQuestion()), 'Bison Nights')),
  giveUp(takeHint(newQuestion())),
  wrong(
    wrong(wrong(wrong(newQuestion(), 'one'), 'two'), 'three'),
    'the wrong tap',
  ),
]
const LINEUP = ['tracks:al1', 'cover:al2', 'clip:s3', 'finish:s4', 'lyric:s5']
const game = (over: Partial<DailyGame> = {}): DailyGame => ({
  mode: 'mix',
  dateKey: '2026-12-11',
  lineup: LINEUP,
  questions: QUESTIONS,
  ...over,
})

describe('guessesOf', () => {
  it('a finished day: each question, with its wrong guesses and hints in order', () => {
    expect(guessesOf(game())).toEqual([
      { k: 'tracks:al1', s: [] },
      { k: 'cover:al2', s: ['Amber Nights'] },
      { k: 'clip:s3', s: [null, 'Bison Nights'] },
      { k: 'finish:s4', s: [null] },
      { k: 'lyric:s5', s: ['one', 'two', 'three', 'the wrong tap'] },
    ])
  })
  it('nothing for a day still being played', () => {
    const questions = [...QUESTIONS.slice(0, 4), newQuestion()]
    expect(guessesOf(game({ questions }))).toBeNull()
  })
  it('nothing for a day rebuilt from another device: its guesses are not known here', () => {
    expect(guessesOf(game({ synced: true }))).toBeNull()
  })
  it('nothing for an old save whose hints cannot be placed', () => {
    // Two stages climbed, one wrong guess, no record of which stage it was at.
    const old: QuestionState = {
      stage: 2,
      wrong: ['somewhere'],
      done: true,
      correct: true,
      gaveUp: false,
      points: 50,
    }
    const questions = [old, ...QUESTIONS.slice(1)]
    expect(guessesOf(game({ questions }))).toBeNull()
  })
  it('nothing when the lineup and the questions do not line up', () => {
    expect(guessesOf(game({ lineup: LINEUP.slice(1) }))).toBeNull()
  })
  it('a very long guess is cut short', () => {
    const long = right(wrong(newQuestion(), 'x'.repeat(500)))
    const questions = [long, ...QUESTIONS.slice(1)]
    expect(guessesOf(game({ questions }))?.[0].s[0]).toHaveLength(MAX_GUESS)
  })
})

describe('readGuesses', () => {
  const MARKS = marks(QUESTIONS)
  const sent = () => JSON.parse(JSON.stringify(guessesOf(game()))) as unknown

  it('reads back what was sent, as recap steps', () => {
    expect(readGuesses(sent(), MARKS)).toEqual([
      { key: 'tracks:al1', steps: [] },
      { key: 'cover:al2', steps: [{ kind: 'wrong', text: 'Amber Nights' }] },
      {
        key: 'clip:s3',
        steps: [{ kind: 'hint' }, { kind: 'wrong', text: 'Bison Nights' }],
      },
      { key: 'finish:s4', steps: [{ kind: 'hint' }] },
      {
        key: 'lyric:s5',
        steps: ['one', 'two', 'three', 'the wrong tap'].map((text) => ({
          kind: 'wrong',
          text,
        })),
      },
    ])
  })
  it('nothing for anything that is not a list of one entry per mark', () => {
    for (const bad of [
      undefined,
      null,
      'x',
      {},
      [],
      (sent() as unknown[]).slice(1),
      [1, 2, 3, 4, 5],
      [{ k: 'a:b' }, {}, {}, {}, {}],
    ])
      expect(readGuesses(bad, MARKS)).toBeNull()
  })
  it('nothing when a step is neither a guess nor a hint', () => {
    const raw = sent() as { s: unknown[] }[]
    raw[1].s = [7]
    expect(readGuesses(raw, MARKS)).toBeNull()
  })
  it('nothing when a question has more steps than the ladder has stages', () => {
    const raw = sent() as { s: unknown[] }[]
    raw[4].s = ['a', 'b', 'c', 'd', 'e']
    expect(readGuesses(raw, MARKS)).toBeNull()
  })
})
