import { useId, useMemo, useState } from 'react'
import {
  type QuestionState,
  type Rung,
  STAGE_POINTS,
  ladder,
} from '../lib/game'
import { pickFinish } from '../lib/lyrics'
import type { Question } from '../lib/question'
import { useLyrics } from './QuestionCard'

interface Props {
  question: Question
  state: QuestionState
  /** The day was rebuilt from another device's result (src/lib/sync.ts):
   *  the guesses made there are not known here. */
  synced?: boolean
}

const SAID: Record<Rung['outcome'], string> = {
  right: '✓',
  wrong: '✗',
  hint: '💡 Took the hint',
  pass: '🤷 I don’t know',
}

/**
 * Under a question on the results screen: the answer, and — behind "See
 * guesses" — what the player did at each level they reached
 * (src/lib/game.ts `ladder`).
 */
export function RecapDetail({ question, state, synced }: Props) {
  const { kind, song } = question
  // "Finish the Lyric": the missing words are in the lyrics, which are
  // fetched (or still in memory from the game) and never saved.
  const [lyrics] = useLyrics(kind === 'finish' ? song?.ly : undefined)
  const answer = useMemo(
    () =>
      kind !== 'finish'
        ? question.answer
        : lyrics.status === 'ready' && song
          ? (pickFinish(lyrics.plain, song.n)?.answer ?? '')
          : '',
    [kind, question.answer, lyrics, song],
  )
  const rungs = synced ? null : ladder(state)
  // An older save: the guesses are known, the level of each is not.
  const loose =
    !rungs && !synced && Array.isArray(state.wrong) && state.wrong.length > 0
      ? state.wrong
      : null
  // The guesses are folded away until asked for, one question at a time.
  const [open, setOpen] = useState(false)
  const guessesId = useId()

  return (
    <div className="recap-detail">
      {answer && (
        <p className="recap-answer">
          <span className="hint-label">Answer</span> <strong>{answer}</strong>
        </p>
      )}
      {(rungs || loose) && (
        <button
          type="button"
          className="guess-toggle"
          aria-expanded={open}
          aria-controls={open ? guessesId : undefined}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? 'Hide guesses' : 'See guesses'}
        </button>
      )}
      {open && rungs && (
        <ol id={guessesId} className="rungs" aria-label="Your guesses">
          {rungs.map((r) => (
            <li key={r.stage} className={`rung ${r.outcome}`}>
              <span className="rung-pts">{STAGE_POINTS[r.stage]}</span>
              <span className="rung-said">
                {[SAID[r.outcome], r.entered].filter(Boolean).join(' ')}
              </span>
            </li>
          ))}
        </ol>
      )}
      {open && loose && (
        <div id={guessesId} className="wrong" aria-label="Wrong guesses">
          {loose.map((w, i) => (
            <span key={i} className="chip">
              ✗ {w}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
