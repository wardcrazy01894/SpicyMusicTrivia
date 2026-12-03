/**
 * localStorage persistence — everything under the `smt:v1:` prefix. All reads
 * are defensive (private windows, cleared or corrupted data): a bad value is
 * treated as absent, never thrown.
 */
import type { Mode } from '../types'
import { type BoardId, isBoardId } from './board'
import { type Filter, sanitize } from './filter'
import type { QuestionState } from './game'
import { addDays, isValidDateKey } from './daily'

const PREFIX = 'smt:v1:'

function read<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw == null ? undefined : (JSON.parse(raw) as T)
  } catch {
    return undefined
  }
}
function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Storage full or blocked — the game still works for this session.
  }
}
function remove(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    // Storage blocked: there was nothing to remove.
  }
}

// ---- Daily game in progress / finished --------------------------------------

export interface DailyGame {
  mode: Mode
  /** The board, when the daily was a filtered one (src/lib/board.ts). Absent
   *  for the game's own daily, whose board is just `mode`. */
  board?: BoardId
  dateKey: string
  /** Question keys (`<kind>:<id>`) of the lineup this game was started on. */
  lineup: string[]
  /** The slots (0–4) whose question was swapped for a spare because it could
   *  not be asked (src/lib/daily.ts `spareFor`). `lineup` holds the spare. */
  swapped?: number[]
  questions: QuestionState[]
  /** True once the result was accepted by the leaderboard. */
  submitted?: boolean
  /** The account (username) this result belongs to, once known: the one
   *  signed in when it was finished, or the one it was handed to. A day is
   *  never handed to a different account (src/lib/sync.ts). */
  owner?: string
  /** True when this day was played on another device and rebuilt here from
   *  the account's result (src/lib/sync.ts): the score and squares are real,
   *  the per-question detail (wrong guesses) is not known. */
  synced?: boolean
}

/** The board a saved game belongs to. */
export const boardOf = (g: Pick<DailyGame, 'mode' | 'board'>): BoardId =>
  g.board ?? g.mode

export function loadDaily(
  board: BoardId,
  dateKey: string,
): DailyGame | undefined {
  const g = read<DailyGame>(`daily:${board}:${dateKey}`)
  if (!g || boardOf(g) !== board || g.dateKey !== dateKey) return undefined
  if (!board.startsWith(g.mode)) return undefined
  if (!Array.isArray(g.lineup) || !Array.isArray(g.questions)) return undefined
  if (
    g.swapped !== undefined &&
    !(Array.isArray(g.swapped) && g.swapped.every((n) => Number.isInteger(n)))
  )
    delete g.swapped
  return g
}
export function saveDaily(g: DailyGame): void {
  write(`daily:${boardOf(g)}:${g.dateKey}`, g)
}

/** Every board with a save for that day on this device (filtered ones too). */
export function dailyBoards(dateKey: string): BoardId[] {
  const out: BoardId[] = []
  try {
    const head = `${PREFIX}daily:`
    const tail = `:${dateKey}`
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) ?? ''
      if (!key.startsWith(head) || !key.endsWith(tail)) continue
      const board = key.slice(head.length, key.length - tail.length)
      if (isBoardId(board) && loadDaily(board, dateKey)) out.push(board)
    }
  } catch {
    // Storage blocked: nothing is saved, so nothing to list.
  }
  return out
}

/**
 * Every daily saved on this device — any board, any day, finished or not —
 * oldest first (then by board id). For the stats page (src/lib/stats.ts).
 * A key that is not a board and a day, or a save `loadDaily` would not
 * return, is left out.
 */
export function allDailies(): DailyGame[] {
  const out: DailyGame[] = []
  try {
    const head = `${PREFIX}daily:`
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) ?? ''
      if (!key.startsWith(head)) continue
      // `<board>:<date>` — neither half holds a colon.
      const [board, dateKey, ...more] = key.slice(head.length).split(':')
      if (more.length || !isBoardId(board) || !isValidDateKey(dateKey ?? ''))
        continue
      const g = loadDaily(board, dateKey)
      if (g) out.push(g)
    }
  } catch {
    // Storage blocked: nothing is saved, so nothing to list.
  }
  const order = (g: DailyGame) => `${g.dateKey}:${boardOf(g)}`
  return out.sort((a, b) => (order(a) < order(b) ? -1 : 1))
}

// ---- Streaks + history --------------------------------------------------------

export interface Stats {
  current: number
  best: number
  /** Last day a daily was FINISHED in this mode. */
  lastDate: string
  played: number
  /** Sum of all daily totals (for the average). */
  totalPoints: number
}

const EMPTY: Stats = {
  current: 0,
  best: 0,
  lastDate: '',
  played: 0,
  totalPoints: 0,
}

/** Streaks are per board: a game's own daily, or one filtered daily. */
export function loadStats(board: BoardId): Stats {
  const s = read<Stats>(`stats:${board}`)
  if (!s || typeof s.current !== 'number' || typeof s.best !== 'number')
    return { ...EMPTY }
  return { ...EMPTY, ...s }
}

/**
 * Record a finished daily. Pure: same day again → unchanged; the day after
 * the last one → streak + 1; any gap → streak restarts at 1.
 */
export function bumpStats(prev: Stats, dateKey: string, points: number): Stats {
  if (prev.lastDate === dateKey) return prev
  const current = prev.lastDate === addDays(dateKey, -1) ? prev.current + 1 : 1
  return {
    current,
    best: Math.max(prev.best, current),
    lastDate: dateKey,
    played: prev.played + 1,
    totalPoints: prev.totalPoints + points,
  }
}

/** The streak to SHOW today: a streak whose last day is older than yesterday is over. */
export function liveStreak(s: Stats, todayKey: string): number {
  return s.lastDate === todayKey || s.lastDate === addDays(todayKey, -1)
    ? s.current
    : 0
}

export function saveStats(board: BoardId, s: Stats): void {
  write(`stats:${board}`, s)
}

// ---- Free play -----------------------------------------------------------------

export interface FreePlayBest {
  /** Longest run of consecutive correct answers. */
  streak: number
}
/** `key` is the game, or game + crate ("mix:1980"). */
export function loadFreeBest(key: string): FreePlayBest {
  const b = read<FreePlayBest>(`free:${key}`)
  return { streak: typeof b?.streak === 'number' ? b.streak : 0 }
}
export function saveFreeBest(key: string, b: FreePlayBest): void {
  write(`free:${key}`, b)
}

// ---- Identity + preferences ----------------------------------------------------

export interface Identity {
  /** Secret bearer token for the API (never shown, never on the board). */
  token: string
  name: string
  /** Set when this device is signed in to an account. */
  username?: string
}

export function newToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function loadIdentity(): Identity {
  const id = read<Identity>('identity')
  if (id && typeof id.token === 'string' && /^[0-9a-f]{48}$/.test(id.token))
    return {
      token: id.token,
      name: typeof id.name === 'string' ? id.name : '',
      username: id.username,
    }
  const fresh: Identity = { token: newToken(), name: '' }
  write('identity', fresh)
  return fresh
}
export function saveIdentity(id: Identity): void {
  write('identity', id)
}

/** Clip volume (0–1), remembered between questions and visits. */
export function loadVolume(): number {
  const v = read<number>('volume')
  return typeof v === 'number' && v >= 0 && v <= 1 ? v : 0.8
}
export function saveVolume(v: number): void {
  write('volume', v)
}

/**
 * The player's music preferences (decades and genres): what the dailies and
 * free play are narrowed to. Under `prefs`, not the `filter` key free play
 * used before the dailies could be filtered — a filter someone ticked for
 * free play back then must not quietly move them onto a different daily.
 */
export function loadFilter(): Filter {
  return sanitize(read<unknown>('prefs'))
}
export function saveFilter(f: Filter): void {
  write('prefs', f)
}

/**
 * The account (username) a change to the music was made under that the
 * server has not confirmed yet (src/lib/prefs.ts): until it has, the
 * device's preferences are sent again rather than replaced by the account's.
 */
export function loadPrefsUnsent(): string | undefined {
  const u = read<unknown>('prefs:unsent')
  return typeof u === 'string' && u ? u : undefined
}
export function savePrefsUnsent(username: string | undefined): void {
  if (username) write('prefs:unsent', username)
  else remove('prefs:unsent')
}

/**
 * The account (username) the device's music belongs to: the one it was last
 * set, adopted or confirmed under (src/lib/prefs.ts). Absent for music ticked
 * while never signed in — that is the device's own, and is what a first
 * sign-in hands to the account. Music that belongs to an account leaves the
 * device with it, so it never reaches the next account to sign in here.
 */
export function loadPrefsOwner(): string | undefined {
  const u = read<unknown>('prefs:owner')
  return typeof u === 'string' && u ? u : undefined
}
export function savePrefsOwner(username: string | undefined): void {
  if (username) write('prefs:owner', username)
  else remove('prefs:owner')
}
