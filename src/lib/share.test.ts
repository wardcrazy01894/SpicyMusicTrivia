import { describe, expect, it } from 'vitest'
import { parseBoard } from './board'
import { giveUp, guess, newQuestion, takeHint } from './game'
import {
  musicFromLink,
  musicLinkSearch,
  marks,
  shareText,
  shareUrl,
  squares,
  verdict,
} from './share'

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
        'SpicyMusicTrivia #3 · 📼 Daily Mixtape',
        '🟩🟨🟧🟥⬛ 250/500',
        'https://example.test/',
      ].join('\n'),
    )
    expect(shareText('clip', '2026-12-03', qs, 'u')).toContain(
      '#1 · 🎧 Needle Drop',
    )
  })
  it('says which filtered daily it was', () => {
    expect(
      shareText('clip~d1980~grock', '2026-12-03', qs, 'u').split('\n')[0],
    ).toBe('SpicyMusicTrivia #1 · 🎧 Needle Drop · 80s · Rock')
  })
  it('says when it was the Deep Cuts daily (same puzzle number as the day)', () => {
    expect(shareText('clip~deep', '2026-12-10', qs, 'u').split('\n')[0]).toBe(
      'SpicyMusicTrivia #8 · 🎧 Needle Drop · Deep Cuts',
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

describe('share link carries the music', () => {
  const base = 'https://example.test/'
  it('is the bare site for an unfiltered daily', () => {
    expect(shareUrl(base, 'mix')).toBe(base)
    expect(shareUrl(base, 'clip')).toBe(base)
  })
  it('adds the filter for a filtered daily', () => {
    expect(shareUrl(base, 'clip~d1980~grock')).toBe(
      'https://example.test/?music=d1980~grock',
    )
    expect(shareUrl(base, 'mix~d1980.1990~gpop.rock')).toBe(
      'https://example.test/?music=d1980.1990~gpop.rock',
    )
    expect(shareUrl(base, 'mix~ghiphop')).toBe(
      'https://example.test/?music=ghiphop',
    )
  })
  it('carries nothing for Deep Cuts (one board for everyone)', () => {
    expect(shareUrl(base, 'clip~deep')).toBe(base)
  })
  it('puts the link in the share text', () => {
    const qs = [giveUp(newQuestion())]
    expect(shareText('mix~d1980', '2026-12-05', qs, base)).toMatch(
      /\nhttps:\/\/example\.test\/\?music=d1980$/,
    )
  })
  it('reads the music back from an opened link', () => {
    expect(musicFromLink('?music=d1980~grock')).toEqual({
      decades: [1980],
      genres: ['Rock'],
    })
    expect(musicFromLink('?date=2026-12-01&music=ghiphop')?.genres).toEqual([
      'Hip-Hop',
    ])
    // Round trip for every board shareUrl writes.
    for (const b of ['mix~d1980.1990~gpop.rock', 'lyric~d2000'] as const) {
      const search = new URL(shareUrl(base, b)).search
      expect(musicFromLink(search)).toEqual(parseBoard(b)?.filter)
    }
  })
  it('ignores a link with no music, junk, or not exactly canonical', () => {
    expect(musicFromLink('')).toBeNull()
    expect(musicFromLink('?date=2026-12-01')).toBeNull()
    expect(musicFromLink('?music=')).toBeNull()
    expect(musicFromLink('?music=deep')).toBeNull()
    expect(musicFromLink('?music=gnope')).toBeNull()
    expect(musicFromLink('?music=d1990.1980')).toBeNull()
    expect(musicFromLink('?music=grock~d1980')).toBeNull()
    expect(musicFromLink('?music=' + 'd1980.'.repeat(100))).toBeNull()
  })
  it('drops the music from the address once read, keeping the rest', () => {
    expect(musicLinkSearch('?music=d1980')).toBe('')
    expect(musicLinkSearch('?date=2026-12-01&music=d1980')).toBe(
      '?date=2026-12-01',
    )
    expect(musicLinkSearch('?date=2026-12-01')).toBe('?date=2026-12-01')
    // Without music the address is left exactly as it was.
    expect(musicLinkSearch('?debug')).toBe('?debug')
  })
})
