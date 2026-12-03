import { describe, expect, it } from 'vitest'
import type { Filter } from './filter'
import { NO_FILTER } from './filter'
import { planPrefs, sameFilter } from './prefs'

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
