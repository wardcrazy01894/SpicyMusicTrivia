/** Wordle-style share text — pure. */
import type { Mode } from '../types'
import { MODE_EMOJI } from '../types'
import { type BoardId, boardLabel, parseBoard } from './board'
import { type Filter, isActive } from './filter'
import {
  type QuestionState,
  MAX_QUESTION_POINTS,
  mark,
  totalPoints,
} from './game'
import { QUESTIONS_PER_DAY, puzzleNumber } from './daily'

/** 🟩 no hints · 🟨 one hint · 🟧 two hints · 🟥 multiple choice · ⬛ missed */
const SQUARES: Record<string, string> = {
  '4': '🟩',
  '3': '🟨',
  '2': '🟧',
  '1': '🟥',
  '0': '⬛',
}

export function marks(qs: QuestionState[]): string {
  return qs.map(mark).join('')
}
export function squares(markString: string): string {
  return [...markString].map((m) => SQUARES[m] ?? '⬛').join('')
}

export function shareText(
  board: BoardId,
  dateKey: string,
  qs: QuestionState[],
  url: string,
): string {
  const max = QUESTIONS_PER_DAY * MAX_QUESTION_POINTS
  const mode = parseBoard(board)?.mode ?? 'mix'
  return [
    `SpicyMusicTrivia #${puzzleNumber(dateKey)} · ${MODE_EMOJI[mode]} ${boardLabel(board)}`,
    `${squares(marks(qs))} ${totalPoints(qs)}/${max}`,
    shareUrl(url, board),
  ].join('\n')
}

/** A share link names its daily: `?play=<board id>`. */
const PLAY_PARAM = 'play'
/** What links carried before they named the game: the music only. Still
 *  read (they were shared), never written. */
const MUSIC_PARAM = 'music'

/**
 * The link on the share card: the site and the board that was played —
 * `?play=clip~d1980~grock`, `?play=mix`, `?play=clip~deep` — so whoever
 * opens it goes straight into the same daily, with the same music.
 */
export function shareUrl(base: string, board: BoardId): string {
  return parseBoard(board) ? `${base}?${PLAY_PARAM}=${board}` : base
}

/** What an opened link asks for: a daily (`mode`), and its music. */
export interface Link {
  /** Absent for an old music-only link: the home screen, with that music. */
  mode?: Mode
  filter: Filter
  deep?: true
}

/**
 * The daily a share link names, or null: no link, or anything that is not
 * exactly what `shareUrl` writes (read through `parseBoard`, so the same
 * grammar and length cap). An old `?music=` link gives its music alone.
 */
export function readLink(search: string): Link | null {
  const params = new URLSearchParams(search)
  const play = params.get(PLAY_PARAM)
  if (play) return parseBoard(play)
  const music = params.get(MUSIC_PARAM)
  if (!music) return null
  const parsed = parseBoard(`mix~${music}`)
  return parsed && !parsed.deep && isActive(parsed.filter)
    ? { filter: parsed.filter }
    : null
}

/** The address's query once the link has been taken from it. */
export function linkLessSearch(search: string): string {
  const params = new URLSearchParams(search)
  if (!params.has(PLAY_PARAM) && !params.has(MUSIC_PARAM)) return search
  params.delete(PLAY_PARAM)
  params.delete(MUSIC_PARAM)
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}

/** A word for the day's score (share of the maximum). */
export function verdict(share: number): string {
  if (share >= 1) return 'Flawless. So sick. Certified platinum. 💿'
  if (share >= 0.8) return 'Chart-topper. 🌶️🌶️🌶️'
  if (share >= 0.6) return 'Solid gold. 🌶️🌶️'
  if (share >= 0.35) return 'A respectable B-side. 🌶️'
  if (share > 0) return 'One-hit wonder.'
  return 'Needle scratch. Tomorrow’s another record.'
}
