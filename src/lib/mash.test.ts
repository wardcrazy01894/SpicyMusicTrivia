import { describe, expect, it } from 'vitest'
import { buildIndex } from './catalog'
import {
  MASH_REASONS,
  MASH_SCOLDS,
  isMashAnswer,
  mashReason,
  mashScold,
  pickPair,
} from './mash'
import { makeCatalog } from '../test/fixture'

const ix = buildIndex(makeCatalog(10, 5))

describe('DJ OAF', () => {
  it('the answer is always yes', () => {
    expect(isMashAnswer('yes')).toBe(true)
    expect(isMashAnswer('no')).toBe(false)
  })
  it('deals two playable songs by two different artists', () => {
    for (let i = 0; i < 200; i++) {
      const [a, b] = pickPair(ix)
      expect(a.artist.id).not.toBe(b.artist.id)
      expect(a.song.p && b.song.p).toBeTruthy()
    }
  })
  it('reaches for a house favourite when the dice say so', () => {
    const c = makeCatalog(10, 5)
    c.artists[3].n = 'Luke Combs'
    const hit = c.songs.find((s) => s.al === c.albums[6].id)!
    hit.n = 'Hurricane'
    c.albums[6].tr[c.albums[6].h[0]] = 'Hurricane'
    const x = buildIndex(c)
    expect(pickPair(x, () => 0)[0].song.n).toBe('Hurricane')
    // High roll: no favourite forced.
    expect(pickPair(x, () => 0.99)[0].song.n).not.toBe('Hurricane')
  })
  it('never plays a song without a clip, and needs two songs', () => {
    const c = makeCatalog(3, 3)
    for (const s of c.songs.slice(2)) delete s.p
    const x = buildIndex(c)
    for (let i = 0; i < 30; i++)
      for (const d of pickPair(x)) expect(d.song.p).toBeTruthy()
    const one = makeCatalog(1, 1)
    one.songs.length = 1
    expect(() => pickPair(buildIndex(one))).toThrow(/two songs/)
  })
  it('always has a reason, and a scolding for a no', () => {
    expect(MASH_REASONS).toContain(mashReason())
    expect(MASH_SCOLDS).toContain(mashScold(() => 1))
  })
})
