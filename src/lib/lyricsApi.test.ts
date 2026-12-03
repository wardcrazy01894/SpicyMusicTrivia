import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LRCLIB_URL, clearLyricsCache, fetchLyrics } from './lyricsApi'

const ok = (body: unknown, status = 200) =>
  vi.fn(
    async () => new Response(JSON.stringify(body), { status }),
  ) as unknown as typeof fetch

beforeEach(() => {
  clearLyricsCache()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('fetchLyrics', () => {
  it('reads plainLyrics from the LRCLIB record, once per session', async () => {
    const f = ok({ plainLyrics: 'la la la' })
    expect(await fetchLyrics(42, f)).toBe('la la la')
    expect(await fetchLyrics(42, f)).toBe('la la la')
    expect(f).toHaveBeenCalledTimes(1)
    expect(f).toHaveBeenCalledWith(LRCLIB_URL + '42')
  })
  it('rejects on an HTTP error or an empty record, and tries again next time', async () => {
    await expect(fetchLyrics(1, ok({}, 404))).rejects.toThrow('HTTP 404')
    await expect(fetchLyrics(1, ok({ plainLyrics: '  ' }))).rejects.toThrow()
    expect(await fetchLyrics(1, ok({ plainLyrics: 'now it works' }))).toBe(
      'now it works',
    )
  })
  it('rejects when the network fails', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('offline')
    }) as unknown as typeof fetch
    await expect(fetchLyrics(7, down)).rejects.toThrow('offline')
  })
})
