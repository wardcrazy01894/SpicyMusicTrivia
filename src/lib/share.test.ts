import { describe, expect, it } from 'vitest'
import { giveUp, guess, newQuestion, takeHint } from './game'
import { marks, shareText, squares, verdict } from './share'

describe('share card', () => {
  const qs = [
    guess(newQuestion(), true, ''),
    guess(takeHint(newQuestion()), true, ''),
    guess(takeHint(takeHint(newQuestion())), true, ''),
    guess(takeHint(takeHint(takeHint(newQuestion()))), true, ''),
    giveUp(newQuestion()),
  ]
  it('draws one square per question', () => {
    expect(marks(qs)).toBe('43210')
    expect(squares('43210')).toBe('🟩🟨🟧🟥⬛')
    expect(squares('9')).toBe('⬛')
  })
  it('names the game, the puzzle number, the score and the link — no answers', () => {
    expect(shareText('mix', '2026-12-05', qs, 'https://example.test/')).toBe(
      [
        'SpicyMusicTrivia #5 · 📼 Daily Mixtape',
        '🟩🟨🟧🟥⬛ 250/500',
        'https://example.test/',
      ].join('\n'),
    )
    expect(shareText('clip', '2026-12-03', qs, 'u')).toContain(
      '#3 · 🎧 Needle Drop',
    )
  })
  it('says which filtered daily it was', () => {
    expect(
      shareText('clip~d1980~grock', '2026-12-03', qs, 'u').split('\n')[0],
    ).toBe('SpicyMusicTrivia #3 · 🎧 Needle Drop · 80s · Rock')
  })
  it('says when it was the Deep Cuts daily (same puzzle number as the day)', () => {
    expect(shareText('clip~deep', '2026-12-10', qs, 'u').split('\n')[0]).toBe(
      'SpicyMusicTrivia #10 · 🎧 Needle Drop · Deep Cuts',
    )
  })
})

describe('verdict', () => {
  it('has a line for every score, top to bottom', () => {
    expect(verdict(1)).toMatch(/platinum/)
    expect(verdict(0.8)).toMatch(/Chart-topper/)
    expect(verdict(0.6)).toMatch(/gold/)
    expect(verdict(0.4)).toMatch(/B-side/)
    expect(verdict(0.05)).toMatch(/One-hit wonder/)
    expect(verdict(0)).toMatch(/Needle scratch/)
  })
})
