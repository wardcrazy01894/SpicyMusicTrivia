/**
 * What used to be done by hand after a run (docs/DATA.md §Candidates from
 * the charts): a charting song put on the seed row its album already has,
 * and a copy of a song found by its title when no album was. Pure helpers of
 * charts.mjs; every act, song and record here is invented.
 */
import { describe, expect, it } from 'vitest'
import { parseSeed } from './catalog.mjs'
import {
  dropKnown,
  formatCandidates,
  groupAlbums,
  hitsToAdd,
  hitsToAddLines,
  inSeed,
  noCopyLines,
  parseCandidates,
  pickCopy,
  titleFile,
  titleTerm,
} from './charts.mjs'

const SEED = parseSeed(
  'E|The Quiet Harbors|Lanterns|1984|+Paper Lanterns; -Night Ferry\n' +
    'M|Mara Vell|Riverbed|1983|Glass Rivers (Run to Me)\n' +
    'M*|Tin Orchard|Left Shoe - Single|1985|Left Shoe\n',
)

const pick = (rank, title, album = {}, year = 1984) => ({
  entry: { year, rank, title, artist: album.artist ?? 'Mara Vell' },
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

describe('inSeed', () => {
  it('compares plain names: a hit marked + or - in the seed is that hit', () => {
    for (const title of ['Paper Lanterns', 'Night Ferry'])
      expect(inSeed({ title, artist: 'The Quiet Harbors' }, SEED)).toBe(true)
  })

  it('sees through the spelling of an act and a title', () => {
    expect(
      inSeed({ title: 'Glass Rivers', artist: 'Mara Vell & Odo Brandt' }, SEED),
    ).toBe(true)
    expect(
      inSeed({ title: 'Paper Lanterns, Pt. 1', artist: 'Quiet Harbors' }, SEED),
    ).toBe(false)
  })
})

describe('hitsToAdd', () => {
  it('names a charting song whose album row is in the seed without it', () => {
    const albums = groupAlbums([
      pick(3, 'Glass Rivers'),
      pick(40, 'Low Tide'),
      pick(12, 'Low Tide', {}, 1985),
      pick(9, 'New Song', { collectionId: 9, album: 'Brand New' }),
    ])
    expect(dropKnown(albums, SEED).known).toHaveLength(1)
    expect(hitsToAdd(albums, SEED)).toEqual([
      {
        artist: 'Mara Vell',
        album: 'Riverbed',
        hit: 'Low Tide',
        places: ['1985#12', '1984#40'],
      },
    ])
  })

  it('compares plain names: a marked hit is not proposed again', () => {
    const albums = groupAlbums([
      pick(5, 'Night Ferry', { artist: 'Quiet Harbors', album: 'Lanterns' }),
      pick(6, 'Paper Lanterns (Remastered)', {
        artist: 'Quiet Harbors',
        album: 'Lanterns',
      }),
      pick(7, 'Third Song', { artist: 'Quiet Harbors', album: 'Lanterns' }),
    ])
    expect(hitsToAdd(albums, SEED)).toEqual([
      {
        artist: 'The Quiet Harbors',
        album: 'Lanterns',
        hit: 'Third Song',
        places: ['1984#7'],
      },
    ])
  })

  it('names a songs-only pick whose record the seed has too, under the seed row', () => {
    const albums = groupAlbums([
      {
        ...pick(21, 'Right Shoe', {
          collectionId: 31,
          artist: 'Tin Orchard',
          album: 'Left Shoe - Single',
        }),
        songsOnly: true,
        why: 'single',
      },
    ])
    expect(hitsToAdd(albums, SEED)).toEqual([
      {
        artist: 'Tin Orchard',
        album: 'Left Shoe - Single',
        hit: 'Right Shoe',
        places: ['1984#21'],
      },
    ])
  })

  it('has nothing to say of an album the seed lacks, or one it has whole', () => {
    expect(
      hitsToAdd(
        groupAlbums([
          pick(3, 'Glass Rivers'),
          pick(9, 'New Song', { collectionId: 9, album: 'Brand New' }),
        ]),
        SEED,
      ),
    ).toEqual([])
  })

  it('names a song once, best place first, whichever list it came from', () => {
    const albums = [
      ...groupAlbums([pick(40, 'Low Tide'), pick(8, 'Other Tide')]),
      ...groupAlbums([pick(12, 'Low Tide', {}, 1985)]),
    ]
    expect(hitsToAdd(albums, SEED).map((h) => [h.hit, h.places])).toEqual([
      ['Other Tide', ['1984#8']],
      ['Low Tide', ['1985#12', '1984#40']],
    ])
  })
})

describe('hitsToAddLines / noCopyLines', () => {
  it('write the section a person works from, one song a line', () => {
    expect(
      hitsToAddLines([
        {
          artist: 'Mara Vell',
          album: 'Riverbed',
          hit: 'Low Tide',
          places: ['1985#12', '1984#40'],
        },
        {
          artist: 'Tin Orchard',
          album: 'Left Shoe - Single',
          hit: 'Right | Shoe',
          places: [],
        },
      ]),
    ).toEqual([
      'hits to add to rows already in the seed: 2',
      '  Mara Vell | Riverbed: Low Tide (1985 #12, 1984 #40)',
      '  Tin Orchard | Left Shoe - Single: Right / Shoe',
    ])
    expect(hitsToAddLines([])).toEqual([])
  })

  it('name the songs with no copy by the act, one a line', () => {
    expect(
      noCopyLines([
        { year: 1984, rank: 3, artist: 'Wumpet Vell', title: 'Zzyx Ferry' },
        { year: 1985, rank: 60, artist: 'Mara Vell', title: 'Gone' },
      ]),
    ).toEqual([
      'no copy by the act in the store: 2',
      '  1984 #3 Wumpet Vell — Zzyx Ferry',
      '  1985 #60 Mara Vell — Gone',
    ])
    expect(noCopyLines([])).toEqual([])
  })

  it('stay comments in the file: it parses as before', () => {
    const albums = groupAlbums([pick(9, 'New Song', { album: 'Brand New' })])
    const text = formatCandidates(albums, [
      ...hitsToAddLines([
        { artist: 'A', album: 'B', hit: 'C', places: ['1984#1'] },
      ]),
      ...noCopyLines([{ year: 1984, rank: 3, artist: 'X', title: 'Y' }]),
    ])
    expect(parseCandidates(text)).toHaveLength(1)
    expect(parseSeed(text)).toHaveLength(1)
  })
})

describe('titleTerm / titleFile', () => {
  it('ask for the title alone, without brackets or edition noise', () => {
    const entry = { title: 'Glass Rivers (Run to Me)', artist: 'Mara Vell' }
    expect(titleTerm(entry)).toBe('Glass Rivers Run to Me')
    expect(titleFile(entry)).toBe(
      'itunes/title-search-glass-rivers-run-to-me.json',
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

describe('pickCopy', () => {
  it('keeps a result by the act with that title: a plain studio copy', () => {
    expect(
      pickCopy(ENTRY, [
        song({ artistName: 'Somebody Else', collectionId: 1 }),
        song({ trackName: 'Other Song', collectionId: 2 }),
        song({ collectionId: 3, collectionName: 'Hits of the Year' }),
      ]),
    ).toEqual({
      copy: {
        collectionId: 3,
        artist: 'Mara Vell',
        album: 'Hits of the Year',
        year: 1983,
        genre: 'Pop',
        track: 'Glass Rivers',
      },
      take: 'studio',
      why: 'found by title',
    })
  })

  it('never takes an act whose longer name only contains the act', () => {
    expect(
      pickCopy(ENTRY, [
        song({ artistName: 'The Mara Vell Singers' }),
        song({ artistName: 'Mara Vell Experience' }),
        song({ artistName: 'Vell' }),
      ]),
    ).toBeNull()
  })

  it('prefers the act alone to a joint credit, kind for kind', () => {
    const got = pickCopy(ENTRY, [
      song({ artistName: 'Mara Vell & Odo Brandt', collectionId: 1 }),
      song({ artistName: 'Mara Vell', collectionId: 2 }),
    ])
    expect(got.copy.collectionId).toBe(2)
  })

  it('a record named for karaoke or tribute is no copy, even of a song called that', () => {
    const entry = { ...ENTRY, title: 'Karaoke' }
    expect(
      pickCopy(entry, [
        song({ trackName: 'Karaoke', collectionName: 'Karaoke Hits Vol 1' }),
      ]),
    ).toBeNull()
    // ...but its own single or album, named after the song, is.
    expect(
      pickCopy(entry, [
        song({ trackName: 'Karaoke', collectionName: 'Karaoke - Single' }),
      ]),
    ).not.toBeNull()
  })

  it('matches act and title forgivingly', () => {
    const got = pickCopy(
      { ...ENTRY, title: 'Glass Rivers Part II', artist: 'P!nk & Odo Brandt' },
      [
        song({
          artistName: 'Pink',
          trackName: 'Glass Rivers, Pt. 2',
          collectionId: 4,
        }),
      ],
    )
    expect(got.copy).toMatchObject({ collectionId: 4, artist: 'Pink' })
  })

  it.each([
    [{ collectionName: 'Karaoke Hits of 1984' }],
    [{ trackName: 'Glass Rivers (Karaoke Version)' }],
    [{ collectionName: 'A Tribute to Mara Vell' }],
    [{ trackName: 'Glass Rivers (Originally Performed by Mara Vell)' }],
    [{ collectionName: 'Lullaby Renditions of Mara Vell' }],
    [{ trackName: 'Glass Rivers (Instrumental)' }],
    [{ collectionName: 'Riverbed (Instrumentals)' }],
    [{ artistName: 'Mara Vell Tribute Band' }],
    [{ collectionArtistName: 'The Karaoke Crew' }],
    [{ trackName: 'Glass Rivers (Made Famous by Mara Vell)' }],
  ])('drops %o', (over) => {
    expect(pickCopy(ENTRY, [song(over)])).toBeNull()
  })

  it('does not drop a song for a word of its own title', () => {
    const entry = { ...ENTRY, title: 'Lullaby' }
    const got = pickCopy(entry, [
      song({ trackName: 'Lullaby', collectionName: 'Lullaby - Single' }),
    ])
    expect(got).toMatchObject({ take: 'studio' })
    expect(
      pickCopy({ ...ENTRY, title: 'Live and Learn' }, [
        song({ trackName: 'Live and Learn', collectionId: 5 }),
      ]),
    ).toMatchObject({ take: 'studio' })
    // However the store writes it.
    expect(
      pickCopy({ ...ENTRY, title: 'Live and Learn (Again)' }, [
        song({ trackName: 'LIVE AND LEARN (again)', collectionId: 6 }),
      ]),
    ).toMatchObject({ take: 'studio' })
  })

  it('prefers a plain copy; then a remix, an edit or a re-recording; a live take last', () => {
    const live = song({ trackName: 'Glass Rivers (Live)', collectionId: 11 })
    const concert = song({
      collectionName: 'Live at the Harbor',
      collectionId: 12,
    })
    const remix = song({
      trackName: 'Glass Rivers (Club Remix)',
      collectionId: 13,
    })
    const edit = song({
      trackName: 'Glass Rivers (Radio Edit)',
      collectionId: 14,
    })
    const again = song({
      trackName: 'Glass Rivers (Re-Recorded)',
      collectionId: 15,
    })
    const plain = song({ collectionId: 16, collectionName: 'Number Ones' })
    const id = (rows) => pickCopy(ENTRY, rows)?.copy.collectionId
    expect(id([live, concert, remix, edit, again, plain])).toBe(16)
    expect(id([live, concert, remix])).toBe(13)
    expect(id([concert, live, edit])).toBe(14)
    expect(id([live, again])).toBe(15)
    expect(id([concert, live])).toBe(11)
    expect(pickCopy(ENTRY, [remix])).toMatchObject({
      take: 'remix',
      why: 'found by title, a remix (no plain copy in the store)',
      copy: { track: 'Glass Rivers' },
    })
    expect(pickCopy(ENTRY, [edit]).why).toBe(
      'found by title, an edit (no plain copy in the store)',
    )
    expect(pickCopy(ENTRY, [again]).why).toBe(
      'found by title, a re-recording (no plain copy in the store)',
    )
    expect(pickCopy(ENTRY, [concert])).toMatchObject({
      take: 'live',
      why: 'found by title, a live take (no studio copy in the store)',
    })
  })

  it('counts a remaster and a single or album version as the plain copy', () => {
    for (const trackName of [
      'Glass Rivers (Remastered 2011)',
      'Glass Rivers (Single Version)',
      'Glass Rivers (Mono Mix)',
    ])
      expect(pickCopy(ENTRY, [song({ trackName })])).toMatchObject({
        take: 'studio',
        copy: { track: 'Glass Rivers' },
      })
  })

  it("among equals: an original before a bleeped copy, the act's own record before a various one, the earliest, the lowest id", () => {
    const id = (rows) => pickCopy(ENTRY, rows).copy.collectionId
    expect(
      id([
        song({ collectionId: 20, collectionExplicitness: 'cleaned' }),
        song({ collectionId: 21 }),
      ]),
    ).toBe(21)
    expect(
      id([
        song({ collectionId: 22, collectionArtistName: 'Various Artists' }),
        song({ collectionId: 23, releaseDate: '1990-01-01T00:00:00Z' }),
      ]),
    ).toBe(23)
    expect(
      id([
        song({ collectionId: 25, releaseDate: '1990-01-01T00:00:00Z' }),
        song({ collectionId: 26 }),
        song({ collectionId: 24 }),
      ]),
    ).toBe(24)
  })

  it('passes over records known not to carry the song, and non-songs', () => {
    expect(
      pickCopy(
        ENTRY,
        [song({ collectionId: 30 }), song({ collectionId: 31 })],
        {
          without: new Set([30]),
        },
      ).copy.collectionId,
    ).toBe(31)
    expect(pickCopy(ENTRY, [song({ kind: 'music-video' })])).toBeNull()
    expect(pickCopy(ENTRY, [song({ collectionId: undefined })])).toBeNull()
    expect(pickCopy(ENTRY, [])).toBeNull()
  })

  it('dates the row by the song: never after the chart it was on', () => {
    expect(
      pickCopy(ENTRY, [song({ releaseDate: '2009-01-01T00:00:00Z' })]).copy
        .year,
    ).toBe(1984)
  })

  it('makes a songs-only row that says how the copy was found', () => {
    const got = pickCopy(ENTRY, [
      song({ collectionName: 'Live at the Harbor', collectionId: 12 }),
    ])
    const [row] = groupAlbums([
      { entry: ENTRY, album: got.copy, songsOnly: true, why: got.why },
    ])
    const text = formatCandidates([row])
    expect(text).toBe(
      'E*|Mara Vell|Live at the Harbor|1983|Glass Rivers|# 1984 #3; itunes 12; genre Pop; at 1984#3; songs only: found by title, a live take (no studio copy in the store)\n',
    )
    expect(parseCandidates(text)).toEqual([row])
  })
})
