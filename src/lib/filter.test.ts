// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  GENRES,
  GENRE_CHOICES,
  NO_FILTER,
  canonical,
  describe as label,
  genreOf,
  isActive,
  matches,
  sanitize,
  toggle,
} from './filter'
import { loadFilter, saveFilter } from './storage'

beforeEach(() => localStorage.clear())

describe('genres', () => {
  it('groups what iTunes calls things into a handful of choices', () => {
    expect(genreOf('Hard Rock')).toBe('Rock')
    expect(genreOf('Hip-Hop/Rap')).toBe('Hip-Hop')
    expect(genreOf('R&B/Soul')).toBe('R&B')
    expect(genreOf('Singer/Songwriter')).toBe('Alternative')
    // Finer labels iTunes files some albums under.
    expect(genreOf('Motown')).toBe('R&B')
    expect(genreOf('Neo-Soul')).toBe('R&B')
    expect(genreOf('Contemporary R&B')).toBe('R&B')
    expect(genreOf('West Coast Rap')).toBe('Hip-Hop')
    expect(genreOf('Folk-Rock')).toBe('Alternative')
    expect(genreOf('Contemporary Folk')).toBe('Alternative')
    expect(genreOf('K-Pop')).toBe('Pop')
    expect(genreOf('Disco')).toBe('Pop')
    expect(genreOf('Old School Rap')).toBe('Hip-Hop')
    expect(genreOf('Urban Cowboy')).toBe('Country')
    // The labels the 1960s albums brought (2026-12).
    expect(genreOf('Rock & Roll')).toBe('Rock')
    expect(genreOf('British Invasion')).toBe('Rock')
    expect(genreOf('Surf')).toBe('Rock')
    expect(genreOf('Soft Rock')).toBe('Rock')
    expect(genreOf('Psychedelic')).toBe('Rock')
    expect(genreOf('Vocal Pop')).toBe('Pop')
    expect(genreOf('French Pop')).toBe('Pop')
    expect(genreOf('Britpop')).toBe('Alternative')
    expect(genreOf('Alternative Folk')).toBe('Alternative')
    expect(genreOf('Celtic Folk')).toBe('Alternative')
    expect(genreOf('Doo Wop')).toBe('R&B')
    expect(genreOf('Funk')).toBe('R&B')
    expect(genreOf('Traditional Country')).toBe('Country')
    // Gospel and worship music, by every label iTunes files it under.
    for (const label of [
      'Christian',
      'Gospel',
      'Christian & Gospel',
      'CCM',
      'Praise & Worship',
      'Christian Pop',
      'Christian Rock',
      'Christian Rap',
      'Contemporary Gospel',
      'Traditional Gospel',
      'Southern Gospel',
      'Inspirational',
    ])
      expect(genreOf(label), label).toBe('Gospel & Worship')
    expect(genreOf('Easy Listening')).toBe('Other')
    expect(genreOf('Jazz')).toBe('Other')
    expect(genreOf('Something New')).toBe('Other')
  })
})

describe('matches', () => {
  const song = { year: 1987, genre: 'Rock' as const }
  it('lets everything through when nothing is ticked', () => {
    expect(isActive(NO_FILTER)).toBe(false)
    expect(matches(NO_FILTER, song)).toBe(true)
  })
  it('is "any of" inside a list and "and" across the two', () => {
    expect(matches({ decades: [1980], genres: [] }, song)).toBe(true)
    expect(matches({ decades: [1970, 1990], genres: [] }, song)).toBe(false)
    expect(
      matches({ decades: [1970, 1980], genres: ['Pop', 'Rock'] }, song),
    ).toBe(true)
    expect(matches({ decades: [1980], genres: ['Pop'] }, song)).toBe(false)
    expect(matches({ decades: [], genres: ['Rock'] }, song)).toBe(true)
    // The decade is the calendar one: 1989 is the 80s, 1990 is not.
    expect(
      matches({ decades: [1980], genres: [] }, { ...song, year: 1989 }),
    ).toBe(true)
    expect(
      matches({ decades: [1980], genres: [] }, { ...song, year: 1990 }),
    ).toBe(false)
  })
})

describe('toggle and describe', () => {
  it('adds and removes', () => {
    expect(toggle([1980], 1990)).toEqual([1980, 1990])
    expect(toggle([1980, 1990], 1980)).toEqual([1990])
  })
  it('reads back in a fixed order, whatever order it was ticked in', () => {
    expect(label(NO_FILTER)).toBe('Everything')
    expect(label({ decades: [2000, 1980], genres: ['Rock', 'Pop'] })).toBe(
      '80s, 2000s · Pop, Rock',
    )
    expect(label({ decades: [], genres: ['Country'] })).toBe('Country')
    // "Other" reads last, though it is stored before the genre added later.
    expect(
      label({ decades: [], genres: ['Other', 'Gospel & Worship', 'Pop'] }),
    ).toBe('Pop, Gospel & Worship, Other')
  })
  it('lists the genres to tick with Other last; stores them with the newest last', () => {
    expect(GENRES.slice(0, 7)).toEqual([
      'Pop',
      'Rock',
      'Alternative',
      'Hip-Hop',
      'R&B',
      'Country',
      'Other',
    ])
    expect(GENRES[7]).toBe('Gospel & Worship')
    expect(GENRE_CHOICES[GENRE_CHOICES.length - 1]).toBe('Other')
    expect([...GENRE_CHOICES].sort()).toEqual([...GENRES].sort())
  })
})

describe('sanitize and storage', () => {
  it('drops junk instead of trusting it', () => {
    expect(sanitize(null)).toEqual(NO_FILTER)
    expect(sanitize('x')).toEqual(NO_FILTER)
    expect(
      sanitize({
        decades: [1980, 1985, '1990', 1980, 99990],
        genres: ['Rock', 'Polka', 3],
      }),
    ).toEqual({ decades: [1980], genres: ['Rock'] })
    expect(GENRES).toContain('Other')
  })
  it('remembers the music preferences', () => {
    expect(loadFilter()).toEqual(NO_FILTER)
    saveFilter({ decades: [1990], genres: ['Hip-Hop'] })
    expect(loadFilter()).toEqual({ decades: [1990], genres: ['Hip-Hop'] })
    localStorage.setItem('smt:v1:prefs', '{broken')
    expect(loadFilter()).toEqual(NO_FILTER)
  })
  it('does not turn an old free-play filter into a filter on the dailies', () => {
    // Before filtered dailies the free-play filter lived under `filter`.
    localStorage.setItem(
      'smt:v1:filter',
      JSON.stringify({ decades: [1980], genres: [] }),
    )
    expect(loadFilter()).toEqual(NO_FILTER)
  })
  it('canonical: one spelling per filter', () => {
    expect(
      canonical({ decades: [1990, 1980, 1990], genres: ['Rock', 'Pop'] }),
    ).toEqual({
      decades: [1980, 1990],
      genres: ['Pop', 'Rock'],
    })
    // Every genre ticked is no genre filter at all.
    expect(canonical({ decades: [], genres: [...GENRES] })).toEqual(NO_FILTER)
  })
})
