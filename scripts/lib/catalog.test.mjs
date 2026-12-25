import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  GROUP_LABEL,
  albumGenre,
  albumIdFor,
  albumTracks,
  artworkBase,
  cleanName,
  matchHit,
  parseGenreOverrides,
  parseSeed,
  pickCollection,
  pickLyrics,
  rankCollections,
  artistIdFrom,
  seedKey,
  slug,
  songRating,
} from './catalog.mjs'
import { GENRES, genreOf } from '../../src/lib/filter.ts'

describe('parseSeed', () => {
  it('reads rows, skipping comments and blanks', () => {
    const rows = parseSeed(
      '# comment\n\nE|Some Artist|Some Album|1999|Hit One; Hit Two\nH|Other|Deep Cut|2004|\n',
    )
    expect(rows).toEqual([
      {
        tier: 'easy',
        artist: 'Some Artist',
        album: 'Some Album',
        year: 1999,
        hits: ['Hit One', 'Hit Two'],
      },
      {
        tier: 'hard',
        artist: 'Other',
        album: 'Deep Cut',
        year: 2004,
        hits: [],
      },
    ])
  })
  it('reads D — easy within its decade — as a medium album that says so', () => {
    expect(parseSeed('D|Old Act|Then Famous|1964|A Hit\n')).toEqual([
      {
        tier: 'medium',
        decadeEasy: true,
        artist: 'Old Act',
        album: 'Then Famous',
        year: 1964,
        hits: ['A Hit'],
      },
    ])
  })
  it('reads G — easy within its genre — as a medium album that says so', () => {
    expect(parseSeed('G|A Choir|Sunday Best|2011|A Hymn\n')).toEqual([
      {
        tier: 'medium',
        genreEasy: true,
        artist: 'A Choir',
        album: 'Sunday Best',
        year: 2011,
        hits: ['A Hymn'],
      },
    ])
  })
  it('reads a starred tier as a songs-only row: its hits are played, the record is no album', () => {
    expect(
      parseSeed(
        'M*|Lone Act|One Song - Single|2021|One Song\nE*|Lone Act|Film Songs|2019|Theme\n',
      ),
    ).toEqual([
      {
        tier: 'medium',
        songsOnly: true,
        artist: 'Lone Act',
        album: 'One Song - Single',
        year: 2021,
        hits: ['One Song'],
      },
      {
        tier: 'easy',
        songsOnly: true,
        artist: 'Lone Act',
        album: 'Film Songs',
        year: 2019,
        hits: ['Theme'],
      },
    ])
  })
  it('reads a starred tier on any of the tiers, and refuses a stray star', () => {
    expect(parseSeed('M*|An Act|A Hit - Single|1964|A Hit\n')).toEqual([
      {
        tier: 'medium',
        songsOnly: true,
        artist: 'An Act',
        album: 'A Hit - Single',
        year: 1964,
        hits: ['A Hit'],
      },
    ])
    expect(parseSeed('E*|A|B|1999|x')[0]).toMatchObject({
      tier: 'easy',
      songsOnly: true,
    })
    expect(() => parseSeed('E**|A|B|1999|')).toThrow(/line 1/)
    expect(() => parseSeed('*|A|B|1999|')).toThrow(/line 1/)
  })
  it('reads B — easy within its decade AND within its genre — as a medium album marked both ways', () => {
    expect(parseSeed('B|Genre Act|Known To Fans|1994|A Hit\n')).toEqual([
      {
        tier: 'medium',
        decadeEasy: true,
        genreEasy: true,
        artist: 'Genre Act',
        album: 'Known To Fans',
        year: 1994,
        hits: ['A Hit'],
      },
    ])
  })
  it('refuses a bad tier, a bad year and a duplicate album', () => {
    expect(() => parseSeed('X|A|B|1999|')).toThrow(/line 1/)
    expect(() => parseSeed('E|A|B|99|')).toThrow(/line 1/)
    expect(() => parseSeed('E|A|B|1999|\nM|a|b|2000|')).toThrow(/duplicate/)
  })
  it('keys a row by artist and album, even a symbol-only title', () => {
    expect(seedKey({ artist: 'Ed Sheeran', album: '÷ (Divide)' })).toBe(
      'ed sheeran|divide',
    )
    expect(seedKey({ artist: 'A', album: '÷' })).toBe('a|÷')
  })
})

describe('cleanName', () => {
  it('drops edition and guest noise', () => {
    expect(cleanName('Thriller (25th Anniversary) [Deluxe Edition]')).toBe(
      'Thriller',
    )
    expect(cleanName('The Girl Is Mine (with Paul McCartney)')).toBe(
      'The Girl Is Mine',
    )
    expect(cleanName('Stan (feat. Dido)')).toBe('Stan')
    expect(cleanName('Come Together - Remastered 2009')).toBe('Come Together')
    expect(cleanName('Money - 2011 Remaster')).toBe('Money')
    expect(cleanName('Fearless (Taylor’s Version)')).toBe('Fearless')
    expect(cleanName('Hello - Single')).toBe('Hello')
  })
  it('keeps brackets and dashes that belong to the title', () => {
    expect(cleanName('I Wanna Dance with Somebody (Who Loves Me)')).toBe(
      'I Wanna Dance with Somebody (Who Loves Me)',
    )
    expect(cleanName("(What's the Story) Morning Glory?")).toBe(
      "(What's the Story) Morning Glory?",
    )
    expect(cleanName('Undone - The Sweater Song')).toBe(
      'Undone - The Sweater Song',
    )
    expect(cleanName('Mercy Mercy Me (The Ecology)')).toBe(
      'Mercy Mercy Me (The Ecology)',
    )
  })
})

const col = (over) => ({
  wrapperType: 'collection',
  collectionId: 1,
  collectionName: 'Thriller',
  artistName: 'Michael Jackson',
  trackCount: 9,
  releaseDate: '1982-11-30T08:00:00Z',
  collectionExplicitness: 'notExplicit',
  ...over,
})
const seed = { artist: 'Michael Jackson', album: 'Thriller', year: 1982 }

describe('pickCollection', () => {
  it('prefers the plain edition over a deluxe one, whatever the order', () => {
    const deluxe = col({
      collectionId: 2,
      collectionName: 'Thriller (25th Anniversary) [Deluxe Edition]',
      trackCount: 35,
    })
    expect(pickCollection(seed, [deluxe, col({})]).collectionId).toBe(1)
    expect(pickCollection(seed, [deluxe]).collectionId).toBe(2)
  })
  it('skips other artists, other titles, singles and bleeped editions', () => {
    expect(
      pickCollection(seed, [col({ artistName: 'Tribute Band X' })]),
    ).toBeNull()
    expect(
      pickCollection(seed, [col({ collectionName: 'Thriller Live' })]),
    ).toBeNull()
    expect(pickCollection(seed, [col({ trackCount: 1 })])).toBeNull()
    const clean = col({ collectionId: 3, collectionExplicitness: 'cleaned' })
    const explicit = col({
      collectionId: 4,
      collectionExplicitness: 'explicit',
    })
    expect(pickCollection(seed, [clean, explicit]).collectionId).toBe(4)
  })
  it('matches a nickname in brackets and a symbol title loosely', () => {
    expect(
      pickCollection(
        { artist: 'Weezer', album: 'Weezer (Blue Album)', year: 1994 },
        [
          col({
            artistName: 'Weezer',
            collectionName: 'Weezer',
            trackCount: 10,
          }),
        ],
      ),
    ).not.toBeNull()
    expect(
      pickCollection(
        { artist: 'Ed Sheeran', album: '÷ (Divide)', year: 2017 },
        [
          col({
            artistName: 'Ed Sheeran',
            collectionName: '÷ (Deluxe)',
            trackCount: 16,
          }),
        ],
      ),
    ).not.toBeNull()
  })
  it('ranks by edition, then year, then an ordinary length; score 0 is a confident match', () => {
    const ranked = rankCollections(seed, [
      col({ collectionId: 5, trackCount: 5 }),
      col({ collectionId: 6, releaseDate: '2008-01-01' }),
      col({ collectionId: 7, trackCount: 12 }),
      col({ collectionId: 7, trackCount: 12 }),
      col({
        collectionId: 8,
        collectionName: 'Thriller (Platinum Edition) - EP',
      }),
    ])
    expect(ranked.map((r) => r.collectionId)).toEqual([7, 5, 6, 8])
    expect(ranked[0].score).toBe(0)
    expect(ranked[2].score).toBeGreaterThan(0)
  })
  it('reads the artist id off the results, by exact name', () => {
    expect(
      artistIdFrom(seed, [
        { artistId: 9, artistName: 'Michael Jackson Tribute Band' },
        { artistId: 3, artistName: 'Michael Jackson' },
        { artistId: 3, artistName: 'Michael Jackson' },
        { artistId: 4, artistName: 'michael jackson' },
      ]),
    ).toBe(3)
    expect(
      artistIdFrom(seed, [{ artistId: 9, artistName: 'Someone Else' }]),
    ).toBeNull()
  })
  it('treats "The" in an artist name as optional', () => {
    expect(
      pickCollection(
        { artist: 'Goo Goo Dolls', album: 'Thriller', year: 1982 },
        [col({ artistName: 'The Goo Goo Dolls' })],
      ),
    ).not.toBeNull()
  })
})

const track = (n, name, over = {}) => ({
  wrapperType: 'track',
  kind: 'song',
  trackId: 100 + n,
  trackNumber: n,
  discNumber: 1,
  trackName: name,
  ...over,
})

describe('albumTracks', () => {
  it('orders by disc and number, cleans names, drops videos and duplicates', () => {
    const tracks = albumTracks([
      col({}),
      track(2, 'Second (Remastered 2011)'),
      track(1, 'First'),
      track(3, 'A Video', { kind: 'music-video' }),
      track(1, 'Bonus', { discNumber: 2 }),
      track(4, 'First - Single Version'),
    ])
    expect(tracks.map((t) => t.name)).toEqual(['First', 'Second', 'Bonus'])
  })
  it('caps a sprawling edition', () => {
    const many = Array.from({ length: 60 }, (_, i) => track(i + 1, `Song ${i}`))
    expect(albumTracks(many)).toHaveLength(40)
  })
})

describe('matchHit', () => {
  const tracks = [
    { name: 'Wanna Be Startin’ Somethin’' },
    { name: '(You Gotta) Fight for Your Right (To Party)' },
    { name: 'Bad' },
    { name: 'Badlands' },
    { name: 'Another Brick in the Wall, Pt. 2' },
  ]
  it('finds a hit by exact, prefixed or contained title', () => {
    expect(matchHit('Bad', tracks).name).toBe('Bad')
    expect(matchHit('Fight for Your Right', tracks).name).toMatch(/Fight/)
    expect(matchHit('another brick in the wall pt 2', tracks).name).toMatch(
      /Brick/,
    )
    expect(matchHit("Wanna Be Startin' Somethin'", tracks).name).toMatch(
      /Wanna/,
    )
  })
  it('is null for a song that is not on the album', () => {
    expect(matchHit('Billie Jean', tracks)).toBeNull()
    expect(matchHit('Lands', tracks)).toBeNull()
    expect(matchHit('', tracks)).toBeNull()
  })
})

describe('small helpers', () => {
  it('slugs names, even symbol-only ones', () => {
    expect(slug('Florence + the Machine')).toBe('florence-the-machine')
    expect(slug('AC/DC')).toBe('ac-dc')
    expect(slug('÷')).toBe('xf7')
  })
  it('strips the size from an artwork URL', () => {
    expect(artworkBase('https://x.test/a/b.jpg/100x100bb.jpg')).toBe(
      'https://x.test/a/b.jpg',
    )
  })
})

describe('pickLyrics', () => {
  const rec = (over) => ({
    id: 1,
    duration: 200,
    instrumental: false,
    plainLyrics: 'x'.repeat(300),
    ...over,
  })
  it('takes the record closest in length, with real lyrics', () => {
    const got = pickLyrics(
      [
        rec({ id: 1, duration: 207 }),
        rec({ id: 2, duration: 201 }),
        rec({ id: 3 }),
      ],
      200,
    )
    expect(got.id).toBe(3)
  })
  it('skips instrumentals, stubs and wrong-length versions', () => {
    expect(pickLyrics([rec({ instrumental: true })], 200)).toBeNull()
    expect(pickLyrics([rec({ plainLyrics: 'short' })], 200)).toBeNull()
    expect(pickLyrics([rec({ plainLyrics: null })], 200)).toBeNull()
    expect(pickLyrics([rec({ duration: 260 })], 200)).toBeNull()
    expect(pickLyrics([], 200)).toBeNull()
  })
})

describe('a rating of its own for one song (a mark before a hit)', () => {
  it('reads the marks and keeps the hit names plain', () => {
    const [row] = parseSeed(
      'E|Some Artist|Some Album|1999|Big Hit; -Lesser Hit; +Other\n',
    )
    expect(row.hits).toEqual(['Big Hit', 'Lesser Hit', 'Other'])
    expect(row.marks).toEqual({ 'Lesser Hit': '-', Other: '+' })
    // A row with no marks carries none.
    expect(parseSeed('E|A|B|1999|Hit One\n')[0].marks).toBeUndefined()
  })

  it('a title is never just a mark, and a hit is never marked twice over', () => {
    expect(() => parseSeed('E|A|B|1999|-\n')).toThrow(/line 1/)
    expect(() => parseSeed('E|A|B|1999|Hit; -Hit\n')).toThrow(/line 1/)
  })

  it('+ is easy everywhere; - is one notch below the row', () => {
    const row = (t) => parseSeed(`${t}|A|B|1999|X\n`)[0]
    for (const t of ['E', 'B', 'D', 'G', 'M', 'H'])
      expect(songRating(row(t), '+')).toEqual({ t: 'easy' })
    // Below easy everywhere: easy within its decade and genre.
    expect(songRating(row('E'), '-')).toEqual({ t: 'medium', de: 1, ge: 1 })
    // Below easy somewhere: plain medium.
    for (const t of ['B', 'D', 'G'])
      expect(songRating(row(t), '-')).toEqual({ t: 'medium' })
    expect(songRating(row('M'), '-')).toEqual({ t: 'hard' })
    expect(() => songRating(row('H'), '-')).toThrow(/hard/)
    // No mark: the song has the row's rating, and says nothing of its own.
    expect(songRating(row('E'), undefined)).toEqual({})
  })
})

describe('genre overrides (data/genres.json)', () => {
  const seeds = parseSeed(
    'B|Switchfoot|The Beautiful Letdown|2003|Meant to Live\n' +
      'E|Prince|Purple Rain|1984|When Doves Cry',
  )

  it('reads an album key and a group into the label the catalogue carries', () => {
    const overrides = parseGenreOverrides(
      { 'switchfoot|the beautiful letdown': 'Rock' },
      seeds,
    )
    expect(overrides.get('switchfoot|the beautiful letdown')).toBe('Rock')
    expect(overrides.size).toBe(1)
  })

  it('writes a label for every group that the app reads back as that group', () => {
    const groups = GENRES.filter((g) => g !== 'Other')
    expect(Object.keys(GROUP_LABEL).sort()).toEqual([...groups].sort())
    for (const group of groups) expect(genreOf(GROUP_LABEL[group])).toBe(group)
  })

  it('carries a group whose name is no iTunes label as one that is', () => {
    const overrides = parseGenreOverrides(
      { 'prince|purple rain': 'R&B' },
      seeds,
    )
    expect(genreOf(overrides.get('prince|purple rain'))).toBe('R&B')
  })

  it('refuses a group the app does not have', () => {
    expect(() =>
      parseGenreOverrides({ 'prince|purple rain': 'Funk' }, seeds),
    ).toThrow(/genres\.json: "Funk" is not a genre group.*prince\|purple rain/)
  })

  it('refuses a group that is only a property every object has', () => {
    expect(() =>
      parseGenreOverrides({ 'prince|purple rain': 'constructor' }, seeds),
    ).toThrow(/not a genre group/)
  })

  it('refuses a file that is no object at all', () => {
    expect(() => parseGenreOverrides(null, seeds)).toThrow(/expected an object/)
    expect(() => parseGenreOverrides(5, seeds)).toThrow(/expected an object/)
  })

  it('refuses "Other": an override names where an album belongs', () => {
    expect(() =>
      parseGenreOverrides({ 'prince|purple rain': 'Other' }, seeds),
    ).toThrow(/not a genre group/)
  })

  it('refuses a key that is no row of the seed, so an override cannot go stale', () => {
    expect(() =>
      parseGenreOverrides(
        { 'switchfoot|the beautiful let down': 'Rock' },
        seeds,
      ),
    ).toThrow(
      /genres\.json: no album in albums\.psv.*switchfoot\|the beautiful let down/,
    )
  })

  it('refuses anything that is not an object of strings', () => {
    expect(() => parseGenreOverrides([], seeds)).toThrow(/genres\.json/)
    expect(() =>
      parseGenreOverrides({ 'prince|purple rain': 3 }, seeds),
    ).toThrow(/not a genre group/)
  })

  it('leaves an album without an override under its iTunes label', () => {
    const overrides = parseGenreOverrides(
      { 'switchfoot|the beautiful letdown': 'Rock' },
      seeds,
    )
    expect(albumGenre(seeds[0], 'Pop', overrides)).toBe('Rock')
    expect(albumGenre(seeds[1], 'Soundtrack', overrides)).toBe('Soundtrack')
    expect(albumGenre(seeds[1], undefined, overrides)).toBe('Music')
  })

  it('gives a songs-only row an id of its own on the record it shares', () => {
    const [album, single] = parseSeed(
      'E|Prince|Purple Rain|1984|When Doves Cry\n' +
        'E*|Bruce Channel|Dirty Dancing|1962|Hey! Baby',
    )
    expect(albumIdFor(album, 123)).toBe('al123')
    expect(albumIdFor(single, 456)).toBe('al456-bruce-channel')
  })

  // The REAL files: public/catalog.json must be the build of data/genres.json.
  it('the built catalogue carries every override (rebuild after editing genres.json)', () => {
    const read = (file) =>
      readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
    const rows = parseSeed(read('data/albums.psv'))
    const overrides = parseGenreOverrides(
      JSON.parse(read('data/genres.json')),
      rows,
    )
    const pinned = JSON.parse(read('data/pins.json')).albums
    const built = new Map(
      JSON.parse(read('public/catalog.json')).albums.map((al) => [al.id, al.g]),
    )
    for (const row of rows) {
      const label = overrides.get(seedKey(row))
      if (label === undefined) continue
      const id = albumIdFor(row, pinned[seedKey(row)])
      expect(built.get(id), `${seedKey(row)} (${id})`).toBe(label)
    }
  })
})
