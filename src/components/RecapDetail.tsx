import { useMemo } from 'react'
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
 * Under a question on the results screen: the answer, and what the player
 * did at each level they reached (src/lib/game.ts `ladder`).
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

  return (
    <div className="recap-detail">
      {answer && (
        <p className="recap-answer">
          <span className="hint-label">Answer</span> <strong>{answer}</strong>
        </p>
      )}
      {rungs && (
        <ol className="rungs" aria-label="Your guesses">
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
      {/* An older save: the guesses are known, the level of each is not. */}
      {!rungs &&
        !synced &&
        Array.isArray(state.wrong) &&
        state.wrong.length > 0 && (
          <div className="wrong" aria-label="Wrong guesses">
            {state.wrong.map((w, i) => (
              <span key={i} className="chip">
                ✗ {w}
              </span>
            ))}
          </div>
        )}
    </div>
  )
}
