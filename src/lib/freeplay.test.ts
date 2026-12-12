import { describe, expect, it } from 'vitest'
import { buildIndex } from './catalog'
import { decadeLabel, decades, freePool, nextFreeItem } from './freeplay'
import { makeCatalog } from '../test/fixture'

const ix = buildIndex(makeCatalog(10, 5))

describe('free play', () => {
  it('draws from every tier, and from every kind for the Mixtape', () => {
    expect(new Set(freePool(ix, 'tracks').map((i) => i.tier))).toEqual(
      new Set(['easy', 'medium', 'hard']),
    )
    expect(new Set(freePool(ix, 'mix').map((i) => i.kind)).size).toBe(7)
    expect(freePool(ix, 'mix')).toHaveLength(20 * 3 + 60 * 4)
    // The decade games keep to their five.
    expect(new Set(freePool(ix, 'spin').map((i) => i.kind)).size).toBe(5)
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

describe('crates and eras', () => {
  it('narrows the pool, and ignores a filter nothing passes', () => {
    const era = ix.pools.tracks[0].era
    for (let i = 0; i < 20; i++)
      expect(
        nextFreeItem(ix, 'mix', [], Math.random, (it) => it.era === era).era,
      ).toBe(era)
    expect(
      nextFreeItem(
        ix,
        'mix',
        [],
        () => 0,
        () => false,
      ),
    ).toBeDefined()
  })
  it('lists the decades that have enough albums, and labels them', () => {
    const c = makeCatalog(30, 20)
    c.albums.forEach((al, i) => (al.y = i < 25 ? 1985 : i < 50 ? 2003 : 1971))
    expect(decades(buildIndex(c))).toEqual([1970, 1980, 2000])
    expect(decades(buildIndex(c), 11)).toEqual([1980, 2000])
    // A songs-only record is no album: it does not count toward a crate.
    c.albums.forEach((al, i) => {
      if (i >= 50) al.so = 1
    })
    expect(decades(buildIndex(c))).toEqual([1980, 2000])
    expect([1960, 1990, 2000, 2020].map(decadeLabel)).toEqual([
      '60s',
      '90s',
      '2000s',
      '2020s',
    ])
  })
})
