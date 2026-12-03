/** Wordle-style share text — pure. */
import { MODE_EMOJI } from '../types'
import { type BoardId, boardLabel, parseBoard } from './board'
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
    url,
  ].join('\n')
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
