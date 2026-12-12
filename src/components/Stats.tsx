import { useState } from 'react'
import { MODE_EMOJI, MODE_LABEL } from '../types'
import type { BoardId } from '../lib/board'
import { squares } from '../lib/share'
import {
  type BoardStats,
  type GameStats,
  type PlayerStats,
  MARKS,
  MARK_LABEL,
  MAX_DAY_POINTS,
  STRIP_DAYS,
  buildStats,
  dayLabel,
} from '../lib/stats'
import { allDailies, loadStats } from '../lib/storage'

interface Props {
  /** The player's real local day (never a `?date=` practice day). */
  today: string
  /** The account signed in, if any: its days and unowned ones are counted. */
  username?: string
}

const num = (n: number) => n.toLocaleString('en-US')
const fire = (n: number) => (n > 0 ? `🔥 ${n}` : '–')

/** A game has a card once anything is known about it on this device. */
const known = (g: GameStats) =>
  g.played > 0 || g.others.length > 0 || g.bestStreak > 0

/** The last 30 days as bars: taller is a better day, a dash is a day off.
 *  Hovering (or tapping) a day shows its date and score. */
function Strip({ stats }: { stats: BoardStats }) {
  const played = stats.strip.filter((d) => d.points !== null)
  const best = Math.max(0, ...played.map((d) => d.points ?? 0))
  return (
    <div
      className="stat-strip"
      role="img"
      aria-label={`Last ${STRIP_DAYS} days: played ${played.length}${
        played.length ? `, best ${best}` : ''
      }`}
    >
      {stats.strip.map((d) => (
        // A column the full height of the strip, so a short bar is as easy
        // to point at as a tall one; `data-tip` is what hovering it shows.
        <i
          key={d.dateKey}
          data-day={d.dateKey}
          data-tip={`${dayLabel(d.dateKey)} · ${
            d.points === null ? 'not played' : `${d.points} pts`
          }`}
          className={d.points === null ? 'gap' : undefined}
        >
          <b
            style={
              d.points === null
                ? undefined
                : // A day scored 0 still shows as a (short) bar, unlike a day off.
                  {
                    height: `${Math.max(12, (d.points / MAX_DAY_POINTS) * 100)}%`,
                  }
            }
          />
        </i>
      ))}
    </div>
  )
}

/** A board's charts: how its questions were answered, and its last 30 days.
 *  `own`: the viewer's own stats, not another player's. */
function Charts({ stats, own }: { stats: BoardStats; own: boolean }) {
  const answered = MARKS.reduce((sum, m) => sum + stats.marks[m], 0)
  const id = `stat-marks-${stats.board}`
  return (
    <>
      <h4 id={id}>How {own ? 'you' : 'they'} answered</h4>
      <ul className="stat-marks" aria-labelledby={id}>
        {MARKS.map((m) => (
          <li key={m}>
            <span className="sq">{squares(m)}</span>
            <span className="what">{MARK_LABEL[m]}</span>
            <span className="bar" aria-hidden="true">
              <i
                style={{
                  width: `${answered ? (stats.marks[m] / answered) * 100 : 0}%`,
                }}
              />
            </span>
            <span className="n">{num(stats.marks[m])}</span>
          </li>
        ))}
      </ul>
      <h4>Last {STRIP_DAYS} days</h4>
      <Strip stats={stats} />
    </>
  )
}

/**
 * A game's other dailies, a row each. A row opens that daily's charts right
 * under it — the ones the game's own daily has above — and closes them again.
 */
function Others({
  name,
  others,
  own,
}: {
  name: string
  others: BoardStats[]
  own: boolean
}) {
  const [open, setOpen] = useState<ReadonlySet<BoardId>>(new Set())
  const toggle = (board: BoardId) =>
    setOpen((was) => {
      const next = new Set(was)
      if (!next.delete(board)) next.add(board)
      return next
    })
  return (
    <table className="stat-others">
      <caption>Other {name} dailies</caption>
      <thead>
        <tr>
          <th scope="col">Daily</th>
          <th scope="col">Played</th>
          <th scope="col">Average</th>
          <th scope="col">Best</th>
          <th scope="col">Streak</th>
        </tr>
      </thead>
      {others.map((o) => {
        const isOpen = open.has(o.board)
        const detail = `stat-detail-${o.board}`
        return (
          <tbody key={o.board} className={isOpen ? 'open' : undefined}>
            {/* The whole row takes the click; the button is its keyboard
                handle, and its click arrives here too. */}
            <tr className="stat-row" onClick={() => toggle(o.board)}>
              <th scope="row">
                <button
                  type="button"
                  className="stat-toggle"
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? detail : undefined}
                >
                  {o.label}
                </button>
              </th>
              <td>{num(o.played)}</td>
              <td>{num(o.average)}</td>
              <td>{num(o.best)}</td>
              <td>{fire(o.streak)}</td>
            </tr>
            {isOpen && (
              <tr className="stat-detail" id={detail}>
                <td colSpan={5}>
                  <Charts stats={o} own={own} />
                  <dl className="stat-tiles">
                    <div>
                      <dt>Best streak</dt>
                      <dd>{num(o.bestStreak)}</dd>
                    </div>
                    <div>
                      <dt>Perfect games</dt>
                      <dd>{num(o.perfect)}</dd>
                    </div>
                  </dl>
                </td>
              </tr>
            )}
          </tbody>
        )
      })}
    </table>
  )
}

function GameCard({ game, own }: { game: GameStats; own: boolean }) {
  const name = MODE_LABEL[game.mode]
  return (
    <section className="stat-card">
      <h3>
        <span aria-hidden="true">{MODE_EMOJI[game.mode]}</span> {name}
      </h3>
      {game.played === 0 && (
        <p className="muted small">
          No {name} daily finished{own ? ' here' : ''} yet.
        </p>
      )}
      {(game.played > 0 || game.bestStreak > 0) && (
        <dl className="stat-tiles">
          {game.played > 0 && (
            <>
              <div>
                <dt>Days played</dt>
                <dd>{num(game.played)}</dd>
              </div>
              <div>
                <dt>Average</dt>
                <dd>{num(game.average)}</dd>
              </div>
              <div>
                <dt>Best</dt>
                <dd>{num(game.best)}</dd>
              </div>
            </>
          )}
          <div>
            <dt>Streak</dt>
            <dd>{fire(game.streak)}</dd>
          </div>
          <div>
            <dt>Best streak</dt>
            <dd>{num(game.bestStreak)}</dd>
          </div>
        </dl>
      )}
      {game.played > 0 && <Charts stats={game} own={own} />}
      {game.others.length > 0 && (
        <Others name={name} others={game.others} own={own} />
      )}
    </section>
  )
}

/**
 * The numbers themselves: all games, then a card per game known. `own` is
 * the viewer's own stats (the page above); without it they are another
 * player's (PlayerStats.tsx), and the wording says "they".
 */
export function StatsBody({
  stats,
  own = false,
}: {
  stats: PlayerStats
  own?: boolean
}) {
  const cards = stats.games.filter(known)
  const unplayed = stats.games.filter((g) => !known(g))
  const { summary } = stats
  return (
    <>
      {cards.length === 0 ? (
        <p className="muted">
          {own
            ? 'Nothing here yet. Finish a daily and it shows up here.'
            : 'Nothing on record yet.'}
        </p>
      ) : (
        <>
          <section className="stat-card all">
            <h3>All games</h3>
            <dl className="stat-tiles">
              <div>
                <dt>Days played</dt>
                <dd>{num(summary.days)}</dd>
              </div>
              <div>
                <dt>Dailies finished</dt>
                <dd>{num(summary.dailies)}</dd>
              </div>
              <div>
                <dt>Total points</dt>
                <dd>{num(summary.totalPoints)}</dd>
              </div>
              <div>
                <dt>Perfect games</dt>
                <dd>{num(summary.perfect)}</dd>
              </div>
            </dl>
          </section>
          {cards.map((g) => (
            <GameCard key={g.mode} game={g} own={own} />
          ))}
          {unplayed.length > 0 && (
            <p className="muted small">
              Not played yet:{' '}
              {unplayed.map((g) => MODE_LABEL[g.mode]).join(', ')}.
            </p>
          )}
        </>
      )}
    </>
  )
}

/**
 * The player's own scores and streaks, per game — built from this device's
 * saves (src/lib/stats.ts); nothing is fetched.
 */
export function Stats({ today, username }: Props) {
  // Read once, on opening: nothing is played while this screen is up.
  const [stats] = useState(() =>
    buildStats(
      // Signed in: a day that belongs to another account on this device is
      // not this player's. Signed out there is no telling, so all count.
      allDailies().filter((g) => !username || !g.owner || g.owner === username),
      loadStats,
      today,
    ),
  )
  return (
    <section className="stats">
      <h2>Your stats</h2>
      <p className="muted small">
        Counted from the dailies finished on this device: history is per device;
        streaks follow your account. Signed in, another account’s days are left
        out.
      </p>
      <StatsBody stats={stats} own />
    </section>
  )
}
