/**
 * The script itself, run as a program against a made-up cache with the
 * network off (`--offline --raw DIR`): what it writes and how it exits.
 * The failure paths of the network are tested in lib/fetcher.test.mjs.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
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
import { parseCandidates } from './lib/charts.mjs'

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
  // A search that found other people's songs only: the song is on no album.
  'itunes/song-search-wumpet-vell--zzyx-ferry.json': found(
    'Another Song',
    9,
    'Elsewhere',
  ),
  // Nor does a search by its title find a copy by the act.
  'itunes/title-search-zzyx-ferry.json': found('Zzyx Ferry', 9, 'Elsewhere'),
  'itunes/album-7.json': album(7, ['Zzyx Lanterns', 'Zzyx Rivers', ...FILLER]),
  'itunes/artist-55.json': {
    resultCount: 1,
    results: [
      { wrapperType: 'artist', artistId: 55, artistName: 'Qvarn Harbors' },
    ],
  },
}
const ROW =
  'E|Qvarn Harbors|Harborlight|1983|Zzyx Lanterns; Zzyx Rivers|# 1984 #1, 2 charting songs; itunes 7; genre Pop; at 1984#1 1984#2'

describe('seed-from-charts, run', () => {
  it('writes the rows and exits 0 when every song was looked up', () => {
    const box = sandbox(WHOLE)
    // Three ranks are the whole of this invented chart.
    const got = runScript(box, '--years', '1984')
    const text = readFileSync(box.out, 'utf8')
    expect(rowsOf(box.out)).toEqual([ROW])
    expect(parseSeed(text)).toHaveLength(1)
    // The made-up chart has 3 ranks, not 100: the sanity check must say so,
    // in the file and on the console, and the run must not exit 0.
    expect(text).toMatch(/^# CHART LOOKS WRONG, 1984: 3 of 100 ranks read/m)
    expect(got.stdout).toMatch(/CHART LOOKS WRONG/)
    // The song nobody has a copy of is named, on the console and in the file.
    expect(got.stdout).toMatch(
      /\nno copy by the act in the store: 1\n {2}1984 #3 Wumpet Vell — Zzyx Ferry\n/,
    )
    expect(text).toMatch(
      /^# no copy by the act in the store: 1\n# {3}1984 #3 Wumpet Vell — Zzyx Ferry$/m,
    )
    expect(got.stdout).not.toMatch(/hits to add/)
    expect(text).not.toMatch(/hits to add/)
    expect(got.status).toBe(1)
    // Nothing is left behind next to the output or in the cache.
    expect(readdirSync(box.dir).sort()).toEqual(['out.psv', 'raw'])
  })

  it('proposes a songs-only row for a song found on no studio album, counted apart', () => {
    const box = sandbox({
      ...WHOLE,
      'itunes/song-search-wumpet-vell--zzyx-ferry.json': {
        resultCount: 1,
        results: [
          {
            ...found('Zzyx Ferry', 9, 'Zzyx Ferry - Single').results[0],
            artistName: 'Wumpet Vell',
            trackCount: 1,
          },
        ],
      },
    })
    const got = runScript(box, '--years', '1984', '--report')
    const text = readFileSync(box.out, 'utf8')
    const STARRED =
      'E*|Wumpet Vell|Zzyx Ferry - Single|1983|Zzyx Ferry|# 1984 #3; itunes 9; genre Pop; at 1984#3; songs only: single'
    expect(rowsOf(box.out)).toEqual([ROW, STARRED])
    expect(parseSeed(text).map((r) => Boolean(r.songsOnly))).toEqual([
      false,
      true,
    ])
    expect(text).toMatch(/1 album \(1 E, 0 M\) and 1 songs-only row\./)
    expect(got.stdout).toMatch(
      /1 candidate album \(1 E, 0 M\) and 1 songs-only row from 3 charting songs/,
    )
    expect(got.stdout).toMatch(/songs-only rows: 1\n\s+single: 1/)
    expect(got.stdout).not.toMatch(/gave no candidate/)
    // The report counts albums: one easy pop album, and no medium one.
    expect(got.stdout).toMatch(/\| 80s Pop \| \d+ \| 1 \| 0 \|/)
    // Run again over its own file: the row is read, merged and written the same.
    runScript(box, '--years', '1984')
    expect(rowsOf(box.out)).toEqual([ROW, STARRED])
  })

  it('proposes the hit for a row already in the seed that lacks it: a section of its own, never a row', () => {
    const box = sandbox(WHOLE)
    const seed = path.join(box.dir, 'seed.psv')
    // The album is a seed row, with one of its two charting songs (marked).
    writeFileSync(seed, 'E|The Qvarn Harbors|Harborlight|1983|+Zzyx Lanterns\n')
    const got = runScript(box, '--years', '1984', '--seed', seed)
    const text = readFileSync(box.out, 'utf8')
    expect(rowsOf(box.out)).toEqual([])
    expect(text).toMatch(
      /^# hits to add to rows already in the seed: 1\n# {3}The Qvarn Harbors \| Harborlight: Zzyx Rivers \(1984 #2\)$/m,
    )
    expect(got.stdout).toMatch(
      /\nhits to add to rows already in the seed: 1\n {2}The Qvarn Harbors \| Harborlight: Zzyx Rivers \(1984 #2\)\n/,
    )
    expect(got.stdout).toMatch(/already in the seed: 1\n/)
    // The seed itself is never written to.
    expect(readFileSync(seed, 'utf8')).toBe(
      'E|The Qvarn Harbors|Harborlight|1983|+Zzyx Lanterns\n',
    )
    // Once the hit is on its row there is nothing left to say.
    writeFileSync(
      seed,
      'E|The Qvarn Harbors|Harborlight|1983|+Zzyx Lanterns; -Zzyx Rivers\n',
    )
    const again = runScript(box, '--years', '1984', '--seed', seed)
    expect(again.stdout).not.toMatch(/hits to add/)
    expect(readFileSync(box.out, 'utf8')).not.toMatch(/hits to add/)
  })

  it('finds a song no album was found for by its title: a songs-only row pinned to the copy by the act', () => {
    const box = sandbox({
      ...WHOLE,
      'itunes/title-search-zzyx-ferry.json': {
        resultCount: 2,
        results: [
          found('Zzyx Ferry', 9, 'Elsewhere').results[0],
          {
            ...found('Zzyx Ferry (Live)', 12, 'Vell in Concert').results[0],
            artistName: 'Wumpet Vell',
          },
        ],
      },
    })
    const got = runScript(box, '--years', '1984')
    expect(rowsOf(box.out)).toEqual([
      ROW,
      'E*|Wumpet Vell|Vell in Concert|1983|Zzyx Ferry|# 1984 #3; itunes 12; genre Pop; at 1984#3; songs only: found by title, a live take (no studio copy in the store)',
    ])
    expect(got.stdout).toMatch(
      /songs-only rows: 1\n\s+found by title, a live take \(no studio copy in the store\): 1/,
    )
    expect(got.stdout).not.toMatch(/no copy by the act/)
    expect(parseCandidates(readFileSync(box.out, 'utf8'))).toHaveLength(2)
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

  it('does not believe an empty answer an older run left in the cache', () => {
    const empty = { resultCount: 0, results: [] }
    const box = sandbox({
      ...WHOLE,
      // Once read as "no such song" and as "no other albums": now a miss.
      'itunes/song-search-wumpet-vell--zzyx-ferry.json': empty,
      'itunes/artist-55.json': empty,
    })
    const got = runScript(box, '--years', '1984')
    expect(rowsOf(box.out)).toEqual([])
    expect(readFileSync(box.out, 'utf8')).toMatch(
      /^# PENDING: 3 songs were not looked up \(offline: 3\)/m,
    )
    expect(got.stdout).not.toMatch(/not found/)
    expect(got.status).toBe(1)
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

  /**
   * The script with 1984 in the cache and 1985 to fetch from a server of
   * ours that never answers; `signal` is sent once it is waiting there.
   * `old`, if given, is what the output file holds beforehand.
   */
  const interrupted = (signal, { args = [], old } = {}) =>
    new Promise((resolve, reject) => {
      const box = sandbox(WHOLE)
      if (old) writeFileSync(box.out, old)
      let child
      const server = createServer(() => child.kill(signal))
      server.on('error', reject)
      server.listen(0, '127.0.0.1', () => {
        child = spawn(
          process.execPath,
          // No iTunes call can be made: everything 1984 needs is cached.
          [
            script,
            '--raw',
            box.raw,
            '--out',
            box.out,
            '--max-calls',
            '0',
            ...args,
          ].concat(['--years', '1984,1985']),
          {
            env: {
              ...process.env,
              SEED_WIKI_API: `http://127.0.0.1:${server.address().port}/w/api.php`,
            },
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        )
        let stdout = ''
        child.stdout.on('data', (chunk) => (stdout += chunk))
        child.on('error', reject)
        child.on('exit', (code, killedBy) => {
          server.closeAllConnections()
          server.close()
          resolve({ box, code, killedBy, stdout })
        })
      })
    })

  it.each([
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ])(
    'on %s exits %i, having written a file that parses and says it was cut short',
    async (signal, status) => {
      const got = await interrupted(signal)
      // Its own exit, with the code a shell gives that signal — not killed.
      expect(got.killedBy).toBe(null)
      expect(got.code).toBe(status)
      const text = readFileSync(got.box.out, 'utf8')
      expect(rowsOf(got.box.out)).toEqual([ROW])
      expect(parseCandidates(text)).toHaveLength(1)
      expect(parseSeed(text)).toHaveLength(1)
      expect(text).toMatch(
        new RegExp(
          `^# INCOMPLETE: the run was interrupted \\(${signal}\\) before it finished`,
          'm',
        ),
      )
      expect(got.stdout).toMatch(/NOT COMPLETE/)
      expect(readdirSync(got.box.dir).sort()).toEqual(['out.psv', 'raw'])
    },
    30_000,
  )

  const OLD =
    '# a whole earlier run\n' +
    'M|Somebody Else|Seventies Record|1975|A Song|# 1975 #40; itunes 99; genre Rock; at 1975#40\n'

  it('with --replace keeps the old file until the run has been through every year: a kill -9 leaves it whole, the checkpoints beside it', async () => {
    const got = await interrupted('SIGKILL', { args: ['--replace'], old: OLD })
    expect(got.killedBy).toBe('SIGKILL')
    expect(readFileSync(got.box.out, 'utf8')).toBe(OLD)
    const partial = `${got.box.out}.partial`
    expect(rowsOf(partial)).toEqual([ROW])
    expect(readFileSync(partial, 'utf8')).toMatch(
      /^# INCOMPLETE: written while the run was still going/m,
    )
    expect(readdirSync(got.box.dir).sort()).toEqual([
      'out.psv',
      'out.psv.partial',
      'raw',
    ])
  }, 30_000)

  it('with --replace, a run cut short leaves the old file whole too, and its own rows beside it', async () => {
    const got = await interrupted('SIGINT', { args: ['--replace'], old: OLD })
    expect(got.code).toBe(130)
    expect(readFileSync(got.box.out, 'utf8')).toBe(OLD)
    const partial = `${got.box.out}.partial`
    expect(rowsOf(partial)).toEqual([ROW])
    expect(readFileSync(partial, 'utf8')).toMatch(
      /^# INCOMPLETE: the run was interrupted \(SIGINT\)/m,
    )
    expect(got.stdout).toMatch(/was left as it was/)
    expect(readdirSync(got.box.dir).sort()).toEqual([
      'out.psv',
      'out.psv.partial',
      'raw',
    ])
  }, 30_000)

  it("reads a genre chart with --chart: a year's number ones, easy only for the year's first", () => {
    const { 'charts/wikipedia-1984.json': _hot100, ...rest } = WHOLE
    const box = sandbox({
      ...rest,
      'charts/wikipedia-alternative-2000s.json': {
        parse: {
          wikitext:
            '{| class="wikitable"\n! Song !! Artist !! Reached number one !! Weeks at number one\n' +
            '|-\n| "[[Zzyx Rivers]]" || [[Qvarn Harbors]] || {{dts|2004|01|03}} || 2\n' +
            '|-\n| "[[Zzyx Lanterns]]" || [[Qvarn Harbors]] || {{dts|2004|02|07}} || 9\n' +
            '|-\n| "[[Zzyx Ferry]]" || [[Wumpet Vell]] || {{dts|2004|03|06}} || 20\n' +
            '|-\n| "[[Zzyx Later]]" || [[Qvarn Harbors]] || {{dts|2005|02|05}} || 1\n|}\n',
        },
      },
    })
    const got = runScript(box, '--years', '2004', '--chart', 'alternative')
    expect(got.status).toBe(0)
    // The year's turns go by weeks at the top: Ferry (20), Lanterns (9),
    // Rivers (2). Two number ones on one album are no reason to call it
    // easy — only the year's first would be — where a row of the year-end
    // chart with these places would be an E twice over.
    expect(rowsOf(box.out)).toEqual([
      'M|Qvarn Harbors|Harborlight|1983|Zzyx Lanterns; Zzyx Rivers|# 2004 #2, 2 charting songs; itunes 7; genre Pop; at 2004#2 2004#3',
    ])
    const text = readFileSync(box.out, 'utf8')
    expect(text).toMatch(
      /^# A GENRE chart: every song here reached number one/m,
    )
    expect(text).toMatch(
      /^# Alternative number ones read: 2004\. 1 album \(0 E, 1 M\)/m,
    )
    expect(got.stdout).toMatch(/COMPLETE/)
  })

  it('refuses a chart it does not know', () => {
    const box = sandbox(WHOLE)
    const got = spawnSync(
      process.execPath,
      [script, '--offline', '--raw', box.raw, '--years', '2004'].concat([
        '--chart',
        'polka',
      ]),
      { encoding: 'utf8' },
    )
    expect(got.status).toBe(2)
    expect(got.stderr).toMatch(
      /--chart wants one of hot100, alternative, rock, got "polka"/,
    )
  })

  it('refuses to take SEED_WIKI_API anywhere but this machine', () => {
    for (const elsewhere of [
      'https://example.org/w/api.php',
      'http://127.0.0.1.example.org/w/api.php',
      'not a url',
    ]) {
      const box = sandbox(WHOLE)
      const got = spawnSync(
        process.execPath,
        [script, '--offline', '--raw', box.raw, '--out', box.out].concat([
          '--years',
          '1984',
        ]),
        {
          encoding: 'utf8',
          timeout: 60_000,
          env: { ...process.env, SEED_WIKI_API: elsewhere },
        },
      )
      expect(got.status).toBe(2)
      expect(got.stderr).toMatch(/SEED_WIKI_API is for tests/)
      expect(readdirSync(box.dir)).toEqual(['raw'])
    }
  })
})
