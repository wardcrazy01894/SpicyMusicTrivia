import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseSeed } from './catalog.mjs'
import {
  EASY_MIN_HITS,
  EASY_TOP_RANK,
  cellReport,
  chartPage,
  dropKnown,
  formatCandidates,
  formatReport,
  groupAlbums,
  inSeed,
  leadArtist,
  parseChart,
  pickAlbum,
  rankAlbums,
  songFile,
  songTerm,
  tierOf,
  vetAlbum,
} from './charts.mjs'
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
    ).toEqual({ albums: [], skip: 'compilation' })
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
      'E|Mara Vell|Riverbed|1983|Glass / Rivers; Low, Tide|# 1984 #3, 2 charting songs; itunes 7',
      'M|Mara Vell|Second|1984|Other Song|# 1984 #12; itunes 9',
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
