import { useState } from 'react'
import { MODE_EMOJI, MODE_LABEL } from '../types'
import { squares } from '../lib/share'
import {
  type BoardStats,
  type GameStats,
  MARKS,
  MARK_LABEL,
  MAX_DAY_POINTS,
  STRIP_DAYS,
  buildStats,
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

/** The last 30 days as bars: taller is a better day, a dash is a day off. */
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
      {stats.strip.map((d) =>
        d.points === null ? (
          <i
            key={d.dateKey}
            data-day={d.dateKey}
            className="gap"
            title={`${d.dateKey}: not played`}
          />
        ) : (
          <i
            key={d.dateKey}
            data-day={d.dateKey}
            title={`${d.dateKey}: ${d.points} points`}
            // A day scored 0 still shows as a (short) bar, unlike a day off.
            style={{
              height: `${Math.max(12, (d.points / MAX_DAY_POINTS) * 100)}%`,
            }}
          />
        ),
      )}
    </div>
  )
}

function GameCard({ game }: { game: GameStats }) {
  const name = MODE_LABEL[game.mode]
  const answered = MARKS.reduce((sum, m) => sum + game.marks[m], 0)
  return (
    <section className="stat-card">
      <h3>
        <span aria-hidden="true">{MODE_EMOJI[game.mode]}</span> {name}
      </h3>
      {game.played === 0 && (
        <p className="muted small">No {name} daily finished here yet.</p>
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
      {game.played > 0 && (
        <>
          <h4 id={`stat-marks-${game.mode}`}>How you answered</h4>
          <ul
            className="stat-marks"
            aria-labelledby={`stat-marks-${game.mode}`}
          >
            {MARKS.map((m) => (
              <li key={m}>
                <span className="sq">{squares(m)}</span>
                <span className="what">{MARK_LABEL[m]}</span>
                <span className="bar" aria-hidden="true">
                  <i
                    style={{
                      width: `${answered ? (game.marks[m] / answered) * 100 : 0}%`,
                    }}
                  />
                </span>
                <span className="n">{num(game.marks[m])}</span>
              </li>
            ))}
          </ul>
          <h4>Last {STRIP_DAYS} days</h4>
          <Strip stats={game} />
        </>
      )}
      {game.others.length > 0 && (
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
          <tbody>
            {game.others.map((o) => (
              <tr key={o.board}>
                <th scope="row">{o.label}</th>
                <td>{num(o.played)}</td>
                <td>{num(o.average)}</td>
                <td>{num(o.best)}</td>
                <td>{fire(o.streak)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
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
  const cards = stats.games.filter(known)
  const unplayed = stats.games.filter((g) => !known(g))
  const { summary } = stats
  return (
    <section className="stats">
      <h2>Your stats</h2>
      <p className="muted small">
        Counted from the dailies finished on this device: history is per device;
        streaks follow your account. Signed in, another account’s days are left
        out.
      </p>
      {cards.length === 0 ? (
        <p className="muted">
          Nothing here yet. Finish a daily and it shows up here.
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
            <GameCard key={g.mode} game={g} />
          ))}
          {unplayed.length > 0 && (
            <p className="muted small">
              Not played yet:{' '}
              {unplayed.map((g) => MODE_LABEL[g.mode]).join(', ')}.
            </p>
          )}
        </>
      )}
    </section>
  )
}
