import { useEffect, useId, useState } from 'react'
import type { Mode } from '../types'
import { MODES, MODE_EMOJI, MODE_LABEL } from '../types'
import { type Board, fetchBoard, fetchBoards } from '../lib/api'
import type { Index } from '../lib/catalog'
import { type Played, readGuesses } from '../lib/guesses'
import { buildQuestion, recapLabel } from '../lib/question'
import {
  boardChoices,
  boardId,
  boardLabel,
  boardSuffix,
  chooseBoard,
} from '../lib/board'
import { type Filter, NO_FILTER } from '../lib/filter'
import { squares } from '../lib/share'
import { getDateKey } from '../lib/daily'
import { PlayerStats } from './PlayerStats'

interface Props {
  /** The catalogue, to name the questions behind a row's guesses. Without
   *  it (still loading) the rows are names only. */
  ix?: Index | null
  mode: Mode
  /** The player's music: a filtered daily has a leaderboard of its own. */
  filter?: Filter
  /** Under a finished Deep Cuts daily: that game's Deep Cuts board for
   *  `filter`. On the standalone screen the Deep Cuts boards are chips. */
  deep?: boolean
  dateKey: string
  token: string
  /** Bumped by the parent when a score or name changed, to refetch. */
  refreshKey?: number
  /** Given on the standalone screen: shows the game tabs and the boards. */
  onModeChange?: (m: Mode) => void
  /** How long to wait for the list of boards before going on without it. */
  listWaitMs?: number
  /** The viewer's real local day, for a player's stats (default: now's). */
  today?: string
}

/** A list of boards that has not come by now is treated as not coming. */
const LIST_WAIT_MS = 4000

const players = (n: number) => `${n} player${n === 1 ? '' : 's'}`

/** The day's board for a game: rank, name, squares, score, streak, and a
 *  button that opens that player's stats. */
export function Leaderboard({
  ix,
  mode,
  filter = NO_FILTER,
  deep = false,
  dateKey,
  token,
  refreshKey,
  onModeChange,
  listWaitMs = LIST_WAIT_MS,
  today,
}: Props) {
  // On the standalone screen anyone can look at any board of the game that
  // has a result today: everyone's, their own music's, Deep Cuts, other
  // people's music.
  // Under a finished daily it is always that daily's own board.
  const standalone = !!onModeChange
  // What the worker listed, and for which game and day. Not a list (an older
  // worker, a failure): Everyone and the player's own music, as before.
  const [listing, setListing] = useState<{ key: string; boards: unknown }>()
  const listKey = `${mode}|${dateKey}`
  const listed = listing?.key === listKey
  const choices = boardChoices(mode, filter, listed ? listing.boards : null)
  // The music of the board the player picked (null: not picked, so theirs).
  const [picked, setPicked] = useState<string | null>(null)
  // A pick of someone else's music, on a game whose boards are not in yet:
  // show nothing until we know whether this game has that board.
  const waiting =
    standalone &&
    !listed &&
    picked !== null &&
    !choices.some((c) => c.id === mode + picked)
  const id = standalone
    ? chooseBoard(choices, mode, filter, picked)
    : boardId(mode, filter, deep)

  useEffect(() => {
    if (!standalone) return
    let live = true
    fetchBoards(mode, dateKey).then((r) => {
      if (live) setListing({ key: listKey, boards: r.ok ? r.boards : null })
    })
    // A request that never settles must not leave the screen waiting on it
    // (see `waiting`): after a while it counts as a list that did not come.
    // If it does arrive later, it is still used.
    const giveUp = setTimeout(() => {
      if (live)
        setListing((now) =>
          now?.key === listKey ? now : { key: listKey, boards: null },
        )
    }, listWaitMs)
    return () => {
      live = false
      clearTimeout(giveUp)
    }
  }, [standalone, mode, dateKey, listKey, refreshKey, listWaitMs])

  // What was fetched, and for which board and day: rows (or an error) are
  // only ever shown under the heading they belong to, never the previous
  // board's while the next one loads.
  const [loaded, setLoaded] = useState<{
    key: string
    board: Board | null
    error: string
  }>()
  const key = `${id}|${dateKey}`
  const current = !waiting && loaded?.key === key
  const board = current ? loaded.board : null
  const error = current ? loaded.error : ''

  useEffect(() => {
    if (waiting) return
    let live = true
    fetchBoard(id, dateKey, token).then((r) => {
      if (!live) return
      setLoaded(
        r.ok
          ? {
              key,
              board: { total: r.total, entries: r.entries, locked: r.locked },
              error: '',
            }
          : {
              key,
              board: null,
              error: 'The leaderboard is unavailable right now.',
            },
      )
    })
    return () => {
      live = false
    }
  }, [waiting, id, dateKey, key, token, refreshKey])

  // The row whose guesses are open, and on which board: one at a time, and
  // never carried over to the next board's rows.
  const [opened, setOpened] = useState<{ key: string; row: number }>()
  const openRow = opened?.key === key ? opened.row : -1
  const guessesId = useId()
  // The row whose player's stats are open, over the page: the board and day
  // it was on go with it, since its id is only good for those.
  const [stats, setStats] = useState<{
    board: typeof id
    dateKey: string
    id: number
    name: string
    today: string
  }>()

  // Rank = 1 + number of strictly better scores (ties share a rank).
  const rankOf = (score: number) =>
    1 + (board?.entries.filter((e) => e.score > score).length ?? 0)

  return (
    <section className="board">
      {onModeChange && (
        <div className="tabs" role="tablist">
          {MODES.map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={m === mode}
              className={m === mode ? 'tab on' : 'tab'}
              onClick={() => onModeChange(m)}
            >
              {MODE_EMOJI[m]} {MODE_LABEL[m]}
            </button>
          ))}
        </div>
      )}
      {standalone && (
        <div className="tabs scope" role="group" aria-label="Leaderboards">
          {choices.map((c) => {
            const on = !waiting && c.id === id
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                aria-label={
                  c.total === null
                    ? undefined
                    : `${c.label}, ${players(c.total)}`
                }
                className={on ? 'tab on' : 'tab'}
                onClick={() => setPicked(boardSuffix(c.id))}
              >
                {c.label}
                {c.total !== null && <span className="count">{c.total}</span>}
              </button>
            )
          })}
        </div>
      )}
      <h2>
        {waiting ? MODE_LABEL[mode] : boardLabel(id)} leaderboard{' '}
        <span className="muted">{dateKey}</span>
      </h2>
      {error && <p className="muted">{error}</p>}
      {board && board.entries.length === 0 && (
        <p className="muted">
          Nobody has finished today yet. Stressed out? Be the first.
        </p>
      )}
      {board && board.entries.length > 0 && (
        <>
          <ol className="board-rows">
            {board.entries.map((e, i) => {
              // What this player guessed, when the worker sent it and the
              // catalogue is here to name the questions.
              const played = ix ? readGuesses(e.guesses, e.marks) : null
              const open = !!played && i === openRow
              const you = e.you && <span className="muted"> (you)</span>
              return (
                <li key={i} className={e.you ? 'you' : undefined}>
                  <div className="board-row">
                    <span className="rank">{rankOf(e.score)}</span>
                    {played ? (
                      <button
                        type="button"
                        className="who who-open"
                        aria-expanded={open}
                        aria-controls={open ? guessesId : undefined}
                        title="See guesses"
                        onClick={() =>
                          setOpened(open ? undefined : { key, row: i })
                        }
                      >
                        {e.name}
                        {you}
                      </button>
                    ) : (
                      <span className="who">
                        {e.name}
                        {you}
                      </span>
                    )}
                    <span className="sq">{squares(e.marks)}</span>
                    <span className="pts">{e.score}</span>
                    <span className="fire">
                      {e.streak > 1 ? `🔥${e.streak}` : ''}
                    </span>
                    {typeof e.id === 'number' ? (
                      <button
                        type="button"
                        className="quiet stats-open"
                        aria-label={`${e.name}’s stats`}
                        title="See stats"
                        onClick={() =>
                          setStats({
                            board: id,
                            dateKey,
                            id: e.id as number,
                            name: e.name,
                            // The real local day, never a practice day.
                            today: today ?? getDateKey(),
                          })
                        }
                      >
                        📊
                      </button>
                    ) : (
                      <span />
                    )}
                  </div>
                  {ix && played && open && (
                    <PlayedList
                      id={guessesId}
                      ix={ix}
                      name={e.name}
                      marks={e.marks}
                      played={played}
                    />
                  )}
                </li>
              )
            })}
          </ol>
          <p className="muted small">{players(board.total)} today</p>
          {board.locked && (
            <p className="muted small">
              Finish this daily to see what everyone guessed.
            </p>
          )}
        </>
      )}
      {stats && <PlayerStats {...stats} onClose={() => setStats(undefined)} />}
    </section>
  )
}

/**
 * Another player's day, under their row: each question asked, how it went
 * (its square), and the wrong guesses made and hints taken on the way — the
 * chips of the results recap (RecapRow). The worker only sends this to
 * someone with a result on the board (or once the day is over), so an
 * honest player is never shown answers to a daily still ahead of them.
 */
function PlayedList({
  id,
  ix,
  name,
  marks,
  played,
}: {
  id: string
  ix: Index
  name: string
  marks: string
  played: Played[]
}) {
  return (
    <ol id={id} className="board-guesses" aria-label={`${name}’s guesses`}>
      {played.map((p, i) => {
        // Their lineup is theirs (a swapped question, another catalogue
        // day): a question this catalogue lacks still shows its guesses.
        const question = buildQuestion(ix, p.key)
        return (
          <li key={i}>
            <span className="played-line">
              <span>{squares(marks[i])}</span>
              {question ? (
                <>
                  <span title={MODE_LABEL[question.kind]}>
                    {MODE_EMOJI[question.kind]}
                  </span>
                  <span className="played-name">{recapLabel(question)}</span>
                </>
              ) : (
                <span className="played-name muted">
                  No longer in the catalogue
                </span>
              )}
            </span>
            {p.steps.length > 0 && (
              <span className="wrong">
                {p.steps.map((s, j) =>
                  s.kind === 'hint' ? (
                    <span key={j} className="chip hint">
                      💡 Hint taken
                    </span>
                  ) : (
                    <span key={j} className="chip">
                      ✗ {s.text}
                    </span>
                  ),
                )}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}
