import { describe, expect, it } from 'vitest'
import type { Mode } from '../types'
import { buildIndex } from './catalog'
import type { BoardId } from './board'
import { dailyLineup, lineupFor } from './daily'
import { NO_FILTER } from './filter'
import { type DailyGame, type Stats } from './storage'
import { gameFromScore, mergeStats, planSync, questionFromMark } from './sync'
import { makeCatalog } from '../test/fixture'

const ix = buildIndex(makeCatalog(40, 30))
// For the filtered and Deep Cuts boards, which are only offered when nothing
// repeats within a week: 13 easy Rock artists (78 songs) and 20 medium/hard
// ones (120 songs) — enough for a Needle Drop daily on each board.
const roomy = buildIndex(makeCatalog(60, 40))
const TODAY = '2026-12-10'
const EMPTY: Stats = {
  current: 0,
  best: 0,
  lastDate: '',
  played: 0,
  totalPoints: 0,
}

describe('mergeStats', () => {
  const local: Stats = { ...EMPTY, current: 3, best: 5, lastDate: '2026-12-08' }
  it('takes the newer day’s count; best only grows', () => {
    const m = mergeStats(local, {
      board: 'mix',
      current: 9,
      best: 9,
      last: '2026-12-10',
    })
    expect(m).toMatchObject({ current: 9, best: 9, lastDate: '2026-12-10' })
  })
  it('keeps a streak built here when the server’s day is the next one', () => {
    const m = mergeStats(local, {
      board: 'mix',
      current: 1,
      best: 1,
      last: '2026-12-09',
    })
    expect(m).toMatchObject({ current: 4, best: 5, lastDate: '2026-12-09' })
  })
  it('same day: the larger count; older server day: unchanged', () => {
    expect(
      mergeStats(local, {
        board: 'mix',
        current: 7,
        best: 7,
        last: '2026-12-08',
      }).current,
    ).toBe(7)
    expect(
      mergeStats(local, {
        board: 'mix',
        current: 9,
        best: 2,
        last: '2026-12-01',
      }),
    ).toBe(local)
  })
  it('ignores a malformed streak', () => {
    expect(
      mergeStats(local, { board: 'mix', current: -1, best: 1, last: TODAY }),
    ).toBe(local)
    expect(
      mergeStats(local, { board: 'mix', current: 1, best: 1, last: 'soon' }),
    ).toBe(local)
  })
})

describe('questionFromMark', () => {
  it('rebuilds a finished question worth what the mark says', () => {
    expect(questionFromMark('4')).toMatchObject({
      stage: 0,
      correct: true,
      points: 100,
    })
    expect(questionFromMark('1')).toMatchObject({
      stage: 3,
      correct: true,
      points: 25,
    })
    expect(questionFromMark('0')).toMatchObject({
      correct: false,
      points: 0,
      done: true,
    })
  })
})

describe('gameFromScore', () => {
  const score = { board: 'mix', date: TODAY, score: 250, marks: '43210' }
  it('rebuilds the day with that day’s official lineup', () => {
    const g = gameFromScore(ix, score, TODAY)!
    expect(g).toMatchObject({
      mode: 'mix',
      dateKey: TODAY,
      synced: true,
      submitted: true,
    })
    expect(g.lineup).toEqual(dailyLineup(ix, 'mix', TODAY).map((it) => it.key))
    expect(g.questions.map((q) => q.points)).toEqual([100, 75, 50, 25, 0])
  })
  it('rebuilds a filtered daily with that board’s own lineup', () => {
    const rock = { ...score, board: 'clip~grock' }
    const g = gameFromScore(roomy, rock, TODAY)!
    expect(g).toMatchObject({ mode: 'clip', board: 'clip~grock', synced: true })
    expect(g.lineup).toEqual(
      lineupFor(roomy, 'clip', { decades: [], genres: ['Rock'] }, TODAY)!.map(
        (it) => it.key,
      ),
    )
    // An unfiltered game carries no board of its own.
    expect('board' in gameFromScore(roomy, score, TODAY)!).toBe(false)
    // A filter this catalogue cannot make a daily of, or a sloppy id.
    expect(
      gameFromScore(roomy, { ...score, board: 'clip~gcountry' }, TODAY),
    ).toBeNull()
    expect(
      gameFromScore(roomy, { ...score, board: 'clip~grock.pop' }, TODAY),
    ).toBeNull()
    // Too little Rock for a week without repeats: no daily, so no game.
    expect(gameFromScore(ix, rock, TODAY)).toBeNull()
  })
  it('rebuilds a Deep Cuts daily with that board’s own lineup — never one before its start', () => {
    // TODAY is the first Deep Cuts day.
    const deep = { ...score, board: 'clip~deep' }
    const g = gameFromScore(roomy, deep, TODAY)!
    expect(g).toMatchObject({ mode: 'clip', board: 'clip~deep', synced: true })
    expect(g.lineup).toEqual(
      lineupFor(roomy, 'clip', NO_FILTER, TODAY, true)!.map((it) => it.key),
    )
    expect(g.lineup).not.toEqual(
      dailyLineup(roomy, 'clip', TODAY).map((it) => it.key),
    )
    // The day before the start is inside the sync window, but no deep day.
    expect(
      gameFromScore(
        roomy,
        { ...score, board: 'clip', date: '2026-12-09' },
        TODAY,
      ),
    ).not.toBeNull()
    expect(
      gameFromScore(roomy, { ...deep, date: '2026-12-09' }, TODAY),
    ).toBeNull()
    expect(
      gameFromScore(roomy, { ...deep, board: 'clip~d1980~deep' }, TODAY),
    ).toBeNull()
  })
  it('refuses rows this build cannot show', () => {
    expect(gameFromScore(ix, { ...score, board: 'nfl' }, TODAY)).toBeNull()
    expect(gameFromScore(ix, { ...score, marks: '4321' }, TODAY)).toBeNull()
    expect(gameFromScore(ix, { ...score, score: 500 }, TODAY)).toBeNull()
    expect(
      gameFromScore(ix, { ...score, date: '2026-02-30' }, TODAY),
    ).toBeNull()
    // Too old, or too far ahead (a far-future date must never be walked to).
    expect(
      gameFromScore(ix, { ...score, date: '2026-12-01' }, TODAY),
    ).toBeNull()
    expect(
      gameFromScore(ix, { ...score, date: '2099-01-01' }, TODAY),
    ).toBeNull()
  })
})

describe('planSync', () => {
  const finished = (mode: Mode, owner?: string): DailyGame => ({
    ...gameFromScore(
      ix,
      { board: mode, date: TODAY, score: 500, marks: '44444' },
      TODAY,
    )!,
    synced: undefined,
    submitted: undefined,
    ...(owner ? { owner } : {}),
  })
  const run = (
    me: Parameters<typeof planSync>[0]['me'],
    local: Partial<Record<BoardId, DailyGame>> = {},
    stats: Partial<Record<BoardId, Stats>> = {},
    boards?: BoardId[],
    index = ix,
  ) =>
    planSync({
      ix: index,
      me,
      today: TODAY,
      localGame: (board, date) => (date === TODAY ? local[board] : undefined),
      localStats: (board) => stats[board] ?? EMPTY,
      ...(boards ? { boards } : {}),
    })

  it('stores a day finished elsewhere, and merges streaks', () => {
    const plan = run({
      username: 'al',
      scores: [{ board: 'clip', date: TODAY, score: 250, marks: '43210' }],
      streaks: [{ board: 'clip', current: 2, best: 2, last: TODAY }],
    })
    expect(plan.games).toHaveLength(1)
    expect(plan.games[0]).toMatchObject({
      mode: 'clip',
      owner: 'al',
      synced: true,
    })
    expect(plan.stats).toEqual([
      {
        board: 'clip',
        stats: { ...EMPTY, current: 2, best: 2, lastDate: TODAY },
      },
    ])
  })
  it('does not overwrite a day already finished here', () => {
    const plan = run(
      {
        username: 'al',
        scores: [{ board: 'clip', date: TODAY, score: 250, marks: '43210' }],
      },
      { clip: finished('clip', 'al') },
    )
    expect(plan.games).toEqual([])
  })
  it('hands an account today’s results it does not have — never an anonymous device’s', () => {
    const local = { mix: finished('mix') }
    expect(run({ username: 'al', scores: [] }, local).unsent).toHaveLength(1)
    expect(run({ username: null, scores: [] }, local).unsent).toEqual([])
    // No scores list at all (an old worker): do nothing.
    expect(run({ username: 'al' }, local).unsent).toEqual([])
  })
  it('never hands a day to a different account, and claims an unowned one the account already has', () => {
    expect(
      run({ username: 'bo', scores: [] }, { mix: finished('mix', 'al') })
        .unsent,
    ).toEqual([])
    const plan = run(
      {
        username: 'al',
        scores: [{ board: 'mix', date: TODAY, score: 500, marks: '44444' }],
      },
      { mix: finished('mix') },
    )
    expect(plan.unsent).toEqual([])
    expect(plan.claimed).toHaveLength(1)
  })
  it('syncs a filtered daily like any other board', () => {
    const plan = run(
      {
        username: 'al',
        scores: [
          { board: 'clip~grock', date: TODAY, score: 250, marks: '43210' },
        ],
        streaks: [{ board: 'clip~grock', current: 2, best: 2, last: TODAY }],
      },
      {},
      {},
      undefined,
      roomy,
    )
    expect(plan.games).toHaveLength(1)
    expect(plan.games[0]).toMatchObject({ mode: 'clip', board: 'clip~grock' })
    expect(plan.stats).toEqual([
      {
        board: 'clip~grock',
        stats: { ...EMPTY, current: 2, best: 2, lastDate: TODAY },
      },
    ])
  })
  it('hands over a filtered daily finished here, when told the device has one', () => {
    const rock: DailyGame = {
      ...finished('clip'),
      board: 'clip~grock',
    }
    const local = { 'clip~grock': rock, mix: finished('mix') }
    // Only the games' own boards are looked at unless more are named.
    expect(
      run({ username: 'al', scores: [] }, local).unsent.map(
        (g) => g.board ?? g.mode,
      ),
    ).toEqual(['mix'])
    expect(
      run({ username: 'al', scores: [] }, local, {}, [
        'mix',
        'clip~grock',
        'clip~grock',
      ]).unsent.map((g) => g.board ?? g.mode),
    ).toEqual(['mix', 'clip~grock'])
    // The plain Needle Drop the account has is not this board's result.
    const plan = run(
      {
        username: 'al',
        scores: [{ board: 'clip', date: TODAY, score: 500, marks: '44444' }],
      },
      { 'clip~grock': rock },
      {},
      ['clip~grock'],
    )
    expect(plan.unsent).toHaveLength(1)
  })
  it('syncs a Deep Cuts daily like any other board, both ways', () => {
    const plan = run(
      {
        username: 'al',
        scores: [
          { board: 'clip~deep', date: TODAY, score: 250, marks: '43210' },
        ],
        streaks: [{ board: 'clip~deep', current: 3, best: 4, last: TODAY }],
      },
      {},
      {},
      undefined,
      roomy,
    )
    expect(plan.games).toHaveLength(1)
    expect(plan.games[0]).toMatchObject({ mode: 'clip', board: 'clip~deep' })
    expect(plan.stats).toEqual([
      {
        board: 'clip~deep',
        stats: { ...EMPTY, current: 3, best: 4, lastDate: TODAY },
      },
    ])
    const here: DailyGame = { ...finished('clip'), board: 'clip~deep' }
    expect(
      run(
        { username: 'al', scores: [] },
        { 'clip~deep': here },
        {},
        ['clip~deep'],
        roomy,
      ).unsent.map((g) => g.board),
    ).toEqual(['clip~deep'])
  })
  it('does not keep re-sending a day the account already has, even on a board this build can no longer draw', () => {
    // Country has no daily on this catalogue (too little music), so the
    // result cannot be rebuilt as a game — but the account HAS it.
    const country: DailyGame = { ...finished('clip'), board: 'clip~gcountry' }
    const plan = run(
      {
        username: 'al',
        scores: [
          { board: 'clip~gcountry', date: TODAY, score: 500, marks: '44444' },
        ],
      },
      { 'clip~gcountry': country },
      {},
      ['clip~gcountry'],
    )
    expect(plan.unsent).toEqual([])
    // Known to be the account's: marked as such, like any other.
    expect(plan.claimed).toHaveLength(1)
    expect(plan.games).toEqual([])
    // A row that is not a result at all is still not taken as one.
    const junk = run(
      {
        username: 'al',
        scores: [
          { board: 'clip~gcountry', date: TODAY, score: 999, marks: '44444' },
          { board: 'clip~gcountry', date: 'soon', score: 500, marks: '44444' },
        ],
      },
      { 'clip~gcountry': country },
      {},
      ['clip~gcountry'],
    )
    expect(junk.unsent).toHaveLength(1)
  })
  it('ignores boards it does not know', () => {
    const plan = run({
      username: 'al',
      scores: [{ board: 'nba', date: TODAY, score: 500, marks: '44444' }],
      streaks: [{ board: 'nba-sicko', current: 2, best: 2, last: TODAY }],
    })
    expect(plan).toEqual({ games: [], stats: [], unsent: [], claimed: [] })
  })
})
