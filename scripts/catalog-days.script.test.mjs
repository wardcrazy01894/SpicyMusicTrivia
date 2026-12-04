/**
 * scripts/catalog-days.mjs run for real, on a throwaway git repository whose
 * commits carry chosen dates.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const script = fileURLToPath(new URL('./catalog-days.mjs', import.meta.url))

/** A repo with one commit of public/catalog.json per `[date, content]`. */
function repo(history) {
  const dir = mkdtempSync(path.join(tmpdir(), 'catalog-days-'))
  const git = (args, date) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.invalid',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.invalid',
        ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}),
      },
    })
  git(['init', '-q'])
  mkdirSync(path.join(dir, 'public'))
  for (const [date, content] of history) {
    writeFileSync(path.join(dir, 'public/catalog.json'), content)
    git(['add', '-A'])
    git(['commit', '-q', '-m', `catalogue of ${date}`], date)
  }
  // The build: the working tree's catalogue, copied as vite does.
  mkdirSync(path.join(dir, 'dist'))
  writeFileSync(
    path.join(dir, 'dist/catalog.json'),
    readFileSync(path.join(dir, 'public/catalog.json')),
  )
  return dir
}
const run = (dir, now) =>
  spawnSync(process.execPath, [script, 'dist'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, CATALOG_DAYS_NOW: now },
  })
const read = (dir, file) => readFileSync(path.join(dir, 'dist', file), 'utf8')

describe('catalog-days, run', () => {
  it('publishes the list and every catalogue still in use, each under its first day', () => {
    const dir = repo([
      ['2026-12-03T10:00:00Z', '{"v":"before the lock"}\n'],
      ['2026-12-10T10:00:00Z', '{"v":"tenth"}\n'],
      ['2026-12-11T09:00:00Z', '{"v":"eleventh"}\n'],
    ])
    const got = run(dir, '2026-12-11T12:00:00Z')
    expect(got.status, got.stderr).toBe(0)
    expect(JSON.parse(read(dir, 'catalog-days.json'))).toEqual({
      versions: [
        { from: '2026-12-13', file: 'catalog.json' },
        { from: '2026-12-12', file: 'catalogs/2026-12-12.json' },
        { from: '2026-12-01', file: 'catalogs/2026-12-01.json' },
      ],
    })
    expect(read(dir, 'catalog.json')).toBe('{"v":"eleventh"}\n')
    expect(read(dir, 'catalogs/2026-12-12.json')).toBe('{"v":"tenth"}\n')
    expect(read(dir, 'catalogs/2026-12-01.json')).toBe(
      '{"v":"before the lock"}\n',
    )
    expect(readdirSync(path.join(dir, 'dist/catalogs')).sort()).toEqual([
      '2026-12-01.json',
      '2026-12-12.json',
    ])
  })

  it('publishes one catalogue once every refresh is in effect everywhere', () => {
    const dir = repo([
      ['2026-12-03T10:00:00Z', '{"v":1}\n'],
      ['2026-12-10T10:00:00Z', '{"v":2}\n'],
    ])
    expect(run(dir, '2026-12-20T12:00:00Z').status).toBe(0)
    expect(JSON.parse(read(dir, 'catalog-days.json'))).toEqual({
      versions: [{ from: '2026-12-12', file: 'catalog.json' }],
    })
    expect(readdirSync(path.join(dir, 'dist/catalogs'))).toEqual([])
  })

  it('refuses a build whose catalogue is not the committed one, and writes no list', () => {
    const dir = repo([['2026-12-10T10:00:00Z', '{"v":2}\n']])
    writeFileSync(path.join(dir, 'dist/catalog.json'), '{"v":"edited"}\n')
    const got = run(dir, '2026-12-11T12:00:00Z')
    expect(got.status).toBe(1)
    expect(got.stderr).toMatch(/is not the catalogue of commit/)
    expect(existsSync(path.join(dir, 'dist/catalog-days.json'))).toBe(false)
  })

  it('refuses to run without a build to write into', () => {
    const dir = repo([['2026-12-10T10:00:00Z', '{"v":2}\n']])
    const got = spawnSync(process.execPath, [script, 'nowhere'], {
      cwd: dir,
      encoding: 'utf8',
    })
    expect(got.status).toBe(1)
    expect(got.stderr).toMatch(/usage/)
  })
})
