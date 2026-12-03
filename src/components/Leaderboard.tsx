import { useEffect, useState } from 'react'
import type { Mode } from '../types'
import { MODES, MODE_EMOJI, MODE_LABEL } from '../types'
import { type Board, fetchBoard } from '../lib/api'
import { boardId, boardLabel } from '../lib/board'
import { type Filter, NO_FILTER } from '../lib/filter'
import { squares } from '../lib/share'

interface Props {
  mode: Mode
  /** The player's music: a filtered daily has a leaderboard of its own. */
  filter?: Filter
  /** The game's Deep Cuts board instead (it has no filtered boards). */
  deep?: boolean
  dateKey: string
  token: string
  /** Bumped by the parent when a score or name changed, to refetch. */
  refreshKey?: number
  /** Given on the standalone screen: shows the game tabs. */
  onModeChange?: (m: Mode) => void
  /** Given where Deep Cuts can be reached (the standalone screen, once it
   *  has started): shows the Dailies / Deep Cuts switch. */
  onDeepChange?: (deep: boolean) => void
}

/** The day's board for a game: rank, name, squares, score, streak. */
export function Leaderboard({
  mode,
  filter = NO_FILTER,
  deep = false,
  dateKey,
  token,
  refreshKey,
  onModeChange,
  onDeepChange,
}: Props) {
  const id = boardId(mode, filter, deep)
  const [board, setBoard] = useState<Board | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    fetchBoard(id, dateKey, token).then((r) => {
      if (!live) return
      if (r.ok) {
        setBoard({ total: r.total, entries: r.entries })
        setError('')
      } else {
        setBoard(null)
        setError('The leaderboard is unavailable right now.')
      }
    })
    return () => {
      live = false
    }
  }, [id, dateKey, token, refreshKey])

  // Rank = 1 + number of strictly better scores (ties share a rank).
  const rankOf = (score: number) =>
    1 + (board?.entries.filter((e) => e.score > score).length ?? 0)

  return (
    <section className="board">
      {onDeepChange && (
        <div className="tabs scope" role="group" aria-label="Which dailies">
          {[false, true].map((d) => (
            <button
              key={String(d)}
              type="button"
              aria-pressed={d === deep}
              className={d === deep ? 'tab on' : 'tab'}
              onClick={() => onDeepChange(d)}
            >
              {d ? 'Deep Cuts' : 'Dailies'}
            </button>
          ))}
        </div>
      )}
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
