import { useEffect, useState } from 'react'
import type { Mode } from '../types'
import { MODES, MODE_EMOJI, MODE_LABEL } from '../types'
import { type Board, fetchBoard } from '../lib/api'
import { boardId, boardLabel } from '../lib/board'
import {
  type Filter,
  NO_FILTER,
  canonical,
  describe,
  isActive,
} from '../lib/filter'
import { squares } from '../lib/share'

interface Props {
  mode: Mode
  /** The player's music: a filtered daily has a leaderboard of its own. */
  filter?: Filter
  dateKey: string
  token: string
  /** Bumped by the parent when a score or name changed, to refetch. */
  refreshKey?: number
  /** Given on the standalone screen: shows the game tabs. */
  onModeChange?: (m: Mode) => void
}

/** The day's board for a game: rank, name, squares, score, streak. */
export function Leaderboard({
  mode,
  filter = NO_FILTER,
  dateKey,
  token,
  refreshKey,
  onModeChange,
}: Props) {
  // On the standalone screen a player with music ticked can look at either
  // board: their filter's, or the one everybody plays. Under a finished daily
  // it is always that daily's own board.
  const filtered = isActive(canonical(filter))
  const canSwitch = !!onModeChange && filtered
  const [everyone, setEveryone] = useState(false)
  const id = boardId(mode, canSwitch && everyone ? NO_FILTER : filter)
  // What was fetched, and for which board and day: rows (or an error) are
  // only ever shown under the heading they belong to, never the previous
  // board's while the next one loads.
  const [loaded, setLoaded] = useState<{
    key: string
    board: Board | null
    error: string
  }>()
  const key = `${id}|${dateKey}`
  const board = loaded?.key === key ? loaded.board : null
  const error = loaded?.key === key ? loaded.error : ''

  useEffect(() => {
    let live = true
    fetchBoard(id, dateKey, token).then((r) => {
      if (!live) return
      setLoaded(
        r.ok
          ? { key, board: { total: r.total, entries: r.entries }, error: '' }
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
  }, [id, dateKey, key, token, refreshKey])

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
      {canSwitch && (
        <div className="tabs scope" role="group" aria-label="Whose leaderboard">
          <button
            type="button"
            aria-pressed={!everyone}
            className={everyone ? 'tab' : 'tab on'}
            onClick={() => setEveryone(false)}
          >
            {describe(filter)}
          </button>
          <button
            type="button"
            aria-pressed={everyone}
            className={everyone ? 'tab on' : 'tab'}
            onClick={() => setEveryone(true)}
          >
            Everyone
          </button>
        </div>
      )}
      <h2>
        {boardLabel(id)} leaderboard <span className="muted">{dateKey}</span>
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
            {board.entries.map((e, i) => (
              <li key={i} className={e.you ? 'you' : undefined}>
                <span className="rank">{rankOf(e.score)}</span>
                <span className="who">
                  {e.name}
                  {e.you && <span className="muted"> (you)</span>}
                </span>
                <span className="sq">{squares(e.marks)}</span>
                <span className="pts">{e.score}</span>
                <span className="fire">
                  {e.streak > 1 ? `🔥${e.streak}` : ''}
                </span>
              </li>
            ))}
          </ol>
          <p className="muted small">
            {board.total} player{board.total === 1 ? '' : 's'} today
          </p>
        </>
      )}
    </section>
  )
}
