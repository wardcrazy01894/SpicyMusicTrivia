/**
 * Publish which catalogue each calendar day is played on: run by the deploy
 * workflow after `vite build` (docs/PLAN.md §A day's catalogue).
 *
 *   node scripts/catalog-days.mjs dist
 *
 * Reads the history of public/catalog.json from git (the checkout needs its
 * full history), plans the versions (scripts/lib/catalog-days.mjs: a refresh
 * is first played two UTC days after it merged) and writes into the build:
 *   catalog-days.json            the list the app reads
 *   catalogs/<from>.json         each catalogue still in use that is not the
 *                                newest (that one is the build's catalog.json)
 * Nothing is committed: the list is a function of the history and the clock.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { planDays } from './lib/catalog-days.mjs'

const FILE = 'public/catalog.json'
const out = process.argv[2]
if (!out || !existsSync(path.join(out, 'catalog.json'))) {
  console.error(
    'usage: node scripts/catalog-days.mjs <build directory holding catalog.json>',
  )
  process.exit(1)
}
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })

if (git('rev-parse', '--is-shallow-repository').trim() === 'true') {
  console.error(
    'catalog-days: this is a shallow checkout; the history of the catalogue is needed (fetch-depth: 0)',
  )
  process.exit(1)
}
const commits = git('log', '--first-parent', '--format=%H %cI', '--', FILE)
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [sha, date] = line.split(' ')
    return { sha, date }
  })
// The clock — or, for the script's own test only, the one it is given:
// never in a GitHub Actions run, where a stray value would move the days.
const now =
  (!process.env.GITHUB_ACTIONS && process.env.CATALOG_DAYS_NOW) ||
  new Date().toISOString()
const versions = planDays(commits, {
  now,
  warn: (w) => console.warn(`catalog-days: ${w}`),
})

// The newest version must be the catalogue this build ships.
const newest = git('show', `${versions[0].sha}:${FILE}`)
if (newest !== readFileSync(path.join(out, 'catalog.json'), 'utf8')) {
  console.error(
    `catalog-days: ${out}/catalog.json is not the catalogue of commit ${versions[0].sha}: build from a clean checkout`,
  )
  process.exit(1)
}
mkdirSync(path.join(out, 'catalogs'), { recursive: true })
for (const v of versions.slice(1))
  writeFileSync(path.join(out, v.file), git('show', `${v.sha}:${FILE}`))
writeFileSync(
  path.join(out, 'catalog-days.json'),
  JSON.stringify({
    versions: versions.map(({ from, file }) => ({ from, file })),
  }) + '\n',
)
for (const v of versions)
  console.log(`from ${v.from}: ${v.file} (${v.sha.slice(0, 7)})`)
