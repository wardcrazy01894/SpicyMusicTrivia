import { describe, expect, it } from 'vitest'
import {
  ITUNES_POLICY,
  MAX_RETRY_AFTER_MS,
  backoffMs,
  createFetcher,
  retryAfterMs,
} from './fetcher.mjs'

/** A file system in a Map, with the calls the fetcher makes. */
function memoryFs(files = {}) {
  const store = new Map(Object.entries(files))
  return {
    store,
    readFile: async (p) => {
      if (!store.has(p))
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      return store.get(p)
    },
    writeFile: async (p, text) => void store.set(p, text),
    rename: async (from, to) => {
      store.set(to, store.get(from))
      store.delete(from)
    },
    mkdir: async () => {},
    rm: async (p) => void store.delete(p),
  }
}

const ok = (body) => ({
  ok: true,
  status: 200,
  headers: new Headers(),
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
})
const refused = (status, headers = {}) => ({
  ok: false,
  status,
  headers: new Headers(headers),
  text: async () => 'no',
})

const POLICY = {
  gapMs: 1000,
  attempts: 3,
  blockedAfter: 5,
  baseDelayMs: 10_000,
  maxDelayMs: 60_000,
  timeoutMs: 5000,
}

/** A fetcher on a fake clock: sleeping moves the clock, nothing waits. */
function harness(answers, options = {}) {
  const fs = options.fs ?? memoryFs()
  let clock = 1_000_000
  const sleeps = []
  const asked = []
  const fetcher = createFetcher({
    fetch: async (url, init) => {
      asked.push({ url, at: clock, init })
      const next = answers.shift()
      if (next === undefined) throw new Error('no answer scripted')
      if (next instanceof Error) throw next
      return typeof next === 'function' ? next() : next
    },
    sleep: async (ms) => {
      sleeps.push(ms)
      clock += ms
    },
    now: () => clock,
    fs,
    dir: '/raw',
    headers: { 'User-Agent': 'test' },
    policy: POLICY,
    ...options,
  })
  return { fetcher, fs, sleeps, asked, clock: () => clock }
}

describe('retryAfterMs', () => {
  it('reads seconds and an HTTP date, and nothing else', () => {
    expect(retryAfterMs('120', 0)).toBe(120_000)
    expect(
      retryAfterMs(
        'Wed, 21 Oct 2015 07:28:10 GMT',
        Date.UTC(2015, 9, 21, 7, 28, 0),
      ),
    ).toBe(10_000)
    expect(
      retryAfterMs(
        'Wed, 21 Oct 2015 07:28:00 GMT',
        Date.UTC(2015, 9, 21, 8, 0, 0),
      ),
    ).toBe(0)
    expect(retryAfterMs(null, 0)).toBe(null)
    expect(retryAfterMs('soon', 0)).toBe(null)
  })
})

describe('backoffMs', () => {
  it('doubles from the base and stops at the cap', () => {
    expect([1, 2, 3, 4, 5].map((n) => backoffMs(n, POLICY))).toEqual([
      10_000, 20_000, 40_000, 60_000, 60_000,
    ])
  })
  it('waits at least as long as the server asked, within reason', () => {
    expect(backoffMs(1, POLICY, 45_000)).toBe(45_000)
    expect(backoffMs(3, POLICY, 5_000)).toBe(40_000)
    expect(backoffMs(1, POLICY, 10 * MAX_RETRY_AFTER_MS)).toBe(
      MAX_RETRY_AFTER_MS,
    )
  })
  it('gives the real iTunes policy tens of minutes between late tries', () => {
    expect(backoffMs(1, ITUNES_POLICY)).toBe(30_000)
    expect(backoffMs(ITUNES_POLICY.blockedAfter, ITUNES_POLICY)).toBe(
      30 * 60_000,
    )
    expect(ITUNES_POLICY.blockedAfter).toBeGreaterThanOrEqual(10)
  })
})

describe('createFetcher', () => {
  it('fetches, caches, and answers from the cache after that', async () => {
    const { fetcher, fs, asked } = harness([ok({ a: 1 })])
    expect(await fetcher.get('x/a.json', 'https://h.test/a')).toEqual({
      data: { a: 1 },
      cached: false,
    })
    expect(await fetcher.get('x/a.json', 'https://h.test/a')).toEqual({
      data: { a: 1 },
      cached: true,
    })
    expect(asked).toHaveLength(1)
    expect(asked[0].init.headers).toEqual({ 'User-Agent': 'test' })
    expect(asked[0].init.signal).toBeInstanceOf(AbortSignal)
    expect([...fs.store.keys()]).toEqual(['/raw/x/a.json'])
    expect(fetcher.state.calls).toBe(1)
  })

  it('keeps a minimum gap between two calls', async () => {
    const { fetcher, asked } = harness([ok({}), ok({})])
    await fetcher.get('a.json', 'https://h.test/a')
    await fetcher.get('b.json', 'https://h.test/b')
    expect(asked[1].at - asked[0].at).toBe(POLICY.gapMs)
  })

  it('retries a refusal after backing off, honouring Retry-After', async () => {
    const { fetcher, sleeps } = harness([
      refused(429, { 'retry-after': '25' }),
      refused(403),
      ok({ a: 1 }),
    ])
    expect(await fetcher.get('a.json', 'https://h.test/a')).toEqual({
      data: { a: 1 },
      cached: false,
    })
    expect(sleeps).toEqual([25_000, 20_000])
    expect(fetcher.state.failures).toBe(0)
  })

  it('treats a body that is not JSON, or that drops, as a failed attempt', async () => {
    const dropped = {
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => {
        throw new TypeError('terminated')
      },
    }
    const { fetcher, fs } = harness(
      [ok('<html>busy</html>'), ok(''), dropped, ok('{"a":'), ok({ a: 2 })],
      { policy: { ...POLICY, attempts: 9, blockedAfter: 9 } },
    )
    expect((await fetcher.get('a.json', 'https://h.test/a')).data).toEqual({
      a: 2,
    })
    expect(fs.store.get('/raw/a.json')).toBe('{"a":2}')
  })

  it('treats a network error and a timeout as failed attempts', async () => {
    const timeout = Object.assign(new Error('aborted'), {
      name: 'TimeoutError',
    })
    const { fetcher } = harness([
      new Error('ECONNRESET'),
      timeout,
      ok({ a: 3 }),
    ])
    expect((await fetcher.get('a.json', 'https://h.test/a')).data).toEqual({
      a: 3,
    })
  })

  it('gives a URL up as pending after its attempts, and goes on', async () => {
    const { fetcher, fs } = harness([
      refused(403),
      refused(403),
      refused(403),
      ok({ b: 1 }),
    ])
    expect(await fetcher.get('a.json', 'https://h.test/a')).toEqual({
      pending: 'HTTP 403',
    })
    expect(fs.store.size).toBe(0)
    // The next call still waits out the back-off the failures earned.
    const before = fetcher.state.failures
    expect(before).toBe(3)
    expect((await fetcher.get('b.json', 'https://h.test/b')).data).toEqual({
      b: 1,
    })
    expect(fetcher.state.failures).toBe(0)
  })

  it('backs off across URLs: a second song does not start again at the base', async () => {
    const { fetcher, sleeps } = harness([
      refused(403),
      refused(403),
      refused(403),
      refused(403),
      ok({}),
    ])
    await fetcher.get('a.json', 'https://h.test/a')
    await fetcher.get('b.json', 'https://h.test/b')
    expect(sleeps).toEqual([10_000, 20_000, 40_000, 60_000])
  })

  it('calls a host blocked after many failures in a row and stops asking', async () => {
    const { fetcher, asked } = harness(
      [refused(403), refused(403), refused(403), refused(403), refused(403)],
      { fs: memoryFs({ '/raw/have.json': '{"kept":true}' }) },
    )
    await fetcher.get('a.json', 'https://h.test/a')
    const second = await fetcher.get('b.json', 'https://h.test/b')
    expect(second.pending).toMatch(/blocked/)
    expect(fetcher.state.blocked).toMatch(/h\.test.*HTTP 403/)
    // No more network; the cache still answers.
    expect((await fetcher.get('c.json', 'https://h.test/c')).pending).toMatch(
      /blocked/,
    )
    expect((await fetcher.get('have.json', 'https://h.test/d')).data).toEqual({
      kept: true,
    })
    expect(asked).toHaveLength(5)
  })

  it('retries an answer the caller calls a come-back-later', async () => {
    const { fetcher } = harness([
      ok({ error: { code: 'maxlag' } }),
      ok({ a: 1 }),
    ])
    const got = await fetcher.get('a.json', 'https://h.test/a', {
      retry: (d) => d?.error?.code === 'maxlag',
    })
    expect(got.data).toEqual({ a: 1 })
  })

  it('does not keep an answer the caller says is not final', async () => {
    const { fetcher, fs, asked } = harness([
      ok({ resultCount: 0 }),
      ok({ resultCount: 2 }),
    ])
    const keep = (d) => d.resultCount > 0
    expect(await fetcher.get('a.json', 'https://h.test/a', { keep })).toEqual({
      data: { resultCount: 0 },
      cached: false,
    })
    expect(fs.store.size).toBe(0)
    await fetcher.get('a.json', 'https://h.test/a', { keep })
    expect(asked).toHaveLength(2)
    expect(fs.store.size).toBe(1)
  })

  it('trims what it keeps, and returns the same thing fresh or cached', async () => {
    const { fetcher, fs } = harness([ok({ a: 1, bulk: 'x'.repeat(50) })])
    const trim = (d) => ({ a: d.a })
    expect(
      (await fetcher.get('a.json', 'https://h.test/a', { trim })).data,
    ).toEqual({ a: 1 })
    expect(fs.store.get('/raw/a.json')).toBe('{"a":1}')
  })

  it('writes through a temporary file, so a kill never leaves half a file', async () => {
    const fs = memoryFs()
    const writes = []
    const renames = []
    const write = fs.writeFile
    const rename = fs.rename
    fs.writeFile = async (p, t) => (writes.push(p), write(p, t))
    fs.rename = async (a, b) => (renames.push([a, b]), rename(a, b))
    const { fetcher } = harness([ok({ a: 1 })], { fs })
    await fetcher.get('x/a.json', 'https://h.test/a')
    expect(writes).toHaveLength(1)
    expect(writes[0]).not.toBe('/raw/x/a.json')
    expect(renames).toEqual([[writes[0], '/raw/x/a.json']])
  })

  it('treats a cache file that will not parse as a miss, and replaces it', async () => {
    const fs = memoryFs({ '/raw/a.json': '{"results":[{"trackNa' })
    const { fetcher } = harness([ok({ a: 1 })], { fs })
    expect(await fetcher.get('a.json', 'https://h.test/a')).toEqual({
      data: { a: 1 },
      cached: false,
    })
    expect(fs.store.get('/raw/a.json')).toBe('{"a":1}')
  })

  it('offline, answers from the cache only', async () => {
    const fs = memoryFs({ '/raw/a.json': '{"a":1}', '/raw/bad.json': '{' })
    const { fetcher, asked } = harness([], { fs, offline: true })
    expect((await fetcher.get('a.json', 'https://h.test/a')).data).toEqual({
      a: 1,
    })
    expect(await fetcher.get('b.json', 'https://h.test/b')).toEqual({
      pending: 'offline',
    })
    expect(await fetcher.get('bad.json', 'https://h.test/c')).toEqual({
      pending: 'offline',
    })
    expect(asked).toHaveLength(0)
  })

  it('stops at the call limit, and a cached answer costs no call', async () => {
    const fs = memoryFs({ '/raw/have.json': '{}' })
    const { fetcher } = harness([ok({})], { fs, maxCalls: 1 })
    await fetcher.get('have.json', 'https://h.test/h')
    await fetcher.get('a.json', 'https://h.test/a')
    expect(await fetcher.get('b.json', 'https://h.test/b')).toEqual({
      pending: 'call limit',
    })
  })

  it('with refresh, asks again once and then trusts what it just fetched', async () => {
    const fs = memoryFs({ '/raw/a.json': '{"old":true}' })
    const { fetcher, asked } = harness([ok({ fresh: true })], {
      fs,
      refresh: true,
    })
    expect((await fetcher.get('a.json', 'https://h.test/a')).data).toEqual({
      fresh: true,
    })
    expect((await fetcher.get('a.json', 'https://h.test/a')).data).toEqual({
      fresh: true,
    })
    expect(asked).toHaveLength(1)
  })

  it('fetches without a cache file when there is none to name', async () => {
    const { fetcher, fs } = harness([ok({ a: 1 }), ok({ a: 2 })])
    expect(await fetcher.get(null, 'https://h.test/a')).toEqual({
      data: { a: 1 },
      cached: false,
    })
    expect((await fetcher.get(null, 'https://h.test/a')).data).toEqual({ a: 2 })
    expect(fs.store.size).toBe(0)
    expect(fetcher.state.calls).toBe(2)
  })

  it('peeks into the cache and puts into it, atomically, without a call', async () => {
    const fs = memoryFs({ '/raw/bad.json': '{"cut' })
    const { fetcher, asked } = harness([], { fs })
    expect(await fetcher.peek('a.json')).toBeUndefined()
    expect(await fetcher.peek('bad.json')).toBeUndefined()
    await fetcher.put('a.json', { a: 1 })
    expect(await fetcher.peek('a.json')).toEqual({ a: 1 })
    expect([...fs.store.keys()].sort()).toEqual([
      '/raw/a.json',
      '/raw/bad.json',
    ])
    expect(asked).toHaveLength(0)
  })

  it('names the reason a caller gives for a come-back-later, and gives up on it', async () => {
    const empty = { resultCount: 0, results: [] }
    const { fetcher, fs, sleeps } = harness([ok(empty), ok(empty), ok(empty)])
    const got = await fetcher.get('a.json', 'https://h.test/a', {
      retry: (d) => d.resultCount === 0 && 'an empty answer',
    })
    expect(got).toEqual({ pending: 'an empty answer' })
    // Waited out like any refusal, and counted as one.
    expect(sleeps).toEqual([10_000, 20_000])
    expect(fetcher.state.failures).toBe(3)
    expect(fs.store.size).toBe(0)
  })

  it('does not take an answer it will not keep as proof the host is well', async () => {
    const { fetcher } = harness([
      refused(403),
      ok({ resultCount: 0 }),
      ok({ resultCount: 0 }),
      ok({ resultCount: 1 }),
    ])
    const keep = (d) => d.resultCount > 0
    // One refusal, then an answer with nothing in it: the count stands.
    await fetcher.get('a.json', 'https://h.test/a', { keep })
    expect(fetcher.state.failures).toBe(1)
    await fetcher.get('b.json', 'https://h.test/b', { keep })
    expect(fetcher.state.failures).toBe(1)
    await fetcher.get('c.json', 'https://h.test/c', { keep })
    expect(fetcher.state.failures).toBe(0)
  })

  it('does not answer from a cache file the caller would not have kept', async () => {
    const fs = memoryFs({ '/raw/a.json': '{"resultCount":0,"results":[]}' })
    const keep = (d) => d.resultCount > 0
    const { fetcher, asked } = harness([ok({ resultCount: 2 })], { fs })
    expect(await fetcher.get('a.json', 'https://h.test/a', { keep })).toEqual({
      data: { resultCount: 2 },
      cached: false,
    })
    expect(asked).toHaveLength(1)
    const off = harness([], {
      fs: memoryFs({ '/raw/a.json': '{}' }),
      offline: true,
    })
    expect(
      await off.fetcher.get('a.json', 'https://h.test/a', {
        keep: (d) => d.resultCount > 0,
      }),
    ).toEqual({ pending: 'offline' })
  })

  it("answers pending, at once and without blaming the host, when the caller's own code throws", async () => {
    const boom = () => {
      throw new TypeError('r is not an object')
    }
    for (const options of [{ trim: boom }, { keep: boom }, { retry: boom }]) {
      const { fetcher, fs, sleeps, asked } = harness([
        ok({ a: 1 }),
        ok({ b: 2 }),
      ])
      expect(await fetcher.get('a.json', 'https://h.test/a', options)).toEqual({
        pending: 'error: r is not an object',
      })
      expect(asked).toHaveLength(1)
      expect(sleeps).toEqual([])
      expect(fetcher.state.failures).toBe(0)
      expect(fs.store.size).toBe(0)
      // And the run goes on.
      expect((await fetcher.get('b.json', 'https://h.test/b')).data).toEqual({
        b: 2,
      })
    }
  })

  it('answers pending when the cache cannot be written', async () => {
    const fs = memoryFs()
    fs.writeFile = async () => {
      throw new Error('ENOSPC: no space left')
    }
    const { fetcher } = harness([ok({ a: 1 })], { fs })
    expect(await fetcher.get('a.json', 'https://h.test/a')).toEqual({
      pending: 'error: ENOSPC: no space left',
    })
  })

  it('says whether the host gave an answer worth keeping lately — the cache and an empty answer are not one', async () => {
    const fs = memoryFs({ '/raw/c.json': '{"resultCount":3}' })
    const { fetcher } = harness(
      [ok({ resultCount: 0 }), ok({ resultCount: 1 }), ok({ resultCount: 0 })],
      { fs },
    )
    const keep = (d) => d.resultCount > 0
    expect(fetcher.answeredWithin(60_000)).toBe(false)
    await fetcher.get('c.json', 'https://h.test/c', { keep })
    await fetcher.get(null, 'https://h.test/a', { keep })
    expect(fetcher.answeredWithin(60_000)).toBe(false)
    await fetcher.get(null, 'https://h.test/a', { keep })
    expect(fetcher.answeredWithin(1)).toBe(true)
    // The next call comes a gap later: the answer is that much older.
    await fetcher.get(null, 'https://h.test/a', { keep })
    expect(fetcher.answeredWithin(POLICY.gapMs)).toBe(false)
    expect(fetcher.answeredWithin(POLICY.gapMs + 1)).toBe(true)
  })

  it('with refresh, does not peek at what an earlier run left', async () => {
    const fs = memoryFs({ '/raw/a.json': '{"old":true}' })
    const { fetcher } = harness([], { fs, refresh: true })
    expect(await fetcher.peek('a.json')).toBeUndefined()
    await fetcher.put('a.json', { a: 1 })
    expect(await fetcher.peek('a.json')).toEqual({ a: 1 })
  })
})
