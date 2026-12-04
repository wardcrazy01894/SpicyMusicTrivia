/** Wordle-style share text — pure. */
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

/** The query parameter a share link carries the player's music in. */
const MUSIC_PARAM = 'music'

/**
 * The link on the share card: the site, plus `?music=` for a filtered daily
 * so whoever opens it gets the same music (and so the same daily). The value
 * is the board id without its game — `d1980.1990~gpop.rock` — in the board
 * grammar's one spelling. Unfiltered and Deep Cuts dailies carry nothing.
 */
export function shareUrl(base: string, board: BoardId): string {
  const parsed = parseBoard(board)
  if (!parsed || parsed.deep || !isActive(parsed.filter)) return base
  const music = board.slice(board.indexOf('~') + 1)
  return `${base}?${MUSIC_PARAM}=${music}`
}

/**
 * The music a share link carries, or null: no `?music=`, or anything that
 * is not exactly what `shareUrl` writes (read through `parseBoard`, so the
 * same grammar and the same length cap).
 */
export function musicFromLink(search: string): Filter | null {
  const music = new URLSearchParams(search).get(MUSIC_PARAM)
  if (!music) return null
  const parsed = parseBoard(`mix~${music}`)
  return parsed && !parsed.deep && isActive(parsed.filter)
    ? parsed.filter
    : null
}

/** The address's query once the music has been taken from it. */
export function musicLinkSearch(search: string): string {
  const params = new URLSearchParams(search)
  if (!params.has(MUSIC_PARAM)) return search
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
