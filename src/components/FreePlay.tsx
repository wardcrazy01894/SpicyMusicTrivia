import { useMemo, useState } from 'react'
import type { Era, Mode } from '../types'
import { ERAS, MODE_LABEL } from '../types'
import type { Index, Item } from '../lib/catalog'
import { type Filter, describe, isActive, matches } from '../lib/filter'
import { type QuestionState, newQuestion, untouched } from '../lib/game'
import { decades, freePool, nextFreeItem } from '../lib/freeplay'
import { type Question, buildQuestion } from '../lib/question'
import { loadFreeBest, saveFreeBest } from '../lib/storage'
import { FilterPanel } from './FilterPanel'
import { QuestionCard } from './QuestionCard'
import { EraStrip, Reel } from './Reel'

interface Props {
  ix: Index
  mode: Mode
  /** Opened from a decade crate: start filtered to that decade. */
  decade?: number
  /** The player's music preferences, shared with the dailies. */
  prefs: Filter
  onPrefsChange: (next: Filter) => void
}

/** The era the n-th question of a decade game comes from. */
function eraFor(mode: Mode, n: number): Era | undefined {
  // The Time Machine keeps travelling: classic → now, and round again.
  if (mode === 'eras') return ERAS[n % ERAS.length]
  if (mode === 'spin') return ERAS[Math.floor(Math.random() * ERAS.length)]
  return undefined
}

/**
 * The next question: one that passes the filter and, in a decade game, comes
 * from the slot's era. If the two together leave nothing, the filter wins (it
 * is what the player asked for); if the filter alone leaves nothing, anything.
 */
function deal(
  ix: Index,
  mode: Mode,
  recent: string[],
  filter: Filter,
  era: Era | undefined,
): Question {
  const wanted = (it: Item) => matches(filter, it)
  const both = (it: Item) => wanted(it) && (!era || it.era === era)
  const only = freePool(ix, mode).some(both) ? both : wanted
  return buildQuestion(
    ix,
    nextFreeItem(ix, mode, recent, Math.random, only).key,
  )!
}

/** Endless practice from the whole catalogue: no clock, no leaderboard, just a running streak. */
export function FreePlay({ ix, mode, decade, prefs, onPrefsChange }: Props) {
  const [filter, setFilter] = useState<Filter>(() =>
    decade === undefined ? prefs : { decades: [decade], genres: [] },
  )
  // A filtered run is its own record: it must not pad the game's real best.
  const bestKey = isActive(filter) ? `${mode}:filtered` : mode
  const [recent, setRecent] = useState<string[]>([])
  const [era, setEra] = useState(() => eraFor(mode, 0))
  const [question, setQuestion] = useState<Question>(() =>
    deal(ix, mode, [], filter, era),
  )
  const [state, setState] = useState<QuestionState>(newQuestion)
  const [spinning, setSpinning] = useState(mode === 'spin')
  const [run, setRun] = useState(0)
  const [points, setPoints] = useState(0)
  const [answered, setAnswered] = useState(0)
  const best = loadFreeBest(bestKey).streak

  const available = useMemo(
    () => freePool(ix, mode).filter((it) => matches(filter, it)).length,
    [ix, mode, filter],
  )
  const allDecades = useMemo(() => decades(ix, 5), [ix])
  const shownEra = ix.item.get(question.key)?.era

  const onChange = (next: QuestionState) => {
    setState(next)
    if (!next.done) return
    const newRun = next.correct ? run + 1 : 0
    setRun(newRun)
    setPoints((p) => p + next.points)
    setAnswered((n) => n + 1)
    if (newRun > best) saveFreeBest(bestKey, { streak: newRun })
  }

  const next = () => {
    const seen = [...recent, question.key]
    const nextEra = eraFor(mode, seen.length)
    setRecent(seen)
    setEra(nextEra)
    setQuestion(deal(ix, mode, seen, filter, nextEra))
    setState(newQuestion())
    setSpinning(mode === 'spin')
  }

  // A lyric question whose lyrics will not load: deal another in its place.
  // Nothing was played, so nothing is counted and the run goes on.
  const swap = () => {
    const seen = [...recent, question.key]
    setRecent(seen)
    setQuestion(deal(ix, mode, seen, filter, era))
    setState(newQuestion())
  }

  const changeFilter = (to: Filter) => {
    setFilter(to)
    // A crate is a visit, not a preference: what is ticked inside one is not
    // remembered over the player's own music (which the dailies use too).
    if (decade === undefined) onPrefsChange(to)
    // A run is counted under one filter: changing it starts a new run.
    setRun(0)
    // A question nobody has touched yet is swapped for one that fits.
    const current = ix.item.get(question.key)
    if (untouched(state) && current && !matches(to, current)) {
      setQuestion(deal(ix, mode, recent, to, era))
      setState(newQuestion())
    }
  }

  return (
    <div className="daily">
      <div className="progress">
        <span>{MODE_LABEL[mode]} · free play</span>
        <span>
          🔥 {run} <span className="muted">(best {Math.max(best, run)})</span>
        </span>
        <span>
          {points} pts · {answered} played
        </span>
      </div>

      <FilterPanel
        filter={filter}
        decades={allDecades}
        onChange={changeFilter}
        summary={
          <>
            🎚️ Playing: <strong>{describe(filter)}</strong>{' '}
            <span className="muted">
              · {available} question{available === 1 ? '' : 's'}
            </span>
          </>
        }
        note={
          decade === undefined
            ? 'Nothing ticked means everything. This is your music everywhere: the dailies use it too.'
            : 'Nothing ticked means everything. What you tick in a crate is only for this visit.'
        }
      >
        {available === 0 && (
          <p className="dialog-message" role="status">
            Nothing fits that combination, so you’re getting everything.
          </p>
        )}
      </FilterPanel>

      {/* The era the question is really from: when the filter and the slot's
          era cannot both be met the filter wins, and the strip must not lie. */}
      {era && !spinning && <EraStrip era={shownEra ?? era} />}
      {spinning && era ? (
        <Reel key={question.key} era={era} onDone={() => setSpinning(false)} />
      ) : (
        <QuestionCard
          key={question.key}
          ix={ix}
          question={question}
          state={state}
          onChange={onChange}
          onSwap={swap}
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
