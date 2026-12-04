import { describe, expect, it } from 'vitest'
import { canSetVolume } from './audio'

const desktop = { platform: 'MacIntel', maxTouchPoints: 0 }

describe('canSetVolume', () => {
  it('is true where a volume that is set can be read back', () => {
    expect(canSetVolume(() => ({ volume: 1 }), desktop)).toBe(true)
    expect(
      canSetVolume(() => ({ volume: 1 }), {
        platform: 'Linux armv8l',
        maxTouchPoints: 5,
      }),
    ).toBe(true)
  })

  it('is false where the volume stays at 1 whatever is set (Safari on iOS)', () => {
    const ios = {
      get volume() {
        return 1
      },
      set volume(_v: number) {
        // iOS ignores it: only the hardware buttons change the volume.
      },
    }
    expect(canSetVolume(() => ios, desktop)).toBe(false)
  })

  it('is false on iPhone and iPad even where the volume reads back (issue #29)', () => {
    // Newer iOS keeps the number it was given but still plays at full
    // volume, so the read-back alone let a dead slider through.
    const remembers = () => ({ volume: 1 })
    expect(
      canSetVolume(remembers, { platform: 'iPhone', maxTouchPoints: 5 }),
    ).toBe(false)
    expect(
      canSetVolume(remembers, { platform: 'iPad', maxTouchPoints: 5 }),
    ).toBe(false)
    expect(
      canSetVolume(remembers, { platform: 'iPod touch', maxTouchPoints: 5 }),
    ).toBe(false)
    // iPadOS asks for the desktop site: a "Mac" with a touch screen.
    expect(
      canSetVolume(remembers, { platform: 'MacIntel', maxTouchPoints: 5 }),
    ).toBe(false)
  })

  it('falls back to the read-back where the platform fields are missing', () => {
    expect(canSetVolume(() => ({ volume: 1 }), {})).toBe(true)
  })

  it('is false where setting it throws, or there is no audio at all', () => {
    const locked = {
      get volume() {
        return 1
      },
      set volume(_v: number) {
        throw new Error('not allowed')
      },
    }
    expect(canSetVolume(() => locked, desktop)).toBe(false)
    expect(
      canSetVolume(() => {
        throw new Error('Audio is not defined')
      }, desktop),
    ).toBe(false)
  })
})
