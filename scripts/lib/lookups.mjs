/**
 * Album lookups for scripts/seed-from-charts.mjs: several albums in one
 * iTunes call, each cached on its own. Takes the fetcher (fetcher.mjs) it
 * should ask through — tested in lookups.test.mjs with a stand-in.
 */
import { lookupUrl, rowsOf, splitLookup, trimLookup } from './charts.mjs'

/** An album's cache file under data/raw/ — the build's own (build-catalog). */
export const albumFile = (id) => `itunes/album-${id}.json`

/**
 * An answer with nothing in it is not kept, and not believed if it is in
 * the cache: iTunes gives those when it throttles.
 */
export const notEmpty = (data) => rowsOf(data).length > 0

/**
 * For the fetcher's `retry`: an empty answer to a question that cannot have
 * one — the lookup of an album or an artist whose id a search just gave —
 * is a refusal: waited out, asked again, and pending if it stays empty.
 */
export const emptyAnswer = (data) => !notEmpty(data) && 'an empty answer'

/**
 * Albums' iTunes records: Map(id → rows), or `{ pending: why }`.
 *
 * What the cache has is not asked for (`cacheOnly`: and nothing else is
 * either — the Map then holds only what was cached). The rest go in ONE
 * call, and each album is then cached as if it had been asked for alone:
 * the same file name and the same trimmed contents, so the build and later
 * runs find it. An album a batched answer lacks, cuts off or may have cut
 * off (splitLookup) is asked for alone before anything is made of it. An
 * album never comes back empty: that is pending. One request at a time,
 * always.
 *
 * `count.lookups` is raised once per call answered (a batch counts one).
 */
export async function albumLookups(
  itunes,
  ids,
  { cacheOnly = false, count } = {},
) {
  const out = new Map()
  let need = []
  for (const id of ids) {
    const have = await itunes.peek(albumFile(id))
    if (have !== undefined && notEmpty(have)) out.set(id, rowsOf(have))
    else need.push(id)
  }
  if (!need.length || cacheOnly) return out
  if (need.length > 1) {
    const got = await itunes.get(null, lookupUrl(need), { retry: emptyAnswer })
    if (got.pending) return { pending: got.pending }
    if (count) count.lookups++
    const split = splitLookup(rowsOf(got.data), need)
    for (const id of need) {
      const rows = split.get(id)
      if (!rows) continue
      const data = trimLookup({ resultCount: rows.length, results: rows })
      await itunes.put(albumFile(id), data)
      out.set(id, data.results)
    }
    need = need.filter((id) => !out.has(id))
  }
  for (const id of need) {
    const got = await itunes.get(albumFile(id), lookupUrl([id]), {
      trim: trimLookup,
      keep: notEmpty,
      retry: emptyAnswer,
    })
    if (got.pending) return { pending: got.pending }
    if (count && !got.cached) count.lookups++
    out.set(id, rowsOf(got.data))
  }
  return out
}
