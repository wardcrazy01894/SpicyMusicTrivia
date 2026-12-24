import { describe, expect, it } from 'vitest'
import { EARLY, LOCK_START, planDays } from './catalog-days.mjs'

const c = (sha, date) => ({ sha, date })

describe('planDays (which catalogue each calendar day is played on)', () => {
  it('a refresh takes effect two UTC days after it merged: begun nowhere on Earth yet', () => {
    expect(
      planDays(
        [c('new', '2026-12-10T03:00:00Z'), c('old', '2026-12-05T12:00:00Z')],
        {
          now: '2026-12-10T04:00:00Z',
        },
      ),
    ).toEqual([
      { from: '2026-12-12', sha: 'new', file: 'catalog.json' },
      { from: '2026-12-07', sha: 'old', file: 'catalogs/2026-12-07.json' },
    ])
    // The last minute of a UTC day, and the first of the next.
    expect(
      planDays([c('a', '2026-12-10T23:59:59Z')], {
        now: '2026-12-11T00:00:00Z',
      })[0].from,
    ).toBe('2026-12-12')
    expect(
      planDays([c('a', '2026-12-11T00:00:00+00:00')], {
        now: '2026-12-11T00:00:00Z',
      })[0].from,
    ).toBe('2026-12-13')
    // A commit date with an offset is read as the instant it is.
    expect(
      planDays([c('a', '2026-12-10T22:00:00-05:00')], {
        now: '2026-12-11T04:00:00Z',
      })[0].from,
    ).toBe('2026-12-13')
  })

  it('keeps every refresh still waiting, and the one in effect everywhere; drops the rest', () => {
    const got = planDays(
      [
        c('e', '2026-12-10T10:00:00Z'), // from 12-12: waiting
        c('d', '2026-12-09T10:00:00Z'), // from 12-11: in effect in the east only
        c('c', '2026-12-08T10:00:00Z'), // from 12-10: in effect for most
        c('b', '2026-12-06T10:00:00Z'), // from 12-08: in effect everywhere
        c('a', '2026-12-05T10:00:00Z'), // older still: nobody needs it
      ],
      { now: '2026-12-10T12:00:00Z' },
    )
    expect(got.map((v) => v.sha)).toEqual(['e', 'd', 'c', 'b'])
    expect(got.map((v) => v.from)).toEqual([
      '2026-12-12',
      '2026-12-11',
      '2026-12-10',
      '2026-12-08',
    ])
    expect(got[0].file).toBe('catalog.json')
    expect(got[3].file).toBe('catalogs/2026-12-08.json')
  })

  it('of two refreshes merged the same UTC day, only the later one is ever played', () => {
    const got = planDays(
      [
        c('late', '2026-12-10T20:00:00Z'),
        c('early', '2026-12-10T02:00:00Z'),
        c('old', '2026-12-01T02:00:00Z'),
      ],
      { now: '2026-12-10T21:00:00Z' },
    )
    expect(got.map((v) => v.sha)).toEqual(['late', 'old'])
  })

  it('everything merged before the lock began is in effect at once', () => {
    const before = new Date(Date.parse(LOCK_START) - 1000).toISOString()
    const got = planDays(
      [c('tonight', before), c('earlier', '2026-12-03T10:00:00Z')],
      {
        now: LOCK_START,
      },
    )
    expect(got).toEqual([
      { from: '2026-12-01', sha: 'tonight', file: 'catalog.json' },
    ])
    // The first refresh after it waits its two days, on top of that one.
    const after = planDays([c('first', LOCK_START), c('tonight', before)], {
      now: LOCK_START,
    })
    expect(after.map((v) => [v.sha, v.from])).toEqual([
      ['first', '2026-12-06'],
      ['tonight', '2026-12-01'],
    ])
  })

  it('the lock begins at 1:30PM US Eastern on 2026-12-04: what merged that morning is in effect at once', () => {
    // The owner's exception for the day the catalogue grew by a third: what
    // had already been played is pinned instead (src/lib/pins.ts). It ended
    // once the catalogue was finished, the last refresh at 18:12Z.
    expect(LOCK_START).toBe('2026-12-04T18:30:00Z')
    const got = planDays(
      [
        c('last', '2026-12-04T18:12:38Z'),
        c('noon', '2026-12-04T17:00:00Z'),
        c('morning', '2026-12-04T13:41:00Z'),
      ],
      { now: '2026-12-04T18:29:00Z' },
    )
    expect(got).toEqual([
      { from: '2026-12-01', sha: 'last', file: 'catalog.json' },
    ])
    // From then on a refresh waits its two days again: one merged later the
    // same afternoon leaves that day's and the next day's dailies alone.
    const after = planDays(
      [
        c('afternoon', '2026-12-04T18:30:00Z'),
        c('last', '2026-12-04T18:12:38Z'),
      ],
      { now: '2026-12-04T19:00:00Z' },
    )
    expect(after.map((v) => [v.sha, v.from])).toEqual([
      ['afternoon', '2026-12-06'],
      ['last', '2026-12-01'],
    ])
  })

  it('dates out of order only ever make a refresh wait longer, and say so', () => {
    const warnings = []
    // The newer commit carries an EARLIER date than the one it is built on.
    const got = planDays(
      [
        c('newer', '2026-12-09T10:00:00Z'),
        c('older', '2026-12-10T10:00:00Z'),
        c('base', '2026-12-01T10:00:00Z'),
      ],
      { now: '2026-12-10T12:00:00Z', warn: (w) => warnings.push(w) },
    )
    // Taken as merged no earlier than `older`: first played on the 12th, not
    // the 11th — and `older`, which shares that day, is never played.
    expect(got.map((v) => [v.sha, v.from])).toEqual([
      ['newer', '2026-12-12'],
      ['base', '2026-12-01'],
    ])
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/newer .*before an older commit/)
  })

  it('refuses a history it cannot read rather than publish a wrong day', () => {
    expect(() => planDays([], { now: LOCK_START })).toThrow(/no commit/)
    expect(() => planDays([c('a', 'yesterday')], { now: LOCK_START })).toThrow(
      /date/,
    )
  })

  it("the owner's exception of 2026-12-24: what merges before 11PM US Eastern is played the next day", () => {
    expect(EARLY).toEqual([
      {
        since: '2026-12-24T00:00:00Z',
        until: '2026-12-25T04:00:00Z',
        from: '2026-12-25',
      },
    ])
    const from = (date) => planDays([c('a', date)], { now: date })[0].from
    // That afternoon, and the last minute before 11PM Eastern (04:00Z).
    expect(from('2026-12-24T17:00:00Z')).toBe('2026-12-25')
    expect(from('2026-12-25T03:59:59Z')).toBe('2026-12-25')
    // From 11PM on, and the day before, the two days as ever.
    expect(from('2026-12-25T04:00:00Z')).toBe('2026-12-27')
    expect(from('2026-12-23T23:59:59Z')).toBe('2026-12-25')
    expect(from('2026-12-26T12:00:00Z')).toBe('2026-12-28')
    // Several that day share the one first day: only the last is played,
    // and what was in effect before it is still published for the 24th.
    expect(
      planDays(
        [
          c('late', '2026-12-25T05:00:00Z'),
          c('third', '2026-12-25T02:00:00Z'),
          c('second', '2026-12-24T20:00:00Z'),
          c('first', '2026-12-24T18:00:00Z'),
          c('before', '2026-12-20T12:00:00Z'),
        ],
        { now: '2026-12-25T05:10:00Z' },
      ),
    ).toEqual([
      { from: '2026-12-27', sha: 'late', file: 'catalog.json' },
      { from: '2026-12-25', sha: 'third', file: 'catalogs/2026-12-25.json' },
      { from: '2026-12-22', sha: 'before', file: 'catalogs/2026-12-22.json' },
    ])
  })
})
