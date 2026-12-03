import { useMemo, useState } from 'react'
import type { Era, Mode } from '../types'
import { ERAS, MODE_LABEL } from '../types'
import type { Index, Item } from '../lib/catalog'
import {
  type Filter,
  GENRES,
  describe,
  isActive,
  matches,
  toggle,
} from '../lib/filter'
import { type QuestionState, newQuestion } from '../lib/game'
import { decadeLabel, decades, freePool, nextFreeItem } from '../lib/freeplay'
import { type Question, buildQuestion } from '../lib/question'
import {
  loadFilter,
  loadFreeBest,
  saveFilter,
  saveFreeBest,
} from '../lib/storage'
import { QuestionCard } from './QuestionCard'
import { EraStrip, Reel } from './Reel'

interface Props {
  ix: Index
  mode: Mode
  /** Opened from a decade crate: start filtered to that decade. */
  decade?: number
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
export function FreePlay({ ix, mode, decade }: Props) {
  const [filter, setFilter] = useState<Filter>(() =>
    decade === undefined ? loadFilter() : { decades: [decade], genres: [] },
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

  const changeFilter = (to: Filter) => {
    setFilter(to)
    // A crate is a visit, not a preference: what is ticked inside one is not
    // remembered over the player's own filter.
    if (decade === undefined) saveFilter(to)
    // A run is counted under one filter: changing it starts a new run.
    setRun(0)
    // A question nobody has touched yet is swapped for one that fits.
    const untouched = !state.done && state.stage === 0 && !state.wrong.length
    const current = ix.item.get(question.key)
    if (untouched && current && !matches(to, current)) {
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

      <details className="filters">
        <summary>
          🎚️ Playing: <strong>{describe(filter)}</strong>{' '}
          <span className="muted">
            · {available} question{available === 1 ? '' : 's'}
          </span>
        </summary>
        <fieldset>
          <legend>Decades</legend>
          {allDecades.map((d) => (
            <label key={d} className="tick">
              <input
                type="checkbox"
                checked={filter.decades.includes(d)}
                onChange={() =>
                  changeFilter({
                    ...filter,
                    decades: toggle(filter.decades, d),
                  })
                }
              />
              <span>{decadeLabel(d)}</span>
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Genres</legend>
          {GENRES.map((g) => (
            <label key={g} className="tick">
              <input
                type="checkbox"
                checked={filter.genres.includes(g)}
                onChange={() =>
                  changeFilter({ ...filter, genres: toggle(filter.genres, g) })
                }
              />
              <span>{g}</span>
            </label>
          ))}
        </fieldset>
        {available === 0 && (
          <p className="dialog-message" role="status">
            Nothing fits that combination, so you’re getting everything.
          </p>
        )}
        <div className="row">
          {isActive(filter) && (
            <button
              type="button"
              className="quiet"
              onClick={() => changeFilter({ decades: [], genres: [] })}
            >
              Clear filters
            </button>
          )}
          <span className="muted small">
            Nothing ticked means everything. Filters are for free play; the
            dailies stay the same for everyone.
          </span>
        </div>
      </details>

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
