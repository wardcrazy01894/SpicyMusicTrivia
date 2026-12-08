import { type ReactNode, useId, useMemo, useState } from 'react'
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
  /** Reopen the question as it was left. */
  onOpen: () => void
  /** The row's own line: its mark, game and name. */
  children: ReactNode
}

/**
 * A question on the results screen: one block, holding the button that
 * reopens the question, its points and — where there is something to show —
 * a "See guesses" toggle. Nothing hangs under the block until that is
 * pressed; then the answer and the wrong guesses made and hints taken on the
 * way, in order (src/lib/game.ts `recapSteps`), drop down beneath it.
 */
export function RecapRow({ question, state, synced, onOpen, children }: Props) {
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
  // Folded away until asked for, one question at a time.
  const [open, setOpen] = useState(false)
  const detailId = useId()
  const openId = useId()
  // Every other game's row already names its answer, so with no guess to
  // show there is nothing to open. A lyric's missing words are in no row.
  const toggle =
    steps.length > 0 ? 'guesses' : kind === 'finish' && answer ? 'answer' : null

  return (
    <li>
      <div className="recap-row">
        <button
          type="button"
          id={openId}
          className="recap-open"
          onClick={onOpen}
        >
          {children}
        </button>
        {toggle && (
          <button
            type="button"
            className="guess-toggle"
            aria-expanded={open}
            aria-controls={open ? detailId : undefined}
            // Five rows, five toggles of the same name: say whose this is.
            aria-describedby={openId}
            onClick={() => setOpen((o) => !o)}
          >
            <span className="guess-verb">{open ? 'Hide' : 'See'}</span> {toggle}
          </button>
        )}
        <span className="pts">+{state.points}</span>
      </div>
      {toggle && open && (
        <div id={detailId} className="recap-detail">
          {answer && (
            <p className="recap-answer">
              <span className="hint-label">Answer</span>{' '}
              <strong>{answer}</strong>
            </p>
          )}
          {steps.length > 0 && (
            <div className="wrong">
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
      )}
    </li>
  )
}
