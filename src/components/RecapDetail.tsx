import { useId, useMemo, useState } from 'react'
import { type QuestionState, recapSteps } from '../lib/game'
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

/**
 * Under a question on the results screen: the answer, and — behind "See
 * guesses" — the wrong guesses made and hints taken on the way, in order
 * (src/lib/game.ts `recapSteps`).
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
  const steps = useMemo(
    () => (synced ? [] : recapSteps(state)),
    [synced, state],
  )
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
      {steps.length > 0 && (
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
      {open && steps.length > 0 && (
        <div id={guessesId} className="wrong">
          {steps.map((s, i) =>
            s.kind === 'hint' ? (
              <span key={i} className="chip hint">
                💡 Hint taken
              </span>
            ) : (
              <span key={i} className="chip">
                ✗ {s.text}
              </span>
            ),
          )}
        </div>
      )}
    </div>
  )
}
