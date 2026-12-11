import { describe, expect, it } from 'vitest'
import { parseBoard } from './board'
import { giveUp, guess, newQuestion, takeHint } from './game'
import {
  linkLessSearch,
  marks,
  readLink,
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
        'https://example.test/?play=mix',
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

describe('share link: straight into the same daily', () => {
  const base = 'https://example.test/'
  it('names the board it was: the game, its music, or Deep Cuts', () => {
    expect(shareUrl(base, 'mix')).toBe('https://example.test/?play=mix')
    expect(shareUrl(base, 'clip~d1980~grock')).toBe(
      'https://example.test/?play=clip~d1980~grock',
    )
    expect(shareUrl(base, 'mix~d1980.1990~gpop.rock')).toBe(
      'https://example.test/?play=mix~d1980.1990~gpop.rock',
    )
    expect(shareUrl(base, 'clip~deep')).toBe(
      'https://example.test/?play=clip~deep',
    )
  })
  it('puts the link in the share text', () => {
    const qs = [giveUp(newQuestion())]
    expect(shareText('lyric~d1980', '2026-12-05', qs, base)).toMatch(
      /\nhttps:\/\/example\.test\/\?play=lyric~d1980$/,
    )
  })
  it('reads the board back from an opened link', () => {
    expect(readLink('?play=clip~d1980~grock')).toEqual({
      mode: 'clip',
      filter: { decades: [1980], genres: ['Rock'] },
    })
    expect(readLink('?date=2026-12-01&play=tracks')).toEqual({
      mode: 'tracks',
      filter: { decades: [], genres: [] },
    })
    expect(readLink('?play=finish~deep')).toEqual({
      mode: 'finish',
      filter: { decades: [], genres: [] },
      deep: true,
    })
    // Round trip for every board shareUrl writes.
    for (const b of [
      'mix~d1980.1990~gpop.rock',
      'lyric~d2000',
      'spin',
    ] as const) {
      const { mode, filter, deep } = readLink(
        new URL(shareUrl(base, b)).search,
      )!
      expect({ mode, filter, ...(deep ? { deep } : {}) }).toEqual(parseBoard(b))
    }
  })
  it('a filtered Deep Cuts link carries its music', () => {
    expect(shareUrl('https://example.test/', 'clip~deep~d1980~grock')).toBe(
      'https://example.test/?play=clip~deep~d1980~grock',
    )
    expect(readLink('?play=clip~deep~d1980~grock')).toEqual({
      mode: 'clip',
      filter: { decades: [1980], genres: ['Rock'] },
      deep: true,
    })
  })
  it('still reads the music-only links shared before (no game: home screen)', () => {
    expect(readLink('?music=d1980~grock')).toEqual({
      filter: { decades: [1980], genres: ['Rock'] },
    })
    expect(readLink('?music=deep')).toBeNull()
    expect(readLink('?music=deep~d1980')).toBeNull()
  })
  it('ignores a link with nothing, junk, or not exactly canonical', () => {
    expect(readLink('')).toBeNull()
    expect(readLink('?date=2026-12-01')).toBeNull()
    expect(readLink('?play=')).toBeNull()
    expect(readLink('?play=nope')).toBeNull()
    expect(readLink('?play=mix~gnope')).toBeNull()
    expect(readLink('?play=mix~d1990.1980')).toBeNull()
    expect(readLink('?play=mix~d1980~deep')).toBeNull()
    expect(readLink('?play=mix~' + 'd1980.'.repeat(100))).toBeNull()
    expect(readLink('?music=')).toBeNull()
    expect(readLink('?music=gnope')).toBeNull()
  })
  it('drops the link from the address once read, keeping the rest', () => {
    expect(linkLessSearch('?play=mix~d1980')).toBe('')
    expect(linkLessSearch('?music=d1980')).toBe('')
    expect(linkLessSearch('?date=2026-12-01&play=clip')).toBe(
      '?date=2026-12-01',
    )
    expect(linkLessSearch('?date=2026-12-01')).toBe('?date=2026-12-01')
    // Without a link the address is left exactly as it was.
    expect(linkLessSearch('?debug')).toBe('?debug')
  })
})
