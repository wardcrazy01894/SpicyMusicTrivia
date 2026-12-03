import { describe, expect, it } from 'vitest'
import { buildIndex } from './catalog'
import { freePool, nextFreeItem } from './freeplay'
import { makeCatalog } from '../test/fixture'

const ix = buildIndex(makeCatalog(10, 5))

describe('free play', () => {
  it('draws from every tier, and from every kind for the Mixtape', () => {
    expect(new Set(freePool(ix, 'tracks').map((i) => i.tier))).toEqual(
      new Set(['easy', 'medium', 'hard']),
    )
    expect(new Set(freePool(ix, 'mix').map((i) => i.kind)).size).toBe(5)
    expect(freePool(ix, 'mix')).toHaveLength(20 * 2 + 60 * 3)
  })
  it('never repeats a recent question while the pool lasts', () => {
    const seen: string[] = []
    for (let i = 0; i < 20; i++) {
      const it = nextFreeItem(ix, 'tracks', seen, () => 0)
      expect(seen).not.toContain(it.key)
      seen.push(it.key)
    }
    // Pool exhausted: the oldest comes back rather than nothing.
    expect(nextFreeItem(ix, 'tracks', seen, () => 0).key).toBe(seen[0])
  })
  it('survives rand() returning 1', () => {
    expect(nextFreeItem(ix, 'clip', [], () => 1)).toBeDefined()
  })
})
