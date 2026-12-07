import { describe, expect, it } from 'vitest'
import { MODES } from '../types'
import type { BoardId } from './board'
import { newQuestion } from './game'
import { STRIP_DAYS, buildStats, dayLabel } from './stats'
import type { DailyGame, Stats } from './storage'
import { questionFromMark } from './sync'

const TODAY = '2026-12-20'
const NONE: Stats = {
  current: 0,
  best: 0,
  lastDate: '',
  played: 0,
  totalPoints: 0,
}
const none = () => NONE
const LINEUP = ['tracks:al1', 'cover:al2', 'clip:s1', 'finish:s2', 'lyric:s3']

/** A finished daily with those marks ('4' no hints … '0' missed). */
function game(board: BoardId, dateKey: string, marks: string): DailyGame {
  const mode = board.split('~')[0] as DailyGame['mode']
  return {
    mode,
    ...(board === mode ? {} : { board }),
    dateKey,
    lineup: LINEUP,
    questions: [...marks].map(questionFromMark),
  }
}
const of = (
  saves: DailyGame[],
  mode: string,
  statsOf: (board: BoardId) => Stats = none,
) => buildStats(saves, statsOf, TODAY).games.find((g) => g.mode === mode)!

describe('buildStats', () => {
  it('with nothing played: every game, Needle Drop first then in order, all empty', () => {
    const s = buildStats([], none, TODAY)
    expect(s.games.map((g) => g.mode)).toEqual([
      'clip',
      ...MODES.filter((m) => m !== 'clip'),
    ])
    expect(s.summary).toEqual({
      days: 0,
      dailies: 0,
      totalPoints: 0,
      perfect: 0,
    })
    for (const g of s.games) {
      expect(g).toMatchObject({
        board: g.mode,
        played: 0,
        average: 0,
        best: 0,
        totalPoints: 0,
        perfect: 0,
        streak: 0,
        bestStreak: 0,
        others: [],
      })
      expect(g.strip).toHaveLength(STRIP_DAYS)
      expect(g.strip.every((d) => d.points === null)).toBe(true)
    }
  })

  it('counts a game’s days, average, best, perfect games and marks', () => {
    const g = of(
      [
        game('clip', '2026-12-18', '44444'), // 500
        game('clip', '2026-12-19', '43210'), // 250
        game('clip', '2026-12-20', '00001'), // 25
      ],
      'clip',
    )
    expect(g).toMatchObject({
      label: 'Needle Drop',
      played: 3,
      totalPoints: 775,
      average: 258, // 775 / 3, rounded
      best: 500,
      perfect: 1,
    })
    expect(g.marks).toEqual({ '4': 6, '3': 1, '2': 1, '1': 2, '0': 5 })
  })

  it('does not count an unfinished or a malformed daily', () => {
    const half = game('clip', '2026-12-19', '44444')
    half.questions[4] = newQuestion()
    const short = game('clip', '2026-12-18', '4444')
    const junk = {
      ...game('clip', '2026-12-17', '44444'),
      questions: [null, 1, 'x', {}, []],
    } as unknown as DailyGame
    const s = buildStats(
      [half, short, junk, game('clip', '2026-12-20', '33333')],
      none,
      TODAY,
    )
    expect(s.games.find((g) => g.mode === 'clip')).toMatchObject({
      played: 1,
      totalPoints: 375,
    })
    expect(s.summary).toMatchObject({ days: 1, dailies: 1 })
  })

  it('scores a day by its marks, whatever its saved points say', () => {
    const g = game('clip', '2026-12-20', '44444')
    g.questions[0] = { ...g.questions[0], points: 9999 }
    expect(of([g], 'clip').totalPoints).toBe(500)
  })

  it('counts a board’s day once, however often it is given', () => {
    const g = of(
      [
        game('clip', '2026-12-20', '44444'),
        game('clip', '2026-12-20', '00000'),
      ],
      'clip',
    )
    expect(g).toMatchObject({ played: 1, totalPoints: 500 })
  })

  describe('streaks', () => {
    const stats = (current: number, best: number, lastDate: string) => () => ({
      ...NONE,
      current,
      best,
      lastDate,
    })
    it('show the stored streak while it is alive (today or yesterday)', () => {
      expect(of([], 'clip', stats(7, 9, TODAY))).toMatchObject({
        streak: 7,
        bestStreak: 9,
      })
      expect(of([], 'clip', stats(7, 9, '2026-12-19')).streak).toBe(7)
    })
    it('a streak that ended is 0; its best stands', () => {
      expect(of([], 'clip', stats(7, 9, '2026-12-18'))).toMatchObject({
        streak: 0,
        bestStreak: 9,
      })
    })
    it('are never less than the run of days saved on this device', () => {
      const saves = [
        game('clip', '2026-12-10', '44444'),
        game('clip', '2026-12-11', '44444'),
        game('clip', '2026-12-12', '44444'),
        // a gap, then a run that reaches yesterday
        game('clip', '2026-12-18', '44444'),
        game('clip', '2026-12-19', '44444'),
      ]
      expect(of(saves, 'clip')).toMatchObject({ streak: 2, bestStreak: 3 })
      // …and one that stopped two days ago is over.
      expect(of(saves.slice(0, 4), 'clip')).toMatchObject({
        streak: 0,
        bestStreak: 3,
      })
    })
    it('are read per board', () => {
      const g = of([game('clip~deep', TODAY, '44444')], 'clip', (b) =>
        stats(b === 'clip~deep' ? 4 : 2, 5, TODAY)(),
      )
      expect(g.streak).toBe(2)
      expect(g.others[0].streak).toBe(4)
    })
  })

  describe('the last 30 days', () => {
    it('one entry a day, oldest first, ending today; a gap is null', () => {
      const g = of(
        [
          game('clip', '2026-12-20', '44444'),
          game('clip', '2026-12-18', '00000'),
          game('clip', '2026-11-21', '43210'),
          // More than 30 days back: counted, but off the strip.
          game('clip', '2026-11-20', '44444'),
        ],
        'clip',
      )
      expect(STRIP_DAYS).toBe(30)
      expect(g.strip).toHaveLength(30)
      expect(g.strip[0]).toEqual({ dateKey: '2026-11-21', points: 250 })
      expect(g.strip[29]).toEqual({ dateKey: '2026-12-20', points: 500 })
      expect(g.strip[28]).toEqual({ dateKey: '2026-12-19', points: null })
      // Played and scored nothing is not a gap.
      expect(g.strip[27]).toEqual({ dateKey: '2026-12-18', points: 0 })
      expect(g.strip.filter((d) => d.points !== null)).toHaveLength(3)
      expect(g.played).toBe(4)
    })
  })

  describe('filtered and Deep Cuts boards', () => {
    const saves = [
      game('clip', '2026-12-20', '44444'),
      game('clip~d1980~grock', '2026-12-20', '33333'),
      game('clip~d1980~grock', '2026-12-19', '33333'),
      game('clip~deep', '2026-12-18', '22222'),
      game('mix~ghiphop', '2026-12-18', '11111'),
    ]
    it('are listed under their game, by label, and kept out of its own row', () => {
      const clip = of(saves, 'clip')
      expect(clip).toMatchObject({ played: 1, totalPoints: 500 })
      expect(clip.others.map((o) => [o.board, o.label, o.played])).toEqual([
        ['clip~deep', 'Needle Drop · Deep Cuts', 1],
        ['clip~d1980~grock', 'Needle Drop · 80s · Rock', 2],
      ])
      expect(clip.others[1]).toMatchObject({ average: 375, best: 375 })
      const mix = of(saves, 'mix')
      expect(mix.played).toBe(0)
      expect(mix.others.map((o) => o.label)).toEqual([
        'Daily Mixtape · Hip-Hop',
      ])
    })
    it('count towards the all-games summary', () => {
      expect(buildStats(saves, none, TODAY).summary).toEqual({
        days: 3,
        dailies: 5,
        totalPoints: 500 + 375 + 375 + 250 + 125,
        perfect: 1,
      })
    })
    it('a save whose board is not one is ignored', () => {
      const bad = {
        ...game('clip', TODAY, '44444'),
        board: 'clip~deep~d1980',
      } as unknown as DailyGame
      const worse = { ...game('clip', TODAY, '44444'), mode: 'nope' }
      const s = buildStats(
        [bad, worse as unknown as DailyGame, null as unknown as DailyGame],
        none,
        TODAY,
      )
      expect(s.summary.dailies).toBe(0)
    })
  })
})

describe('dayLabel', () => {
  it('names a day by month and date, read from the key alone', () => {
    expect(dayLabel('2026-12-18')).toBe('Dec 18')
    expect(dayLabel('2027-01-01')).toBe('Jan 1')
    expect(dayLabel('2026-03-09')).toBe('Mar 9')
  })
})
