import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
// node:sqlite needs Node >= 22.5 (package.json `engines`).
import { DatabaseSync } from 'node:sqlite'
import worker from './api.mjs'
import {
  validateScore,
  validateBoardQuery,
  mergeStreaks,
  validateName,
  validateUsername,
  scoreForMarks,
  advanceStreak,
  validDateKeys,
  safeEqual,
  ensurePlayer,
  submitAndRank,
  readBoard,
  readPlayer,
  validatePlayerQuery,
  updateStreak,
  listBoards,
  validateBoardsQuery,
  BOARDS_LIMIT,
  GENRE_SLUGS,
  pruneIfDue,
  pruneOrphanPlayers,
  registerAccount,
  MAX_TOKENS_PER_ACCOUNT,
  isBoard,
  DEEP_START_DATE_KEY,
  validatePrefs,
  GENRE_NAMES,
  validateGuesses,
  MAX_GUESSES_JSON,
  adoptAnonymous,
  readProgress,
  loginAccount,
  logoutToken,
  pruneOldScores,
} from './api-lib.mjs'
// The client builds the board ids the worker checks: they must never disagree.
import { boardId, parseBoard } from '../src/lib/board.ts'
import { DEEP_START_DATE_KEY as CLIENT_DEEP_START } from '../src/lib/daily.ts'
import { GENRES, canonical, sanitize } from '../src/lib/filter.ts'
import { MODES } from '../src/types.ts'
import { MAX_GUESS, guessesOf, readGuesses } from '../src/lib/guesses.ts'
import { giveUp, guess, newQuestion, takeHint } from '../src/lib/game.ts'
import { marks as marksOf } from '../src/lib/share.ts'

/** Minimal D1-shaped adapter over node:sqlite running the REAL migrations. */
function d1(db) {
  const wrap = (sql, args) => ({
    // Like D1: `.all()` resolves to `{ results }`, not a bare array.
    all: () => ({ results: db.prepare(sql).all(...args) }),
    run: () => {
      const info = db.prepare(sql).run(...args)
      return { meta: { changes: Number(info.changes) } }
    },
    first: () => db.prepare(sql).all(...args)[0] ?? null,
  })
  return {
    prepare: (sql) => ({
      ...wrap(sql, []),
      bind: (...args) => wrap(sql, args),
    }),
    batch: async (stmts) => stmts.map((s) => s.all()),
  }
}
function freshDb(upTo = Infinity) {
  const raw = new DatabaseSync(':memory:')
  const dir = new URL('./migrations/', import.meta.url)
  for (const f of readdirSync(dir).sort().slice(0, upTo))
    raw.exec(readFileSync(new URL(f, dir), 'utf8'))
  return d1(raw)
}

/**
 * A database that notes every statement run through it (SQL + arguments), so
 * a test can ask SQLite how it would run each one (`planOf`).
 */
function spyOn(target) {
  const seen = []
  const noting = (sql, args, stmt) => {
    const note = (fn) => () => {
      seen.push({ sql, args })
      return fn()
    }
    return {
      all: note(stmt.all),
      run: note(stmt.run),
      first: note(stmt.first),
    }
  }
  return {
    seen,
    prepare: (sql) => {
      const stmt = target.prepare(sql)
      return {
        ...noting(sql, [], stmt),
        bind: (...args) => noting(sql, args, stmt.bind(...args)),
      }
    },
    batch: async (stmts) => stmts.map((s) => s.all()),
  }
}
/** SQLite's plan for a noted statement, as one line. */
const planOf = ({ sql, args }, on = db) =>
  on
    .prepare('EXPLAIN QUERY PLAN ' + sql)
    .bind(...args)
    .all()
    .results.map((r) => r.detail)
    .join(' | ')

const tok = (c) => c.repeat(48)
const PASS = 'ab'.repeat(32)
const today = () => new Date().toISOString().slice(0, 10)

let db
let env
beforeEach(() => {
  db = freshDb()
  const allow = { limit: async () => ({ success: true }) }
  env = {
    DB: db,
    ALLOWED_ORIGIN: 'https://example.test',
    RATE_LIMITER: allow,
    LOGIN_LIMITER: allow,
  }
})

async function post(path, body, e = env, origin = 'https://example.test') {
  const res = await worker.fetch(
    new Request('https://api.test' + path, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    e,
    { waitUntil: () => {} },
  )
  return { status: res.status, body: await res.json() }
}

describe('mergeStreaks', () => {
  const s = (current, best, last_played_date) => ({
    current,
    best,
    last_played_date,
  })
  it('one side missing: the other', () => {
    const a = s(2, 4, '2026-11-11')
    expect(mergeStreaks(undefined, a)).toBe(a)
    expect(mergeStreaks(a, undefined)).toBe(a)
  })
  it('same day: the larger count', () => {
    expect(mergeStreaks(s(2, 2, '2026-11-11'), s(5, 6, '2026-11-11'))).toEqual(
      s(5, 6, '2026-11-11'),
    )
  })
  it('consecutive days chain, in either argument order', () => {
    const through10 = s(3, 3, '2026-11-10')
    const on11 = s(1, 1, '2026-11-11')
    expect(mergeStreaks(through10, on11)).toEqual(s(4, 4, '2026-11-11'))
    expect(mergeStreaks(on11, through10)).toEqual(s(4, 4, '2026-11-11'))
  })
  it('a gap: the newer run stands, but best is never lost', () => {
    expect(mergeStreaks(s(9, 9, '2026-11-01'), s(2, 2, '2026-11-11'))).toEqual(
      s(2, 9, '2026-11-11'),
    )
  })
})

describe('validation', () => {
  const now = new Date('2026-11-11T12:00:00Z')
  const good = {
    token: tok('a'),
    board: 'tracks',
    date: '2026-11-11',
    marks: '43210',
    score: 250,
  }

  it('accepts a consistent submission', () => {
    expect(validateScore(good, now).ok).toBe(true)
  })
  it("accepts every game's board and nothing else", () => {
    for (const board of [
      'mix',
      'tracks',
      'cover',
      'clip',
      'finish',
      'lyric',
      'eras',
      'spin',
    ]) {
      expect(validateScore({ ...good, board }, now).ok).toBe(true)
      expect(validateBoardQuery({ board, date: good.date }, now).ok).toBe(true)
    }
    expect(validateScore({ ...good, board: 'albums' }, now).ok).toBe(false)
    expect(validateScore({ ...good, board: 'mix-x' }, now).ok).toBe(false)
  })
  it('accepts a filtered daily: a game id followed by a canonical filter', () => {
    for (const board of [
      'mix~d1980',
      'clip~d1980.1990~gpop.rock',
      'spin~ghiphop.rnb',
    ]) {
      expect(validateScore({ ...good, board }, now).ok).toBe(true)
      expect(validateBoardQuery({ board, date: good.date }, now).ok).toBe(true)
    }
    for (const board of ['mix~d1990.1980', 'mix~grock.pop', 'nfl~d1980']) {
      expect(validateScore({ ...good, board }, now).error).toBe('unknown board')
      expect(validateBoardQuery({ board, date: good.date }, now).ok).toBe(false)
    }
  })
  it('accepts a Deep Cuts result from its start date, never for a day before', () => {
    // The client decides the start date: the worker must hold the same one.
    expect(DEEP_START_DATE_KEY).toBe(CLIENT_DEEP_START)
    const first = new Date(`${DEEP_START_DATE_KEY}T12:00:00Z`)
    const day = (n) =>
      new Date(first.getTime() + n * 86_400_000).toISOString().slice(0, 10)
    for (const board of ['clip~deep', 'mix~deep', 'spin~deep']) {
      for (const date of [day(0), day(1)])
        expect(validateScore({ ...good, board, date }, first).ok).toBe(true)
      // Inside the submission window, but before Deep Cuts began.
      for (const date of [day(-1), day(-2)])
        expect(validateScore({ ...good, board, date }, first).error).toBe(
          'date out of range',
        )
      expect(validateBoardQuery({ board, date: day(0) }).ok).toBe(true)
    }
    // The same days are fine for every other board.
    for (const board of ['clip', 'clip~d1980'])
      expect(validateScore({ ...good, board, date: day(-1) }, first).ok).toBe(
        true,
      )
    expect(validateScore({ ...good, board: 'clip~deep' }, now).error).toBe(
      'date out of range',
    )
    // A filtered Deep Cuts board is a deep board too: same first day.
    expect(
      validateScore({ ...good, board: 'clip~deep~d1980', date: day(0) }, first)
        .ok,
    ).toBe(true)
    expect(
      validateScore(
        { ...good, board: 'clip~deep~d1980~grock', date: day(-1) },
        first,
      ).error,
    ).toBe('date out of range')
    expect(
      validateScore({ ...good, board: 'clip~d1980~deep', date: day(0) }, first)
        .error,
    ).toBe('unknown board')
  })
  it('agrees with the client on every board id, good or bad', () => {
    const decades = Array.from({ length: 21 }, (_, i) => 1900 + i * 10)
    const ids = [
      boardId('finish', { decades, genres: GENRES.filter((g) => g !== 'Pop') }),
      'mix',
      'mix~d1980',
      'mix~d1980.1990~gpop.rock',
      'spin~ghiphop.rnb',
      'mix~d2100',
      'mix~d1890',
      'mix~d2110',
      'mix~d1985',
      'mix~d1990.1980',
      'mix~d1980.1980',
      'mix~grock.pop',
      'mix~gpop.pop',
      'mix~gpolka',
      'mix~gRock',
      'mix~gpop.rock.alternative.hiphop.rnb.country.other.gospel',
      'mix~',
      'mix~d',
      'mix~g',
      'mix~d1980~',
      'mix~d1980.',
      'mix~d1980.x',
      'mix~d1980. 1990',
      'mix~d+1980',
      'mix~d1980.0',
      'mix~d0x7BC',
      'mix~d1980~d1990',
      'mix~grock~d1980',
      'mix~x1980',
      'nfl~d1980',
      ' mix',
      'mix~d' + Array(60).fill('1980').join('.'),
      '',
      7,
      null,
      // Deep Cuts: the game, then ~deep, then (optionally) a filter.
      'mix~deep~d1980',
      'mix~deep~grock',
      'mix~deep~d1980.1990~gpop.rock',
      'mix~d1980~deep',
      'mix~deep~deep',
      'mix~grock~deep',
      'mix~deep~d1990.1980',
      'mix~deep~grock~d1980',
      'mix~deep~d1980~deep',
      'mix~deep~gnope',
      'mix~deep~',
      'mix~deep.',
      'mix~Deep',
      'mix~dee',
      'mix~deeper',
      'nfl~deep',
      '~deep',
      'deep',
    ]
    for (const mode of MODES) {
      ids.push(boardId(mode, { decades: [], genres: [] }, true))
      expect(isBoard(`${mode}~deep`)).toBe(true)
    }
    for (const bad of [
      'mix~d1980~deep',
      'mix~deep~deep',
      'mix~deep~d1980~deep',
    ])
      expect(isBoard(bad), bad).toBe(false)
    for (const good of ['mix~deep~d1980', 'clip~deep~d1980~grock'])
      expect(isBoard(good), good).toBe(true)
    for (const mode of MODES)
      for (const g of GENRES)
        ids.push(boardId(mode, { decades: [1970, 2010], genres: [g] }, true))
    for (const mode of MODES)
      for (const g of GENRES)
        ids.push(boardId(mode, { decades: [1970, 2010], genres: [g] }))
    for (const id of ids)
      expect(isBoard(id), String(id)).toBe(parseBoard(id) !== null)
    expect(ids.filter(isBoard).length).toBeGreaterThan(MODES.length * 7)
  })
  it('rejects a score that does not match the marks', () => {
    expect(validateScore({ ...good, score: 500 }, now).error).toBe(
      'invalid score',
    )
  })
  it('rejects bad marks, boards, tokens and far-away dates', () => {
    expect(validateScore({ ...good, marks: '4321' }, now).ok).toBe(false)
    expect(validateScore({ ...good, marks: '43215', score: 250 }, now).ok).toBe(
      false,
    )
    expect(validateScore({ ...good, board: 'mlb' }, now).ok).toBe(false)
    expect(validateScore({ ...good, token: 'short' }, now).ok).toBe(false)
    expect(validateScore({ ...good, date: '2026-11-20' }, now).ok).toBe(false)
    expect(validateScore({ ...good, date: '2026-02-30' }, now).ok).toBe(false)
  })
  it('date window is UTC today −2..+1', () => {
    expect([...validDateKeys(now)].sort()).toEqual([
      '2026-11-09',
      '2026-11-10',
      '2026-11-11',
      '2026-11-12',
    ])
  })
  it('scoreForMarks adds the ladder', () => {
    expect(scoreForMarks('44444')).toBe(500)
    expect(scoreForMarks('00000')).toBe(0)
    expect(scoreForMarks('43210')).toBe(250)
  })
  it('names: trimmed, length-checked, charset-checked, filtered', () => {
    expect(validateName('  Spicy   Al ').value).toBe('Spicy Al')
    expect(validateName('A').ok).toBe(false)
    expect(validateName('x'.repeat(21)).ok).toBe(false)
    expect(validateName('<script>').ok).toBe(false)
    expect(validateName('F.u.c.k You').ok).toBe(false)
    expect(validateName("D'Angelo O-Neal Jr.").ok).toBe(true)
    expect(validateName('José Peña').ok).toBe(true)
  })
  it('names: lookalikes, fullwidth forms and leetspeak do not beat the filter', () => {
    expect(validateName('ｆｕｃｋ you').ok).toBe(false) // fullwidth → NFKC
    expect(validateName('sh1t head').ok).toBe(false) // leet
    expect(validateName('f\u00fack').ok).toBe(false) // accent folded
    expect(validateName('\u0455hit').ok).toBe(false) // Cyrillic ѕ: not Latin
    expect(validateName('\u0410dmin').ok).toBe(false) // Cyrillic А lookalike
    expect(validateName('a\u200bb').ok).toBe(false) // zero-width space
    expect(validateName('Ａｌ').value).toBe('Al') // fullwidth is normalised
    expect(validateName('Player 1').ok).toBe(true)
  })
  it('usernames are lowercased and restricted', () => {
    expect(validateUsername(' SpicyAl_1 ').value).toBe('spicyal_1')
    expect(validateUsername('ab').ok).toBe(false)
    expect(validateUsername('has space').ok).toBe(false)
  })
  it('safeEqual compares hex strings', () => {
    expect(safeEqual('abcd', 'abcd')).toBe(true)
    expect(safeEqual('abcd', 'abce')).toBe(false)
    expect(safeEqual('abcd', 'abc')).toBe(false)
  })
})

describe('advanceStreak', () => {
  it('starts, continues, holds and resets', () => {
    const a = advanceStreak(null, '2026-11-11')
    expect(a).toMatchObject({ current: 1, best: 1 })
    const b = advanceStreak(a, '2026-11-12')
    expect(b).toMatchObject({ current: 2, best: 2 })
    expect(advanceStreak(b, '2026-11-12')).toMatchObject({ current: 2 })
    expect(advanceStreak(b, '2026-11-14')).toMatchObject({
      current: 1,
      best: 2,
    })
    // An older day never rewinds it.
    expect(advanceStreak(b, '2026-11-10')).toMatchObject({
      current: 2,
      last_played_date: '2026-11-12',
    })
  })
})

describe('scores + board (real SQL)', () => {
  const NOW = 1_800_000_000_000
  const day = '2026-11-11'
  const sub = async (t, score, marks, at = NOW) => {
    const p = await ensurePlayer(db, tok(t), at)
    return submitAndRank(
      db,
      { board: 'tracks', date: day, score, marks },
      p.id,
      at,
    )
  }

  it('the first result stands; a replay cannot improve it', async () => {
    expect(await sub('a', 250, '43210')).toMatchObject({
      score: 250,
      rank: 1,
      total: 1,
    })
    expect(await sub('a', 500, '44444')).toMatchObject({
      score: 250,
      rank: 1,
      total: 1,
    })
  })
  it('ties share a rank; the board orders ties by who finished first', async () => {
    await sub('a', 300, '44400', NOW)
    await sub('b', 500, '44444', NOW + 1)
    expect(await sub('c', 300, '44400', NOW + 2)).toMatchObject({
      rank: 2,
      total: 3,
    })
    const me = await ensurePlayer(db, tok('c'), NOW)
    const board = await readBoard(db, 'tracks', day, me.id)
    expect(board.total).toBe(3)
    expect(board.entries.map((e) => e.score)).toEqual([500, 300, 300])
    expect(board.entries[2].you).toBe(true)
    expect(board.entries[0].name).toBe('Anonymous')
    // A row number to ask for that player's stats with (/player), and
    // nothing else that identifies: no username, no token.
    expect(Object.keys(board.entries[0]).sort()).toEqual([
      'id',
      'marks',
      'name',
      'score',
      'streak',
    ])
  })
  it('boards are independent per mode and day', async () => {
    await sub('a', 300, '44400')
    expect((await readBoard(db, 'cover', day)).total).toBe(0)
    expect((await readBoard(db, 'tracks', '2026-11-12')).total).toBe(0)
  })
  it('a second concurrent register on the same player is refused, not faked', async () => {
    const p = await ensurePlayer(db, tok('a'), NOW)
    // Both requests read the player before either wrote (username still null).
    expect((await registerAccount(db, p, 'first_one', PASS)).ok).toBe(true)
    const second = await registerAccount(db, p, 'second_one', PASS)
    expect(second).toMatchObject({ ok: false, status: 409 })
    expect(
      db
        .prepare('SELECT username FROM players WHERE id = ?1')
        .bind(p.id)
        .first().username,
    ).toBe('first_one')
  })
  it('prunes stale anonymous players with nothing to their name, and only those', async () => {
    const OLD = NOW - 90 * 86_400_000
    await ensurePlayer(db, tok('a'), OLD) // stale, empty → pruned
    await sub('b', 100, '40000', OLD) // stale but has a score → kept
    const acct = await ensurePlayer(db, tok('c'), OLD) // stale but an account → kept
    await registerAccount(db, acct, 'keeper', PASS)
    await ensurePlayer(db, tok('d'), NOW) // empty but recent → kept
    expect(await pruneOrphanPlayers(db, NOW - 30 * 86_400_000)).toBe(1)
    expect(db.prepare('SELECT COUNT(*) AS n FROM players').first().n).toBe(3)
    expect(db.prepare('SELECT COUNT(*) AS n FROM tokens').first().n).toBe(3)
  })
  it('pruneIfDue runs once per UTC day', async () => {
    const now = new Date('2026-11-11T00:00:00Z')
    expect(await pruneIfDue(db, now)).toBe(0)
    expect(await pruneIfDue(db, now)).toBeNull()
  })
})

describe('worker routes', () => {
  it('fails closed without a rate limiter and rejects foreign origins', async () => {
    expect(
      (
        await post(
          '/me',
          { token: tok('a') },
          { ...env, RATE_LIMITER: undefined },
        )
      ).status,
    ).toBe(503)
    expect(
      (await post('/me', { token: tok('a') }, env, 'https://evil.test')).status,
    ).toBe(403)
  })
  it('429s when rate limited', async () => {
    const e = {
      ...env,
      RATE_LIMITER: { limit: async () => ({ success: false }) },
    }
    expect((await post('/me', { token: tok('a') }, e)).status).toBe(429)
  })
  it('score → board → name round trip', async () => {
    const date = today()
    const s = await post('/score', {
      token: tok('a'),
      board: 'mix',
      date,
      score: 500,
      marks: '44444',
    })
    expect(s.body).toMatchObject({
      ok: true,
      rank: 1,
      total: 1,
      streak: { current: 1, best: 1 },
    })
    expect(
      (await post('/name', { token: tok('a'), name: 'Spicy Al' })).body.name,
    ).toBe('Spicy Al')
    const b = await post('/board', { board: 'mix', date, token: tok('a') })
    expect(b.body.entries).toEqual([
      {
        id: expect.any(Number),
        name: 'Spicy Al',
        score: 500,
        marks: '44444',
        streak: 1,
        you: true,
      },
    ])
  })
  it('register, then log in from another device and keep the same player', async () => {
    const date = today()
    await post('/score', {
      token: tok('a'),
      board: 'tracks',
      date,
      score: 100,
      marks: '40000',
    })
    const reg = await post('/register', {
      token: tok('a'),
      username: 'SpicyAl',
      pass: PASS,
    })
    expect(reg.body).toMatchObject({
      ok: true,
      username: 'spicyal',
      name: 'spicyal',
    })
    // Same username again, and re-registering the same device, both refuse.
    expect(
      (
        await post('/register', {
          token: tok('b'),
          username: 'spicyal',
          pass: PASS,
        })
      ).status,
    ).toBe(409)
    expect(
      (
        await post('/register', {
          token: tok('a'),
          username: 'other',
          pass: PASS,
        })
      ).status,
    ).toBe(409)

    expect(
      (await post('/login', { username: 'spicyal', pass: 'cd'.repeat(32) }))
        .status,
    ).toBe(401)
    expect(
      (await post('/login', { username: 'nobody', pass: PASS })).status,
    ).toBe(401)
    const login = await post('/login', { username: 'spicyal', pass: PASS })
    expect(login.status).toBe(200)
    const newToken = login.body.token
    expect(newToken).toMatch(/^[0-9a-f]{48}$/)
    // The new device sees the account's existing score as its own.
    const b = await post('/board', { board: 'tracks', date, token: newToken })
    expect(b.body.entries[0]).toMatchObject({ score: 100, you: true })

    await post('/logout', { token: newToken })
    expect((await post('/me', { token: newToken })).body.username).toBeNull()
    // The original device is still signed in.
    expect((await post('/me', { token: tok('a') })).body.username).toBe(
      'spicyal',
    )
  })
  it("/me carries the player's streaks and recent scores to another device", async () => {
    const date = today()
    const old = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10)
    await post('/score', {
      token: tok('a'),
      board: 'tracks',
      date,
      score: 250,
      marks: '43210',
    })
    await post('/score', {
      token: tok('a'),
      board: 'clip',
      date,
      score: 500,
      marks: '44444',
    })
    // Someone else's result, and one of ours from outside the window.
    await post('/score', {
      token: tok('f'),
      board: 'cover',
      date,
      score: 0,
      marks: '00000',
    })
    await db
      .prepare(
        `INSERT INTO scores (board, date, player_id, score, marks, created_at)
         SELECT 'cover', ?1, id, 100, '40000', 1 FROM players ORDER BY id LIMIT 1`,
      )
      .bind(old)
      .run()
    await post('/register', { token: tok('a'), username: 'synced', pass: PASS })
    const phone = (await post('/login', { username: 'synced', pass: PASS }))
      .body.token
    const me = (await post('/me', { token: phone })).body
    expect(me.username).toBe('synced')
    expect(me.scores).toEqual([
      { board: 'clip', date, score: 500, marks: '44444' },
      { board: 'tracks', date, score: 250, marks: '43210' },
    ])
    expect(me.streaks).toEqual([
      { board: 'clip', current: 1, best: 1, last: date },
      { board: 'tracks', current: 1, best: 1, last: date },
    ])
    // A token the server has never seen: empty, not an error.
    expect((await post('/me', { token: tok('c') })).body).toMatchObject({
      ok: true,
      username: null,
      scores: [],
      streaks: [],
    })
  })
  it("signing in folds the device's anonymous player into the account: one row on the board, not two", async () => {
    const date = today()
    const yesterday = new Date(Date.now() - 86_400_000)
      .toISOString()
      .slice(0, 10)
    // The account exists (made on a computer) and has a 3-day Track List streak
    // through yesterday; it also already played today's NBA daily.
    await post('/register', { token: tok('a'), username: 'merged', pass: PASS })
    await post('/score', {
      token: tok('a'),
      board: 'cover',
      date,
      score: 500,
      marks: '44444',
    })
    await db
      .prepare(
        `INSERT INTO streaks (board, player_id, current, best, last_played_date, updated_at)
         SELECT 'tracks', id, 3, 3, ?1, 1 FROM players WHERE username = 'merged'`,
      )
      .bind(yesterday)
      .run()
    // On the phone, not signed in: today's Track List and Cover Story dailies, as "Anonymous".
    for (const [board, score, marks] of [
      ['tracks', 250, '43210'],
      ['cover', 0, '00000'],
    ])
      await post('/score', { token: tok('b'), board, date, score, marks })
    expect(
      (await post('/board', { board: 'tracks', date })).body.entries,
    ).toHaveLength(1)

    // Sign in on the phone, handing over the phone's own token.
    const login = await post('/login', {
      username: 'merged',
      pass: PASS,
      token: tok('b'),
    })
    expect(login.body.ok).toBe(true)
    const phone = login.body.token

    // Track List: the anonymous result is now the account's — still ONE row.
    const tracks = (
      await post('/board', { board: 'tracks', date, token: phone })
    ).body
    expect(tracks.total).toBe(1)
    expect(tracks.entries).toEqual([
      {
        id: expect.any(Number),
        name: 'merged',
        score: 250,
        marks: '43210',
        streak: 4,
        you: true,
      },
    ])
    // NBA: the account's own earlier result stands; the anonymous one is gone.
    const cover = (await post('/board', { board: 'cover', date, token: phone }))
      .body
    expect(cover.total).toBe(1)
    expect(cover.entries[0]).toMatchObject({ score: 500, you: true })
    // The anonymous player no longer exists, and its token is dead.
    expect(db.prepare('SELECT COUNT(*) AS n FROM players').first().n).toBe(1)
    expect((await post('/me', { token: tok('b') })).body.username).toBeNull()
    expect((await post('/me', { token: tok('b') })).body.scores).toEqual([])
  })
  it('signing in never folds one ACCOUNT into another, and ignores a bad or unknown token', async () => {
    const date = today()
    await post('/register', { token: tok('a'), username: 'first', pass: PASS })
    await post('/register', { token: tok('b'), username: 'second', pass: PASS })
    await post('/score', {
      token: tok('b'),
      board: 'tracks',
      date,
      score: 250,
      marks: '43210',
    })
    for (const token of [tok('b'), tok('c'), 'nope', undefined])
      expect(
        (await post('/login', { username: 'first', pass: PASS, token })).body
          .ok,
      ).toBe(true)
    // second's result is still second's.
    const b = await post('/board', { board: 'tracks', date, token: tok('b') })
    expect(b.body.entries).toEqual([
      {
        id: expect.any(Number),
        name: 'second',
        score: 250,
        marks: '43210',
        streak: 1,
        you: true,
      },
    ])
    // A wrong password merges nothing.
    await post('/score', {
      token: tok('d'),
      board: 'cover',
      date,
      score: 0,
      marks: '00000',
    })
    await post('/login', {
      username: 'first',
      pass: 'cd'.repeat(32),
      token: tok('d'),
    })
    expect((await post('/me', { token: tok('d') })).body.scores).toHaveLength(1)
  })
  it('caps device sessions per account', async () => {
    await post('/register', { token: tok('a'), username: 'capped', pass: PASS })
    for (let i = 0; i < MAX_TOKENS_PER_ACCOUNT + 3; i++)
      await post('/login', { username: 'capped', pass: PASS })
    const n = db.prepare('SELECT COUNT(*) AS n FROM tokens').first().n
    expect(n).toBe(MAX_TOKENS_PER_ACCOUNT)
  })
  it('login is gated by its own limiter', async () => {
    const e = {
      ...env,
      LOGIN_LIMITER: { limit: async () => ({ success: false }) },
    }
    expect(
      (await post('/login', { username: 'spicyal', pass: PASS }, e)).status,
    ).toBe(429)
    expect(
      (
        await post(
          '/login',
          { username: 'spicyal', pass: PASS },
          { ...env, LOGIN_LIMITER: undefined },
        )
      ).status,
    ).toBe(503)
  })
  it('rejects garbage', async () => {
    expect((await post('/nope', {})).status).toBe(404)
    expect((await post('/name', { token: tok('a'), name: 'x' })).status).toBe(
      400,
    )
    expect(
      (
        await post('/score', {
          token: tok('a'),
          board: 'tracks',
          date: today(),
          score: 500,
          marks: '00000',
        })
      ).status,
    ).toBe(400)
  })
})

describe('every board of a game on a day (real SQL)', () => {
  const NOW = 1_800_000_000_000
  const day = '2026-11-11'
  const raw = (board, playerId, date = day) =>
    db
      .prepare(
        `INSERT INTO scores (board, date, player_id, score, marks, created_at)
         VALUES (?1, ?2, ?3, 100, '40000', ?4)`,
      )
      .bind(board, date, playerId, NOW)
      .run()

  it('validates the game and the day', () => {
    expect(validateBoardsQuery({ mode: 'clip', date: day })).toEqual({
      ok: true,
      value: { mode: 'clip', date: day },
    })
    for (const mode of MODES)
      expect(validateBoardsQuery({ mode, date: day }).ok, mode).toBe(true)
    for (const mode of [
      'clip~d1980',
      'nfl',
      '',
      'Clip',
      'clip%',
      null,
      undefined,
      7,
      ['clip'],
      { toString: () => 'clip' },
    ])
      expect(
        validateBoardsQuery({ mode, date: day }),
        String(mode),
      ).toMatchObject({ ok: false, status: 400 })
    for (const date of ['2026-13-01', 'today', '', null, undefined, 20261111])
      expect(
        validateBoardsQuery({ mode: 'clip', date }),
        String(date),
      ).toMatchObject({ ok: false, status: 400 })
    expect(validateBoardsQuery(null).ok).toBe(false)
  })

  it('lists that game’s boards with their player counts, most players first', async () => {
    await raw('clip', 1)
    await raw('clip', 2)
    await raw('clip', 3)
    await raw('clip~d1980~grock', 1)
    await raw('clip~d1980~grock', 2)
    await raw('clip~ghiphop', 4)
    await raw('clip~d1990', 5)
    // Other games, other days: not this list's business.
    await raw('mix', 1)
    await raw('mix~d1980~grock', 1)
    await raw('cover~d1980', 1)
    await raw('clip', 9, '2026-11-10')
    await raw('clip~d2000', 9, '2026-11-12')
    expect(await listBoards(db, 'clip', day)).toEqual([
      { board: 'clip', total: 3 },
      { board: 'clip~d1980~grock', total: 2 },
      // Ties go by board id.
      { board: 'clip~d1990', total: 1 },
      { board: 'clip~ghiphop', total: 1 },
    ])
    expect(await listBoards(db, 'mix', day)).toEqual([
      { board: 'mix', total: 1 },
      { board: 'mix~d1980~grock', total: 1 },
    ])
  })

  it('lists a game’s Deep Cuts board with the rest (the client shows it as a chip)', async () => {
    await raw('clip', 1)
    await raw('clip~deep', 1)
    await raw('clip~deep', 2)
    await raw('clip~d1990', 3)
    await raw('mix~deep', 1)
    // A filtered Deep Cuts board is a board too…
    await raw('clip~deep~d1980', 1)
    // …but never with the filter first.
    await raw('clip~d1980~deep', 1)
    expect(await listBoards(db, 'clip', day)).toEqual([
      { board: 'clip~deep', total: 2 },
      { board: 'clip', total: 1 },
      { board: 'clip~d1990', total: 1 },
      { board: 'clip~deep~d1980', total: 1 },
    ])
  })

  it('a day nobody has finished is an empty list', async () => {
    await raw('clip', 1)
    expect(await listBoards(db, 'clip', '2026-11-12')).toEqual([])
    expect(await listBoards(db, 'spin', day)).toEqual([])
  })

  it('only returns ids that are boards, and only that game’s', async () => {
    await raw('clip', 1)
    await raw('clip~d1980', 1)
    // Rows no worker would have accepted: never echoed back.
    await raw('clip~<script>', 1)
    await raw('clip~d1990.1980', 1)
    await raw('clip~', 1)
    await raw('clipx', 1)
    await raw('clipx~d1980', 1)
    await raw('clip\u007f', 1)
    await raw('cli', 1)
    expect((await listBoards(db, 'clip', day)).map((b) => b.board)).toEqual([
      'clip',
      'clip~d1980',
    ])
  })

  it('is capped', async () => {
    const decades = Array.from({ length: 13 }, (_, i) => 1900 + i * 10)
    for (const d of decades)
      for (const g of ['', ...GENRE_SLUGS.map((x) => `~g${x}`)])
        await raw(`clip~d${d}${g}`, 1)
    const many = await listBoards(db, 'clip', day)
    expect(BOARDS_LIMIT).toBe(100)
    expect(many).toHaveLength(BOARDS_LIMIT)
    expect(many.every((b) => isBoard(b.board))).toBe(true)
  })

  it('reads a range of the tally, never the scores themselves', async () => {
    for (const [board, players] of [
      ['clip', [1, 2, 3]],
      ['clip~d1980', [1, 2]],
      ['tracks', [1, 2, 3, 4]],
    ])
      for (const id of players) await raw(board, id)
    const spy = spyOn(db)
    await listBoards(spy, 'clip', day)
    expect(spy.seen).toHaveLength(1)
    const plan = planOf(spy.seen[0])
    // One day's rows of one game in `score_tally` (migration 0006): a row
    // per board and score, so the cost follows how many boards were played,
    // not how many players played them or how many days are kept.
    expect(plan).toMatch(
      /SEARCH score_tally USING PRIMARY KEY \(date=\? AND board>\? AND board<\?\)/,
    )
    expect(plan).not.toMatch(/scores/)
  })

  it('without migration 0006 it answers the same, from that day’s scores', async () => {
    db = freshDb(5)
    for (const [board, players] of [
      ['clip', [1, 2, 3]],
      ['clip~d1980', [1, 2]],
      ['tracks', [1, 2, 3, 4]],
    ])
      for (const id of players) await raw(board, id)
    const spy = spyOn(db)
    expect(await listBoards(spy, 'clip', day)).toEqual([
      { board: 'clip', total: 3 },
      { board: 'clip~d1980', total: 2 },
    ])
    const plan = planOf(spy.seen.at(-1))
    expect(plan).toMatch(/scores_day \(date=\?/)
    expect(plan).not.toMatch(/SCAN (scores|s)\b/)
    expect(plan).not.toMatch(/scores_rank/)
  })

  it('POST /boards: the route, its checks, and nothing about players', async () => {
    const date = today()
    for (const [t, board] of [
      ['a', 'clip'],
      ['b', 'clip'],
      ['a', 'clip~d1980~grock'],
      ['c', 'tracks'],
    ])
      expect(
        (
          await post('/score', {
            token: tok(t),
            board,
            date,
            score: 500,
            marks: '44444',
          })
        ).status,
      ).toBe(200)
    await post('/name', { token: tok('a'), name: 'Spicy Al' })
    const r = await post('/boards', { mode: 'clip', date })
    expect(r.status).toBe(200)
    expect(r.body).toEqual({
      ok: true,
      boards: [
        { board: 'clip', total: 2 },
        { board: 'clip~d1980~grock', total: 1 },
      ],
    })

    expect((await post('/boards', { mode: 'nfl', date })).status).toBe(400)
    expect(
      (await post('/boards', { mode: 'clip~d1980', date })).body.error,
    ).toBe('unknown game')
    expect((await post('/boards', { mode: 'clip', date: 'x' })).status).toBe(
      400,
    )
    expect(
      (await post('/boards', { mode: "clip' OR 1=1 --", date })).status,
    ).toBe(400)
    // The same gates as every route.
    expect(
      (await post('/boards', { mode: 'clip', date }, env, 'https://evil.test'))
        .status,
    ).toBe(403)
    const limited = { limit: async () => ({ success: false }) }
    expect(
      (
        await post(
          '/boards',
          { mode: 'clip', date },
          { ...env, RATE_LIMITER: limited },
        )
      ).status,
    ).toBe(429)
    expect(
      (
        await post(
          '/boards',
          { mode: 'clip', date },
          { ...env, RATE_LIMITER: undefined },
        )
      ).status,
    ).toBe(503)
  })
})

describe('music preferences on the account', () => {
  const ROCK = { decades: [1990, 1980], genres: ['Rock', 'Pop'] }
  const signedIn = async (t = 'a', username = 'spicyal') => {
    await post('/register', { token: tok(t), username, pass: PASS })
    return tok(t)
  }

  it('validatePrefs writes the one canonical spelling, as compact JSON', () => {
    expect(validatePrefs(ROCK)).toEqual({
      ok: true,
      value: '{"decades":[1980,1990],"genres":["Pop","Rock"]}',
    })
    // Repeats go; every genre ticked is the same as none; nothing is fine.
    expect(
      validatePrefs({ decades: [2000, 2000], genres: [...GENRE_NAMES, 'Pop'] })
        .value,
    ).toBe('{"decades":[2000],"genres":[]}')
    expect(validatePrefs({ decades: [], genres: [] }).value).toBe(
      '{"decades":[],"genres":[]}',
    )
    // Anything else in the body is not stored.
    expect(
      validatePrefs({ decades: [], genres: [], x: 'y'.repeat(99) }),
    ).toEqual({ ok: true, value: '{"decades":[],"genres":[]}' })
  })
  it('validatePrefs refuses anything the client could not have built', () => {
    for (const bad of [
      undefined,
      null,
      'rock',
      [],
      {},
      { decades: [1980] },
      { decades: '1980', genres: [] },
      { decades: [1985], genres: [] },
      { decades: [1890], genres: [] },
      { decades: [2110], genres: [] },
      { decades: ['1980'], genres: [] },
      { decades: [1980.5], genres: [] },
      { decades: [], genres: ['rock'] },
      { decades: [], genres: ['Jazz'] },
      { decades: [], genres: [1] },
      { decades: Array(40).fill(1980), genres: [] },
      { decades: [], genres: Array(40).fill('Rock') },
    ])
      expect(validatePrefs(bad), JSON.stringify(bad)).toMatchObject({
        ok: false,
        status: 400,
      })
  })
  it('agrees with the client on the genres and on the canonical spelling', () => {
    expect(GENRE_NAMES).toEqual([...GENRES])
    for (const f of [
      ROCK,
      { decades: [2100, 1900, 1900], genres: ['Other', 'R&B', 'Hip-Hop'] },
      { decades: [], genres: [...GENRES].reverse() },
      { decades: [], genres: [] },
    ])
      expect(JSON.parse(validatePrefs(f).value)).toEqual(canonical(sanitize(f)))
  })

  it('a signed-in player saves them and /me hands them to another device', async () => {
    const token = await signedIn()
    expect((await post('/me', { token })).body.prefs).toBeNull()
    const saved = await post('/prefs', { token, prefs: ROCK })
    expect(saved).toEqual({
      status: 200,
      body: {
        ok: true,
        prefs: { decades: [1980, 1990], genres: ['Pop', 'Rock'] },
      },
    })
    expect(
      db.prepare(`SELECT prefs FROM players WHERE username = 'spicyal'`).first()
        .prefs,
    ).toBe('{"decades":[1980,1990],"genres":["Pop","Rock"]}')
    const phone = (await post('/login', { username: 'spicyal', pass: PASS }))
      .body.token
    expect((await post('/me', { token: phone })).body.prefs).toEqual({
      decades: [1980, 1990],
      genres: ['Pop', 'Rock'],
    })
    // Clearing the music is a preference too: stored, not forgotten.
    await post('/prefs', { token: phone, prefs: { decades: [], genres: [] } })
    expect((await post('/me', { token })).body.prefs).toEqual({
      decades: [],
      genres: [],
    })
  })
  it('only for accounts: an anonymous or unknown token is refused and nothing is stored', async () => {
    await post('/name', { token: tok('b'), name: 'Anon' })
    for (const token of [tok('b'), tok('c')]) {
      const r = await post('/prefs', { token, prefs: ROCK })
      expect(r.status).toBe(403)
      expect((await post('/me', { token })).body.prefs).toBeNull()
    }
    expect(db.prepare(`SELECT prefs FROM players`).first().prefs).toBeNull()
    // And no player row is made for a token the server has never seen.
    expect(db.prepare('SELECT COUNT(*) AS n FROM players').first().n).toBe(1)
    // Signed out: the token no longer speaks for the account.
    const token = await signedIn('d', 'other')
    await post('/logout', { token })
    expect((await post('/prefs', { token, prefs: ROCK })).status).toBe(403)
  })
  it('refuses a bad token or bad preferences', async () => {
    const token = await signedIn()
    expect((await post('/prefs', { token: 'nope', prefs: ROCK })).status).toBe(
      400,
    )
    for (const prefs of [undefined, 'x', { decades: [1985], genres: [] }])
      expect((await post('/prefs', { token, prefs })).status).toBe(400)
    expect((await post('/me', { token })).body.prefs).toBeNull()
  })
  it("one account's preferences are never another's", async () => {
    const a = await signedIn('a', 'first')
    const b = await signedIn('b', 'second')
    await post('/prefs', { token: a, prefs: ROCK })
    expect((await post('/me', { token: b })).body.prefs).toBeNull()
  })
  it('a stored value that is not a filter reads as none', async () => {
    const token = await signedIn()
    await db
      .prepare(`UPDATE players SET prefs = ?1`)
      .bind('{"decades":[1985],"genres":"x"}')
      .run()
    expect((await post('/me', { token })).body.prefs).toBeNull()
    await db.prepare(`UPDATE players SET prefs = 'not json'`).run()
    expect((await post('/me', { token })).body.prefs).toBeNull()
  })
  it('/me still answers on a database that has not had the migration yet', async () => {
    const old = { ...env, DB: freshDb(1) }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await post(
      '/register',
      { token: tok('a'), username: 'early', pass: PASS },
      old,
    )
    const me = await post('/me', { token: tok('a') }, old)
    expect(me.body).toMatchObject({ ok: true, username: 'early', prefs: null })
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})

describe('guesses on the leaderboard', () => {
  const NOW = new Date('2026-12-11T15:00:00Z')
  const day = '2026-12-11'
  const wrong = (q, text) => guess(q, false, text)
  const right = (q) => guess(q, true, 'Right One')
  /** A day as the client holds it, each question played a different way. */
  const GAME = {
    mode: 'mix',
    dateKey: day,
    lineup: ['tracks:al1', 'cover:al2', 'clip:s3', 'finish:s4', 'lyric:s5'],
    questions: [
      right(newQuestion()),
      right(wrong(newQuestion(), 'Amber Nights')),
      right(wrong(takeHint(newQuestion()), 'Bison Nights')),
      giveUp(takeHint(newQuestion())),
      wrong(wrong(wrong(wrong(newQuestion(), 'one'), 'two'), 'three'), 'tap'),
    ],
  }
  const MARKS = marksOf(GAME.questions)
  const SENT = guessesOf(GAME)
  const SCORE = scoreForMarks(MARKS)
  const sub = async (t, guesses, over = {}) => {
    const p = await ensurePlayer(db, tok(t), NOW.getTime())
    await submitAndRank(
      db,
      { board: 'mix', date: day, score: SCORE, marks: MARKS, guesses, ...over },
      p.id,
      NOW.getTime(),
    )
    return p
  }
  const stored = (v) => (v === null ? null : JSON.parse(v))

  describe('validateGuesses', () => {
    it('takes exactly what the client sends, and the client reads it back', () => {
      const json = validateGuesses(SENT, MARKS)
      expect(stored(json)).toEqual(SENT)
      expect(readGuesses(stored(json), MARKS)).toHaveLength(5)
    })
    it('takes a guess as long as the client ever sends, and none longer', () => {
      const long = (n) => [{ ...SENT[1], s: ['x'.repeat(n)] }]
      const with_ = (q) => [SENT[0], ...q, ...SENT.slice(2)]
      expect(validateGuesses(with_(long(MAX_GUESS)), MARKS)).not.toBeNull()
      expect(validateGuesses(with_(long(MAX_GUESS + 1)), MARKS)).toBeNull()
    })
    it('takes twenty guesses of full length, and nothing padded out with escapes', () => {
      const full = (ch) =>
        SENT.map((q) => ({ ...q, s: Array(4).fill(ch.repeat(MAX_GUESS)) }))
      const json = validateGuesses(full('é'), '00000')
      expect(json).not.toBeNull()
      expect(json.length).toBeLessThan(MAX_GUESSES_JSON)
      // A quote is two characters of JSON: this is not what anyone typed.
      expect(validateGuesses(full('"'), '00000')).toBeNull()
    })
    it('refuses anything else', () => {
      const edit = (i, q) => SENT.map((x, j) => (j === i ? { ...x, ...q } : x))
      for (const bad of [
        undefined,
        null,
        'x',
        {},
        [],
        SENT.slice(1),
        [...SENT, SENT[0]],
        edit(0, { k: 'no key' }),
        edit(0, { k: 'tracks:' + 'a'.repeat(100) }),
        edit(0, { k: 7 }),
        edit(1, { s: 'Amber Nights' }),
        edit(1, { s: [7] }),
        edit(1, { s: ['line\nbreak'] }),
        // A question got right at the second stage has one step before it.
        edit(1, { s: [] }),
        edit(1, { s: ['a', 'b'] }),
        // A missed question has at most one step per stage.
        edit(4, { s: ['a', 'b', 'c', 'd', 'e'] }),
      ])
        expect(validateGuesses(bad, MARKS)).toBeNull()
    })
    it('a score with bad guesses is still a score, without them', () => {
      const v = validateScore(
        {
          token: tok('a'),
          board: 'mix',
          date: day,
          marks: MARKS,
          score: SCORE,
          guesses: [{ k: 'x' }],
        },
        NOW,
      )
      expect(v).toMatchObject({ ok: true, value: { guesses: null } })
    })
  })

  it('someone who finished the daily sees the guesses of everyone on its board', async () => {
    await sub('a', validateGuesses(SENT, MARKS))
    const b = await sub('b', null)
    const board = await readBoard(db, 'mix', day, b.id, NOW)
    expect(board.locked).toBeUndefined()
    expect(board.entries.map((e) => e.guesses)).toEqual([SENT, undefined])
  })
  it('nobody else does while the day is still being played somewhere', async () => {
    await sub('a', validateGuesses(SENT, MARKS))
    const other = await ensurePlayer(db, tok('c'), NOW.getTime())
    for (const viewer of [null, other.id]) {
      const board = await readBoard(db, 'mix', day, viewer, NOW)
      expect(board.locked).toBe(true)
      expect(board.entries).toHaveLength(1)
      expect(board.entries[0]).not.toHaveProperty('guesses')
    }
    // The day after is still that day somewhere on Earth…
    const next = new Date('2026-12-12T23:59:00Z')
    expect((await readBoard(db, 'mix', day, null, next)).locked).toBe(true)
  })
  it('anyone does once the day is over everywhere', async () => {
    await sub('a', validateGuesses(SENT, MARKS))
    const later = new Date('2026-12-13T00:00:00Z')
    const board = await readBoard(db, 'mix', day, null, later)
    expect(board.locked).toBeUndefined()
    expect(board.entries[0].guesses).toEqual(SENT)
  })
  it('a result sent again fills in guesses it did not have, and never replaces any', async () => {
    const a = await sub('a', null)
    const read = async () =>
      (await readBoard(db, 'mix', day, a.id, NOW)).entries[0].guesses
    expect(await read()).toBeUndefined()
    await sub('a', validateGuesses(SENT, MARKS))
    expect(await read()).toEqual(SENT)
    const other = SENT.map((q) => ({ ...q, k: 'cover:zz' }))
    await sub('a', validateGuesses(other, MARKS))
    expect(await read()).toEqual(SENT)
  })
  it('guesses for a different result than the one that stands are not kept', async () => {
    const a = await sub('a', null)
    await sub(
      'a',
      validateGuesses(
        SENT.map((q) => ({ ...q, s: [] })),
        '44444',
      ),
      {
        marks: '44444',
        score: 500,
      },
    )
    const board = await readBoard(db, 'mix', day, a.id, NOW)
    expect(board.entries[0]).not.toHaveProperty('guesses')
  })
  it('a stored value that is not guesses is served as none', async () => {
    const a = await sub('a', '{"not":"a list"}')
    const board = await readBoard(db, 'mix', day, a.id, NOW)
    expect(board.entries[0]).not.toHaveProperty('guesses')
  })
  it('signing in after playing takes the guesses along with the result', async () => {
    await sub('a', validateGuesses(SENT, MARKS))
    const acct = await ensurePlayer(db, tok('b'), NOW.getTime())
    await registerAccount(db, acct, 'keeper', PASS)
    expect(await adoptAnonymous(db, tok('a'), acct.id, NOW.getTime())).toBe(
      true,
    )
    const board = await readBoard(db, 'mix', day, acct.id, NOW)
    expect(board.entries).toHaveLength(1)
    expect(board.entries[0].guesses).toEqual(SENT)
  })
  it('/score takes guesses and /board serves them to a player on that board', async () => {
    const date = today()
    const body = { board: 'mix', date, score: SCORE, marks: MARKS }
    const long = SENT.map((q) => ({
      ...q,
      s: q.s.map((x) => (x === null ? x : 'é'.repeat(MAX_GUESS))),
    }))
    // The largest guesses a client can send still fit in a request.
    const a = await post('/score', { ...body, token: tok('a'), guesses: long })
    expect(a.body).toMatchObject({ ok: true, rank: 1 })
    const seen = await post('/board', { board: 'mix', date, token: tok('a') })
    expect(seen.body.entries[0].guesses).toEqual(long)
    const anon = await post('/board', { board: 'mix', date })
    expect(anon.body.locked).toBe(true)
    expect(anon.body.entries[0]).not.toHaveProperty('guesses')
  })
})

describe('a player’s stats, from a leaderboard row', () => {
  const NOW = new Date('2026-12-11T15:00:00Z')
  const day = '2026-12-11'
  const play = async (t, board, date, marks) => {
    const p = await ensurePlayer(db, tok(t), NOW.getTime())
    const result = { board, date, marks, score: scoreForMarks(marks) }
    await submitAndRank(db, result, p.id, NOW.getTime())
    await updateStreak(db, result, p.id, NOW.getTime())
    return p
  }

  it('a board row carries the id its player’s stats are asked for with', async () => {
    const a = await play('a', 'mix', day, '44444')
    const board = await readBoard(db, 'mix', day, null, NOW)
    expect(board.entries[0].id).toBe(a.id)
  })
  it('is every result and streak of that player, and nobody else’s', async () => {
    await play('a', 'mix', '2026-12-10', '43210')
    const a = await play('a', 'mix', day, '44444')
    await play('a', 'clip~deep', day, '00001')
    await play('b', 'mix', day, '11111')
    const stats = await readPlayer(db, 'mix', day, a.id)
    expect(stats.name).toBe('Anonymous')
    // Newest first, then by board.
    expect(stats.scores).toEqual([
      { board: 'clip~deep', date: day, marks: '00001' },
      { board: 'mix', date: day, marks: '44444' },
      { board: 'mix', date: '2026-12-10', marks: '43210' },
    ])
    expect(stats.streaks).toEqual([
      { board: 'clip~deep', current: 1, best: 1, last: day },
      { board: 'mix', current: 2, best: 2, last: day },
    ])
  })
  it('names the player as the board does, and never their username', async () => {
    const a = await play('a', 'mix', day, '44444')
    await registerAccount(db, a, 'secret_login', PASS)
    const stats = await readPlayer(db, 'mix', day, a.id)
    expect(stats.name).toBe('secret_login') // the display name defaults to it…
    await post('/name', { token: tok('a'), name: 'Ada' })
    const renamed = await readPlayer(db, 'mix', day, a.id)
    expect(renamed.name).toBe('Ada')
    expect(JSON.stringify(renamed)).not.toContain('secret_login')
    expect(Object.keys(renamed).sort()).toEqual(['name', 'scores', 'streaks'])
  })
  it('is only for a player with a result on that board that day', async () => {
    const a = await play('a', 'mix', day, '44444')
    const idle = await ensurePlayer(db, tok('c'), NOW.getTime())
    expect(await readPlayer(db, 'clip', day, a.id)).toBeNull()
    expect(await readPlayer(db, 'mix', '2026-12-10', a.id)).toBeNull()
    expect(await readPlayer(db, 'mix', day, idle.id)).toBeNull()
    expect(await readPlayer(db, 'mix', day, 9999)).toBeNull()
  })
  it('keeps to the newest results when there are more than it serves', async () => {
    await play('a', 'mix', '2026-12-09', '11111')
    await play('a', 'mix', '2026-12-10', '22222')
    const a = await play('a', 'mix', day, '33333')
    const stats = await readPlayer(db, 'mix', day, a.id, 2)
    expect(stats.scores.map((s) => s.date)).toEqual([day, '2026-12-10'])
  })
  it('validatePlayerQuery wants a board, a real date and a row id', () => {
    const ok = { board: 'mix~d1980', date: day, id: 7 }
    expect(validatePlayerQuery(ok)).toEqual({ ok: true, value: ok })
    for (const bad of [
      { ...ok, board: 'nope' },
      { ...ok, date: '2026-02-30' },
      { ...ok, id: '7' },
      { ...ok, id: 0 },
      { ...ok, id: 1.5 },
      { ...ok, id: 2 ** 60 },
      { board: 'mix', date: day },
      null,
    ])
      expect(validatePlayerQuery(bad)).toMatchObject({ ok: false, status: 400 })
  })
  it('/player serves it for a row of /board, and a 404 for anyone else', async () => {
    const date = today()
    await post('/score', {
      token: tok('a'),
      board: 'mix',
      date,
      marks: '44444',
      score: 500,
    })
    const board = await post('/board', { board: 'mix', date })
    const { id } = board.body.entries[0]
    const res = await post('/player', { board: 'mix', date, id })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      ok: true,
      name: 'Anonymous',
      scores: [{ board: 'mix', date, marks: '44444' }],
      streaks: [{ board: 'mix', current: 1, best: 1, last: date }],
    })
    expect((await post('/player', { board: 'clip', date, id })).status).toBe(
      404,
    )
    expect((await post('/player', { board: 'mix', date })).status).toBe(400)
  })
})

/**
 * D1 bills rows READ, and the Workers Free plan allows 5,000,000 a day across
 * the whole account (docs/OPERATIONS.md §D1 read budget). These pin how each
 * request-path statement is run: by key, never by walking a table, a day's
 * scores or the list of players.
 */
describe('D1 read budget', () => {
  const NOW = new Date('2026-12-12T12:00:00Z')
  const day = '2026-12-12'
  const play = async (t, board, date, marks, on = db) => {
    const p = await ensurePlayer(on, tok(t), NOW.getTime())
    const v = { board, date, marks, score: scoreForMarks(marks) }
    const standing = await submitAndRank(on, v, p.id, NOW.getTime())
    await updateStreak(on, v, p.id, NOW.getTime())
    return { ...p, standing }
  }
  const tally = (on = db) =>
    on
      .prepare(
        'SELECT date, board, score, n FROM score_tally ORDER BY date, board, score',
      )
      .all().results
  const truth = (on = db) =>
    on
      .prepare(
        `SELECT date, board, score, COUNT(*) AS n FROM scores
         GROUP BY date, board, score ORDER BY date, board, score`,
      )
      .all().results

  it('no request walks a table: a result, a board, a profile, a sign-in', async () => {
    await play('a', 'mix', day, '44444')
    await play('b', 'mix', day, '43210')
    const acct = await play('c', 'mix', day, '33333')
    await registerAccount(db, acct, 'carol', PASS)
    const spy = spyOn(db)
    const d = await ensurePlayer(spy, tok('d'), NOW.getTime())
    const v = { board: 'mix', date: day, marks: '22222', score: 250 }
    await submitAndRank(
      spy,
      { ...v, guesses: validateGuesses(null, v.marks) },
      d.id,
      NOW.getTime(),
    )
    await updateStreak(spy, v, d.id, NOW.getTime())
    await readBoard(spy, 'mix', day, d.id, NOW)
    await listBoards(spy, 'mix', day)
    await readPlayer(spy, 'mix', day, d.id)
    await readProgress(spy, d.id, NOW)
    // Signing in on the device that just played folds it into the account.
    const login = await loginAccount(
      spy,
      'carol',
      PASS,
      NOW.getTime(),
      tok('d'),
    )
    expect(login.ok).toBe(true)
    await logoutToken(spy, login.value.token)
    expect(spy.seen.length).toBeGreaterThan(20)
    for (const stmt of spy.seen) {
      const plan = planOf(stmt)
      const where = `${stmt.sql}\n→ ${plan}`
      // (`SCAN CONSTANT ROW` is a SELECT with no FROM: it reads nothing.)
      expect(plan.replace(/SCAN CONSTANT ROW/g, ''), where).not.toMatch(
        /\bSCAN\b/,
      )
      // "Is this player anonymous?" is one read by id — never the list of
      // every anonymous player (or every account), built for each request.
      expect(plan, where).not.toMatch(
        /sqlite_autoindex_players_1 \(username[=<>]\?\) \| CREATE BLOOM/,
      )
      expect(plan, where).not.toMatch(/BLOOM FILTER/)
    }
  })

  it('a standing and a board’s size come from the tally, not the day’s scores', async () => {
    await play('a', 'mix', day, '44444')
    const spy = spyOn(db)
    const b = await ensurePlayer(spy, tok('b'), NOW.getTime())
    await submitAndRank(
      spy,
      { board: 'mix', date: day, marks: '43210', score: 250 },
      b.id,
      NOW.getTime(),
    )
    await readBoard(spy, 'mix', day, b.id, NOW)
    const plans = spy.seen.map((s) => planOf(s))
    // Counting a day's rows through either index reads every one of them.
    for (const plan of plans) {
      expect(plan).not.toMatch(/scores_day/)
      expect(plan).not.toMatch(/scores_rank \(board=\? AND date=\? AND score>/)
    }
    expect(
      plans.filter((p) =>
        /SEARCH score_tally USING PRIMARY KEY \(date=\? AND board=\?/.test(p),
      ).length,
    ).toBe(2)
  })

  it('the tally gives the same rank and total as counting would', async () => {
    const marks = ['44444', '43210', '44444', '00000', '43210', '33333']
    const got = []
    for (const [i, m] of marks.entries())
      got.push((await play('abcdef'[i], 'mix', day, m)).standing)
    expect(got.map((s) => [s.score, s.rank, s.total])).toEqual([
      [500, 1, 1],
      [250, 2, 2],
      [500, 1, 3],
      [0, 4, 4],
      [250, 3, 5],
      [375, 3, 6],
    ])
    expect((await readBoard(db, 'mix', day)).total).toBe(6)
    expect((await readBoard(db, 'mix~deep', day)).total).toBe(0)
    expect(tally()).toEqual(truth())
  })

  it('the tally follows every change to the scores', async () => {
    await play('a', 'mix', day, '44444')
    await play('a', 'mix', day, '00000') // a replay: ignored
    await play('b', 'mix', day, '44444')
    await play('b', 'clip~d1980', day, '43210')
    await play('c', 'mix', '2026-12-11', '43210')
    expect(tally()).toEqual(truth())
    expect(tally()).toHaveLength(3)
    // Signing in moves an anonymous device's results to the account — where
    // the account has that day already, the device's is dropped.
    const acct = await play('d', 'mix', day, '11111')
    await registerAccount(db, acct, 'dana', PASS)
    expect(await adoptAnonymous(db, tok('b'), acct.id, NOW.getTime())).toBe(
      true,
    )
    expect(tally()).toEqual(truth())
    expect((await readBoard(db, 'mix', day)).total).toBe(2)
    // A fix made by hand (docs/OPERATIONS.md) is followed too.
    db.prepare(
      `UPDATE scores SET score = 0, marks = '00000' WHERE player_id = ?1 AND board = 'mix'`,
    )
      .bind(acct.id)
      .run()
    expect(tally()).toEqual(truth())
    // Pruning old days empties their tally, and leaves no zero rows behind.
    expect(await pruneOldScores(db, day)).toBe(1)
    expect(tally()).toEqual(truth())
    expect(tally().every((r) => r.n > 0 && r.date === day)).toBe(true)
    db.prepare('DELETE FROM scores').run()
    expect(tally()).toEqual([])
  })

  it('migration 0006 counts the results already there', async () => {
    const raw = new DatabaseSync(':memory:')
    const dir = new URL('./migrations/', import.meta.url)
    const files = readdirSync(dir).sort()
    for (const f of files.slice(0, 5))
      raw.exec(readFileSync(new URL(f, dir), 'utf8'))
    const old = d1(raw)
    await play('a', 'mix', day, '44444', old)
    await play('b', 'mix', day, '44444', old)
    await play('c', 'mix', day, '43210', old)
    await play('a', 'clip', '2026-12-11', '43210', old)
    for (const f of files.slice(5))
      raw.exec(readFileSync(new URL(f, dir), 'utf8'))
    expect(tally(old)).toEqual(truth(old))
    expect(tally(old)).toHaveLength(3)
    expect((await play('d', 'mix', day, '33333', old)).standing).toEqual({
      score: 375,
      rank: 3,
      total: 4,
    })
  })

  it('a worker deployed before migration 0006 still answers, by counting', async () => {
    db = freshDb(5)
    await play('a', 'mix', day, '44444')
    expect((await play('b', 'mix', day, '43210')).standing).toEqual({
      score: 250,
      rank: 2,
      total: 2,
    })
    const board = await readBoard(db, 'mix', day)
    expect(board.total).toBe(2)
    expect(board.entries.map((e) => e.score)).toEqual([500, 250])
    expect(await pruneOldScores(db, '2026-12-13')).toBe(2)
  })

  it('any other database error is not mistaken for a missing tally', async () => {
    const broken = {
      prepare: () => ({
        bind: () => ({
          all: () => {
            throw new Error('D1_ERROR: database is locked')
          },
        }),
      }),
      batch: async (stmts) => stmts.map((s) => s.all()),
    }
    await expect(readBoard(broken, 'mix', day)).rejects.toThrow(/locked/)
    await expect(listBoards(broken, 'mix', day)).rejects.toThrow(/locked/)
  })

  it('a player’s streaks are found by player, not by reading every streak', async () => {
    const a = await play('a', 'mix', day, '44444')
    await play('a', 'clip', day, '44444')
    await play('b', 'mix', day, '44444')
    const spy = spyOn(db)
    const me = await readProgress(spy, a.id, NOW)
    expect(me.streaks.map((s) => s.board)).toEqual(['clip', 'mix'])
    const plan = planOf(spy.seen.find((s) => /FROM streaks/.test(s.sql)))
    expect(plan).toMatch(
      /SEARCH streaks USING INDEX streaks_player \(player_id=\?\)/,
    )
    // The index is in board order, so nothing is sorted afterwards either.
    expect(plan).not.toMatch(/TEMP B-TREE/)
  })
})
