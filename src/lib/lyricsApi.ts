/**
 * Fetching a song's lyrics from LRCLIB at play time. The repo and the built
 * site hold no lyric text — only LRCLIB record ids (Song.ly). A fetched
 * record is kept in memory for the session, so going back to a question (or
 * asking the same song in two modes) does not ask again.
 */
import { log } from './log'

export const LRCLIB_URL = 'https://lrclib.net/api/get/'

const cache = new Map<number, Promise<string>>()

/** The plain lyrics of an LRCLIB record. Rejects when they can't be had. */
export function fetchLyrics(
  id: number,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  let hit = cache.get(id)
  if (!hit) {
    hit = fetchImpl(LRCLIB_URL + id)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = (await res.json()) as { plainLyrics?: unknown }
        if (typeof data.plainLyrics !== 'string' || !data.plainLyrics.trim())
          throw new Error('no lyrics in record')
        return data.plainLyrics
      })
      .catch((e) => {
        // A failure is not remembered: "Try again" must really try again.
        cache.delete(id)
        log.warn('lyrics', 'fetch failed', { id, error: String(e) })
        throw e
      })
    cache.set(id, hit)
  }
  return hit
}

/** Tests only. */
export function clearLyricsCache(): void {
  cache.clear()
}
