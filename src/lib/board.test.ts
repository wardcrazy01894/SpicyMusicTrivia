import { describe, expect, it } from 'vitest'
import { MODES } from '../types'
import { GENRES, NO_FILTER } from './filter'
import {
  MAX_BOARD_ID,
  boardChoices,
  boardId,
  boardLabel,
  boardSuffix,
  chooseBoard,
  parseBoard,
} from './board'

describe('board ids (they key every save, streak and leaderboard row)', () => {
  it('an unfiltered daily keeps the plain game id', () => {
    for (const mode of MODES) expect(boardId(mode, NO_FILTER)).toBe(mode)
    expect(boardId('mix')).toBe('mix')
  })

  it('pins the filtered form: decades ascending, genres in GENRES order', () => {
    expect(
      boardId('mix', { decades: [1990, 1980], genres: ['Rock', 'Pop'] }),
    ).toBe('mix~d1980.1990~gpop.rock')
    expect(boardId('clip', { decades: [2000], genres: [] })).toBe('clip~d2000')
    expect(boardId('spin', { decades: [], genres: ['R&B', 'Hip-Hop'] })).toBe(
      'spin~ghiphop.rnb',
    )
    expect(boardId('tracks', { decades: [], genres: [...GENRES] })).toBe(
      'tracks',
    )
    expect(
      boardId('cover', {
        decades: [1980, 1980],
        genres: ['Alternative', 'Country', 'Other'],
      }),
    ).toBe('cover~d1980~galternative.country.other')
    // A genre added later goes last in the id: the older ids keep their spelling.
    expect(
      boardId('mix', { decades: [], genres: ['Gospel & Worship', 'Other'] }),
    ).toBe('mix~gother.gospel')
    expect(boardId('clip', { decades: [], genres: ['Gospel & Worship'] })).toBe(
      'clip~ggospel',
    )
  })

  it('reads its own ids back', () => {
    expect(parseBoard('lyric')).toEqual({ mode: 'lyric', filter: NO_FILTER })
    expect(parseBoard('mix~d1980.1990~gpop.rock')).toEqual({
      mode: 'mix',
      filter: { decades: [1980, 1990], genres: ['Pop', 'Rock'] },
    })
    expect(parseBoard('eras~grnb')).toEqual({
      mode: 'eras',
      filter: { decades: [], genres: ['R&B'] },
    })
  })

  it('refuses anything that is not exactly canonical', () => {
    for (const bad of [
      '',
      'nfl',
      'mix~',
      'mix~d',
      'mix~g',
      'mix~d1990.1980',
      'mix~d1980.1980',
      'mix~d1985',
      'mix~d0x7BC',
      'mix~d1980.',
      'mix~grock.pop',
      'mix~gpolka',
      'mix~gRock',
      'mix~grock~d1980',
      'mix~d1980~d1990',
      'mix~x1980',
      'mix~gpop.rock.alternative.hiphop.rnb.country.other.gospel',
      ' mix',
      'mix~d1980~grock~',
      'mix~d' + Array(60).fill('1980').join('.'),
      null,
      42,
    ])
      expect(parseBoard(bad), String(bad)).toBeNull()
  })

  it('the longest id fits under the cap', () => {
    const decades = Array.from({ length: 21 }, (_, i) => 1900 + i * 10)
    const longest = boardId('finish', {
      decades,
      genres: GENRES.filter((g) => g !== 'Pop'),
    })
    expect(longest.length).toBeLessThanOrEqual(MAX_BOARD_ID)
    expect(parseBoard(longest)).not.toBeNull()
  })

  it('labels a board for people', () => {
    expect(boardLabel('clip')).toBe('Needle Drop')
    expect(boardLabel('clip~d1980~grock')).toBe('Needle Drop · 80s · Rock')
    expect(boardLabel('clip~deep')).toBe('Needle Drop · Deep Cuts')
  })

  describe('Deep Cuts boards', () => {
    it('pins the id: the game, then ~deep', () => {
      for (const mode of MODES)
        expect(boardId(mode, NO_FILTER, true)).toBe(`${mode}~deep`)
    })

    it('carries the player’s music after ~deep: a filtered Deep Cuts board', () => {
      const rock = { decades: [1980], genres: ['Rock' as const] }
      expect(boardId('clip', rock, true)).toBe('clip~deep~d1980~grock')
      expect(boardId('mix', { decades: [1990, 1980], genres: [] }, true)).toBe(
        'mix~deep~d1980.1990',
      )
      expect(parseBoard('clip~deep~d1980~grock')).toEqual({
        mode: 'clip',
        filter: rock,
        deep: true,
      })
      expect(boardLabel('clip~deep~d1980~grock')).toBe(
        'Needle Drop · Deep Cuts · 80s · Rock',
      )
      expect(boardSuffix('clip~deep~d1980~grock')).toBe('~deep~d1980~grock')
      // Every genre ticked is no filter: everyone's Deep Cuts.
      expect(boardId('clip', { decades: [], genres: [...GENRES] }, true)).toBe(
        'clip~deep',
      )
    })

    it('reads its own ids back, and only marks a deep board as deep', () => {
      expect(parseBoard('clip~deep')).toEqual({
        mode: 'clip',
        filter: NO_FILTER,
        deep: true,
      })
      expect(parseBoard('clip')?.deep).toBeUndefined()
      expect(parseBoard('clip~d1980')?.deep).toBeUndefined()
    })

    it('refuses a deep id that is not exactly the game, ~deep, then a canonical filter', () => {
      for (const bad of [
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
      ])
        expect(parseBoard(bad), bad).toBeNull()
    })
  })
})

describe('boardChoices (the chips on the leaderboard screen)', () => {
  const ROCK = { decades: [1980], genres: ['Rock' as const] }
  const ids = (list: { id: string }[]) => list.map((c) => c.id)

  it('Everyone first, then the rest by player count (ties by id)', () => {
    expect(
      boardChoices('clip', NO_FILTER, [
        { board: 'clip~ghiphop', total: 2 },
        { board: 'clip~d1990', total: 7 },
        { board: 'clip', total: 5 },
        { board: 'clip~d1980~grock', total: 2 },
      ]),
    ).toEqual([
      { id: 'clip', label: 'Everyone', total: 5 },
      { id: 'clip~d1990', label: '90s', total: 7 },
      { id: 'clip~d1980~grock', label: '80s · Rock', total: 2 },
      { id: 'clip~ghiphop', label: 'Hip-Hop', total: 2 },
    ])
  })

  it('the player’s own music is second, even with nobody on it yet', () => {
    expect(
      boardChoices('clip', ROCK, [
        { board: 'clip~d1990', total: 7 },
        { board: 'clip', total: 5 },
      ]),
    ).toEqual([
      { id: 'clip', label: 'Everyone', total: 5 },
      { id: 'clip~d1980~grock', label: '80s · Rock', total: 0 },
      { id: 'clip~d1990', label: '90s', total: 7 },
    ])
    // … and is not listed twice when it has players.
    expect(
      boardChoices('clip', { decades: [1980, 1980], genres: ['Rock'] }, [
        { board: 'clip~d1990', total: 7 },
        { board: 'clip~d1980~grock', total: 3 },
      ]),
    ).toEqual([
      { id: 'clip', label: 'Everyone', total: 0 },
      { id: 'clip~d1980~grock', label: '80s · Rock', total: 3 },
      { id: 'clip~d1990', label: '90s', total: 7 },
    ])
  })

  it('Deep Cuts, when it has results: after Everyone and the player’s music, before the rest', () => {
    expect(
      boardChoices('clip', ROCK, [
        { board: 'clip~d1990', total: 7 },
        { board: 'clip~deep', total: 2 },
        { board: 'clip', total: 5 },
      ]),
    ).toEqual([
      { id: 'clip', label: 'Everyone', total: 5 },
      { id: 'clip~d1980~grock', label: '80s · Rock', total: 0 },
      { id: 'clip~deep', label: 'Deep Cuts', total: 2 },
      { id: 'clip~d1990', label: '90s', total: 7 },
    ])
    expect(
      boardChoices('clip', NO_FILTER, [
        { board: 'clip~d1990', total: 7 },
        { board: 'clip~deep', total: 40 },
      ]),
    ).toEqual([
      { id: 'clip', label: 'Everyone', total: 0 },
      { id: 'clip~deep', label: 'Deep Cuts', total: 40 },
      { id: 'clip~d1990', label: '90s', total: 7 },
    ])
  })

  it('a filtered Deep Cuts board is listed with the rest, under its own name', () => {
    expect(
      boardChoices('clip', ROCK, [
        { board: 'clip~deep~d1990', total: 7 },
        { board: 'clip~deep', total: 2 },
        { board: 'clip', total: 5 },
        { board: 'clip~deep~d1980~grock', total: 1 },
      ]),
    ).toEqual([
      { id: 'clip', label: 'Everyone', total: 5 },
      { id: 'clip~d1980~grock', label: '80s · Rock', total: 0 },
      { id: 'clip~deep', label: 'Deep Cuts', total: 2 },
      { id: 'clip~deep~d1990', label: 'Deep Cuts · 90s', total: 7 },
      {
        id: 'clip~deep~d1980~grock',
        label: 'Deep Cuts · 80s · Rock',
        total: 1,
      },
    ])
  })

  it('no Deep Cuts chip with nobody on it (before it starts, or nobody yet), or without a list', () => {
    expect(
      ids(boardChoices('clip', ROCK, [{ board: 'clip', total: 5 }])),
    ).toEqual(['clip', 'clip~d1980~grock'])
    expect(
      ids(boardChoices('clip', NO_FILTER, [{ board: 'clip~deep', total: 0 }])),
    ).toEqual(['clip'])
    expect(ids(boardChoices('clip', ROCK, null))).toEqual([
      'clip',
      'clip~d1980~grock',
    ])
  })

  it('without a list (an older worker, or it failed): what there was before, no counts', () => {
    expect(boardChoices('clip', NO_FILTER, null)).toEqual([
      { id: 'clip', label: 'Everyone', total: null },
    ])
    expect(boardChoices('clip', ROCK, null)).toEqual([
      { id: 'clip', label: 'Everyone', total: null },
      { id: 'clip~d1980~grock', label: '80s · Rock', total: null },
    ])
    // Every genre ticked is no filter at all.
    expect(
      boardChoices('clip', { decades: [], genres: [...GENRES] }, null),
    ).toEqual([{ id: 'clip', label: 'Everyone', total: null }])
  })

  it('skips what it cannot read: unknown kinds of board, other games, junk', () => {
    expect(
      ids(
        boardChoices('clip', NO_FILTER, [
          { board: 'clip~live', total: 9 },
          { board: 'clip~d1980~deep', total: 9 },
          { board: 'mix~deep', total: 9 },
          { board: 'mix~d1980', total: 9 },
          { board: 'clip~d1990.1980', total: 9 },
          { board: 'clip~d1980', total: 4 },
          { board: 'clip~d1980', total: 4 },
          { board: 'clip~d1990', total: -1 },
          { board: 'clip~d2000', total: 1.5 },
          { board: 'clip~d2010', total: '3' },
          { board: 'clip~d2020' },
          { board: 42, total: 1 },
          null,
          'clip~grock',
        ]),
      ),
    ).toEqual(['clip', 'clip~d1980'])
    expect(boardChoices('clip', NO_FILTER, 'nope')).toEqual([
      { id: 'clip', label: 'Everyone', total: null },
    ])
  })
})

describe('chooseBoard (which chip is on)', () => {
  it('a pick of Deep Cuts carries across games like any other: there if that game has it, else Everyone', () => {
    const ROCK = { decades: [1980], genres: ['Rock' as const] }
    const pick = boardSuffix('clip~deep')
    expect(pick).toBe('~deep')
    expect(
      chooseBoard(
        boardChoices('tracks', ROCK, [{ board: 'tracks~deep', total: 1 }]),
        'tracks',
        ROCK,
        pick,
      ),
    ).toBe('tracks~deep')
    expect(
      chooseBoard(
        boardChoices('tracks', ROCK, [{ board: 'tracks', total: 1 }]),
        'tracks',
        ROCK,
        pick,
      ),
    ).toBe('tracks')
  })

  const ROCK = { decades: [1980], genres: ['Rock' as const] }
  const listed = [
    { board: 'clip', total: 5 },
    { board: 'clip~d1990', total: 7 },
  ]

  it('opens on the player’s music when ticked, else Everyone', () => {
    expect(
      chooseBoard(boardChoices('clip', ROCK, listed), 'clip', ROCK, null),
    ).toBe('clip~d1980~grock')
    expect(
      chooseBoard(
        boardChoices('clip', NO_FILTER, listed),
        'clip',
        NO_FILTER,
        null,
      ),
    ).toBe('clip')
  })

  it('keeps the same music across games when that game has it, else Everyone', () => {
    const pick = boardSuffix('clip~d1990')
    expect(pick).toBe('~d1990')
    expect(boardSuffix('clip')).toBe('')
    expect(
      chooseBoard(boardChoices('clip', ROCK, listed), 'clip', ROCK, pick),
    ).toBe('clip~d1990')
    expect(
      chooseBoard(
        boardChoices('tracks', ROCK, [{ board: 'tracks~d1990', total: 1 }]),
        'tracks',
        ROCK,
        pick,
      ),
    ).toBe('tracks~d1990')
    expect(
      chooseBoard(
        boardChoices('tracks', ROCK, [{ board: 'tracks', total: 1 }]),
        'tracks',
        ROCK,
        pick,
      ),
    ).toBe('tracks')
    // Everyone stays Everyone, the player's own music stays theirs.
    expect(
      chooseBoard(boardChoices('tracks', ROCK, []), 'tracks', ROCK, ''),
    ).toBe('tracks')
    expect(
      chooseBoard(
        boardChoices('tracks', ROCK, []),
        'tracks',
        ROCK,
        '~d1980~grock',
      ),
    ).toBe('tracks~d1980~grock')
  })
})
