/**
 * GET JSON politely and survive being refused: an on-disk cache written
 * atomically, a minimum gap between calls, a timeout, and a back-off that
 * gives one URL up after a few tries and a whole host up after many. Built
 * for scripts/seed-from-charts.mjs, which runs for hours unattended.
 *
 * Nothing here throws, for a failed request or for anything else: `get`
 * answers `{ data }` or `{ pending: why }`, so a run can always write what
 * it has and go on to the next song.
 * The network, the clock and the file system are passed in — tested in
 * fetcher.test.mjs without any of them.
 */
import path from 'node:path'

/**
 * iTunes: "about 20 calls a minute" is the documented budget, and it answers
 * 403/429 (sometimes an empty or HTML 200) when that is spent. One song is
 * tried 4 times; the waits grow 30 s, 1, 2, 4, 8, 16 minutes, then 30 minutes
 * a try. Twelve failures in a row — about three hours of waiting — and the
 * host is called blocked: nothing more is asked of it this run.
 */
export const ITUNES_POLICY = {
  gapMs: 4200,
  attempts: 4,
  blockedAfter: 12,
  baseDelayMs: 30_000,
  maxDelayMs: 30 * 60_000,
  timeoutMs: 30_000,
}

/**
 * Wikipedia: one request at a time is all it asks of readers in writing, but
 * a client with no contact address in its User-Agent got 429 (Retry-After:
 * 20–29 s) after ten calls or so, at one call a second and at one every
 * three (measured 2026-12-03). So: under ten a minute — a full run is 66
 * calls, seven minutes — and Retry-After is honoured. A year is tried 4
 * times; nine failures in a row (about twenty minutes) end the asking.
 */
export const WIKI_POLICY = {
  gapMs: 6500,
  attempts: 4,
  blockedAfter: 9,
  baseDelayMs: 10_000,
  maxDelayMs: 5 * 60_000,
  timeoutMs: 30_000,
}

/** No server is given more than this, whatever its Retry-After says. */
export const MAX_RETRY_AFTER_MS = 60 * 60_000

/** A Retry-After header (seconds, or an HTTP date) → ms from `now`, or null. */
export function retryAfterMs(header, now) {
  if (header === null || header === undefined) return null
  const text = String(header).trim()
  if (/^\d+$/.test(text)) return Number(text) * 1000
  const at = Date.parse(text)
  return Number.isNaN(at) ? null : Math.max(0, at - now)
}

/**
 * How long to stay away after the `failures`th failure in a row: the base,
 * doubling, up to the cap — and never less than the server asked for.
 */
export function backoffMs(failures, policy, retryAfter = null) {
  const own = Math.min(
    policy.maxDelayMs,
    policy.baseDelayMs * 2 ** Math.min(failures - 1, 30),
  )
  return Math.max(own, Math.min(retryAfter ?? 0, MAX_RETRY_AFTER_MS))
}

/** Write a file so that it is either the old one or the new one, never half. */
export async function writeAtomic(fs, full, text) {
  await fs.mkdir(path.dirname(full), { recursive: true })
  const tmp = `${full}.${process.pid}.tmp`
  try {
    await fs.writeFile(tmp, text)
    await fs.rename(tmp, full)
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    throw e
  }
}

/** A cache file's JSON: `{ hit, data }`. Missing or unparseable is a miss. */
async function readCache(fs, full) {
  let text
  try {
    text = await fs.readFile(full, 'utf8')
  } catch {
    return { hit: false }
  }
  try {
    return { hit: true, data: JSON.parse(text) }
  } catch {
    // Cut short by a kill mid-write (before writes were atomic): fetch again.
    return { hit: false }
  }
}

/**
 * A fetcher for ONE host. `get(file, url, { retry, keep, trim })`, where
 * `file` is the cache file under `dir` (null: no cache, always a call):
 *
 *   retry(data)  the answer is a "come back later": a failed attempt, waited
 *                out and tried again like a refusal. A string says why.
 *   keep(data)   false: hand the answer back but do not cache it — and do
 *                not take it as proof the host is well (the failure count
 *                stands). A cache file that fails it is not answered from.
 *   trim(data)   what to cache and return, in place of the whole answer
 *
 * → `{ data, cached }`, or `{ pending: why }` when it could not be had now
 * (offline, the call limit, the URL's attempts used up, the host blocked, or
 * "error: …" when retry, keep, trim or the cache write threw: that is said
 * at once, not retried, and not counted against the host).
 *
 * `penalize(why)` is for a caller that sees throttling the fetcher cannot (a
 * run of answers with nothing in them): one more failure in a row, with its
 * back-off before the next call. → what the host is blocked for, or null.
 *
 * `state` is live: calls (URLs asked), failed (attempts that failed),
 * failures (in a row), blocked (why, once the host is given up).
 */
export function createFetcher({
  fetch,
  sleep,
  now = Date.now,
  fs,
  dir,
  headers = {},
  policy,
  maxCalls = Infinity,
  offline = false,
  refresh = false,
  log = () => {},
}) {
  const state = { calls: 0, failed: 0, failures: 0, blocked: null }
  let notBefore = 0
  let host = 'the host'
  const fetched = new Set()

  /** What the cache holds under `file`, or undefined. Never a call. */
  async function peek(file) {
    if (refresh && !fetched.has(file)) return undefined
    const have = await readCache(fs, path.join(dir, file))
    return have.hit ? have.data : undefined
  }

  /** Keep `data` under `file` (one album out of a batched answer). */
  async function put(file, data) {
    await writeAtomic(fs, path.join(dir, file), JSON.stringify(data))
    fetched.add(file)
  }

  /** One more failure in a row: back off, and call the host blocked at last. */
  function failed(failure, retryAfter = null) {
    state.failed++
    state.failures++
    const delay = backoffMs(state.failures, policy, retryAfter)
    notBefore = Math.max(notBefore, now() + delay)
    if (!state.blocked && state.failures >= policy.blockedAfter) {
      state.blocked = `${host} looks blocked: ${state.failures} failures in a row, the last ${failure}`
      log(state.blocked)
    }
    return delay
  }

  function penalize(why) {
    if (!state.blocked) {
      const delay = failed(why)
      if (!state.blocked)
        log(`${host}: ${why}; waiting ${Math.round(delay / 1000)} s`)
    }
    return state.blocked
  }

  async function get(file, url, { retry, keep, trim } = {}) {
    // The caller's own code, here and below, may throw on an answer of a
    // shape nobody foresaw: that is one pending answer, never a crash.
    try {
      if (file !== null) {
        const have = await peek(file)
        if (have !== undefined && (!keep || keep(have)))
          return { data: have, cached: true }
      }
    } catch (e) {
      return { pending: `error: ${e?.message ?? e}` }
    }
    if (offline) return { pending: 'offline' }
    if (state.blocked) return { pending: state.blocked }
    if (state.calls >= maxCalls) return { pending: 'call limit' }
    state.calls++
    host = new URL(url).host
    for (let attempt = 1; ; attempt++) {
      const wait = notBefore - now()
      if (wait > 0) await sleep(wait)
      notBefore = now() + policy.gapMs
      let failure = null
      let retryAfter = null
      let data
      try {
        const res = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(policy.timeoutMs),
        })
        retryAfter = retryAfterMs(res.headers?.get?.('retry-after'), now())
        if (!res.ok) failure = `HTTP ${res.status}`
        else {
          // Read as text: a 200 with an HTML or empty body is a failure to
          // retry, not a crash.
          const text = await res.text()
          try {
            data = JSON.parse(text)
          } catch {
            failure = 'the answer was not JSON'
          }
        }
      } catch (e) {
        failure =
          e?.name === 'TimeoutError' || e?.name === 'AbortError'
            ? 'timed out'
            : `network: ${e?.cause?.code ?? e?.message ?? e}`
      }
      if (!failure) {
        try {
          const again = retry?.(data)
          if (again)
            failure =
              typeof again === 'string' ? again : 'asked to come back later'
          else {
            const final = !keep || keep(data)
            const out = trim ? trim(data) : data
            if (file !== null && final) await put(file, out)
            if (final) state.failures = 0
            return { data: out, cached: false }
          }
        } catch (e) {
          const why = `error: ${e?.message ?? e}`
          log(`${host}: ${why}; left for the next run`)
          return { pending: why }
        }
      }
      failed(failure, retryAfter)
      if (state.blocked) return { pending: state.blocked }
      if (attempt >= policy.attempts) {
        log(`${host}: ${failure}, ${attempt} times; left for the next run`)
        return { pending: failure }
      }
      log(
        `${host}: ${failure}; trying again in ${Math.round((notBefore - now()) / 1000)} s`,
      )
    }
  }

  return { get, peek, put, penalize, state }
}
