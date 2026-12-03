import { useState } from 'react'
import type { Era, Mode } from '../types'
import { ERAS, MODE_LABEL } from '../types'
import type { Index } from '../lib/catalog'
import { type QuestionState, newQuestion } from '../lib/game'
import { decadeLabel, nextFreeItem } from '../lib/freeplay'
import { type Question, buildQuestion } from '../lib/question'
import { loadFreeBest, saveFreeBest } from '../lib/storage'
import { QuestionCard } from './QuestionCard'
import { EraStrip, Reel } from './Reel'

interface Props {
  ix: Index
  mode: Mode
  /** A decade crate (1980, 1990, …): only albums from those ten years. */
  decade?: number
}

/** The era the n-th question of a decade game comes from. */
function eraFor(mode: Mode, n: number): Era | undefined {
  // The Time Machine keeps travelling: classic → now, and round again.
  if (mode === 'eras') return ERAS[n % ERAS.length]
  if (mode === 'spin') return ERAS[Math.floor(Math.random() * ERAS.length)]
  return undefined
}

function deal(
  ix: Index,
  mode: Mode,
  recent: string[],
  decade: number | undefined,
  era: Era | undefined,
): Question {
  const only =
    decade !== undefined
      ? (it: { year: number }) => Math.floor(it.year / 10) * 10 === decade
      : era
        ? (it: { era: Era }) => it.era === era
        : undefined
  return buildQuestion(
    ix,
    nextFreeItem(ix, mode, recent, Math.random, only).key,
  )!
}

/** Endless practice from the whole catalogue: no clock, no leaderboard, just a running streak. */
export function FreePlay({ ix, mode, decade }: Props) {
  const bestKey = decade === undefined ? mode : `${mode}:${decade}`
  const [recent, setRecent] = useState<string[]>([])
  const [era, setEra] = useState(() => eraFor(mode, 0))
  const [question, setQuestion] = useState<Question>(() =>
    deal(ix, mode, [], decade, era),
  )
  const [state, setState] = useState<QuestionState>(newQuestion)
  const [spinning, setSpinning] = useState(mode === 'spin')
  const [run, setRun] = useState(0)
  const [points, setPoints] = useState(0)
  const [answered, setAnswered] = useState(0)
  const [best, setBest] = useState(() => loadFreeBest(bestKey).streak)

  const onChange = (next: QuestionState) => {
    setState(next)
    if (!next.done) return
    const newRun = next.correct ? run + 1 : 0
    setRun(newRun)
    setPoints((p) => p + next.points)
    setAnswered((n) => n + 1)
    if (newRun > best) {
      setBest(newRun)
      saveFreeBest(bestKey, { streak: newRun })
    }
  }

  const next = () => {
    const seen = [...recent, question.key]
    const nextEra = eraFor(mode, seen.length)
    setRecent(seen)
    setEra(nextEra)
    setQuestion(deal(ix, mode, seen, decade, nextEra))
    setState(newQuestion())
    setSpinning(mode === 'spin')
  }

  return (
    <div className="daily">
      <div className="progress">
        <span>
          {decade === undefined
            ? MODE_LABEL[mode]
            : `The ${decadeLabel(decade)} crate`}{' '}
          · free play
        </span>
        <span>
          🔥 {run} <span className="muted">(best {best})</span>
        </span>
        <span>
          {points} pts · {answered} played
        </span>
      </div>
      {era && !spinning && <EraStrip era={era} />}
      {spinning && era ? (
        <Reel key={question.key} era={era} onDone={() => setSpinning(false)} />
      ) : (
        <QuestionCard
          key={question.key}
          ix={ix}
          question={question}
          state={state}
          onChange={onChange}
        />
      )}
      {state.done && (
        <button type="button" className="primary next" autoFocus onClick={next}>
          Next question
        </button>
      )}
    </div>
  )
}
