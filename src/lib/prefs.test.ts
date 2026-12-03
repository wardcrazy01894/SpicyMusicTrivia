import { describe, expect, it } from 'vitest'
import type { Filter } from './filter'
import { NO_FILTER } from './filter'
import { type QuestionState, newQuestion } from './game'
import { inProgress, planPrefs, sameFilter, unsentIsStale } from './prefs'

const ROCK: Filter = { decades: [1980], genres: ['Rock'] }
const POP: Filter = { decades: [], genres: ['Pop'] }
const plan = (over: Partial<Parameters<typeof planPrefs>[0]>) =>
  planPrefs({ username: 'spicyal', account: null, device: NO_FILTER, ...over })

describe('sameFilter', () => {
  it('compares what is ticked, not the order it was ticked in', () => {
    expect(
      sameFilter(
        { decades: [1990, 1980], genres: ['Rock', 'Pop'] },
        { decades: [1980, 1990, 1980], genres: ['Pop', 'Rock'] },
      ),
    ).toBe(true)
    expect(sameFilter(ROCK, POP)).toBe(false)
    expect(sameFilter(ROCK, NO_FILTER)).toBe(false)
  })
})

describe('planPrefs: which side wins on sign-in and sync', () => {
  it('a signed-out device is left alone, whatever the server says', () => {
    expect(plan({ username: null, account: ROCK, device: POP })).toEqual({
      do: 'nothing',
    })
    expect(plan({ username: null, device: POP })).toEqual({ do: 'nothing' })
  })

  it('the account has preferences: they replace the device’s', () => {
    expect(plan({ account: ROCK, device: POP })).toEqual({
      do: 'adopt',
      prefs: ROCK,
    })
    expect(plan({ account: ROCK, device: NO_FILTER })).toEqual({
      do: 'adopt',
      prefs: ROCK,
    })
  })

  it('“everything” saved on the account is a preference too: it clears the device’s', () => {
    expect(plan({ account: NO_FILTER, device: POP })).toEqual({
      do: 'adopt',
      prefs: NO_FILTER,
    })
  })

  it('nothing to do when the two already agree', () => {
    expect(
      plan({
        account: { decades: [1980, 1990], genres: ['Pop', 'Rock'] },
        device: { decades: [1990, 1980], genres: ['Rock', 'Pop'] },
      }),
    ).toEqual({ do: 'nothing' })
    expect(plan({ account: NO_FILTER, device: NO_FILTER })).toEqual({
      do: 'nothing',
    })
  })

  it('the account has none: the device’s are uploaded, if it has any', () => {
    expect(
      plan({ account: null, device: { decades: [1990, 1980], genres: [] } }),
    ).toEqual({ do: 'upload', prefs: { decades: [1980, 1990], genres: [] } })
    expect(plan({ account: null, device: NO_FILTER })).toEqual({
      do: 'nothing',
    })
  })

  it('a worker that predates preferences (no `prefs` in /me) is “no account prefs”: nothing is sent or changed', () => {
    expect(plan({ account: undefined, device: POP })).toEqual({ do: 'nothing' })
    expect(
      plan({ account: undefined, device: POP, pending: 'spicyal' }),
    ).toEqual({ do: 'nothing' })
  })

  it('a change made here while signed in that has not reached the account yet beats the account', () => {
    expect(plan({ account: ROCK, device: POP, pending: 'spicyal' })).toEqual({
      do: 'upload',
      prefs: POP,
    })
    // Clearing the music is such a change too.
    expect(
      plan({ account: ROCK, device: NO_FILTER, pending: 'spicyal' }),
    ).toEqual({ do: 'upload', prefs: NO_FILTER })
    // But only for the account it was made under.
    expect(plan({ account: ROCK, device: POP, pending: 'someone' })).toEqual({
      do: 'adopt',
      prefs: ROCK,
    })
  })

  it('never trusts the server’s value: junk is cleaned, a non-filter is “none”', () => {
    expect(
      plan({
        account: { decades: [1990, 1985, 'x', 1980], genres: ['Rock', 'Jazz'] },
        device: NO_FILTER,
      }),
    ).toEqual({
      do: 'adopt',
      prefs: { decades: [1980, 1990], genres: ['Rock'] },
    })
    for (const account of ['rock', 7, [], { decades: [1980] }, {}])
      expect(plan({ account, device: POP })).toEqual({
        do: 'upload',
        prefs: POP,
      })
  })
})

describe('unsentIsStale: an unsent change only counts for the account it was made under', () => {
  it('stands while that account is the one signed in', () => {
    expect(unsentIsStale('spicyal', 'spicyal')).toBe(false)
    expect(unsentIsStale(undefined, 'spicyal')).toBe(false)
    expect(unsentIsStale(undefined, null)).toBe(false)
  })
  it('is stale once the server says nobody is signed in (a session ended elsewhere)', () => {
    expect(unsentIsStale('spicyal', null)).toBe(true)
  })
  it('is stale when someone else is signed in', () => {
    expect(unsentIsStale('spicyal', 'someone')).toBe(true)
  })
})

describe('planPrefs: music belongs to the account it was set under', () => {
  it('signed out, music that belonged to an account leaves the device', () => {
    expect(plan({ username: null, device: ROCK, owner: 'spicyal' })).toEqual({
      do: 'reset',
    })
    // Whatever the worker (an old one has no `prefs` in /me).
    expect(
      plan({
        username: null,
        account: undefined,
        device: ROCK,
        owner: 'spicyal',
      }),
    ).toEqual({ do: 'reset' })
    // Even with a daily under way: it is not this (signed-out) player’s.
    expect(
      plan({ username: null, device: ROCK, owner: 'spicyal', busy: true }),
    ).toEqual({ do: 'reset' })
  })

  it('signed out, music ticked while never signed in stays', () => {
    expect(plan({ username: null, device: ROCK })).toEqual({ do: 'nothing' })
  })

  it('music ticked while never signed in is handed to the first account', () => {
    expect(plan({ account: null, device: ROCK, owner: undefined })).toEqual({
      do: 'upload',
      prefs: ROCK,
    })
  })

  it('another account’s music is never uploaded: it is cleared instead', () => {
    expect(plan({ account: null, device: ROCK, owner: 'someone' })).toEqual({
      do: 'reset',
    })
    expect(
      plan({ account: null, device: NO_FILTER, owner: 'someone' }),
    ).toEqual({ do: 'reset' })
    // Not even when a change of theirs was still unsent under this name.
    expect(
      plan({
        account: null,
        device: ROCK,
        owner: 'someone',
        pending: 'spicyal',
      }),
    ).toEqual({ do: 'reset' })
  })

  it('another account’s music gives way to this account’s', () => {
    expect(plan({ account: POP, device: ROCK, owner: 'someone' })).toEqual({
      do: 'adopt',
      prefs: POP,
    })
    // …at once: the daily under way was the other account’s.
    expect(
      plan({ account: POP, device: ROCK, owner: 'someone', busy: true }),
    ).toEqual({ do: 'adopt', prefs: POP })
  })

  it('this account’s own music is uploaded when the account has lost it', () => {
    expect(plan({ account: null, device: ROCK, owner: 'spicyal' })).toEqual({
      do: 'upload',
      prefs: ROCK,
    })
  })
})

describe('planPrefs: never moves a player off a daily they have started', () => {
  it('waits to adopt while one of today’s dailies is under way', () => {
    expect(plan({ account: ROCK, device: POP, busy: true })).toEqual({
      do: 'wait',
    })
    expect(
      plan({ account: ROCK, device: POP, owner: 'spicyal', busy: true }),
    ).toEqual({ do: 'wait' })
    expect(plan({ account: ROCK, device: POP, busy: false })).toEqual({
      do: 'adopt',
      prefs: ROCK,
    })
  })

  it('still uploads, and still has nothing to do when they agree', () => {
    expect(plan({ account: null, device: POP, busy: true })).toEqual({
      do: 'upload',
      prefs: POP,
    })
    expect(
      plan({ account: ROCK, device: POP, pending: 'spicyal', busy: true }),
    ).toEqual({ do: 'upload', prefs: POP })
    expect(plan({ account: ROCK, device: ROCK, busy: true })).toEqual({
      do: 'nothing',
    })
  })
})

describe('inProgress: a daily started and not finished', () => {
  const q = (over: Partial<QuestionState> = {}): QuestionState => ({
    ...newQuestion(),
    ...over,
  })
  const lineup = ['album:1', 'album:2', 'album:3', 'album:4', 'album:5']
  const game = (questions: QuestionState[]) => ({ lineup, questions })

  it('no save, or one nothing has happened in, is not', () => {
    expect(inProgress(undefined)).toBe(false)
    expect(inProgress(game([q(), q(), q(), q(), q()]))).toBe(false)
  })
  it('an answer given or a hint taken is', () => {
    expect(
      inProgress(game([q({ done: true, points: 100 }), q(), q(), q(), q()])),
    ).toBe(true)
    expect(inProgress(game([q({ stage: 1 }), q(), q(), q(), q()]))).toBe(true)
  })
  it('a finished day is not', () => {
    expect(
      inProgress(game(Array.from({ length: 5 }, () => q({ done: true })))),
    ).toBe(false)
  })
  it('a malformed save (one the game would not resume) is not', () => {
    expect(inProgress(game([q({ done: true }), q()]))).toBe(false)
  })
})
