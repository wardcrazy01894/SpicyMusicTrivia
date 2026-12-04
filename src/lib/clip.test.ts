import { describe, expect, it } from 'vitest'
import { CLIP_STALL_MS, clipTrouble } from './clip'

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
