import { describe, expect, it } from 'vitest'
import { canSetVolume } from './audio'

describe('canSetVolume', () => {
  it('is true where a volume that is set can be read back', () => {
    expect(canSetVolume(() => ({ volume: 1 }))).toBe(true)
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
    expect(canSetVolume(() => ios)).toBe(false)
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
    expect(canSetVolume(() => locked)).toBe(false)
    expect(
      canSetVolume(() => {
        throw new Error('Audio is not defined')
      }),
    ).toBe(false)
  })
})
