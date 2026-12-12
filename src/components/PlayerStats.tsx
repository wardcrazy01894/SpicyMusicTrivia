import { useEffect, useRef, useState } from 'react'
import { fetchPlayer } from '../lib/api'
import type { BoardId } from '../lib/board'
import { type PlayerStats as Numbers, serverStats } from '../lib/stats'
import { StatsBody } from './Stats'

interface Props {
  /** The leaderboard row that was opened: its board, its day, its id. */
  board: BoardId
  dateKey: string
  id: number
  /** The name on that row, for the title while the stats load. */
  name: string
  /** The viewer's real local day: it ends the 30-day strips. */
  today: string
  onClose: () => void
}

/**
 * Another player's stats, over the leaderboard: what the stats page shows
 * the player themselves, counted from the results the worker keeps of them
 * (`/player`, `serverStats`) — every device they played on, as far back as
 * results are kept. Scores and streaks only: nothing here names an answer.
 */
export function PlayerStats({
  board,
  dateKey,
  id,
  name,
  today,
  onClose,
}: Props) {
  const [loaded, setLoaded] = useState<{ stats: Numbers | null }>()
  useEffect(() => {
    let live = true
    fetchPlayer(board, dateKey, id).then((r) => {
      if (live)
        setLoaded({
          stats: r.ok ? serverStats(r.streaks, r.scores, today) : null,
        })
    })
    return () => {
      live = false
    }
  }, [board, dateKey, id, today])

  // Focus goes into the dialog — the box itself, at its top, not the Close
  // button a long way down it — so Escape closes it and a screen reader
  // starts reading here. On closing it goes back to where it was: the row's
  // 📊, so a keyboard user keeps their place on a long board.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement
    box.current?.focus()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])

  const title = `${name}’s stats`
  return (
    <div
      className="dialog-backdrop"
      onClick={onClose}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div
        ref={box}
        tabIndex={-1}
        className="dialog player-stats"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{title}</h2>
        <p className="muted small">
          Counted from the dailies on the leaderboards, on every device they
          played on.
        </p>
        {!loaded && <p className="muted">Loading…</p>}
        {loaded && !loaded.stats && (
          <p className="muted">These stats are unavailable right now.</p>
        )}
        {loaded?.stats && <StatsBody stats={loaded.stats} />}
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}
