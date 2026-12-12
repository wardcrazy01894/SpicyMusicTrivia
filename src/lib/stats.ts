/**
 * The stats page's numbers — pure. Built from the dailies finished on THIS
 * device (`daily:<board>:<date>` saves) and the stored streaks
 * (`stats:<board>`), so the history is per device while a streak follows the
 * account (src/lib/sync.ts folds the server's into the stored one).
 *
 * Another player's (a leaderboard row's 📊) are the same numbers, counted
 * from what the worker keeps of them instead: `serverStats`.
 */
import type { Mode } from '../types'
import { MODES } from '../types'
import { type BoardId, boardLabel, parseBoard } from './board'
import { QUESTIONS_PER_DAY, addDays, isValidDateKey } from './daily'
import { MAX_QUESTION_POINTS, STAGE_POINTS } from './game'
import { type DailyGame, type Stats, liveStreak } from './storage'

/** How many days the strip shows, ending today. */
export const STRIP_DAYS = 30
/** The most a daily can score. */
export const MAX_DAY_POINTS = QUESTIONS_PER_DAY * MAX_QUESTION_POINTS

/**
 * The order of the page's cards: Needle Drop — the song game most played —
 * first, then the rest as `MODES` has them. The page's order only: `MODES`
 * itself decides each day's draw and is never reordered.
 */
export const STATS_ORDER: Mode[] = [
  'clip',
  ...MODES.filter((m) => m !== 'clip'),
]

/** A question's mark, best first: '4' no hints … '1' multiple choice, '0' missed. */
export const MARKS = ['4', '3', '2', '1', '0'] as const
export type Mark = (typeof MARKS)[number]
export const MARK_LABEL: Record<Mark, string> = {
  '4': 'No hints',
  '3': 'One hint',
  '2': 'Two hints',
  '1': 'Multiple choice',
  '0': 'Missed',
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]
/** "Dec 18" for `2026-12-18` — from the key itself, so no time zone moves it. */
export function dayLabel(dateKey: string): string {
  const [, month, day] = dateKey.split('-').map(Number)
  return `${MONTHS[month - 1]} ${day}`
}

export interface StripDay {
  dateKey: string
  /** The day's score; null for a day that daily was not finished here. */
  points: number | null
}

/** One board's numbers: a game's own daily, a filtered one or its Deep Cuts. */
export interface BoardStats {
  board: BoardId
  /** "Needle Drop", "Needle Drop · 80s · Rock", "Needle Drop · Deep Cuts". */
  label: string
  /** Dailies finished on this device. */
  played: number
  totalPoints: number
  /** Points a day, rounded; 0 with nothing played. */
  average: number
  best: number
  /** Days scored the maximum. */
  perfect: number
  /** The streak to show today (0 once a day has been missed). */
  streak: number
  bestStreak: number
  /** How often each mark came up, over every question answered. */
  marks: Record<Mark, number>
  /** The last STRIP_DAYS days, oldest first, ending today. */
  strip: StripDay[]
}

/** A game: its own daily, and the other boards of it played here. */
export interface GameStats extends BoardStats {
  mode: Mode
  /** Deep Cuts first, then the filtered boards, most played first. */
  others: BoardStats[]
}

export interface PlayerStats {
  summary: {
    /** Days with at least one daily finished. */
    days: number
    /** Dailies finished, over every game and board. */
    dailies: number
    totalPoints: number
    /** Dailies scored the maximum. */
    perfect: number
  }
  /** Every game, in STATS_ORDER — played or not. */
  games: GameStats[]
}

/**
 * A finished question's mark, read defensively: the points are worked out
 * from it (as the worker does), never taken from the save.
 */
function markOf(q: unknown): Mark | null {
  if (!q || typeof q !== 'object') return null
  const { done, correct, stage } = q as Record<string, unknown>
  if (done !== true) return null
  if (correct !== true) return '0'
  return stage === 0 || stage === 1 || stage === 2 || stage === 3
    ? (String(4 - stage) as Mark)
    : '0'
}
const pointsOf = (m: Mark): number =>
  m === '0' ? 0 : STAGE_POINTS[4 - Number(m)]

interface Day {
  board: BoardId
  dateKey: string
  marks: Mark[]
  points: number
}

/** The result of a save, or null unless it is a whole, finished daily. */
function dayOf(g: unknown): Day | null {
  if (!g || typeof g !== 'object') return null
  const { mode, board, dateKey, questions } = g as Record<string, unknown>
  const id = board ?? mode
  const parsed = parseBoard(id)
  if (!parsed || parsed.mode !== mode) return null
  if (typeof dateKey !== 'string' || !isValidDateKey(dateKey)) return null
  if (!Array.isArray(questions) || questions.length !== QUESTIONS_PER_DAY)
    return null
  const marks: Mark[] = []
  for (const q of questions) {
    const m = markOf(q)
    if (m === null) return null
    marks.push(m)
  }
  return {
    board: id as BoardId,
    dateKey,
    marks,
    points: marks.reduce((sum, m) => sum + pointsOf(m), 0),
  }
}

/** The longest run of consecutive days, and the run ending on `last`. */
function runs(dates: readonly string[]): { longest: number; last: number } {
  let longest = 0
  let run = 0
  let prev = ''
  for (const d of [...dates].sort()) {
    run = prev && d === addDays(prev, 1) ? run + 1 : 1
    longest = Math.max(longest, run)
    prev = d
  }
  return { longest, last: run }
}

function boardStats(
  board: BoardId,
  days: readonly Day[],
  stored: Stats,
  today: string,
): BoardStats {
  const marks: Record<Mark, number> = { '4': 0, '3': 0, '2': 0, '1': 0, '0': 0 }
  const byDate = new Map<string, number>()
  let totalPoints = 0
  let best = 0
  let perfect = 0
  for (const d of days) {
    for (const m of d.marks) marks[m]++
    byDate.set(d.dateKey, d.points)
    totalPoints += d.points
    best = Math.max(best, d.points)
    if (d.points === MAX_DAY_POINTS) perfect++
  }
  // The stored streak knows days played on other devices; the saves know
  // the days played here. Neither is ever shown as less than the other.
  const dates = [...byDate.keys()].sort()
  const { longest, last } = runs(dates)
  const lastDate = dates[dates.length - 1] ?? ''
  const here = liveStreak({ ...stored, current: last, lastDate }, today)
  const streak = Math.max(liveStreak(stored, today), here)
  return {
    board,
    label: boardLabel(board),
    played: days.length,
    totalPoints,
    average: days.length ? Math.round(totalPoints / days.length) : 0,
    best,
    perfect,
    streak,
    bestStreak: Math.max(stored.best, longest, streak),
    marks,
    strip: Array.from({ length: STRIP_DAYS }, (_, i) => {
      const dateKey = addDays(today, i - (STRIP_DAYS - 1))
      return { dateKey, points: byDate.get(dateKey) ?? null }
    }),
  }
}

/**
 * Everything the stats page shows. `saves` is every daily saved on the
 * device (`allDailies`), finished or not — only whole, finished ones count,
 * each board's day once. `statsOf` reads a board's stored streak
 * (`loadStats`); `today` is the player's real local day.
 */
export function buildStats(
  saves: readonly DailyGame[],
  statsOf: (board: BoardId) => Stats,
  today: string,
): PlayerStats {
  return countDays(saves.map(dayOf), statsOf, today)
}

const NO_STREAK: Stats = {
  current: 0,
  best: 0,
  lastDate: '',
  played: 0,
  totalPoints: 0,
}
const isCount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

/** One of the worker's result rows, as a day; null for anything else. */
function dayOfRow(row: unknown): Day | null {
  if (!row || typeof row !== 'object') return null
  const { board, date, marks } = row as Record<string, unknown>
  if (!parseBoard(board)) return null
  if (typeof date !== 'string' || !isValidDateKey(date)) return null
  if (typeof marks !== 'string' || marks.length !== QUESTIONS_PER_DAY)
    return null
  const read = [...marks]
  if (!read.every((m): m is Mark => (MARKS as readonly string[]).includes(m)))
    return null
  return {
    board: board as BoardId,
    dateKey: date,
    marks: read,
    points: read.reduce((sum, m) => sum + pointsOf(m), 0),
  }
}

/**
 * Another player's stats, from what the worker keeps of them (`/player`:
 * their streaks and their results, as board, day and marks) — counted the
 * way this device's own saves are. Both lists are the worker's word, not
 * ours: anything that does not read as a streak or a result is skipped.
 * `today` is the VIEWER's local day: it ends the strip and decides whether
 * a streak is still alive.
 */
export function serverStats(
  streaks: unknown,
  scores: unknown,
  today: string,
): PlayerStats {
  const stored = new Map<BoardId, Stats>()
  for (const row of Array.isArray(streaks) ? streaks : []) {
    if (!row || typeof row !== 'object') continue
    const { board, current, best, last } = row as Record<string, unknown>
    if (!parseBoard(board) || !isCount(current) || !isCount(best)) continue
    if (typeof last !== 'string' || !isValidDateKey(last)) continue
    stored.set(board as BoardId, {
      ...NO_STREAK,
      current,
      best,
      lastDate: last,
    })
  }
  return countDays(
    (Array.isArray(scores) ? scores : []).map(dayOfRow),
    (board) => stored.get(board) ?? NO_STREAK,
    today,
  )
}

function countDays(
  days: readonly (Day | null)[],
  statsOf: (board: BoardId) => Stats,
  today: string,
): PlayerStats {
  const byBoard = new Map<BoardId, Day[]>()
  const seen = new Set<string>()
  const dates = new Set<string>()
  const summary = { days: 0, dailies: 0, totalPoints: 0, perfect: 0 }
  for (const day of days) {
    if (!day) continue
    const key = `${day.board}:${day.dateKey}`
    if (seen.has(key)) continue
    seen.add(key)
    dates.add(day.dateKey)
    byBoard.set(day.board, [...(byBoard.get(day.board) ?? []), day])
    summary.dailies++
    summary.totalPoints += day.points
    if (day.points === MAX_DAY_POINTS) summary.perfect++
  }
  summary.days = dates.size

  const one = (board: BoardId) =>
    boardStats(board, byBoard.get(board) ?? [], statsOf(board), today)
  const games = STATS_ORDER.map((mode): GameStats => {
    const others = [...byBoard.keys()]
      .filter((id) => id !== mode && parseBoard(id)?.mode === mode)
      .map(one)
      .sort((a, b) => {
        const deep = (s: BoardStats) => (parseBoard(s.board)?.deep ? 0 : 1)
        return (
          deep(a) - deep(b) ||
          b.played - a.played ||
          (a.board < b.board ? -1 : 1)
        )
      })
    return { ...one(mode), mode, others }
  })
  return { summary, games }
}
