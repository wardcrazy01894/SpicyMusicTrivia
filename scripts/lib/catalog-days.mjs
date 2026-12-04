/**
 * Which catalogue each calendar day is played on, worked out at deploy time
 * from the history of public/catalog.json (scripts/catalog-days.mjs). Pure;
 * tested in catalog-days.test.mjs. docs/PLAN.md §A day's catalogue.
 *
 * A day's dailies are fixed at the player's own midnight. A refresh merged
 * on a UTC day is first played on the UTC day after next: the furthest-ahead
 * time zone (UTC+14) is never more than one calendar day ahead of UTC, so
 * that day has begun nowhere when the refresh merges, and every player
 * switches at their own midnight.
 */

/**
 * When the lock began (8AM US Eastern, 2026-12-04 — the owner's call).
 * Everything merged before it was in effect at once: nobody was playing.
 */
export const LOCK_START = '2026-12-04T13:00:00Z'

/** How many UTC days after its merge a refresh is first played. */
export const LEAD_DAYS = 2

/** A date before any day played: "in effect at once". */
const ALWAYS = '2026-12-01'

const DAY_MS = 86_400_000
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10)

/**
 * `commits`: the commits that changed public/catalog.json, NEWEST FIRST, as
 * `{ sha, date }` (the committer date: a squash merge's is when it merged).
 * → the versions to publish, newest first: `{ from, sha, file }`. The newest
 * is the build's own catalog.json; the others are catalogs/<from>.json.
 *
 * Kept: every version still waiting for its day somewhere, and the newest
 * one in effect everywhere (its day has begun even in UTC−12). Of two with
 * the same first day only the later is ever played.
 */
export function planDays(commits, { now, lockStart = LOCK_START }) {
  if (!commits.length)
    throw new Error('catalog-days: no commit has touched the catalogue')
  const nowMs = Date.parse(now)
  const lockMs = Date.parse(lockStart)
  // The latest calendar day that has begun EVERYWHERE (UTC−12 is the last).
  const everywhere = utcDay(nowMs - DAY_MS)
  const versions = []
  let last = Infinity
  for (const { sha, date } of commits) {
    const at = Date.parse(date)
    if (Number.isNaN(at))
      throw new Error(
        `catalog-days: commit ${sha} has no readable date (${date})`,
      )
    if (at > last)
      throw new Error('catalog-days: the commits are not newest first')
    last = at
    const from = at < lockMs ? ALWAYS : utcDay(at + LEAD_DAYS * DAY_MS)
    if (versions.at(-1)?.from === from) continue
    versions.push({
      from,
      sha,
      file: versions.length ? `catalogs/${from}.json` : 'catalog.json',
    })
    if (from <= everywhere) break
  }
  return versions
}
