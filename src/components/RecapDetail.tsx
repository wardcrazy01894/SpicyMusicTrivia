import { useId, useMemo, useState } from 'react'
import type { QuestionState } from '../lib/game'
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
 * guesses" — the wrong guesses the player made on the way.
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
  // A save is read back unchecked (src/lib/storage.ts): a bad one says nothing.
  const wrong =
    !synced && Array.isArray(state.wrong) && state.wrong.length > 0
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
      {wrong && (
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
      {open && wrong && (
        <div id={guessesId} className="wrong" aria-label="Wrong guesses">
          {wrong.map((w, i) => (
            <span key={i} className="chip">
              ✗ {w}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
