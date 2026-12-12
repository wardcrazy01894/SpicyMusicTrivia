/**
 * Cross-device sync. The server already keeps each player's results and
 * streaks (worker `/me`); this folds them into the device's localStorage so
 * a streak — and a daily already finished elsewhere — follows the account
 * from the computer to the phone.
 *
 * `planSync` is pure (what should change); `syncProgress` applies it.
 * What does NOT sync: a daily still in progress (only finished results reach
 * the server) and free play.
 */
import { MODES } from '../types'
import { type BoardId, boardId, parseBoard } from './board'
import type { Index } from './catalog'
import type { Me, ServerScore, ServerStreak } from './api'
import { submitScore } from './api'
import { QUESTIONS_PER_DAY, addDays, isValidDateKey, lineupFor } from './daily'
import { isActive } from './filter'
import {
  type QuestionState,
  type Stage,
  LAST_STAGE,
  STAGE_POINTS,
  totalPoints,
} from './game'
import { guessesOf } from './guesses'
import { marks } from './share'
import {
  type DailyGame,
  type Stats,
  boardOf,
  dailyBoards,
  loadDaily,
  loadStats,
  saveDaily,
  saveStats,
} from './storage'

export type Progress = Pick<Me, 'streaks' | 'scores'>

const isCount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0

/**
 * Fold the server's streak into the device's. The newer last-played day
 * decides the current count (same day: the larger); best only ever grows.
 * One exception keeps a streak built on this device from being lowered: when
 * the server's day is the day right after the device's, the run is unbroken,
 * so it is at least the device's count plus one (the account may only know
 * the days played since signing in).
 * Returns `local` itself when nothing changes.
 */
export function mergeStats(local: Stats, server: ServerStreak): Stats {
  if (
    !isCount(server.current) ||
    !isCount(server.best) ||
    !isValidDateKey(server.last)
  )
    return local
  let { current, lastDate } = local
  if (server.last > lastDate) {
    current =
      lastDate && server.last === addDays(lastDate, 1)
        ? Math.max(server.current, current + 1)
        : server.current
    lastDate = server.last
  } else if (server.last === lastDate) {
    current = Math.max(current, server.current)
  }
  const best = Math.max(local.best, server.best, current)
  if (
    current === local.current &&
    lastDate === local.lastDate &&
    best === local.best
  )
    return local
  return { ...local, current, best, lastDate }
}

/** A finished question worth what the mark says ('4' no hints … '0' missed). */
export function questionFromMark(m: string): QuestionState {
  const n = Number(m)
  const base = { wrong: [], done: true }
  if (!(n >= 1 && n <= 4))
    return {
      ...base,
      stage: LAST_STAGE,
      correct: false,
      gaveUp: true,
      points: 0,
    }
  const stage = (4 - n) as Stage
  return {
    ...base,
    stage,
    correct: true,
    gaveUp: false,
    points: STAGE_POINTS[stage],
  }
}

/**
 * One of the player's server results, read and checked: a board this build
 * knows, a real date near today, five marks that add up to the score. Null
 * for anything else. `today` bounds the date: a lineup is computed by walking
 * forward from the epoch, so a far-future date must never reach dailyLineup.
 */
function resultOf(score: ServerScore, today: string) {
  const board = parseBoard(score?.board)
  if (!board) return null
  const { date } = score
  if (!isValidDateKey(date)) return null
  if (date < addDays(today, -3) || date > addDays(today, 1)) return null
  if (
    typeof score.marks !== 'string' ||
    !new RegExp(`^[0-4]{${QUESTIONS_PER_DAY}}$`).test(score.marks)
  )
    return null
  const questions = [...score.marks].map(questionFromMark)
  if (totalPoints(questions) !== score.score) return null
  return { ...board, date, questions }
}

/**
 * The finished game behind one of the player's server results, or null when
 * the row is not one this build can show.
 */
export function gameFromScore(
  ix: Index,
  score: ServerScore,
  today: string,
): DailyGame | null {
  const result = resultOf(score, today)
  if (!result) return null
  const { mode, filter, deep, date, questions } = result
  // Null: a filter this catalogue cannot make a daily of — or a Deep Cuts
  // day before Deep Cuts began (there was no such daily to finish).
  const lineup = lineupFor(ix, mode, filter, date, deep)
  if (!lineup) return null
  return {
    mode,
    ...(deep || isActive(filter) ? { board: boardId(mode, filter, deep) } : {}),
    dateKey: date,
    lineup: lineup.map((it) => it.key),
    questions,
    submitted: true,
    synced: true,
  }
}

export interface SyncPlan {
  /** Days finished on another device, to store as finished here. */
  games: DailyGame[]
  /** Streaks that change on this device. */
  stats: { board: BoardId; stats: Stats }[]
  /** Today's dailies finished here that the account has no result for. */
  unsent: DailyGame[]
  /** Today's dailies finished here, with no owner yet, that the account
   *  already has a result for: to be marked as this account's. */
  claimed: DailyGame[]
}

const isFinished = (g: DailyGame | undefined) =>
  !!g && g.questions.length > 0 && g.questions.every((q) => q.done)

export function planSync(input: {
  ix: Index
  me: Progress & { username: string | null }
  /** The device's local day. */
  today: string
  localGame: (board: BoardId, dateKey: string) => DailyGame | undefined
  localStats: (board: BoardId) => Stats
  /** The boards that may hold a finished daily for today on this device:
   *  the games' own, plus any filtered ones it has a save for. */
  boards?: BoardId[]
}): SyncPlan {
  const { ix, me, today, localGame, localStats } = input
  const plan: SyncPlan = { games: [], stats: [], unsent: [], claimed: [] }
  const owner = me.username ? { owner: me.username } : {}

  const scores = Array.isArray(me.scores) ? me.scores : null
  const known = new Set<string>()
  for (const score of scores ?? []) {
    // The account has this day, whether or not it can be shown here (a
    // board this catalogue no longer makes a daily of has no lineup to
    // rebuild): either way it must not be sent again.
    if (!resultOf(score, today)) continue
    known.add(`${score.board}|${score.date}`)
    const game = gameFromScore(ix, score, today)
    if (!game) continue
    // The server keeps the FIRST result, so it also wins over a game that is
    // only in progress here.
    if (!isFinished(localGame(boardOf(game), game.dateKey)))
      plan.games.push({ ...game, ...owner })
  }

  for (const streak of Array.isArray(me.streaks) ? me.streaks : []) {
    const id = streak?.board as BoardId
    if (!parseBoard(id)) continue
    const local = localStats(id)
    const next = mergeStats(local, streak)
    if (next !== local) plan.stats.push({ board: id, stats: next })
  }

  // Played before signing in on this device: hand today's results to the
  // account, so its streak counts them. Accounts only (signing OUT must not
  // repost the day as a second, anonymous player), only when the server told
  // us what it has, and never a day that already belongs to another account
  // (sign out, sign in as someone else: their board must not get this day).
  if (me.username && scores)
    for (const board of new Set<BoardId>(input.boards ?? MODES)) {
      const local = localGame(board, today)
      if (!local || !isFinished(local)) continue
      if (local.owner && local.owner !== me.username) continue
      if (!known.has(`${board}|${today}`)) plan.unsent.push(local)
      else if (!local.owner) plan.claimed.push(local)
    }
  return plan
}

/**
 * Apply the server's view of this player to the device. Resolves to true
 * when anything on the device changed (the caller re-renders).
 *
 * `refused` is the caller's per-session memory of hand-overs the server
 * turned down (a 4xx), so one is not re-posted on every visit to the home
 * screen. Failures in transit are not remembered.
 */
export async function syncProgress(
  ix: Index,
  me: Progress & { username: string | null },
  token: string,
  today: string,
  refused: Set<string> = new Set(),
): Promise<boolean> {
  const plan = planSync({
    ix,
    me,
    today,
    localGame: loadDaily,
    localStats: loadStats,
    boards: [...MODES, ...dailyBoards(today)],
  })
  const owner = me.username ? { owner: me.username } : {}
  for (const game of plan.games) saveDaily(game)
  for (const game of plan.claimed) saveDaily({ ...game, ...owner })
  for (const { board, stats } of plan.stats) saveStats(board, stats)
  let changed = plan.games.length > 0 || plan.stats.length > 0
  for (const game of plan.unsent) {
    const board = boardOf(game)
    const attempt = `${token}|${board}|${game.dateKey}`
    if (refused.has(attempt)) continue
    const r = await submitScore({
      token,
      board,
      date: game.dateKey,
      score: totalPoints(game.questions),
      marks: marks(game.questions),
      guesses: guessesOf(game) ?? undefined,
    })
    if (!r.ok) {
      // A 4xx is the server saying no (e.g. the day is outside its window):
      // asking again cannot help. No answer, a 5xx or a 429 is worth another
      // try on the next visit.
      const s = r.status ?? 0
      if (s >= 400 && s < 500 && s !== 429) refused.add(attempt)
      continue
    }
    saveDaily({ ...game, submitted: true, ...owner })
    if (r.streak) {
      const local = loadStats(board)
      const next = mergeStats(local, {
        board,
        current: r.streak.current,
        best: r.streak.best,
        last: game.dateKey,
      })
      if (next !== local) {
        saveStats(board, next)
        changed = true
      }
    }
  }
  return changed
}
