// @vitest-environment jsdom
// Sending the music to the account: one save at a time, coalesced, and never
// under the wrong account.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newQuestion } from './game'
import {
  loadFilter,
  loadPrefsOwner,
  loadPrefsUnsent,
  saveDaily,
  saveFilter,
  savePrefsOwner,
  savePrefsUnsent,
} from './storage'
import type { Filter } from './filter'

vi.stubEnv('VITE_API_ENDPOINT', 'https://api.test')
const {
  PUSH_DELAY_MS,
  dropQueuedPrefs,
  flushPrefs,
  playingToday,
  prefsEdits,
  pushPrefs,
  queuePrefs,
  releasePrefs,
} = await import('./prefs')

const ROCK: Filter = { decades: [], genres: ['Rock'] }
const POP: Filter = { decades: [], genres: ['Pop'] }
const BOTH: Filter = { decades: [], genres: ['Pop', 'Rock'] }
const TODAY = '2026-12-10'

let sent: { body: { token: string; prefs: Filter }; init: RequestInit }[]
let status: number

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  sent = []
  status = 200
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      sent.push({ body: JSON.parse(String(init.body)), init })
      return {
        ok: status < 400,
        status,
        json: async () => (status < 400 ? { ok: true } : { error: 'no' }),
      }
    }),
  )
})
afterEach(() => {
  dropQueuedPrefs()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** A tick: the device's copy first, then the save to the account. */
const tick = (token: string, username: string, f: Filter) => {
  saveFilter(f)
  queuePrefs(token, username, f)
}

describe('queuePrefs: one save for a burst of ticks', () => {
  it('waits about a second, then sends the latest value once', async () => {
    tick('tok', 'spicyal', ROCK)
    tick('tok', 'spicyal', BOTH)
    tick('tok', 'spicyal', POP)
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS - 1)
    expect(sent).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(sent.map((s) => s.body)).toEqual([{ token: 'tok', prefs: POP }])
    expect(PUSH_DELAY_MS).toBeGreaterThanOrEqual(500)
    expect(PUSH_DELAY_MS).toBeLessThanOrEqual(2000)
  })

  it('each tick restarts the wait', async () => {
    tick('tok', 'spicyal', ROCK)
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS - 1)
    tick('tok', 'spicyal', BOTH)
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS - 1)
    expect(sent).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(sent.map((s) => s.body.prefs)).toEqual([BOTH])
  })

  it('is marked unsent, and the account’s, from the tick — not from the send', async () => {
    tick('tok', 'spicyal', ROCK)
    expect(loadPrefsUnsent()).toBe('spicyal')
    expect(loadPrefsOwner()).toBe('spicyal')
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS)
    expect(loadPrefsUnsent()).toBeUndefined()
    expect(loadPrefsOwner()).toBe('spicyal')
  })

  it('a save that fails stays marked unsent', async () => {
    status = 503
    tick('tok', 'spicyal', ROCK)
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS)
    expect(sent).toHaveLength(1)
    expect(loadPrefsUnsent()).toBe('spicyal')
  })
})

describe('flushPrefs: leaving the page or signing out', () => {
  it('sends what is waiting now, under the account it was ticked under, and only once', async () => {
    tick('tok', 'spicyal', ROCK)
    expect(await flushPrefs()).toBe(true)
    expect(sent.map((s) => s.body)).toEqual([{ token: 'tok', prefs: ROCK }])
    // The request outlives the page.
    expect(sent[0].init.keepalive).toBe(true)
    expect(loadPrefsUnsent()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS * 2)
    expect(sent).toHaveLength(1)
  })

  it('has nothing to do when nothing is waiting', async () => {
    expect(await flushPrefs()).toBe(false)
    expect(sent).toEqual([])
  })
})

describe('never under the wrong account', () => {
  it('dropQueuedPrefs forgets the waiting save but leaves it marked unsent', async () => {
    tick('tok', 'spicyal', ROCK)
    dropQueuedPrefs()
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS * 2)
    expect(sent).toEqual([])
    expect(loadPrefsUnsent()).toBe('spicyal')
  })

  it('a tick under another account drops the first account’s waiting save', async () => {
    tick('tok-a', 'spicyal', ROCK)
    tick('tok-b', 'someone', POP)
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS)
    expect(sent.map((s) => s.body)).toEqual([{ token: 'tok-b', prefs: POP }])
  })

  it('pushPrefs (a sync) sends at once and replaces the waiting save', async () => {
    tick('tok', 'spicyal', ROCK)
    saveFilter(POP)
    expect(await pushPrefs('tok', 'spicyal', POP)).toBe(true)
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS * 2)
    expect(sent.map((s) => s.body.prefs)).toEqual([POP])
    expect(loadPrefsOwner()).toBe('spicyal')
  })
})

describe('releasePrefs: the account has left this device', () => {
  it('music set under an account goes back to everything, and nothing is left to send', async () => {
    tick('tok', 'spicyal', ROCK)
    expect(releasePrefs()).toEqual({ decades: [], genres: [] })
    expect(loadFilter()).toEqual({ decades: [], genres: [] })
    expect(loadPrefsUnsent()).toBeUndefined()
    expect(loadPrefsOwner()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS * 2)
    expect(sent).toEqual([])
  })

  it('says nothing changed when the account’s music was already everything', () => {
    // Signed in with nothing ticked: the device's (empty) music is the
    // account's. Signing out changes no board, so there is nothing to show.
    savePrefsOwner('spicyal')
    expect(releasePrefs()).toBeNull()
    expect(loadPrefsOwner()).toBeUndefined()
    expect(loadFilter()).toEqual({ decades: [], genres: [] })
  })

  it('music ticked while never signed in stays; a stale marker still goes', () => {
    saveFilter(ROCK)
    savePrefsUnsent('spicyal')
    expect(releasePrefs()).toBeNull()
    expect(loadFilter()).toEqual(ROCK)
    expect(loadPrefsUnsent()).toBeUndefined()
  })
})

describe('playingToday: is one of today’s dailies for this music under way?', () => {
  const lineup = ['album:1', 'album:2', 'album:3', 'album:4', 'album:5']
  const started = () =>
    lineup.map((_, i) => ({ ...newQuestion(), done: i === 0, points: 0 }))

  it('only a started, unfinished daily on the board this music picks counts', () => {
    expect(playingToday(ROCK, TODAY)).toBe(false)
    saveDaily({
      mode: 'clip',
      board: 'clip~grock',
      dateKey: TODAY,
      lineup,
      questions: started(),
    })
    expect(playingToday(ROCK, TODAY)).toBe(true)
    // Another music's board, another day.
    expect(playingToday(POP, TODAY)).toBe(false)
    expect(playingToday({ decades: [], genres: [] }, TODAY)).toBe(false)
    expect(playingToday(ROCK, '2026-12-11')).toBe(false)
  })

  it('a finished daily does not count', () => {
    saveDaily({
      mode: 'mix',
      dateKey: TODAY,
      lineup,
      questions: lineup.map(() => ({ ...newQuestion(), done: true })),
    })
    expect(playingToday({ decades: [], genres: [] }, TODAY)).toBe(false)
  })
})

describe('prefsEdits: has the music been changed by hand since?', () => {
  it('counts ticks, so an answer asked for before one can be told apart', () => {
    const before = prefsEdits()
    tick('tok', 'spicyal', ROCK)
    expect(prefsEdits()).toBe(before + 1)
    tick('tok', 'spicyal', POP)
    expect(prefsEdits()).toBe(before + 2)
    // A sync's own upload is not a change made by hand.
    void pushPrefs('tok', 'spicyal', POP)
    expect(prefsEdits()).toBe(before + 2)
  })
})
