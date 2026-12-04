import { describe, expect, it } from 'vitest'
import { albumFile, albumLookups } from './lookups.mjs'
import { lookupUrl, trimLookup } from './charts.mjs'
import { albumTracks } from './catalog.mjs'
import { createFetcher } from './fetcher.mjs'

/** An album as iTunes answers a lookup of it: the collection, then tracks. */
const rows = (collectionId, tracks = 6, trackCount = tracks) => [
  { wrapperType: 'collection', collectionId, trackCount, trackViewUrl: 'bulk' },
  ...Array.from({ length: tracks }, (_, i) => ({
    wrapperType: 'track',
    kind: 'song',
    collectionId,
    trackId: collectionId * 1000 + i,
    trackName: `Song ${i + 1}`,
    discNumber: 1 + Math.floor(i / 20),
    trackNumber: (i % 20) + 1,
    trackTimeMillis: 180_000 + i,
    previewUrl: `https://audio.test/${collectionId}/${i}.m4a`,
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
    get: async (file, url, { trim, keep, retry } = {}) => {
      if (file !== null && store.has(file) && (!keep || keep(store.get(file))))
        return { data: store.get(file), cached: true }
      asked.push(url)
      const data = answers[url]
      if (data === undefined) return { pending: 'HTTP 403' }
      // As the fetcher: a come-back-later that never came good.
      if (retry?.(data)) return { pending: retry(data) }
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

  it('asks alone for an album whose batched rows are not as many as its own count, or near the cap', async () => {
    const itunes = fake(
      {},
      {
        // 8 has 9 of its 12 tracks; 9 has all 185 — too near 200 to trust.
        [lookupUrl([7, 8, 9])]: answer(rows(7), rows(8, 9, 12), rows(9, 185)),
        [lookupUrl([8])]: answer(rows(8, 12)),
        [lookupUrl([9])]: answer(rows(9, 185)),
      },
    )
    const got = await albumLookups(itunes, [7, 8, 9])
    expect(itunes.asked).toEqual([
      lookupUrl([7, 8, 9]),
      lookupUrl([8]),
      lookupUrl([9]),
    ])
    expect(got.get(8)).toHaveLength(13)
    expect(itunes.store.get(albumFile(8))).toEqual(kept(8, 12))
    expect(itunes.store.get(albumFile(9))).toEqual(kept(9, 185))
  })

  it('leaves out an album that came back empty — for the caller to find out why — and never caches it', async () => {
    const empty = { resultCount: 0, results: [] }
    // Alone, after the batch lacked it.
    const alone = fake(
      {},
      { [lookupUrl([7, 8])]: answer(rows(7)), [lookupUrl([8])]: empty },
    )
    expect([...(await albumLookups(alone, [7, 8])).keys()]).toEqual([7])
    expect(alone.store.has(albumFile(8))).toBe(false)
    // The whole batch empty: each is asked alone before anything is made of it.
    const batch = fake(
      {},
      {
        [lookupUrl([7, 8])]: empty,
        [lookupUrl([7])]: empty,
        [lookupUrl([8])]: answer(rows(8)),
      },
    )
    expect([...(await albumLookups(batch, [7, 8])).keys()]).toEqual([8])
    expect(batch.asked).toEqual([
      lookupUrl([7, 8]),
      lookupUrl([7]),
      lookupUrl([8]),
    ])
    // Nor an answer of the wrong shape.
    const odd = fake({}, { [lookupUrl([7])]: { results: { a: 1 } } })
    expect((await albumLookups(odd, [7])).size).toBe(0)
    expect(odd.store.size).toBe(0)
  })

  it('takes an album that came back without its tracks for an empty answer, not for an album of none', async () => {
    // The collection row says eight tracks and none came with it.
    const bare = answer(rows(8, 0, 8))
    const itunes = fake(
      {},
      {
        [lookupUrl([7, 8])]: answer(rows(7), rows(8, 0, 8)),
        [lookupUrl([8])]: bare,
      },
    )
    expect([...(await albumLookups(itunes, [7, 8])).keys()]).toEqual([7])
    // Not in the cache the build shares — and not believed if it is there.
    expect(itunes.store.has(albumFile(8))).toBe(false)
    const cached = fake(
      { [albumFile(8)]: trimLookup(bare) },
      { [lookupUrl([8])]: answer(rows(8)) },
    )
    expect((await albumLookups(cached, [8])).get(8)).toHaveLength(7)
  })

  it('does not believe an empty album in the cache either', async () => {
    const itunes = fake(
      { [albumFile(7)]: { resultCount: 0, results: [] }, [albumFile(8)]: null },
      { [lookupUrl([7, 8])]: answer(rows(7), rows(8)) },
    )
    expect([
      ...(await albumLookups(itunes, [7, 8], { cacheOnly: true })).keys(),
    ]).toEqual([])
    const got = await albumLookups(itunes, [7, 8])
    expect(got.get(7)).toHaveLength(7)
    expect(itunes.store.get(albumFile(8))).toEqual(kept(8))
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

  it("leaves the build a cache file its albumTracks reads as it would its own lookup's", async () => {
    // The real fetcher over a file system in a Map: what is compared is the
    // FILE, parsed as scripts/build-catalog.mjs parses it. A long album (45
    // tracks over three discs — the build's albumTracks keeps 40) and a
    // short one come batched; the long one's single lookup, untrimmed, is
    // what the build would have fetched for itself.
    const files = new Map()
    const fs = {
      readFile: async (p) => {
        if (!files.has(p)) throw new Error('ENOENT')
        return files.get(p)
      },
      writeFile: async (p, text) => void files.set(p, text),
      rename: async (from, to) => {
        files.set(to, files.get(from))
        files.delete(from)
      },
      mkdir: async () => {},
      rm: async (p) => void files.delete(p),
    }
    const single = answer(rows(8, 45))
    const batched = answer(rows(7), rows(8, 45))
    const urls = []
    const itunes = createFetcher({
      fetch: async (url) => {
        urls.push(url)
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => JSON.stringify(batched),
        }
      },
      sleep: async () => {},
      now: () => 0,
      fs,
      dir: '/raw',
      policy: {
        gapMs: 0,
        attempts: 1,
        blockedAfter: 9,
        baseDelayMs: 1,
        maxDelayMs: 1,
        timeoutMs: 1000,
      },
    })
    await albumLookups(itunes, [7, 8])
    expect(urls).toEqual([lookupUrl([7, 8])])
    const file = JSON.parse(files.get('/raw/itunes/album-8.json'))
    const fromFile = albumTracks(file.results)
    const fromBuild = albumTracks(single.results)
    expect(fromBuild).toHaveLength(40)
    // Every field the build reads of a track (build-catalog.mjs), in order.
    const read = (t) => ({
      id: t.trackId,
      name: t.name,
      preview: t.previewUrl,
      ms: t.trackTimeMillis,
      disc: t.discNumber,
      no: t.trackNumber,
    })
    expect(fromFile.map(read)).toEqual(fromBuild.map(read))
    // And the file is the one a lookup of that album alone would have left.
    expect(file).toEqual(trimLookup(single))
  })
})
