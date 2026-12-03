import { describe, expect, it } from 'vitest'
import { MODES } from '../types'
import { GENRES, NO_FILTER } from './filter'
import { MAX_BOARD_ID, boardId, boardLabel, parseBoard } from './board'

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
      'mix~gpop.rock.alternative.hiphop.rnb.country.other',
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

    it('never carries a filter: Deep Cuts is one board for everyone', () => {
      expect(boardId('clip', { decades: [1980], genres: ['Rock'] }, true)).toBe(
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

    it('refuses a deep id with anything else on it', () => {
      for (const bad of [
        'mix~deep~d1980',
        'mix~d1980~deep',
        'mix~deep~deep',
        'mix~deep~grock',
        'mix~grock~deep',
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
