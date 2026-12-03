import { describe, expect, it } from 'vitest'
import { albumFile, albumLookups } from './lookups.mjs'
import { lookupUrl, trimLookup } from './charts.mjs'

/** An album as iTunes answers a lookup of it: the collection, then tracks. */
const rows = (collectionId, tracks = 6) => [
  { wrapperType: 'collection', collectionId, trackViewUrl: 'bulk' },
  ...Array.from({ length: tracks }, (_, i) => ({
    wrapperType: 'track',
    kind: 'song',
    collectionId,
    trackName: `Song ${i + 1}`,
    trackViewUrl: 'bulk',
  })),
]
const answer = (...albums) => ({
  resultCount: albums.flat().length,
  results: albums.flat(),
})
const kept = (collectionId, tracks) =>
  trimLookup(answer(rows(collectionId, tracks)))

/** A stand-in for the fetcher: a cache in a Map and scripted answers by URL. */
function fake(cache = {}, answers = {}) {
  const store = new Map(Object.entries(cache))
  const asked = []
  return {
    store,
    asked,
    peek: async (file) => store.get(file),
    put: async (file, data) => void store.set(file, data),
    get: async (file, url, { trim, keep } = {}) => {
      if (file !== null && store.has(file))
        return { data: store.get(file), cached: true }
      asked.push(url)
      const data = answers[url]
      if (data === undefined) return { pending: 'HTTP 403' }
      const out = trim ? trim(data) : data
      if (file !== null && (!keep || keep(data))) store.set(file, out)
      return { data: out, cached: false }
    },
  }
}

describe('albumLookups', () => {
  it('asks for several albums in one call and caches each on its own, trimmed', async () => {
    const itunes = fake(
      {},
      { [lookupUrl([7, 8, 9])]: answer(rows(7), rows(8), rows(9)) },
    )
    const got = await albumLookups(itunes, [7, 8, 9])
    expect(itunes.asked).toEqual([lookupUrl([7, 8, 9])])
    expect(got.get(8)).toEqual(kept(8).results)
    // Exactly the file a lookup of that album alone leaves.
    expect(itunes.store.get(albumFile(8))).toEqual(kept(8))
    expect(albumFile(8)).toBe('itunes/album-8.json')
    expect([...itunes.store.keys()].sort()).toEqual([7, 8, 9].map(albumFile))
  })

  it('asks only for what the cache lacks, and for one album by the plain URL', async () => {
    const itunes = fake(
      { [albumFile(7)]: kept(7), [albumFile(9)]: kept(9) },
      { [lookupUrl([8])]: answer(rows(8)) },
    )
    const got = await albumLookups(itunes, [7, 8, 9])
    expect(itunes.asked).toEqual([lookupUrl([8])])
    expect([...got.keys()]).toEqual([7, 9, 8])
    expect(itunes.store.get(albumFile(8))).toEqual(kept(8))
  })

  it('makes no call at all when everything is cached, or when told not to', async () => {
    const itunes = fake({ [albumFile(7)]: kept(7) })
    expect((await albumLookups(itunes, [7])).get(7)).toEqual(kept(7).results)
    const some = await albumLookups(itunes, [7, 8], { cacheOnly: true })
    expect([...some.keys()]).toEqual([7])
    expect(itunes.asked).toEqual([])
  })

  it('asks alone for an album the batched answer lacks or cuts off', async () => {
    const itunes = fake(
      {},
      {
        // 8 is missing; 9 comes back at the cap.
        [lookupUrl([7, 8, 9])]: answer(rows(7), rows(9, 200)),
        [lookupUrl([8])]: answer(rows(8)),
        [lookupUrl([9])]: answer(rows(9, 30)),
      },
    )
    const got = await albumLookups(itunes, [7, 8, 9])
    expect(itunes.asked).toEqual([
      lookupUrl([7, 8, 9]),
      lookupUrl([8]),
      lookupUrl([9]),
    ])
    expect(got.get(8)).toHaveLength(7)
    expect(got.get(9)).toHaveLength(31)
  })

  it('only then takes an album for absent — and does not cache that', async () => {
    const itunes = fake(
      {},
      {
        [lookupUrl([7, 8])]: answer(rows(7)),
        [lookupUrl([8])]: { resultCount: 0, results: [] },
      },
    )
    const got = await albumLookups(itunes, [7, 8])
    expect(got.get(8)).toEqual([])
    expect(itunes.store.has(albumFile(8))).toBe(false)
  })

  it('is pending when a call could not be made, keeping what it got', async () => {
    const refusedBatch = fake()
    expect(await albumLookups(refusedBatch, [7, 8])).toEqual({
      pending: 'HTTP 403',
    })
    const refusedSingle = fake({}, { [lookupUrl([7, 8])]: answer(rows(7)) })
    expect(await albumLookups(refusedSingle, [7, 8])).toEqual({
      pending: 'HTTP 403',
    })
    expect(refusedSingle.store.has(albumFile(7))).toBe(true)
  })

  it('counts one question however it was answered', async () => {
    const count = { lookups: 0 }
    const itunes = fake(
      { [albumFile(7)]: kept(7) },
      { [lookupUrl([8, 9])]: answer(rows(8), rows(9)) },
    )
    await albumLookups(itunes, [7], { count })
    expect(count.lookups).toBe(0)
    await albumLookups(itunes, [7, 8, 9], { count })
    expect(count.lookups).toBe(1)
  })
})
