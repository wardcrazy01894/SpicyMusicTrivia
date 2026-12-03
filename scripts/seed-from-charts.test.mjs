/**
 * The script itself, run as a program against a made-up cache with the
 * network off (`--offline --raw DIR`): what it writes and how it exits.
 * The failure paths of the network are tested in lib/fetcher.test.mjs.
 */
import { spawnSync } from 'node:child_process'
import {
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
import { parseSeed } from './lib/catalog.mjs'

const script = fileURLToPath(new URL('./seed-from-charts.mjs', import.meta.url))

/** An invented chart page: three songs by acts no seed row names. */
const CHART = {
  parse: {
    wikitext:
      '{| class="wikitable"\n! No. !! Title !! Artist(s)\n' +
      '|-\n| 1 || "[[Zzyx Lanterns]]" || [[Qvarn Harbors]]\n' +
      '|-\n| 2 || "[[Zzyx Rivers]]" || [[Qvarn Harbors]] featuring [[Blorp]]\n' +
      '|-\n| 3 || "[[Zzyx Ferry]]" || [[Wumpet Vell]]\n|}\n',
  },
}
const date = '1983-05-01T07:00:00Z'
const found = (trackName, collectionId, collectionName) => ({
  resultCount: 1,
  results: [
    {
      wrapperType: 'track',
      kind: 'song',
      artistName: 'Qvarn Harbors',
      trackName,
      collectionName,
      collectionId,
      trackCount: 8,
      releaseDate: date,
      primaryGenreName: 'Pop',
    },
  ],
})
const album = (collectionId, names) => ({
  resultCount: names.length + 1,
  results: [
    {
      wrapperType: 'collection',
      collectionId,
      artistId: 55,
      artistName: 'Qvarn Harbors',
      releaseDate: date,
    },
    ...names.map((trackName) => ({
      wrapperType: 'track',
      kind: 'song',
      collectionId,
      trackName,
      releaseDate: date,
    })),
  ],
})
const FILLER = ['One', 'Two', 'Three', 'Four', 'Five', 'Six']

/** A cache directory holding `files` (name → JSON), and an output path. */
function sandbox(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'seed-from-charts-'))
  for (const [name, data] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, 'raw', name)), { recursive: true })
    writeFileSync(
      path.join(dir, 'raw', name),
      typeof data === 'string' ? data : JSON.stringify(data),
    )
  }
  return { dir, raw: path.join(dir, 'raw'), out: path.join(dir, 'out.psv') }
}

const runScript = (box, ...args) =>
  spawnSync(
    process.execPath,
    [script, '--offline', '--raw', box.raw, '--out', box.out, ...args],
    { encoding: 'utf8', timeout: 60_000 },
  )
const rowsOf = (file) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))

const WHOLE = {
  'charts/wikipedia-1984.json': CHART,
  'itunes/song-search-qvarn-harbors--zzyx-lanterns.json': found(
    'Zzyx Lanterns',
    7,
    'Harborlight',
  ),
  'itunes/song-search-qvarn-harbors--zzyx-rivers.json': found(
    'Zzyx Rivers',
    7,
    'Harborlight',
  ),
  // Cached, and empty: a song iTunes does not have.
  'itunes/song-search-wumpet-vell--zzyx-ferry.json': {
    resultCount: 0,
    results: [],
  },
  'itunes/album-7.json': album(7, ['Zzyx Lanterns', 'Zzyx Rivers', ...FILLER]),
  'itunes/artist-55.json': { resultCount: 0, results: [] },
}

describe('seed-from-charts, run', () => {
  it('writes the rows and exits 0 when every song was looked up', () => {
    const box = sandbox(WHOLE)
    // Three ranks are the whole of this invented chart.
    const got = runScript(box, '--years', '1984')
    const text = readFileSync(box.out, 'utf8')
    expect(rowsOf(box.out)).toEqual([
      'E|Qvarn Harbors|Harborlight|1983|Zzyx Lanterns; Zzyx Rivers|# 1984 #1, 2 charting songs; itunes 7; genre Pop',
    ])
    expect(parseSeed(text)).toHaveLength(1)
    // The made-up chart has 3 ranks, not 100: the sanity check must say so,
    // in the file and on the console, and the run must not exit 0.
    expect(text).toMatch(/^# CHART LOOKS WRONG, 1984: 3 of 100 ranks read/m)
    expect(got.stdout).toMatch(/CHART LOOKS WRONG/)
    expect(got.stdout).toMatch(/not found: 1/)
    expect(got.status).toBe(1)
    // Nothing is left behind next to the output or in the cache.
    expect(readdirSync(box.dir).sort()).toEqual(['out.psv', 'raw'])
  })

  it('leaves a song it could not look up pending, writes the rest, exits 1', () => {
    const { 'itunes/album-7.json': _gone, ...partial } = WHOLE
    const box = sandbox({
      ...partial,
      // A cache file cut short by a kill: a miss, not a crash.
      'itunes/album-7.json': '{"resultCount":9,"results":[{"wrapperTy',
    })
    const got = runScript(box, '--years', '1984')
    expect(got.status).toBe(1)
    const text = readFileSync(box.out, 'utf8')
    expect(rowsOf(box.out)).toEqual([])
    expect(text).toMatch(
      /^# PENDING: 2 songs were not looked up \(offline: 2\) — 1984: 2\. Run it again/m,
    )
    expect(got.stdout).toMatch(/NOT COMPLETE/)
    expect(got.stdout).toMatch(
      /1984 #1 Qvarn Harbors — Zzyx Lanterns \(offline\)/,
    )
  })

  it('says a chart it could not get was not read, and exits 1', () => {
    const box = sandbox({})
    const got = runScript(box, '--years', '1984')
    expect(got.status).toBe(1)
    expect(readFileSync(box.out, 'utf8')).toMatch(
      /^# CHART NOT READ, 1984: not fetched \(offline\)\.$/m,
    )
  })

  it('merges into the file it finds: other rows stay, its own are redone', () => {
    const box = sandbox(WHOLE)
    writeFileSync(
      box.out,
      '# an older run\n' +
        'M|Somebody Else|Seventies Record|1975|A Song|# 1975 #40; itunes 99; genre Rock\n' +
        'M|Qvarn Harbors|A Wrong Guess|1983|Zzyx Lanterns|# 1984 #1; itunes 5; genre Pop\n' +
        'M|Wumpet Vell|Still Waiting|1984|Zzyx Ferry|# 1984 #3; itunes 6; genre Pop\n',
    )
    runScript(box, '--years', '1984', '--top', '2')
    expect(rowsOf(box.out).map((r) => r.split('|')[2])).toEqual([
      'Seventies Record',
      'Harborlight',
      'Still Waiting',
    ])
    expect(readFileSync(box.out, 'utf8')).toMatch(
      /2 of them kept from earlier runs/,
    )
    runScript(box, '--years', '1984', '--top', '2', '--replace')
    expect(rowsOf(box.out).map((r) => r.split('|')[2])).toEqual(['Harborlight'])
  })

  it('refuses to merge into a file it did not write, and leaves it alone', () => {
    const box = sandbox(WHOLE)
    const mine = 'M|Qvarn Harbors|Hand Written|1983|Zzyx Lanterns\n'
    writeFileSync(box.out, mine)
    const got = runScript(box, '--years', '1984')
    expect(got.status).toBe(2)
    expect(got.stderr).toMatch(/line 1 is not a row this script wrote/)
    expect(got.stderr).toMatch(/--replace/)
    expect(readFileSync(box.out, 'utf8')).toBe(mine)
  })
})
