import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseSeed } from './catalog.mjs'
import {
  BATCH_MARGIN,
  EASY_MIN_HITS,
  EASY_TOP_RANK,
  LOOKUP_LIMIT,
  cellReport,
  chartPage,
  dropKnown,
  formatCandidates,
  formatReport,
  groupAlbums,
  inSeed,
  leadArtist,
  lookupUrl,
  mergeCandidates,
  originalsOf,
  parseCandidates,
  parseChart,
  pickAlbum,
  rankAlbums,
  readChart,
  runStatus,
  settleEdition,
  songFile,
  songTerm,
  splitLookup,
  tierOf,
  trimAlbums,
  trimLookup,
  trimSearch,
  vetAlbum,
} from './charts.mjs'
import { albumTracks } from './catalog.mjs'
import { genreOf } from '../../src/lib/filter.ts'

// An invented chart, in the two layouts the real pages use.
const ONE_LINE = `Some prose that must never be read.
{| class="wikitable sortable" style="text-align: center"
|+ List of songs<ref>{{cite magazine|url=https://example.org/|title=Chart}}</ref>
|-
! scope="col" style="background:#dde;"| {{center|No.}}
! scope="col" style="background:#dde;"| Title
! scope="col" style="background:#dde;"| Artist(s)
|-
|1 || "[[Paper Lanterns (song)|Paper Lanterns]]" || [[The Quiet Harbors (band)|The Quiet Harbors]]
|-
|2 || "[[Glass Rivers]]" || [[Mara Vell]] featuring [[DJ Oatmeal]]
|-
|3 || "[[Left Shoe]]" / "[[Right Shoe]]" || [[Tin Orchard]] and [[Mara Vell]]
|-
|4 || "[[Seven / Eleven]]"<ref name="x" /> || {{sortname|Odo|Brandt}}
|}

==See also==
{| class="wikitable"
! Year !! Something else
|-
| 1 || 2
|}
`

const MULTI_LINE = `{| class="wikitable sortable"
! №
! Title
! Artist(s)
|-
! scope="row" | 1
| "[[Paper Lanterns]]"
| rowspan="2" | [[The Quiet Harbors]]
|-
! scope="row" | 2
| "[[Night Ferry]]"
|-
! scope="row" | 3
| "''[[Glass Rivers]]''"
| [[Mara Vell]]
|}
`

describe('chartPage', () => {
  it('names the year-end list article of a year', () => {
    expect(chartPage(1984)).toBe('Billboard Year-End Hot 100 singles of 1984')
  })
})

describe('parseChart', () => {
  it('reads rank, title and artist from one-line rows, markup removed', () => {
    expect(parseChart(ONE_LINE, 1984)).toEqual([
      {
        year: 1984,
        rank: 1,
        title: 'Paper Lanterns',
        artist: 'The Quiet Harbors',
      },
      {
        year: 1984,
        rank: 2,
        title: 'Glass Rivers',
        artist: 'Mara Vell featuring DJ Oatmeal',
      },
      {
        year: 1984,
        rank: 3,
        title: 'Left Shoe',
        artist: 'Tin Orchard and Mara Vell',
      },
      {
        year: 1984,
        rank: 3,
        title: 'Right Shoe',
        artist: 'Tin Orchard and Mara Vell',
      },
      { year: 1984, rank: 4, title: 'Seven / Eleven', artist: 'Odo Brandt' },
    ])
  })

  it('reads one-cell-per-line rows and carries a rowspan down', () => {
    expect(parseChart(MULTI_LINE, 2014)).toEqual([
      {
        year: 2014,
        rank: 1,
        title: 'Paper Lanterns',
        artist: 'The Quiet Harbors',
      },
      {
        year: 2014,
        rank: 2,
        title: 'Night Ferry',
        artist: 'The Quiet Harbors',
      },
      { year: 2014, rank: 3, title: 'Glass Rivers', artist: 'Mara Vell' },
    ])
  })

  it('finds nothing in a page without a chart table', () => {
    expect(
      parseChart('Just words.\n{|\n! A !! B\n|-\n| 1 || 2\n|}', 1990),
    ).toEqual([])
  })
})

describe('leadArtist / songTerm / songFile', () => {
  it('drops the guests', () => {
    expect(leadArtist('Mara Vell featuring DJ Oatmeal')).toBe('Mara Vell')
    expect(leadArtist('Mara Vell feat. DJ Oatmeal')).toBe('Mara Vell')
    expect(leadArtist('Tin Orchard and Mara Vell')).toBe(
      'Tin Orchard and Mara Vell',
    )
  })
  it('searches for the lead artist and the title without brackets', () => {
    expect(
      songTerm({
        title: 'Glass Rivers (Run to Me)',
        artist: 'Mara Vell featuring DJ Oatmeal',
      }),
    ).toBe('Mara Vell Glass Rivers Run to Me')
  })
  it('names a cache file per song', () => {
    expect(
      songFile({ title: 'Glass Rivers', artist: 'Mara Vell featuring X' }),
    ).toBe('itunes/song-search-mara-vell--glass-rivers.json')
  })
})

const SEED = parseSeed(
  'E|The Quiet Harbors|Lanterns|1984|Paper Lanterns; Night Ferry\n' +
    'M|Mara Vell|Riverbed|1983|Glass Rivers (Run to Me)\n',
)

describe('inSeed', () => {
  it('knows a song that is already a hit of that artist in the seed', () => {
    expect(
      inSeed({ title: 'Paper Lanterns', artist: 'Quiet Harbors' }, SEED),
    ).toBe(true)
    expect(
      inSeed(
        { title: 'Glass Rivers', artist: 'Mara Vell featuring DJ Oatmeal' },
        SEED,
      ),
    ).toBe(true)
  })
  it('does not confuse another artist or another song', () => {
    expect(inSeed({ title: 'Paper Lanterns', artist: 'Mara Vell' }, SEED)).toBe(
      false,
    )
    expect(inSeed({ title: 'Paper', artist: 'The Quiet Harbors' }, SEED)).toBe(
      false,
    )
  })
})

const ENTRY = {
  year: 1984,
  rank: 3,
  title: 'Glass Rivers',
  artist: 'Mara Vell',
}
let nextId = 100
/** An iTunes song-search result (the fields the picker reads). */
const song = (over = {}) => ({
  wrapperType: 'track',
  kind: 'song',
  artistName: 'Mara Vell',
  trackName: 'Glass Rivers',
  collectionName: 'Riverbed',
  collectionId: nextId++,
  trackCount: 11,
  releaseDate: '1983-10-01T07:00:00Z',
  primaryGenreName: 'Pop',
  collectionExplicitness: 'notExplicit',
  ...over,
})

describe('pickAlbum', () => {
  it('takes the studio album the song is on', () => {
    const got = pickAlbum(ENTRY, [song({ collectionId: 7 })])
    expect(got).toEqual({
      album: {
        collectionId: 7,
        artist: 'Mara Vell',
        album: 'Riverbed',
        year: 1983,
        genre: 'Pop',
        track: 'Glass Rivers',
      },
    })
  })

  it('prefers the plain edition to a deluxe one, whatever the order', () => {
    const results = [
      song({ collectionName: 'Riverbed (Deluxe Edition)', trackCount: 13 }),
      song({ collectionId: 8 }),
    ]
    expect(pickAlbum(ENTRY, results).album.collectionId).toBe(8)
    expect(pickAlbum(ENTRY, results.reverse()).album.collectionId).toBe(8)
  })

  it('falls back to the deluxe edition, under the plain name', () => {
    const got = pickAlbum(ENTRY, [
      song({ collectionName: 'Riverbed (Deluxe Edition)', collectionId: 9 }),
    ])
    expect(got.album).toMatchObject({ collectionId: 9, album: 'Riverbed' })
  })

  it('prefers the original to a bleeped copy and to a later re-release', () => {
    const results = [
      song({ collectionExplicitness: 'cleaned' }),
      song({ releaseDate: '2021-01-01T07:00:00Z' }),
      song({ collectionId: 10 }),
    ]
    expect(pickAlbum(ENTRY, results).album.collectionId).toBe(10)
  })

  it('never dates an album after the year it charted', () => {
    const got = pickAlbum(ENTRY, [
      song({ releaseDate: '2009-01-01T07:00:00Z' }),
    ])
    expect(got.album.year).toBe(1984)
  })

  it.each([
    ['a compilation', { collectionName: 'Greatest Hits' }, 'compilation'],
    ['a best-of', { collectionName: 'The Best of Mara Vell' }, 'compilation'],
    [
      'a various-artists set',
      { collectionName: 'Now 84', collectionArtistName: 'Various Artists' },
      'compilation',
    ],
    ['a live set', { collectionName: 'Riverbed (Live)' }, 'live or tribute'],
    [
      'a karaoke record',
      { collectionName: 'Karaoke Hits of Mara Vell' },
      'live or tribute',
    ],
    ['a single', { collectionName: 'Glass Rivers - Single' }, 'single'],
    ['a short EP', { trackCount: 4 }, 'single'],
    [
      'a soundtrack',
      { collectionName: 'Boat Movie (Original Motion Picture Soundtrack)' },
      'soundtrack',
    ],
    ['a live take', { trackName: 'Glass Rivers (Live)' }, 'live or tribute'],
    ['a remix', { trackName: 'Glass Rivers (Club Remix)' }, 'live or tribute'],
  ])('skips %s', (_what, over, reason) => {
    expect(pickAlbum(ENTRY, [song(over)])).toEqual({ skip: reason })
  })

  it('takes a soundtrack by the artist when asked, never a various one', () => {
    const own = song({
      collectionName: 'Boat Movie (Original Motion Picture Soundtrack)',
    })
    expect(pickAlbum(ENTRY, [own], { soundtracks: true }).album.album).toBe(
      'Boat Movie',
    )
    const various = { ...own, collectionArtistName: 'Various Artists' }
    expect(pickAlbum(ENTRY, [various], { soundtracks: true })).toEqual({
      skip: 'compilation',
    })
  })

  it('says a soundtrack was the reason when that is all there is', () => {
    const results = [
      song({ collectionName: 'Greatest Hits' }),
      song({ collectionName: 'Boat Movie (Soundtrack)' }),
    ]
    expect(pickAlbum(ENTRY, results)).toEqual({ skip: 'soundtrack' })
  })

  it('ignores other songs, other artists and things that are not songs', () => {
    expect(
      pickAlbum(ENTRY, [
        song({ trackName: 'Glass' }),
        song({ artistName: 'Vellum' }),
        song({ kind: 'music-video' }),
      ]),
    ).toEqual({ skip: 'not found' })
    expect(pickAlbum(ENTRY, [])).toEqual({ skip: 'not found' })
  })

  it('matches a joint credit and a band whose name grew', () => {
    const duet = { ...ENTRY, artist: 'Tin Orchard and Mara Vell' }
    expect(pickAlbum(duet, [song()]).album.artist).toBe('Mara Vell')
    expect(
      pickAlbum(ENTRY, [song({ artistName: 'Mara Vell & The Tides' })]).album
        .artist,
    ).toBe('Mara Vell & The Tides')
  })

  it('does not take a word inside another name for the artist', () => {
    const entry = { ...ENTRY, artist: 'Vell' }
    expect(pickAlbum(entry, [song({ artistName: 'Vellum' })])).toEqual({
      skip: 'not found',
    })
  })

  it('finds a title that carries a subtitle on one side only', () => {
    const got = pickAlbum(ENTRY, [
      song({ trackName: 'Glass Rivers (Run to Me)' }),
    ])
    expect(got.album.track).toBe('Glass Rivers (Run to Me)')
  })

  it('credits the album artist, not the guest-laden track', () => {
    const got = pickAlbum(ENTRY, [
      song({
        artistName: 'Mara Vell & DJ Oatmeal',
        collectionArtistName: 'Mara Vell',
      }),
    ])
    expect(got.album.artist).toBe('Mara Vell')
  })
})

describe('rankAlbums', () => {
  it('lists every album the song could be on, the likeliest first', () => {
    const got = rankAlbums(ENTRY, [
      song({ collectionName: 'Riverbed (Deluxe Edition)', collectionId: 3 }),
      song({ collectionName: 'Vellstory', collectionId: 2, trackCount: 20 }),
      song({ collectionId: 1, trackCount: 9 }),
      song({ collectionId: 1, trackCount: 9 }),
      song({ collectionName: 'Greatest Hits' }),
    ])
    expect(got.albums.map((a) => a.collectionId)).toEqual([1, 2, 3])
    expect(got.skip).toBeUndefined()
  })

  it('prefers the shorter record: a studio album to a career-spanning set', () => {
    const got = rankAlbums(ENTRY, [
      song({ collectionName: 'Decades', collectionId: 5, trackCount: 14 }),
      song({
        collectionId: 6,
        trackCount: 9,
        releaseDate: '1983-11-21T08:00:00Z',
      }),
    ])
    expect(got.albums[0].collectionId).toBe(6)
  })

  it('gives the reason when there is none', () => {
    expect(
      rankAlbums(ENTRY, [song({ collectionName: 'Greatest Hits' })]),
    ).toMatchObject({ albums: [], skip: 'compilation' })
  })
})

/** An iTunes album lookup: the collection, then its songs by release year. */
const lookup = (released, years, names = []) => [
  {
    wrapperType: 'collection',
    collectionId: 7,
    releaseDate: `${released}-03-01T08:00:00Z`,
  },
  ...years.map((y, i) => ({
    wrapperType: 'track',
    kind: 'song',
    trackName: names[i] ?? (i === 0 ? 'Glass Rivers' : `Song ${i}`),
    trackNumber: i + 1,
    releaseDate: `${y}-03-01T08:00:00Z`,
  })),
]

describe('vetAlbum', () => {
  it('passes a studio album and reads its year off the record', () => {
    expect(vetAlbum(ENTRY, lookup(1983, Array(9).fill(1983)))).toEqual({
      ok: true,
      year: 1983,
      mostlyFrom: null,
      hitYear: 1983,
    })
  })

  it('lets an album carry a single or two from the year before', () => {
    const years = [1982, 1982, 1983, 1983, 1983, 1983, 1983, 1983, 1983, 1983]
    expect(vetAlbum(ENTRY, lookup(1983, years)).ok).toBe(true)
  })

  it('turns down a record whose songs span a career', () => {
    const years = [1983, 1976, 1977, 1979, 1980, 1981, 1981, 1982, 1983, 1983]
    expect(vetAlbum(ENTRY, lookup(1983, years))).toEqual({
      ok: false,
      reason: 'compilation',
    })
  })

  it('turns down a record released after the song charted', () => {
    expect(vetAlbum(ENTRY, lookup(1989, Array(9).fill(1989)))).toEqual({
      ok: false,
      reason: 'reissue',
    })
  })

  it('turns down a short record and one without the song', () => {
    expect(vetAlbum(ENTRY, lookup(1983, Array(4).fill(1983)))).toEqual({
      ok: false,
      reason: 'single',
    })
    expect(
      vetAlbum(ENTRY, lookup(1983, Array(9).fill(1983), ['Another Song'])),
    ).toEqual({ ok: false, reason: 'not found' })
    expect(vetAlbum(ENTRY, [])).toEqual({ ok: false, reason: 'not found' })
  })
})

const pick = (rank, title, album = {}, year = 1984) => ({
  entry: { year, rank, title, artist: 'Mara Vell' },
  album: {
    collectionId: 7,
    artist: 'Mara Vell',
    album: 'Riverbed',
    year: 1983,
    genre: 'Pop',
    track: title,
    ...album,
  },
})

describe('groupAlbums', () => {
  it('gathers the charting songs of one album, best rank first', () => {
    const albums = groupAlbums([
      pick(40, 'Low Tide'),
      pick(3, 'Glass Rivers'),
      pick(12, 'Other Song', { collectionId: 9, album: 'Second', year: 1984 }),
    ])
    expect(albums).toEqual([
      {
        collectionId: 7,
        artist: 'Mara Vell',
        album: 'Riverbed',
        year: 1983,
        genre: 'Pop',
        hits: ['Glass Rivers', 'Low Tide'],
        places: [['1984#3'], ['1984#40']],
        bestRank: 3,
        bestYear: 1984,
      },
      {
        collectionId: 9,
        artist: 'Mara Vell',
        album: 'Second',
        year: 1984,
        genre: 'Pop',
        hits: ['Other Song'],
        places: [['1984#12']],
        bestRank: 12,
        bestYear: 1984,
      },
    ])
  })

  it('counts a song that charted in two years once, at its best', () => {
    const [album] = groupAlbums([
      pick(60, 'Glass Rivers', {}, 1984),
      pick(9, 'Glass Rivers', {}, 1985),
    ])
    expect(album).toMatchObject({
      hits: ['Glass Rivers'],
      // Every chart place that feeds the row, best first.
      places: [['1985#9', '1984#60']],
      bestRank: 9,
      bestYear: 1985,
    })
  })

  it('treats two editions of an album as one album, earliest year', () => {
    const albums = groupAlbums([
      pick(3, 'Glass Rivers'),
      pick(8, 'Low Tide', {
        collectionId: 8,
        album: 'Riverbed (Bonus)',
        year: 1982,
      }),
    ])
    expect(albums).toHaveLength(1)
    expect(albums[0]).toMatchObject({
      collectionId: 7,
      album: 'Riverbed',
      year: 1982,
      hits: ['Glass Rivers', 'Low Tide'],
    })
  })
})

describe('tierOf', () => {
  it('is easy for a top song of its year or several charting songs', () => {
    expect(tierOf({ bestRank: EASY_TOP_RANK, hits: ['a'] })).toBe('E')
    expect(tierOf({ bestRank: EASY_TOP_RANK + 1, hits: ['a'] })).toBe('M')
    expect(tierOf({ bestRank: 99, hits: Array(EASY_MIN_HITS).fill('a') })).toBe(
      'E',
    )
    expect(
      tierOf({ bestRank: 99, hits: Array(EASY_MIN_HITS - 1).fill('a') }),
    ).toBe('M')
  })
})

describe('dropKnown', () => {
  it('drops albums the seed already has, however the names are dressed', () => {
    const albums = groupAlbums([
      pick(3, 'Glass Rivers', { album: 'Riverbed (Remastered)' }),
      pick(5, 'Paper Lanterns', {
        collectionId: 8,
        artist: 'Quiet Harbors',
        album: 'Lanterns',
      }),
      pick(9, 'New Song', { collectionId: 9, album: 'Brand New' }),
    ])
    const { fresh, known } = dropKnown(albums, SEED)
    expect(fresh.map((a) => a.album)).toEqual(['Brand New'])
    expect(known.map((a) => a.collectionId)).toEqual([7, 8])
  })
})

describe('formatCandidates', () => {
  const albums = groupAlbums([
    pick(40, 'Low; Tide'),
    pick(3, 'Glass | Rivers'),
    pick(12, 'Other Song', { collectionId: 9, album: 'Second', year: 1984 }),
  ])
  const text = formatCandidates(albums, ['made by a test'])

  it('writes seed rows, a provenance field last, oldest first', () => {
    expect(text.split('\n').filter((l) => l && !l.startsWith('#'))).toEqual([
      'E|Mara Vell|Riverbed|1983|Glass / Rivers; Low, Tide|# 1984 #3, 2 charting songs; itunes 7; genre Pop; at 1984#3 1984#40',
      'M|Mara Vell|Second|1984|Other Song|# 1984 #12; itunes 9; genre Pop; at 1984#12',
    ])
    expect(text).toMatch(/^# made by a test\n/)
    expect(text.endsWith('\n')).toBe(true)
  })

  it('is read by the seed parser as it stands', () => {
    expect(parseSeed(text)).toEqual([
      {
        tier: 'easy',
        artist: 'Mara Vell',
        album: 'Riverbed',
        year: 1983,
        hits: ['Glass / Rivers', 'Low, Tide'],
      },
      {
        tier: 'medium',
        artist: 'Mara Vell',
        album: 'Second',
        year: 1984,
        hits: ['Other Song'],
      },
    ])
  })
})

describe('data/candidates.psv', () => {
  it('is in the seed format, so a row can be moved across as it is', () => {
    const rows = parseSeed(
      readFileSync(
        new URL('../../data/candidates.psv', import.meta.url),
        'utf8',
      ),
    )
    for (const row of rows) {
      expect(row.tier).not.toBe('hard')
      expect(row.hits.length).toBeGreaterThan(0)
    }
  })
})

describe('cellReport', () => {
  const NEED = { single: 4, mixed: 2, artists: 2 }
  const have = (artist, year, genre, tier = 'easy') => ({
    artist,
    year,
    genre,
    tier,
  })
  const cand = (artist, album, year, genre, bestRank) => ({
    collectionId: 1,
    artist,
    album,
    year,
    genre,
    hits: ['x'],
    bestRank,
    bestYear: year,
  })
  const existing = [
    have('a', 1984, 'Pop'),
    have('a', 1985, 'Dance'),
    have('b', 1986, 'Pop'),
    have('b', 1987, 'Pop', 'medium'),
    have('c', 1991, 'Rock'),
  ]
  const rows = cellReport(
    [
      cand('A', 'One', 1988, 'Pop', 1),
      cand('D', 'Two', 1989, 'Pop', 50),
      cand('C', 'Three', 1992, 'Hard Rock', 2),
      cand('E', 'Four', 1993, 'Polka', 3),
    ],
    existing,
    { genreOf, need: NEED },
  )
  const row = (decade, genre) =>
    rows.find((r) => r.decade === decade && r.genre === genre)

  it('counts easy albums and artists per decade-and-genre cell', () => {
    expect(row(1980, 'Pop')).toEqual({
      decade: 1980,
      genre: 'Pop',
      have: 3,
      easy: 1,
      medium: 1,
      then: 4,
      artists: 2,
      reaches: 'single',
    })
    expect(row(1990, 'Rock')).toMatchObject({
      have: 1,
      easy: 1,
      then: 2,
      artists: 1,
      reaches: null,
    })
    expect(row(1990, 'Other')).toMatchObject({ have: 0, easy: 1, then: 1 })
  })

  it('adds the whole decade and the whole genre', () => {
    expect(row(1990, null)).toMatchObject({
      have: 1,
      easy: 2,
      then: 3,
      artists: 2,
      reaches: 'mixed',
    })
    expect(row(null, 'Pop')).toMatchObject({ have: 3, then: 4, artists: 2 })
  })

  it('lists only cells that get a candidate, decades then genres in order', () => {
    expect(rows.map((r) => `${r.decade ?? '*'} ${r.genre ?? '*'}`)).toEqual([
      '1980 *',
      '1980 Pop',
      '1990 *',
      '1990 Rock',
      '1990 Other',
      '* Pop',
      '* Rock',
      '* Other',
    ])
  })

  it('does not call a cell newly reached when it was there already', () => {
    const full = cellReport(
      [cand('Z', 'More', 1984, 'Pop', 1)],
      [
        have('a', 1984, 'Pop'),
        have('b', 1984, 'Pop'),
        have('c', 1984, 'Pop'),
        have('d', 1984, 'Pop'),
      ],
      { genreOf, need: NEED },
    )
    expect(full.every((r) => r.reaches === null)).toBe(true)
  })

  it('prints as a Markdown table', () => {
    const text = formatReport(rows, NEED)
    expect(text).toContain('| 80s Pop | 3 | 1 | 1 | 4 | 2 | 4 easy albums |')
    expect(text).toContain(
      '| 90s (all genres) | 1 | 2 | 0 | 3 | 2 | 2 easy albums |',
    )
    expect(text).toContain('| Pop (all decades) |')
  })
})

/** A 100-row chart; `rows` overrides or drops (null) a rank's line. */
const chartOf = (rows = {}, head = '! No. !! Title !! Artist(s)') =>
  `{| class="wikitable"\n${head}\n` +
  Array.from({ length: 100 }, (_, i) => i + 1)
    .map((n) =>
      rows[n] === null
        ? ''
        : `|-\n${rows[n] ?? `| ${n} || "[[Song ${n}]]" || [[Act ${n}]]`}\n`,
    )
    .join('') +
  '|}\n'

describe('parseChart: display templates', () => {
  const artistOf = (cell) =>
    parseChart(chartOf({ 5: `| 5 || "[[Song 5]]" || ${cell}` }), 1984)[4]
      ?.artist
  it.each([
    ['{{sort|Harbors, The Quiet|[[The Quiet Harbors]]}}', 'The Quiet Harbors'],
    ['{{sort|Harbors|The Quiet Harbors}}', 'The Quiet Harbors'],
    ['{{sortname|The|Quiet Harbors}}', 'The Quiet Harbors'],
    ['{{sortname|Mara|Vell|Mara Vell (singer)}}', 'Mara Vell'],
    ['{{sortname|Mara|Vell|nolink=1}}', 'Mara Vell'],
    ['{{ill|Zed Orchard|fr}}', 'Zed Orchard'],
    ['{{ill|Zed Orchard (band)|fr|lt=Zed Orchard}}', 'Zed Orchard'],
    ['{{interlanguage link|Zed Orchard|de}}', 'Zed Orchard'],
    [
      '{{nowrap|[[Mara Vell]] and [[Tin Orchard]]}}',
      'Mara Vell and Tin Orchard',
    ],
    ['{{hlist|[[Mara Vell]]|[[Tin Orchard]]}}', 'Mara Vell, Tin Orchard'],
    ['[[Mara Vell]]{{snd}}[[Tin Orchard]]', 'Mara Vell – Tin Orchard'],
    [
      '[[Mara Vell]] {{small|(with Tin Orchard)}}',
      'Mara Vell (with Tin Orchard)',
    ],
    ['{{lang|fr|Les Ports}}', 'Les Ports'],
    ['{{not a typo|Mara Vel}}', 'Mara Vel'],
    ['[[Mara Vell]]{{efn|A note about her.}}', 'Mara Vell'],
    ['[[Mara Vell]]<br />[[Tin Orchard]]', 'Mara Vell Tin Orchard'],
  ])('reads the artist out of %s', (cell, artist) => {
    expect(artistOf(cell)).toBe(artist)
  })

  it('reads a title wrapped in a sort template', () => {
    const got = parseChart(
      chartOf({
        5: '| 5 || {{sort|Night Ferry|"[[The Night Ferry]]"}} || [[Act 5]]',
      }),
      1984,
    )
    expect(got[4].title).toBe('The Night Ferry')
  })
})

describe('readChart: the sanity check', () => {
  it('finds nothing wrong with a whole chart', () => {
    const got = readChart(chartOf(), 1984)
    expect(got.entries).toHaveLength(100)
    expect(got.problems).toEqual([])
  })

  it('says so when there is no chart table at all', () => {
    expect(readChart('Just words.', 1984)).toEqual({
      entries: [],
      problems: ['no chart table found on the page'],
    })
  })

  it('says which ranks are missing', () => {
    const got = readChart(chartOf({ 7: null, 8: null }), 1984)
    expect(got.problems).toEqual(['98 of 100 ranks read; missing 7, 8'])
  })

  it('counts a row it had to drop for an unreadable artist', () => {
    const got = readChart(
      chartOf({ 7: '| 7 || "[[Song 7]]" || {{mystery box|x}}' }),
      1984,
    )
    expect(got.entries).toHaveLength(99)
    expect(got.problems).toEqual([
      '99 of 100 ranks read; missing 7',
      '1 row dropped for an empty title or artist: rank 7',
    ])
  })

  it('accepts a real tie (the next rank is skipped) and a double A-side', () => {
    const got = readChart(
      chartOf({
        8: '| 7 || "[[Song 8]]" || [[Act 8]]',
        20: '| 20 || "[[Left]]" / "[[Right]]" || [[Act 20]]',
      }),
      1984,
    )
    expect(got.entries).toHaveLength(101)
    expect(got.problems).toEqual([])
  })

  it('reports a rank that is there twice without a tie', () => {
    const got = readChart(
      chartOf({
        8: '| 7 || "[[Song 8]]" || [[Act 8]]',
        9: '| 8 || "[[Song 9]]" || [[Act 9]]',
        10: '| 9 || "[[Song 10]]" || [[Act 10]]',
        11: '| 10 || "[[Song 11]]" || [[Act 11]]',
      }),
      1984,
    )
    expect(got.problems.join(' ')).toMatch(/rank 7 is there twice/)
  })

  it('reports a table without a rank column instead of trusting column one', () => {
    const got = readChart(
      '{|\n! Title !! Artist(s)\n|-\n| "[[Song]]" || [[Act]]\n|}',
      1984,
    )
    expect(got.problems[0]).toBe('the table has no rank column')
  })

  it('expects as many ranks as it is told to', () => {
    const got = readChart(chartOf(), 1984, { expected: 50 })
    expect(got.problems).toEqual([])
  })
})

describe('rankAlbums: the featured act', () => {
  const feat = { ...ENTRY, artist: 'Mara Vell featuring DJ Oatmeal' }
  it("never takes the featured act's own album", () => {
    expect(
      rankAlbums(feat, [
        song({
          artistName: 'DJ Oatmeal',
          collectionName: 'Porridge',
          collectionId: 31,
        }),
        song({
          artistName: 'Mara Vell & DJ Oatmeal',
          collectionArtistName: 'DJ Oatmeal',
          collectionName: 'Porridge Too',
          collectionId: 32,
        }),
      ]),
    ).toMatchObject({ albums: [], skip: "another act's album" })
  })
  it("still takes the lead act's album, guests on the track or not", () => {
    const got = rankAlbums(feat, [
      song({ artistName: 'DJ Oatmeal', collectionId: 31 }),
      song({
        artistName: 'Mara Vell & DJ Oatmeal',
        collectionArtistName: 'Mara Vell',
        collectionId: 33,
      }),
      song({ artistName: 'Mara Vell', collectionId: 34 }),
    ])
    expect(got.albums.map((a) => a.collectionId).sort()).toEqual([33, 34])
  })
  it('keeps either act of a joint credit', () => {
    const duet = {
      ...ENTRY,
      artist: 'Tin Orchard and Mara Vell featuring DJ Oatmeal',
    }
    expect(rankAlbums(duet, [song({ collectionId: 35 })]).albums).toHaveLength(
      1,
    )
  })
})

describe('vetAlbum: what it tells the edition check', () => {
  it('hands on the artist id', () => {
    const rows = lookup(1983, Array(9).fill(1983))
    rows[0].artistId = 55
    expect(vetAlbum(ENTRY, rows)).toMatchObject({ ok: true, artistId: 55 })
  })
  it('notices an album most of whose tracks are older than it is', () => {
    const years = [
      1983, 1984, 1983, 1984, 1983, 1983, 1983, 1982, 1983, 1983, 1983,
    ]
    expect(vetAlbum(ENTRY, lookup(1984, years))).toMatchObject({
      ok: true,
      year: 1984,
      mostlyFrom: 1983,
      hitYear: 1983,
    })
  })
  it("says when the hit itself dates from the album's own year", () => {
    // Six of ten tracks carry the year before, the hit does not.
    const years = [1984, 1983, 1983, 1983, 1984, 1983, 1983, 1984, 1983, 1984]
    expect(vetAlbum(ENTRY, lookup(1984, years))).toMatchObject({
      mostlyFrom: 1983,
      hitYear: 1984,
    })
  })
  it('does not mind a single or two from the year before', () => {
    const years = [1982, 1982, 1983, 1983, 1983, 1983, 1983, 1983, 1983, 1983]
    expect(vetAlbum(ENTRY, lookup(1983, years)).mostlyFrom).toBe(null)
  })
})

/** A row of an artist's album list. */
const listed = (collectionId, collectionName, year, over = {}) => ({
  wrapperType: 'collection',
  collectionType: 'Album',
  artistName: 'Mara Vell',
  collectionId,
  collectionName,
  trackCount: 10,
  releaseDate: `${year}-03-01T08:00:00Z`,
  ...over,
})
/** An album lookup with named tracks. */
const record = (collectionId, year, names) => [
  {
    wrapperType: 'collection',
    collectionId,
    artistId: 55,
    releaseDate: `${year}-03-01T08:00:00Z`,
    primaryGenreName: 'Pop',
    trackCount: names.length,
  },
  ...names.map((trackName, i) => ({
    wrapperType: 'track',
    kind: 'song',
    collectionId,
    trackName,
    trackNumber: i + 1,
    releaseDate: `${year}-03-01T08:00:00Z`,
  })),
]
const TEN = Array.from({ length: 10 }, (_, i) => `Song ${i + 1}`)

describe('originalsOf', () => {
  const album = {
    collectionId: 7,
    artist: 'Mara Vell',
    album: 'Riverbed: Flood',
    year: 1984,
  }
  it('names the album a longer title was built on, one edition of it', () => {
    const got = originalsOf(album, [
      listed(7, 'Riverbed: Flood (Deluxe Version)', 1984),
      listed(1, 'Riverbed (Deluxe Edition)', 1983, { trackCount: 14 }),
      listed(2, 'Riverbed', 1983),
      listed(3, 'River', 1979),
      listed(4, 'Riverbed - Single', 1983, { trackCount: 1 }),
      listed(5, 'Riverbed Live', 1983),
      listed(6, 'Riverbed', 1983, { artistName: 'Somebody Else' }),
      listed(8, 'Riverbed: Flood II', 1986),
    ])
    expect(got).toEqual({
      earlier: null,
      originals: [{ collectionId: 2, name: 'Riverbed', year: 1983 }],
    })
  })
  it('names albums of the year most of the tracks date from', () => {
    const got = originalsOf(
      { ...album, album: 'Second' },
      [
        listed(2, 'Inks', 1983),
        listed(3, 'Older', 1981),
        listed(4, 'The Best of Mara Vell', 1983),
      ],
      { mostlyFrom: 1983 },
    )
    expect(got.originals).toEqual([
      { collectionId: 2, name: 'Inks', year: 1983 },
    ])
  })
  it('finds an earlier edition under the same title, a year or two back only', () => {
    const plain = { ...album, album: 'Riverbed' }
    expect(
      originalsOf(plain, [
        listed(1, 'Riverbed (1983 Version - Expanded Edition)', 1983),
        listed(7, 'Riverbed (1984 Version)', 1984),
      ]).earlier,
    ).toEqual({ collectionId: 1, year: 1983 })
    // A namesake from long before is another album, not an edition.
    expect(originalsOf(plain, [listed(1, 'Riverbed', 1975)]).earlier).toBe(null)
  })
})

describe('settleEdition', () => {
  const album = {
    collectionId: 7,
    artist: 'Mara Vell',
    album: 'Riverbed: Flood',
    year: 1984,
    genre: 'Pop',
    track: 'Glass Rivers',
  }
  const mine = record(7, 1984, [...TEN, 'Glass Rivers'])
  const found = (originals, earlier = null) => ({ earlier, originals })
  const original = { collectionId: 2, name: 'Riverbed (Deluxe)', year: 1983 }

  it('calls a record a reissue when the original lacks the hit', () => {
    const lookups = new Map([
      [7, mine],
      [2, record(2, 1983, TEN)],
    ])
    expect(
      settleEdition(
        ENTRY,
        album,
        { mostlyFrom: null },
        found([original]),
        (id) => lookups.get(id),
      ),
    ).toEqual({
      ...album,
      notes: ['reissue of Riverbed'],
    })
  })

  it('takes the original instead when the hit is on it', () => {
    const lookups = new Map([
      [7, mine],
      [2, record(2, 1983, [...TEN.slice(0, 8), 'Glass Rivers (Remastered)'])],
    ])
    expect(
      settleEdition(
        ENTRY,
        album,
        { mostlyFrom: null },
        found([original]),
        (id) => lookups.get(id),
      ),
    ).toEqual({
      collectionId: 2,
      artist: 'Mara Vell',
      album: 'Riverbed',
      year: 1983,
      genre: 'Pop',
      track: 'Glass Rivers',
    })
  })

  it('leaves alone a sequel that only shares the name', () => {
    const lookups = new Map([
      [7, mine],
      [
        2,
        record(
          2,
          1983,
          TEN.map((t) => `Other ${t}`),
        ),
      ],
    ])
    expect(
      settleEdition(
        ENTRY,
        album,
        { mostlyFrom: null },
        found([original]),
        (id) => lookups.get(id),
      ),
    ).toEqual(album)
  })

  it('flags a repackage it cannot trace, by its tracks being older', () => {
    expect(
      settleEdition(
        ENTRY,
        album,
        { year: 1984, mostlyFrom: 1983, hitYear: 1983 },
        found([]),
        () => undefined,
      ).notes,
    ).toEqual(['repackage? most tracks date from 1983'])
    // No date on the hit: nothing says it is new to this record.
    expect(
      settleEdition(
        ENTRY,
        album,
        { year: 1984, mostlyFrom: 1983, hitYear: null },
        found([]),
        () => undefined,
      ).notes,
    ).toEqual(['repackage? most tracks date from 1983'])
  })

  it('does not flag an album whose hit dates from its own year', () => {
    // An ordinary album: the hit is new on it, whatever dates iTunes gives
    // the tracks around it (a real 1984 album has six of ten dated 1983).
    expect(
      settleEdition(
        ENTRY,
        album,
        { year: 1984, mostlyFrom: 1983, hitYear: 1984 },
        found([]),
        () => undefined,
      ),
    ).toEqual(album)
  })

  it('dates an album by its earlier edition, and says so', () => {
    expect(
      settleEdition(
        ENTRY,
        album,
        { mostlyFrom: null },
        found([], { collectionId: 1, year: 1983 }),
        () => undefined,
      ),
    ).toEqual({
      ...album,
      year: 1983,
      notes: ['year from an earlier edition (itunes 1)'],
    })
  })
})

describe('reissues in the file', () => {
  const flagged = groupAlbums([
    pick(3, 'Glass Rivers', { notes: ['reissue of Riverbed'] }),
    pick(9, 'Low Tide', { notes: ['reissue of Riverbed'] }),
  ])
  it('are never easy, however big the hit', () => {
    expect(flagged[0].notes).toEqual(['reissue of Riverbed'])
    expect(tierOf(flagged[0])).toBe('M')
    expect(
      tierOf({
        bestRank: 1,
        hits: ['a'],
        notes: ['repackage? most tracks date from 1983'],
      }),
    ).toBe('M')
    expect(
      tierOf({
        bestRank: 1,
        hits: ['a'],
        notes: ['year from an earlier edition (itunes 1)'],
      }),
    ).toBe('E')
  })
  it('say so in the provenance field', () => {
    expect(formatCandidates(flagged)).toBe(
      'M|Mara Vell|Riverbed|1983|Glass Rivers; Low Tide|# 1984 #3, 2 charting songs; itunes 7; genre Pop; at 1984#3 1984#9; reissue of Riverbed\n',
    )
  })
})

describe('parseCandidates / mergeCandidates', () => {
  const albums = groupAlbums([
    pick(40, 'Low Tide'),
    pick(3, 'Glass Rivers', { notes: ['reissue of Riverbed'] }),
    pick(12, 'Other Song', {
      collectionId: 9,
      album: 'Second',
      year: 1984,
      genre: 'Hip-Hop/Rap',
    }),
  ])
  const text = formatCandidates(albums, ['a header'])

  it('reads back what formatCandidates wrote', () => {
    expect(parseCandidates(text)).toEqual(albums)
  })
  it('reads the rows of a file written before genres were recorded', () => {
    expect(
      parseCandidates(
        'M|Mara Vell|Second|1984|Other Song|# 1984 #12; itunes 9\n',
      ),
    ).toEqual([
      {
        collectionId: 9,
        artist: 'Mara Vell',
        album: 'Second',
        year: 1984,
        genre: 'Music',
        hits: ['Other Song'],
        places: [['1984#12']],
        bestRank: 12,
        bestYear: 1984,
      },
    ])
    // Only the best place was written then: the other hits' are unknown.
    expect(
      parseCandidates(
        'E|Mara Vell|Riverbed|1983|Glass Rivers; Low Tide|# 1984 #3, 2 charting songs; itunes 7; genre Pop; reissue of X\n',
      )[0],
    ).toMatchObject({
      hits: ['Glass Rivers', 'Low Tide'],
      places: [['1984#3'], []],
      notes: ['reissue of X'],
    })
  })
  it('reads and writes a hit whose place is not known, and one with two', () => {
    const line =
      'M|Mara Vell|Riverbed|1983|Glass Rivers; Low Tide; Inks|# 1984 #3, 3 charting songs; itunes 7; genre Pop; at 1985#9+1984#60 ? 1984#3; reissue of X\n'
    const [album] = parseCandidates(line)
    expect(album.places).toEqual([['1985#9', '1984#60'], [], ['1984#3']])
    expect(album.notes).toEqual(['reissue of X'])
    expect(formatCandidates([album])).toBe(line)
  })
  it('refuses a row whose places do not match its hits', () => {
    expect(() =>
      parseCandidates(
        'M|Mara Vell|Second|1984|Other Song|# 1984 #12; itunes 9; genre Pop; at 1984#12 1984#13\n',
      ),
    ).toThrow(/line 1/)
  })
  it('refuses a row it does not understand, naming the line', () => {
    expect(() =>
      parseCandidates(
        '# x\nM|Mara Vell|Second|1984|Other Song|# my own note\n',
      ),
    ).toThrow(/line 2/)
  })

  const row = (over) => ({
    collectionId: 1,
    artist: 'Mara Vell',
    album: 'Riverbed',
    year: 1983,
    genre: 'Pop',
    hits: ['Glass Rivers'],
    places: [['1984#3']],
    bestRank: 3,
    bestYear: 1984,
    ...over,
  })
  const covered = (...keys) => new Set(keys)

  it('keeps the rows of years this run did not read', () => {
    const got = mergeCandidates(
      [row({ album: 'Seventies', places: [['1975#3']], bestYear: 1975 })],
      [row({ album: 'Eighties' })],
      covered('1984#3'),
    )
    expect(got.albums.map((a) => a.album).sort()).toEqual([
      'Eighties',
      'Seventies',
    ])
    expect(got.kept).toBe(1)
  })
  it('drops an old row whose song this run looked at again and placed elsewhere', () => {
    const got = mergeCandidates(
      [row({ album: 'Wrong Guess' })],
      [row({ album: 'Right' })],
      covered('1984#3'),
    )
    expect(got.albums.map((a) => a.album)).toEqual(['Right'])
    expect(got.kept).toBe(0)
  })
  it('keeps an old row whose song is still pending this run', () => {
    const got = mergeCandidates([row({ album: 'Earlier Find' })], [], covered())
    expect(got.albums.map((a) => a.album)).toEqual(['Earlier Find'])
  })
  it('keeps an album other chart places still feed, without the hit that went', () => {
    // 1984 was read again and its #3 is on another album now; the 1985 hit
    // was not looked at, and still makes this a row.
    const got = mergeCandidates(
      [
        row({
          hits: ['Glass Rivers', 'Low Tide'],
          places: [['1984#3'], ['1985#40']],
        }),
      ],
      [],
      covered('1984#3'),
    )
    expect(got.albums).toEqual([
      row({
        hits: ['Low Tide'],
        places: [['1985#40']],
        bestRank: 40,
        bestYear: 1985,
      }),
    ])
    expect(got.kept).toBe(1)
  })
  it('keeps a hit that charted twice while one of its places stands', () => {
    const got = mergeCandidates(
      [row({ places: [['1985#9', '1984#60']], bestRank: 9, bestYear: 1985 })],
      [],
      covered('1985#9'),
    )
    expect(got.albums).toEqual([
      row({ places: [['1984#60']], bestRank: 60, bestYear: 1984 }),
    ])
  })
  it('joins the two when the album is in both: no stale hit, the best rank', () => {
    const got = mergeCandidates(
      [
        row({
          hits: ['Stale Hit', 'Low Tide', 'Inks'],
          places: [['1984#20'], ['1985#3'], ['1984#30', '1986#90']],
          bestRank: 3,
          bestYear: 1985,
          collectionId: 1,
        }),
      ],
      [
        row({
          hits: ['New Hit', 'Inks'],
          places: [['1984#20'], ['1984#30']],
          bestRank: 20,
          bestYear: 1984,
          collectionId: 2,
          year: 1982,
          notes: ['reissue of X'],
        }),
      ],
      covered('1984#20', '1984#30'),
    )
    expect(got.albums).toEqual([
      row({
        hits: ['Low Tide', 'New Hit', 'Inks'],
        places: [['1985#3'], ['1984#20'], ['1984#30', '1986#90']],
        bestRank: 3,
        bestYear: 1985,
        collectionId: 2,
        year: 1982,
        notes: ['reissue of X'],
      }),
    ])
    expect(got.kept).toBe(0)
  })
  it('never drops a hit whose place an older file did not record', () => {
    // An old-format row: the first hit is at the best place, the rest
    // unknown — they stay until a --replace run, and so does the row.
    const old = row({
      hits: ['Glass Rivers', 'Low Tide'],
      places: [['1984#3'], []],
    })
    const got = mergeCandidates([old], [], covered('1984#3'))
    expect(got.albums).toEqual([
      row({ hits: ['Low Tide'], places: [[]], bestRank: 3, bestYear: 1984 }),
    ])
    expect(mergeCandidates([old], [], covered()).albums).toEqual([old])
  })
})

describe('batched album lookups', () => {
  it('asks for several albums in one URL, the same URL as the build for one', () => {
    expect(lookupUrl([7])).toBe(
      'https://itunes.apple.com/lookup?id=7&entity=song&limit=200&country=US',
    )
    expect(lookupUrl([7, 8, 9])).toBe(
      'https://itunes.apple.com/lookup?id=7,8,9&entity=song&limit=200&country=US',
    )
  })
  it('splits a batched answer into each album and its tracks', () => {
    const a = record(7, 1983, TEN)
    const b = record(8, 1984, TEN.slice(0, 6))
    const got = splitLookup([...a, ...b], [7, 8])
    expect(got.get(7)).toEqual(a)
    expect(got.get(8)).toEqual(b)
  })
  it('gives null for an album that is missing, empty or cut off, never "absent"', () => {
    const cut = record(
      9,
      1984,
      Array.from({ length: 200 }, (_, i) => `T${i}`),
    )
    const got = splitLookup(
      [
        ...record(7, 1983, TEN),
        ...record(8, 1984, []),
        ...cut,
        ...record(11, 1984, TEN).slice(1),
      ],
      [7, 8, 9, 10, 11],
    )
    expect(got.get(7)).toHaveLength(11)
    expect([8, 9, 10, 11].map((id) => got.get(id))).toEqual([
      null,
      null,
      null,
      null,
    ])
  })
  // Measured on 2026-12-03 with one real call, lookup?id=A,B,C,D&entity=song
  // &limit=200, for albums of 203, 165, 79 and 10 tracks: 457 rows came
  // back — 200, 165, 78 and 10 tracks, each album's rows together — and the
  // first two were row for row what a lookup of each alone gave (200 and
  // 165). So the cap is per album, and a batched album is cut where a single
  // one is. The rules below hold whatever iTunes does next.
  it('gives null for an album anywhere near the cap', () => {
    const long = (n) =>
      record(
        9,
        1984,
        Array.from({ length: n }, (_, i) => `T${i}`),
      )
    const under = LOOKUP_LIMIT - BATCH_MARGIN - 1
    expect(BATCH_MARGIN).toBeGreaterThanOrEqual(10)
    expect(splitLookup(long(under), [9]).get(9)).toHaveLength(under + 1)
    expect(splitLookup(long(under + 1), [9]).get(9)).toBe(null)
    expect(splitLookup(long(LOOKUP_LIMIT - 1), [9]).get(9)).toBe(null)
  })
  it('gives null for an album with fewer tracks than its own record says, or no count', () => {
    const short = record(7, 1983, TEN)
    short[0] = { ...short[0], trackCount: 12 }
    const uncounted = record(8, 1983, TEN)
    delete uncounted[0].trackCount
    const got = splitLookup([...short, ...uncounted], [7, 8])
    expect([got.get(7), got.get(8)]).toEqual([null, null])
  })
})

describe('trimming what is cached', () => {
  const fat = (o) => ({
    ...o,
    artworkUrl60: 'u',
    collectionViewUrl: 'u',
    trackViewUrl: 'u',
    copyright: 'c',
    currency: 'USD',
    country: 'USA',
    collectionPrice: 9.99,
    trackPrice: 1.29,
    collectionCensoredName: 'x',
    trackCensoredName: 'x',
    artistViewUrl: 'u',
    isStreamable: true,
  })
  it('keeps of a song search exactly what the picker reads', () => {
    const results = [
      fat(
        song({
          collectionId: 7,
          collectionArtistName: 'Mara Vell',
          artistId: 55,
        }),
      ),
    ]
    const trimmed = trimSearch({ resultCount: 1, results })
    expect(rankAlbums(ENTRY, trimmed.results)).toEqual(
      rankAlbums(ENTRY, results),
    )
    expect(trimmed.resultCount).toBe(1)
    expect(Object.keys(trimmed.results[0])).not.toContain('trackViewUrl')
    expect(JSON.stringify(trimmed).length).toBeLessThan(
      JSON.stringify(results).length,
    )
  })
  it('keeps of an album lookup what this script AND the build read', () => {
    const rows = record(7, 1983, TEN).map((r, i) =>
      fat({
        ...r,
        artistName: 'Mara Vell',
        collectionName: 'Riverbed',
        artworkUrl100: 'https://a/100x100bb.jpg',
        trackId: 900 + i,
        previewUrl: 'https://audio-ssl.itunes.apple.com/itunes-assets/p.m4a',
        trackTimeMillis: 200000,
        discNumber: 1,
        trackCount: 10,
        collectionExplicitness: 'notExplicit',
        collectionType: 'Album',
      }),
    )
    const trimmed = trimLookup({
      resultCount: rows.length,
      results: rows,
    }).results
    expect(vetAlbum(ENTRY, trimmed)).toEqual(vetAlbum(ENTRY, rows))
    const lean = (t) => ({
      id: t.trackId,
      n: t.name,
      p: t.previewUrl,
      ms: t.trackTimeMillis,
      d: t.discNumber,
      no: t.trackNumber,
    })
    expect(albumTracks(trimmed).map(lean)).toEqual(albumTracks(rows).map(lean))
    expect(trimmed[0]).toMatchObject({
      collectionId: 7,
      primaryGenreName: 'Pop',
      artworkUrl100: 'https://a/100x100bb.jpg',
      artistId: 55,
    })
    expect(Object.keys(trimmed[1])).not.toContain('trackViewUrl')
  })
  it.each([
    ['trimSearch', trimSearch],
    ['trimLookup', trimLookup],
    ['trimAlbums', trimAlbums],
  ])(
    '%s makes nothing of an answer of the wrong shape, and never throws',
    (_name, trim) => {
      for (const odd of [
        null,
        'busy',
        7,
        [],
        {},
        { results: { a: 1 } },
        { results: 'none' },
        { resultCount: 'x', results: null },
      ])
        expect(trim(odd)).toEqual({ resultCount: 0, results: [] })
      expect(
        trim({
          resultCount: 4,
          results: [null, 'x', 7, { wrapperType: 'track' }],
        }),
      ).toEqual({ resultCount: 1, results: [{ wrapperType: 'track' }] })
    },
  )
  it("keeps of an artist's album list what the edition check and the build read", () => {
    const rows = [
      fat(
        listed(2, 'Riverbed', 1983, {
          collectionExplicitness: 'notExplicit',
          artistId: 55,
        }),
      ),
    ]
    const trimmed = trimAlbums({ resultCount: 1, results: rows }).results
    expect(Object.keys(trimmed[0]).sort()).toEqual(
      [
        'artistId',
        'artistName',
        'collectionExplicitness',
        'collectionId',
        'collectionName',
        'collectionType',
        'releaseDate',
        'trackCount',
        'wrapperType',
      ].sort(),
    )
  })
})

describe('runStatus', () => {
  const ok = (year) => ({ year, status: 'ok', problems: [] })
  const song = (year, rank) => ({
    entry: { year, rank, title: 't', artist: 'a' },
    why: 'HTTP 403',
  })

  it('is complete only when the run finished with nothing left over', () => {
    expect(
      runStatus({
        years: [ok(1984)],
        pending: [],
        blocked: [],
        ending: 'finished',
      }),
    ).toEqual({
      complete: true,
      lines: [],
      notes: [],
    })
    expect(
      runStatus({
        years: [ok(1984)],
        pending: [],
        blocked: [],
        ending: 'running',
      }).complete,
    ).toBe(false)
  })

  it('says how the run ended when it did not finish', () => {
    const got = runStatus({
      years: [ok(1984)],
      pending: [],
      blocked: [],
      ending: 'interrupted (SIGINT)',
    })
    expect(got.lines).toEqual([
      'INCOMPLETE: the run was interrupted (SIGINT) before it finished. Run it again: what is cached is not asked twice.',
    ])
    expect(
      runStatus({ years: [], pending: [], blocked: [], ending: 'running' })
        .lines[0],
    ).toMatch(/^INCOMPLETE: written while the run was still going/)
    expect(
      runStatus({
        years: [],
        pending: [],
        blocked: [],
        ending: 'crashed: boom',
      }).lines[0],
    ).toMatch(/^INCOMPLETE: the run crashed \(boom\)/)
  })

  it('tells a page that is not there from a request that was refused', () => {
    const got = runStatus({
      years: [
        ok(1984),
        { year: 2031, status: 'absent', why: 'missingtitle' },
        { year: 1985, status: 'refused', why: 'HTTP 429' },
        { year: 1986, status: 'uncached', why: 'offline' },
        { year: 1987, status: 'error', why: 'bad table' },
      ],
      pending: [],
      blocked: [],
      ending: 'finished',
    })
    expect(got.complete).toBe(false)
    expect(got.lines).toEqual([
      'CHART NOT READ, 2031: Wikipedia has no such page (missingtitle).',
      'CHART NOT READ, 1985: the request was refused (HTTP 429). Run it again later; see SEED_USER_AGENT in docs/DATA.md.',
      'CHART NOT READ, 1986: not fetched (offline).',
      'CHART NOT READ, 1987: reading it failed (bad table). That is a fault in the script: the other years are not affected.',
    ])
  })

  it('is loud about a chart that read short', () => {
    const got = runStatus({
      years: [
        {
          year: 1984,
          status: 'ok',
          problems: ['98 of 100 ranks read; missing 7, 8'],
        },
      ],
      pending: [],
      blocked: [],
      ending: 'finished',
    })
    expect(got.complete).toBe(false)
    expect(got.lines).toEqual([
      'CHART LOOKS WRONG, 1984: 98 of 100 ranks read; missing 7, 8. Its songs may be missing below: check the page and the parser.',
    ])
  })

  const none = (year, rank) => ({ year, rank, title: 't', artist: 'a' })
  it('notes the songs iTunes had nothing for and the albums gone from the store — however many — and is still complete', () => {
    const got = runStatus({
      years: [ok(1984), ok(1985)],
      pending: [],
      nothing: [
        none(1985, 6),
        ...Array.from({ length: 40 }, (_, i) => none(1984, i + 1)),
      ],
      gone: [
        { id: 7, album: 'Harborlight' },
        { id: 8, album: 'Elsewhere' },
      ],
      blocked: [],
      ending: 'finished',
    })
    expect(got).toEqual({
      complete: true,
      lines: [],
      notes: [
        'ITUNES HAD NOTHING: 41 songs got an empty answer to the search while iTunes was answering other questions — 1985: 1, 1984: 40. They are no candidates, and are asked again on every run.',
        'GONE FROM THE STORE: 2 albums a search named have no record on iTunes any more — Harborlight (itunes 7), Elsewhere (itunes 8). The song went to the next album the search named, if there was one.',
      ],
    })
  })

  it('counts the songs still to look up, by reason and by year', () => {
    const got = runStatus({
      years: [ok(1984), ok(1985)],
      pending: [
        song(1984, 1),
        song(1985, 2),
        { ...song(1985, 3), why: 'call limit' },
      ],
      blocked: [
        'itunes.apple.com looks blocked: 12 failures in a row, the last HTTP 403',
      ],
      ending: 'finished',
    })
    expect(got.lines).toEqual([
      'STOPPED ASKING: itunes.apple.com looks blocked: 12 failures in a row, the last HTTP 403.',
      'PENDING: 3 songs were not looked up (HTTP 403: 2, call limit: 1) — 1984: 1, 1985: 2. Run it again: only these are asked.',
    ])
  })
})

describe('rankAlbums: a carrier for the hit itself', () => {
  const SINGLE = {
    collectionName: 'Glass Rivers - Single',
    trackCount: 2,
    collectionId: 41,
  }
  const NOW = {
    collectionName: 'Now 84',
    collectionArtistName: 'Various Artists',
    collectionId: 42,
    releaseDate: '1999-06-01T07:00:00Z',
  }
  const FILM = {
    collectionName: 'Boat Movie (Original Motion Picture Soundtrack)',
    collectionArtistName: 'Various Artists',
    collectionId: 43,
  }
  const BEST = { collectionName: 'The Best of Mara Vell', collectionId: 44 }
  const OTHER = {
    collectionArtistName: 'DJ Oatmeal',
    collectionName: 'Porridge',
    collectionId: 45,
  }
  const carrierOf = (rows) => rankAlbums(ENTRY, rows.map(song)).carrier

  it('is the single, when the song is found only as a single — under its own name', () => {
    const got = rankAlbums(ENTRY, [song(SINGLE)])
    expect(got).toMatchObject({ albums: [], skip: 'single' })
    expect(got.carrier).toEqual({
      collectionId: 41,
      artist: 'Mara Vell',
      album: 'Glass Rivers - Single',
      year: 1983,
      genre: 'Pop',
      track: 'Glass Rivers',
    })
  })

  it("is a various-artists compilation when that is all there is: the hit's act, the song's year", () => {
    expect(carrierOf([NOW])).toEqual({
      collectionId: 42,
      artist: 'Mara Vell',
      album: 'Now 84',
      // The compilation came out in 1999; the song charted in 1984.
      year: 1984,
      genre: 'Pop',
      track: 'Glass Rivers',
    })
    expect(
      carrierOf([{ ...NOW, releaseDate: '1983-02-01T07:00:00Z' }]).year,
    ).toBe(1983)
  })

  it('is a soundtrack when that is all there is', () => {
    expect(carrierOf([FILM])).toMatchObject({
      collectionId: 43,
      artist: 'Mara Vell',
      album: 'Boat Movie (Original Motion Picture Soundtrack)',
    })
  })

  it("is a guest's album when that is all there is, under the lead act's name", () => {
    const feat = { ...ENTRY, artist: 'Mara Vell featuring DJ Oatmeal' }
    const got = rankAlbums(feat, [song(OTHER)])
    expect(got.skip).toBe("another act's album")
    expect(got.carrier).toMatchObject({
      collectionId: 45,
      artist: 'Mara Vell',
      album: 'Porridge',
    })
  })

  it('is never a live take, a remix, a karaoke or a re-recorded one', () => {
    const got = rankAlbums(
      ENTRY,
      [
        { trackName: 'Glass Rivers (Live)' },
        { trackName: 'Glass Rivers (Club Remix)' },
        { collectionName: 'Karaoke Hits of Mara Vell' },
        { collectionName: 'Riverbed (Live)' },
        { collectionName: 'Glass Rivers (Re-Recorded) - Single' },
        { trackName: 'Glass Rivers (Instrumental)', ...SINGLE },
      ].map(song),
    )
    expect(got.skip).toBe('live or tribute')
    expect(got.carrier).toBeNull()
    expect(got.carriers).toEqual([])
    expect(rankAlbums(ENTRY, []).carrier).toBeNull()
  })

  it('is the album that passed the name checks, before anything else', () => {
    const got = rankAlbums(
      ENTRY,
      [
        SINGLE,
        NOW,
        { collectionId: 7 },
        { collectionId: 8, trackCount: 30 },
      ].map(song),
    )
    expect(got.albums[0].collectionId).toBe(7)
    expect(got.carrier.collectionId).toBe(7)
    expect(got.carrier.album).toBe('Riverbed')
    expect(got.carriers.map((c) => c.collectionId)).toEqual([7, 8, 41, 42])
  })

  it("prefers the act's single to a soundtrack, that to the act's compilation, that to another act's album, that to a various-artists set", () => {
    const all = [NOW, OTHER, BEST, FILM, SINGLE]
    expect(carrierOf(all).collectionId).toBe(41)
    expect(carrierOf(all.slice(0, 4)).collectionId).toBe(43)
    expect(carrierOf(all.slice(0, 3)).collectionId).toBe(44)
    expect(carrierOf(all.slice(0, 2)).collectionId).toBe(45)
    expect(
      rankAlbums(ENTRY, all.map(song)).carriers.map((c) => c.collectionId),
    ).toEqual([41, 43, 44, 45, 42])
  })

  it('takes the earliest release within a class, then the lowest id', () => {
    const sets = [
      { ...NOW, collectionId: 60 },
      { ...NOW, collectionId: 61, releaseDate: '1990-01-01T07:00:00Z' },
      { ...NOW, collectionId: 59, releaseDate: '1990-01-01T07:00:00Z' },
    ]
    expect(carrierOf(sets).collectionId).toBe(59)
  })

  it('never takes a cleaned copy when an original is there', () => {
    expect(
      carrierOf([
        { ...SINGLE, collectionId: 40, collectionExplicitness: 'cleaned' },
        { ...NOW, collectionExplicitness: 'explicit' },
      ]).collectionId,
    ).toBe(42)
    expect(
      carrierOf([{ ...SINGLE, collectionExplicitness: 'cleaned' }])
        .collectionId,
    ).toBe(41)
  })

  it("names the act as iTunes writes it on the track, never the record's", () => {
    expect(
      carrierOf([{ ...NOW, artistName: 'Mara Vell feat. DJ Oatmeal' }]).artist,
    ).toBe('Mara Vell')
  })
})

describe('songs-only rows', () => {
  const songPick = (rank, title, album = {}, why = 'single', year = 1984) => ({
    ...pick(
      rank,
      title,
      { collectionId: 41, album: `${title} - Single`, ...album },
      year,
    ),
    songsOnly: true,
    why,
  })
  const NOW = { collectionId: 50, album: 'Now 84' }

  it('groups a songs-only pick by its collection, and says why', () => {
    const rows = groupAlbums([
      songPick(30, 'Low Tide', NOW),
      songPick(3, 'Glass Rivers', NOW, 'reissue'),
      songPick(9, 'Paper Moon'),
      pick(12, 'Other Song'),
    ])
    expect(rows).toEqual([
      {
        collectionId: 50,
        artist: 'Mara Vell',
        album: 'Now 84',
        year: 1983,
        genre: 'Pop',
        hits: ['Glass Rivers', 'Low Tide'],
        places: [['1984#3'], ['1984#30']],
        bestRank: 3,
        bestYear: 1984,
        songsOnly: true,
        notes: ['songs only: reissue', 'songs only: single'],
      },
      expect.objectContaining({
        collectionId: 41,
        album: 'Paper Moon - Single',
        songsOnly: true,
        notes: ['songs only: single'],
      }),
      expect.objectContaining({ collectionId: 7, album: 'Riverbed' }),
    ])
    expect(rows[2].songsOnly).toBeUndefined()
  })

  it('never mixes the two: a vetted album wins, and the song is one more hit on it', () => {
    const rows = groupAlbums([
      // The better-placed song is the songs-only one: the row is the album's
      // all the same.
      songPick(2, 'Low Tide', {
        collectionId: 7,
        album: 'Riverbed (Whatever)',
        year: 1980,
      }),
      pick(40, 'Glass Rivers'),
    ])
    expect(rows).toEqual([
      {
        collectionId: 7,
        artist: 'Mara Vell',
        album: 'Riverbed',
        year: 1983,
        genre: 'Pop',
        hits: ['Low Tide', 'Glass Rivers'],
        places: [['1984#2'], ['1984#40']],
        bestRank: 2,
        bestYear: 1984,
      },
    ])
  })

  it('keeps a single apart from the album of the same name, and two acts on one compilation apart', () => {
    const rows = groupAlbums([
      songPick(3, 'Riverbed'),
      pick(8, 'Glass Rivers'),
      songPick(20, 'Low Tide', NOW),
      songPick(21, 'Ferry', { ...NOW, artist: 'Quiet Harbors' }),
    ])
    expect(rows.map((r) => [r.artist, r.album, Boolean(r.songsOnly)])).toEqual([
      ['Mara Vell', 'Riverbed - Single', true],
      ['Mara Vell', 'Riverbed', false],
      ['Mara Vell', 'Now 84', true],
      ['Quiet Harbors', 'Now 84', true],
    ])
  })

  const rows = groupAlbums([
    songPick(30, 'Low Tide', NOW, 'compilation'),
    songPick(3, 'Riverbed'),
    pick(12, 'Glass Rivers'),
  ])
  const text = formatCandidates(rows)

  it('are written with a star after the tier, and read back', () => {
    expect(text.split('\n').filter(Boolean)).toEqual([
      'E*|Mara Vell|Riverbed - Single|1983|Riverbed|# 1984 #3; itunes 41; genre Pop; at 1984#3; songs only: single',
      'M|Mara Vell|Riverbed|1983|Glass Rivers|# 1984 #12; itunes 7; genre Pop; at 1984#12',
      'M*|Mara Vell|Now 84|1983|Low Tide|# 1984 #30; itunes 50; genre Pop; at 1984#30; songs only: compilation',
    ])
    const back = parseCandidates(text)
    expect(back).toHaveLength(3)
    expect(back).toEqual(expect.arrayContaining(rows))
    expect(formatCandidates(back)).toBe(text)
  })

  it('are read by the seed parser as songs-only rows', () => {
    expect(parseSeed(text).map((r) => [r.tier, r.songsOnly])).toEqual([
      ['easy', true],
      ['medium', undefined],
      ['medium', true],
    ])
  })

  it('merge like any row, the single never into the album of the same name', () => {
    const old = parseCandidates(text)
    const now = groupAlbums([
      songPick(50, 'Riverbed', {}, 'single', 1985),
      songPick(60, 'Low Tide', NOW, 'compilation', 1985),
    ])
    const { albums, kept } = mergeCandidates(
      old,
      now,
      new Set(['1985#50', '1985#60']),
    )
    expect(kept).toBe(1)
    expect(
      albums
        .map((a) => [a.album, Boolean(a.songsOnly), a.places])
        .sort((a, b) => a[0].localeCompare(b[0])),
    ).toEqual([
      ['Now 84', true, [['1984#30', '1985#60']]],
      ['Riverbed', false, [['1984#12']]],
      ['Riverbed - Single', true, [['1984#3', '1985#50']]],
    ])
    expect(formatCandidates(albums)).toMatch(
      /^E\*\|Mara Vell\|Riverbed - Single\|/m,
    )
    // A run that settles every place of a songs-only row anew drops it.
    expect(
      mergeCandidates(old, [], new Set(['1984#3', '1984#30'])).albums,
    ).toEqual([expect.objectContaining({ album: 'Riverbed' })])
  })

  it('stay candidates when the seed has the record, with a note for whoever promotes them', () => {
    const seed = parseSeed(
      'E|Mara Vell|Riverbed|1983|Glass Rivers\nM*|Mara Vell|Now 84|1983|Something\nM|Mara Vell|Paper Moon|1983|\n',
    )
    const all = groupAlbums([
      songPick(
        3,
        'Low Tide',
        { collectionId: 8, album: 'Riverbed' },
        'reissue',
      ),
      pick(12, 'Glass Rivers'),
      songPick(30, 'Low Tide', NOW),
      // The single of a title track is not the album of that name.
      songPick(31, 'Paper Moon'),
    ])
    const { fresh, known } = dropKnown(all, seed)
    expect(known.map((a) => a.collectionId)).toEqual([7])
    expect(fresh.map((a) => [a.album, a.notes])).toEqual([
      [
        'Riverbed',
        ['songs only: reissue', 'in the seed as an album: add the hit there'],
      ],
      [
        'Now 84',
        [
          'songs only: single',
          'in the seed as a songs-only row: add the hit there',
        ],
      ],
      ['Paper Moon - Single', ['songs only: single']],
    ])
    // Said once, however often the file is read and written again; and gone
    // with the seed row.
    expect(dropKnown(fresh, seed).fresh).toEqual(fresh)
    expect(parseCandidates(formatCandidates(fresh))).toEqual(
      expect.arrayContaining(fresh),
    )
    expect(dropKnown(fresh, []).fresh.map((a) => a.notes)).toEqual([
      ['songs only: reissue'],
      ['songs only: single'],
      ['songs only: single'],
    ])
  })

  it('add nothing to the album counts of the report', () => {
    const NEED = { single: 4, mixed: 2, artists: 2 }
    const starred = rows.filter((r) => r.songsOnly)
    expect(cellReport(starred, [], { genreOf, need: NEED })).toEqual([])
    expect(
      cellReport(rows, [], { genreOf, need: NEED }).find(
        (r) => r.decade === 1980 && r.genre === 'Pop',
      ),
    ).toMatchObject({ easy: 0, medium: 1 })
  })
})
