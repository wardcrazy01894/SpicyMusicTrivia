import { describe, expect, it } from 'vitest'
import { editDistance, matchKey, normalize } from './text'

describe('normalize', () => {
  it('drops case, accents, apostrophes and punctuation', () => {
    expect(normalize("Don't Stop Believin'")).toBe('dont stop believin')
    expect(normalize('Beyoncé')).toBe('beyonce')
    expect(normalize('  AC/DC  ')).toBe('ac dc')
    expect(normalize('Simon & Garfunkel')).toBe('simon and garfunkel')
    expect(normalize('S.O.S')).toBe('sos')
  })
})

describe('matchKey', () => {
  it('is normalize, except for a title made only of symbols', () => {
    expect(matchKey('Thriller')).toBe('thriller')
    expect(matchKey('÷')).toBe('÷')
    expect(matchKey(' ÷  ')).toBe('÷')
  })
})

describe('editDistance', () => {
  it('counts single edits and gives up past the cap', () => {
    expect(editDistance('mountain', 'mountain')).toBe(0)
    expect(editDistance('mountain', 'mountian')).toBe(2)
    expect(editDistance('mountain', 'mountains')).toBe(1)
    expect(editDistance('mountain', 'fountain')).toBe(1)
    expect(editDistance('a', 'abcdef', 1)).toBe(2)
    expect(editDistance('kitten', 'sitting', 1)).toBe(2)
  })
})
