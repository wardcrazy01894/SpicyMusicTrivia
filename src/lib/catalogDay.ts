/**
 * Which catalogue a calendar day is played on. Pure.
 *
 * A day's dailies are fixed at the player's own midnight: a catalogue
 * refresh that merges during a day must not change that day's lineups for
 * anyone, anywhere. So a refresh is published with the first date it is for
 * — two UTC days after it merged, a day that has begun nowhere yet
 * (scripts/lib/catalog-days.mjs) — next to the catalogues still in use, and
 * every browser plays its own date on the newest one whose day has come.
 * docs/PLAN.md §A day's catalogue.
 */
import { isValidDateKey } from './daily'

export interface CatalogVersion {
  /** The first calendar day (YYYY-MM-DD, the player's own) it is played on. */
  from: string
  /** Its file, under the site's base: catalog.json or catalogs/<from>.json. */
  file: string
}

/** The file every build has: the newest catalogue. */
export const NEWEST = 'catalog.json'

/** Only ever a catalogue file of this site — never a path or URL of anyone's. */
const FILE = /^(catalog\.json|catalogs\/\d{4}-\d{2}-\d{2}\.json)$/

/** catalog-days.json as published → its versions, newest first. Junk is dropped. */
export function readVersions(raw: unknown): CatalogVersion[] {
  const list = (raw as { versions?: unknown } | null)?.versions
  if (!Array.isArray(list)) return []
  return list
    .filter(
      (v): v is CatalogVersion =>
        !!v &&
        typeof v === 'object' &&
        typeof (v as CatalogVersion).from === 'string' &&
        isValidDateKey((v as CatalogVersion).from) &&
        typeof (v as CatalogVersion).file === 'string' &&
        FILE.test((v as CatalogVersion).file),
    )
    .map((v) => ({ from: v.from, file: v.file }))
    .sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : 0))
}

/**
 * The catalogue file `dateKey` is played on: the newest whose day has come;
 * the oldest there is for a day before them all (a clock set back); and the
 * newest catalogue when there is no list at all (local dev, a failed fetch).
 */
export function pickCatalog(
  versions: readonly CatalogVersion[],
  dateKey: string,
): string {
  if (!versions.length) return NEWEST
  const due = versions.find((v) => v.from <= dateKey)
  return (due ?? versions[versions.length - 1]).file
}
