import { describe, expect, it } from 'vitest'
import { searchNames } from './search'

const NAMES = ['Abbey Road', 'Bad', 'Badlands', 'The Beatles', 'Born to Run']

describe('searchNames', () => {
  it('ranks exact, then prefix, then a later word, then substring', () => {
    expect(searchNames(NAMES, 'bad')).toEqual(['Bad', 'Badlands'])
    expect(searchNames(NAMES, 'road')).toEqual(['Abbey Road'])
    expect(searchNames(NAMES, 'orn')).toEqual(['Born to Run'])
  })
  it('treats a leading "the" as optional', () => {
    expect(searchNames(NAMES, 'beatles')[0]).toBe('The Beatles')
    expect(searchNames(NAMES, 'the bea')[0]).toBe('The Beatles')
  })
  it('ignores case, accents and punctuation; empty query finds nothing', () => {
    expect(searchNames(['Beyoncé', "Destiny's Child"], 'BEYONCE')).toEqual([
      'Beyoncé',
    ])
    expect(searchNames(['Beyoncé', "Destiny's Child"], 'destinys')).toEqual([
      "Destiny's Child",
    ])
    expect(searchNames(NAMES, '  ')).toEqual([])
  })
  it('caps the list', () => {
    const many = Array.from({ length: 30 }, (_, i) => `Song ${i}`)
    expect(searchNames(many, 'song')).toHaveLength(8)
  })
})
