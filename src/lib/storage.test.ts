// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { newQuestion } from './game'
import {
  allDailies,
  bumpStats,
  dailyBoards,
  liveStreak,
  loadDaily,
  loadFreeBest,
  loadIdentity,
  loadPrefsOwner,
  loadPrefsUnsent,
  loadStats,
  loadVolume,
  saveDaily,
  saveFreeBest,
  savePrefsOwner,
  savePrefsUnsent,
  saveStats,
  saveVolume,
} from './storage'

beforeEach(() => localStorage.clear())

const EMPTY = { current: 0, best: 0, lastDate: '', played: 0, totalPoints: 0 }

describe('streaks', () => {
  it('start at 1, grow on consecutive days, restart after a gap', () => {
    let s = bumpStats(EMPTY, '2026-12-03', 300)
    expect(s).toMatchObject({
      current: 1,
      best: 1,
      played: 1,
      totalPoints: 300,
    })
    s = bumpStats(s, '2026-12-04', 200)
    expect(s).toMatchObject({
      current: 2,
      best: 2,
      played: 2,
      totalPoints: 500,
    })
    s = bumpStats(s, '2026-12-06', 100)
    expect(s).toMatchObject({ current: 1, best: 2, played: 3 })
  })
  it('ignore the same day twice', () => {
    const s = bumpStats(EMPTY, '2026-12-03', 300)
    expect(bumpStats(s, '2026-12-03', 500)).toBe(s)
  })
  it('show only while alive: today or yesterday', () => {
    const s = { ...EMPTY, current: 4, lastDate: '2026-12-03' }
    expect(liveStreak(s, '2026-12-03')).toBe(4)
    expect(liveStreak(s, '2026-12-04')).toBe(4)
    expect(liveStreak(s, '2026-12-05')).toBe(0)
  })
  it('are kept per game', () => {
    saveStats('mix', { ...EMPTY, current: 3, best: 3, lastDate: '2026-12-03' })
    expect(loadStats('mix').current).toBe(3)
    expect(loadStats('clip').current).toBe(0)
  })
})

describe('saved dailies', () => {
  const game = {
    mode: 'mix' as const,
    dateKey: '2026-12-03',
    lineup: ['tracks:al1', 'cover:al2', 'clip:s1', 'finish:s2', 'lyric:s3'],
    questions: Array.from({ length: 5 }, newQuestion),
  }
  it('round-trip, keyed by game and day, under the smt:v1: prefix', () => {
    saveDaily(game)
    expect(loadDaily('mix', '2026-12-03')).toEqual(game)
    expect(loadDaily('mix', '2026-12-04')).toBeUndefined()
    expect(loadDaily('clip', '2026-12-03')).toBeUndefined()
    expect(localStorage.getItem('smt:v1:daily:mix:2026-12-03')).not.toBeNull()
  })
  it('treat corrupted or mismatched data as absent', () => {
    localStorage.setItem('smt:v1:daily:mix:2026-12-03', '{not json')
    expect(loadDaily('mix', '2026-12-03')).toBeUndefined()
    localStorage.setItem(
      'smt:v1:daily:mix:2026-12-03',
      JSON.stringify({ ...game, mode: 'clip' }),
    )
    expect(loadDaily('mix', '2026-12-03')).toBeUndefined()
    localStorage.setItem(
      'smt:v1:daily:mix:2026-12-03',
      JSON.stringify({ ...game, lineup: 'nope' }),
    )
    expect(loadDaily('mix', '2026-12-03')).toBeUndefined()
  })
  it('keep which questions were swapped for a spare, and drop a corrupted list', () => {
    saveDaily({ ...game, swapped: [3] })
    expect(loadDaily('mix', '2026-12-03')!.swapped).toEqual([3])
    localStorage.setItem(
      'smt:v1:daily:mix:2026-12-03',
      JSON.stringify({ ...game, swapped: 'all of them' }),
    )
    // The game itself is fine: only the bad list goes.
    expect(loadDaily('mix', '2026-12-03')).toEqual(game)
  })
})

describe('filtered dailies are saved apart from the game’s own', () => {
  const plain = {
    mode: 'clip' as const,
    dateKey: '2026-12-03',
    lineup: ['clip:s1', 'clip:s2', 'clip:s3', 'clip:s4', 'clip:s5'],
    questions: Array.from({ length: 5 }, newQuestion),
  }
  const rock = { ...plain, board: 'clip~grock' as const, lineup: ['clip:s9'] }
  it('a filtered board has its own save and its own streak', () => {
    saveDaily(plain)
    saveDaily(rock)
    expect(loadDaily('clip', '2026-12-03')).toEqual(plain)
    expect(loadDaily('clip~grock', '2026-12-03')).toEqual(rock)
    expect(loadDaily('clip~gpop', '2026-12-03')).toBeUndefined()
    expect(
      localStorage.getItem('smt:v1:daily:clip~grock:2026-12-03'),
    ).not.toBeNull()
    saveStats('clip~grock', { ...EMPTY, current: 2, best: 2 })
    expect(loadStats('clip~grock').current).toBe(2)
    expect(loadStats('clip').current).toBe(0)
  })
  it('a save filed under the wrong board is treated as absent', () => {
    localStorage.setItem(
      'smt:v1:daily:clip~gpop:2026-12-03',
      JSON.stringify(rock),
    )
    expect(loadDaily('clip~gpop', '2026-12-03')).toBeUndefined()
    // A plain save under a filtered key, and the other way round.
    localStorage.setItem(
      'smt:v1:daily:clip~grock:2026-12-03',
      JSON.stringify(plain),
    )
    expect(loadDaily('clip~grock', '2026-12-03')).toBeUndefined()
    localStorage.setItem('smt:v1:daily:clip:2026-12-03', JSON.stringify(rock))
    expect(loadDaily('clip', '2026-12-03')).toBeUndefined()
  })
  it('lists the boards with a save on a day, ignoring junk keys', () => {
    saveDaily(plain)
    saveDaily(rock)
    saveDaily({ ...plain, dateKey: '2026-12-04', mode: 'mix' })
    localStorage.setItem('smt:v1:daily:nfl:2026-12-03', '{}')
    localStorage.setItem('smt:v1:daily:mix~grock.pop:2026-12-03', '{}')
    localStorage.setItem('other:daily:mix:2026-12-03', '{}')
    expect(dailyBoards('2026-12-03').sort()).toEqual(['clip', 'clip~grock'])
  })
  it('a Deep Cuts board has its own save and streak, and is listed for sync', () => {
    const deep = { ...plain, board: 'clip~deep' as const, lineup: ['clip:s7'] }
    saveDaily(plain)
    saveDaily(deep)
    expect(loadDaily('clip~deep', '2026-12-03')).toEqual(deep)
    expect(loadDaily('clip', '2026-12-03')).toEqual(plain)
    saveStats('clip~deep', { ...EMPTY, current: 4, best: 4 })
    expect(loadStats('clip~deep').current).toBe(4)
    expect(loadStats('clip').current).toBe(0)
    // Not a board: never listed, whatever is stored under it.
    localStorage.setItem('smt:v1:daily:clip~deep~d1980:2026-12-03', '{}')
    expect(dailyBoards('2026-12-03').sort()).toEqual(['clip', 'clip~deep'])
  })
  it('lists every save on the device, oldest first, ignoring junk', () => {
    expect(allDailies()).toEqual([])
    const later = { ...plain, dateKey: '2026-12-04' }
    const deep = { ...plain, board: 'clip~deep' as const }
    saveDaily(later)
    saveDaily(rock)
    saveDaily(deep)
    saveDaily(plain)
    // Not saves: another app's key, a game or board that is not one, a date
    // that is not one, a save filed under the wrong key, and not JSON.
    localStorage.setItem('other:daily:clip:2026-12-05', JSON.stringify(plain))
    localStorage.setItem('smt:v1:daily:nfl:2026-12-03', JSON.stringify(plain))
    localStorage.setItem(
      'smt:v1:daily:clip~deep~d1980:2026-12-03',
      JSON.stringify(plain),
    )
    localStorage.setItem('smt:v1:daily:clip:2026-13-45', JSON.stringify(plain))
    localStorage.setItem('smt:v1:daily:clip:', JSON.stringify(plain))
    localStorage.setItem('smt:v1:daily:clip', JSON.stringify(plain))
    localStorage.setItem('smt:v1:daily:mix:2026-12-03', JSON.stringify(plain))
    localStorage.setItem('smt:v1:daily:cover:2026-12-03', '{nope')
    localStorage.setItem('smt:v1:daily:lyric:2026-12-03', '{}')
    localStorage.setItem('smt:v1:stats:clip', JSON.stringify(plain))
    expect(allDailies()).toEqual([plain, deep, rock, later])
  })
})

describe('identity and preferences', () => {
  it('remembers which account a change to the music is still unsent for', () => {
    expect(loadPrefsUnsent()).toBeUndefined()
    savePrefsUnsent('spicyal')
    expect(loadPrefsUnsent()).toBe('spicyal')
    expect(localStorage.getItem('smt:v1:prefs:unsent')).toBe('"spicyal"')
    savePrefsUnsent(undefined)
    expect(loadPrefsUnsent()).toBeUndefined()
    expect(localStorage.getItem('smt:v1:prefs:unsent')).toBeNull()
    localStorage.setItem('smt:v1:prefs:unsent', '{"not":"a name"}')
    expect(loadPrefsUnsent()).toBeUndefined()
  })
  it('remembers which account the device’s music belongs to', () => {
    expect(loadPrefsOwner()).toBeUndefined()
    savePrefsOwner('spicyal')
    expect(loadPrefsOwner()).toBe('spicyal')
    expect(localStorage.getItem('smt:v1:prefs:owner')).toBe('"spicyal"')
    savePrefsOwner(undefined)
    expect(loadPrefsOwner()).toBeUndefined()
    expect(localStorage.getItem('smt:v1:prefs:owner')).toBeNull()
    localStorage.setItem('smt:v1:prefs:owner', '["not a name"]')
    expect(loadPrefsOwner()).toBeUndefined()
  })
  it('creates a 192-bit token once and keeps it', () => {
    const a = loadIdentity()
    expect(a.token).toMatch(/^[0-9a-f]{48}$/)
    expect(a.name).toBe('')
    expect(loadIdentity().token).toBe(a.token)
  })
  it('replaces a malformed identity', () => {
    localStorage.setItem('smt:v1:identity', JSON.stringify({ token: 'short' }))
    expect(loadIdentity().token).toMatch(/^[0-9a-f]{48}$/)
  })
  it('keeps the free-play best and the volume, with sane defaults', () => {
    expect(loadFreeBest('clip').streak).toBe(0)
    saveFreeBest('clip', { streak: 7 })
    expect(loadFreeBest('clip').streak).toBe(7)
    expect(loadVolume()).toBe(0.8)
    saveVolume(0.25)
    expect(loadVolume()).toBe(0.25)
    localStorage.setItem('smt:v1:volume', '9')
    expect(loadVolume()).toBe(0.8)
  })
})
