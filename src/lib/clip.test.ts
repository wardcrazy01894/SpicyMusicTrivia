import { describe, expect, it } from 'vitest'
import { CLIP_STALL_MS, clipTrouble, scrubTime, startAt } from './clip'

describe('clipTrouble', () => {
  it('says a stalled clip is on Apple’s side, not the player’s', () => {
    const text = clipTrouble('stall', true)
    expect(text).toMatch(/Apple’s song previews aren’t responding/)
    expect(text).toMatch(/not something you did/)
    expect(text).toMatch(/tap the record to try again/i)
  })

  it('says a clip that will not load at all is on Apple’s side too', () => {
    const text = clipTrouble('gone', true)
    expect(text).toMatch(/won’t load from Apple/)
    expect(text).toMatch(/not something you did/)
    expect(text).toMatch(/still counts with the hints/)
  })

  it('tells an offline player to reconnect instead of blaming Apple', () => {
    for (const why of ['stall', 'gone'] as const) {
      const text = clipTrouble(why, false)
      expect(text).toMatch(/offline/)
      expect(text).not.toMatch(/Apple/)
    }
  })

  it('speaks up within 3 seconds: any longer and it looks broken', () => {
    expect(CLIP_STALL_MS).toBeGreaterThan(0)
    expect(CLIP_STALL_MS).toBeLessThanOrEqual(3000)
  })
})

describe('scrubTime', () => {
  it('maps a point along the bar to a second of the 30-second preview', () => {
    expect(scrubTime(0, 30, 30)).toBe(0)
    expect(scrubTime(0.5, 30, 30)).toBe(15)
    expect(scrubTime(1, 30, 30)).toBe(30)
  })

  it('never lets the needle past what the stage allows', () => {
    expect(scrubTime(0.5, 6, 30)).toBe(6)
    expect(scrubTime(1, 2, 30)).toBe(2)
    expect(scrubTime(0.1, 6, 30)).toBe(3)
  })

  it('keeps a drag off either end of the bar on the record', () => {
    expect(scrubTime(-0.4, 6, 30)).toBe(0)
    expect(scrubTime(7, 6, 30)).toBe(6)
    expect(scrubTime(Number.NaN, 6, 30)).toBe(0)
  })
})

describe('startAt', () => {
  it('plays from the start when the needle was not moved', () => {
    expect(startAt(null, 6)).toBe(0)
  })

  it('plays from where the needle was dragged to', () => {
    expect(startAt(4, 15)).toBe(4)
    expect(startAt(0, 15)).toBe(0)
  })

  it('starts over when the needle sits at the end: nothing is left to hear', () => {
    expect(startAt(6, 6)).toBe(0)
    expect(startAt(5.9, 6)).toBe(0)
    // The next stage opens more of the song after it.
    expect(startAt(6, 15)).toBe(6)
  })
})
