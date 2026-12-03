import { useState } from 'react'
import type { Mode } from '../types'
import { MODE_LABEL } from '../types'
import type { Index } from '../lib/catalog'
import { type QuestionState, newQuestion } from '../lib/game'
import { nextFreeItem } from '../lib/freeplay'
import { type Question, buildQuestion } from '../lib/question'
import { loadFreeBest, saveFreeBest } from '../lib/storage'
import { QuestionCard } from './QuestionCard'

interface Props {
  ix: Index
  mode: Mode
}

const deal = (ix: Index, mode: Mode, recent: string[]): Question =>
  buildQuestion(ix, nextFreeItem(ix, mode, recent).key)!

/** Endless practice from the whole catalogue: no clock, no leaderboard, just a running streak. */
export function FreePlay({ ix, mode }: Props) {
  const [recent, setRecent] = useState<string[]>([])
  const [question, setQuestion] = useState<Question>(() => deal(ix, mode, []))
  const [state, setState] = useState<QuestionState>(newQuestion)
  const [run, setRun] = useState(0)
  const [points, setPoints] = useState(0)
  const [answered, setAnswered] = useState(0)
  const [best, setBest] = useState(() => loadFreeBest(mode).streak)

  const onChange = (next: QuestionState) => {
    setState(next)
    if (!next.done) return
    const newRun = next.correct ? run + 1 : 0
    setRun(newRun)
    setPoints((p) => p + next.points)
    setAnswered((n) => n + 1)
    if (newRun > best) {
      setBest(newRun)
      saveFreeBest(mode, { streak: newRun })
    }
  }

  const next = () => {
    const seen = [...recent, question.key]
    setRecent(seen)
    setQuestion(deal(ix, mode, seen))
    setState(newQuestion())
  }

  return (
    <div className="daily">
      <div className="progress">
        <span>{MODE_LABEL[mode]} · free play</span>
        <span>
          🔥 {run} <span className="muted">(best {best})</span>
        </span>
        <span>
          {points} pts · {answered} played
        </span>
      </div>
      <QuestionCard
        key={question.key}
        ix={ix}
        question={question}
        state={state}
        onChange={onChange}
      />
      {state.done && (
        <button type="button" className="primary next" autoFocus onClick={next}>
          Next question
        </button>
      )}
    </div>
  )
}
