import { describe, expect, it } from 'vitest'
import type { Album } from '../types'
import {
  appleUrl,
  artUrl,
  buildIndex,
  coverSongs,
  hiddenTracks,
  isFiller,
  isSelfTitled,
  isTitleTrack,
  namesArtist,
  whoseHidden,
} from './catalog'
import { makeCatalog } from '../test/fixture'

const album = (over: Partial<Album>): Album => ({
  id: 'al1',
  n: 'Purple Rain',
  a: 'prince',
  y: 1984,
  g: 'Pop',
  t: 'easy',
  art: 'img.example/x',
  tr: ['Let’s Go Crazy', 'Take Me with U', 'Purple Rain', 'Rainy Day'],
  h: [0],
  ...over,
})

describe('title tracks and self-titled albums', () => {
  it('spots a track that carries the album title (whole words)', () => {
    const a = album({})
    expect(isTitleTrack(a, 'Purple Rain')).toBe(true)
    expect(isTitleTrack(a, 'Purple Rain (Reprise)')).toBe(true)
    expect(isTitleTrack(a, 'Purple Raincoat')).toBe(false)
    expect(isTitleTrack(album({ n: 'Bad' }), 'Badlands')).toBe(false)
    // A nickname in brackets is not part of the title.
    expect(isTitleTrack(album({ n: 'Weezer (Blue Album)' }), 'Weezer')).toBe(
      true,
    )
  })
  it('names three songs for the cover hint, never the title track', () => {
    expect(coverSongs(album({ h: [2, 0] }))).toEqual([
      'Let’s Go Crazy',
      'Take Me with U',
      'Rainy Day',
    ])
    expect(coverSongs(album({ h: [] }))).not.toContain('Purple Rain')
  })
  it('hides the hits and the title track', () => {
    expect([...hiddenTracks(album({}))].sort()).toEqual([0, 2])
  })
  it('knows an album named after its artist', () => {
    expect(
      isSelfTitled(album({ n: 'The Doors' }), { id: 'd', n: 'The Doors' }),
    ).toBe(true)
    expect(
      isSelfTitled(album({ n: 'Whitney' }), { id: 'w', n: 'Whitney Houston' }),
    ).toBe(true)
    expect(
      isSelfTitled(album({ n: 'Whitney Houston' }), {
        id: 'w',
        n: 'Whitney Houston',
      }),
    ).toBe(true)
    expect(isSelfTitled(album({}), { id: 'p', n: 'Prince' })).toBe(false)
  })
})

describe('"Whose Album?" hides what names the artist', () => {
  const prince = { id: 'prince', n: 'Prince' }
  const stones = { id: 'stones', n: 'The Rolling Stones' }
  it('spots a title that names the artist (whole name or a distinctive word)', () => {
    expect(namesArtist('Prince Charming', prince)).toBe(true)
    expect(namesArtist('Princess', prince)).toBe(false)
    expect(namesArtist('Rolling Stones Blues', stones)).toBe(true)
    expect(namesArtist('Stones in My Passway', stones)).toBe(true)
    expect(namesArtist('Rock and Roll', stones)).toBe(false)
  })
  it('hides the hits and any track naming the artist, not the title track', () => {
    const a = album({
      tr: [
        'Let’s Go Crazy',
        'Purple Rain',
        'Prince Charming',
        'Rainy Day',
        'Baby',
      ],
      h: [0],
    })
    expect([...whoseHidden(a, prince)].sort()).toEqual([0, 2])
  })
})

describe('buildIndex', () => {
  const ix = buildIndex(makeCatalog(6, 4))
  it('builds a pool per kind with stable keys', () => {
    expect(ix.pools.tracks).toHaveLength(12)
    expect(ix.pools.cover).toHaveLength(12)
    expect(ix.pools.clip).toHaveLength(36)
    expect(ix.pools.finish).toHaveLength(36)
    expect(ix.pools.lyric).toHaveLength(36)
    expect(ix.pools.tracks[0]).toEqual({
      key: 'tracks:al1000',
      kind: 'tracks',
      id: 'al1000',
      tier: 'easy',
      decadeEasy: false,
      genreEasy: false,
      artist: 'artist-0',
      year: 1970,
      era: 'classic',
      genre: 'Pop',
    })
    expect(ix.item.get('clip:s5000')?.artist).toBe('artist-0')
  })
  it('a songs-only record (`so`) gives its songs to the song games and is never an album', () => {
    const c = makeCatalog(6, 4)
    const single = c.albums[0]
    single.so = 1
    const got = buildIndex(c)
    for (const kind of ['tracks', 'cover'] as const)
      expect(got.pools[kind].some((it) => it.id === single.id)).toBe(false)
    const songs = c.songs.filter((s) => s.al === single.id).map((s) => s.id)
    expect(songs).toHaveLength(3)
    for (const kind of ['clip', 'finish', 'lyric'] as const)
      for (const id of songs)
        expect(got.item.has(`${kind}:${id}`), `${kind}:${id}`).toBe(true)
    // Not a title the album box suggests; its songs still are song titles.
    expect(got.albumTitles).not.toContain(single.n)
    expect(got.albumTitles).toHaveLength(11)
    expect(got.songTitles).toContain(c.songs.find((s) => s.al === single.id)!.n)
  })
  it('keeps songs without a clip or lyrics out of those pools', () => {
    const c = makeCatalog(6, 4)
    delete c.songs[0].p
    c.songs[1].lm = 'o'
    delete c.songs[2].ly
    const x = buildIndex(c)
    expect(x.pools.clip).toHaveLength(35)
    expect(x.pools.finish).toHaveLength(34)
    expect(x.pools.lyric).toHaveLength(35)
  })
  it('keeps self-titled albums out of "name the artist" and thin albums out of the track list', () => {
    const c = makeCatalog(6, 4)
    c.albums[0].n = 'The Ambers'
    c.albums[1].tr = c.albums[1].tr.slice(0, 6)
    const x = buildIndex(c)
    expect(x.pools.cover.map((i) => i.id)).not.toContain(c.albums[0].id)
    expect(x.pools.tracks.map((i) => i.id)).not.toContain(c.albums[1].id)
  })
  it('builds a "Whose Album?" pool: albums, never self-titled, never thin (issue #71)', () => {
    expect(ix.pools.whose).toHaveLength(12)
    expect(ix.pools.whose[0]).toMatchObject({
      key: 'whose:al1000',
      kind: 'whose',
      id: 'al1000',
      artist: 'artist-0',
    })
    expect(ix.item.get('whose:al1001')?.artist).toBe('artist-0')
    const c = makeCatalog(6, 4)
    c.albums[0].n = 'The Ambers'
    c.albums[1].tr = c.albums[1].tr.slice(0, 6)
    c.albums[2].so = 1
    const x = buildIndex(c)
    const ids = x.pools.whose.map((i) => i.id)
    expect(ids).not.toContain(c.albums[0].id)
    expect(ids).not.toContain(c.albums[1].id)
    expect(ids).not.toContain(c.albums[2].id)
    expect(ids).toHaveLength(9)
  })
  it('builds a "What Year?" pool: every song, clip and lyrics or not, rated as the song is', () => {
    expect(ix.pools.year).toHaveLength(ix.catalog.songs.length)
    expect(ix.pools.year[0]).toMatchObject({
      key: 'year:s5000',
      kind: 'year',
      id: 's5000',
      artist: 'artist-0',
      year: ix.album.get('al1000')!.y,
    })
    const c = makeCatalog(6, 4)
    delete c.songs[0].p
    delete c.songs[0].ly
    c.songs[1].t = 'hard'
    c.albums[2].so = 1
    const x = buildIndex(c)
    expect(x.pools.year).toHaveLength(c.songs.length)
    expect(x.item.get('year:s5001')?.tier).toBe('hard')
  })
  it('makes sorted, de-duplicated autocomplete lists', () => {
    const c = makeCatalog(3, 3)
    c.albums[1].tr[9] = c.albums[0].tr[0].toUpperCase()
    const x = buildIndex(c)
    expect(x.artistNames).toHaveLength(3)
    expect(x.albumTitles).toHaveLength(6)
    expect(x.songTitles).toHaveLength(59)
    expect([...x.songTitles]).toEqual(
      [...x.songTitles].sort((a, b) =>
        a.localeCompare(b, 'en', { sensitivity: 'base' }),
      ),
    )
  })
})

describe('song autocomplete: only things that are songs (issue #13)', () => {
  it('knows a skit, an interlude, an intro or an outro when it sees one', () => {
    for (const filler of [
      'Paul (Skit)',
      'Bar One [Skit]',
      'School Spirit Skit 1',
      'Interlude',
      'Bamboo (Interlude)',
      'Interlude: Pledge',
      'Buried Alive Interlude',
      'Intro',
      'The Chronic (Intro)',
      'G Funk Intro',
      'Intro-Lude',
      'Outro',
      'I Pray (outro)',
      'Manifest/Outro',
      '((home movie: 1994))',
      '!!!!!!!',
      '?',
    ])
      expect(isFiller(filler), filler).toBe(true)
  })
  it('leaves real songs alone, however they are punctuated', () => {
    for (const song of [
      'Home',
      '(Nice Dream)',
      '(You Drive Me) Crazy',
      '...Baby One More Time',
      "'Till I Collapse",
      '#41',
      '22',
      'i',
      'XO',
      'Introduction to Love',
      'Skittles',
      'Wasted Time (Reprise)',
      'Devil in a New Dress',
      'Outrospection',
    ])
      expect(isFiller(song), song).toBe(false)
  })
  it('keeps filler out of the song list — unless it is one of the answers', () => {
    const c = makeCatalog(3, 3)
    c.albums[0].tr[1] = 'Lunch Break (Skit)'
    c.albums[0].tr[2] = '((home movie: 1994))'
    // A hit that happens to be called "Intro" is a song people are asked for.
    const hit = c.songs.find((s) => s.al === c.albums[1].id)!
    const at = c.albums[1].tr.indexOf(hit.n)
    c.albums[1].tr[at] = 'Intro'
    hit.n = 'Intro'
    const x = buildIndex(c)
    expect(x.songTitles).not.toContain('Lunch Break (Skit)')
    expect(x.songTitles).not.toContain('((home movie: 1994))')
    expect(x.songTitles).toContain('Intro')
    expect(x.songTitles).toHaveLength(58)
    // The album's own track list is untouched: Track List shows it all.
    expect(x.album.get(c.albums[0].id)!.tr).toContain('Lunch Break (Skit)')
  })
})

describe('links', () => {
  it('builds artwork and Apple Music URLs from ids', () => {
    const a = album({
      id: 'al269572838',
      art: 'is1-ssl.mzstatic.com/image/x.jpg',
    })
    expect(artUrl(a, 12)).toBe(
      'https://is1-ssl.mzstatic.com/image/x.jpg/12x12bb.jpg',
    )
    expect(appleUrl(a)).toBe('https://music.apple.com/us/album/269572838')
    expect(appleUrl(a, { id: 's42', n: 'x', al: a.id })).toBe(
      'https://music.apple.com/us/album/269572838?i=42',
    )
    // A songs-only record's id carries its artist: the link is the record's.
    const so = { ...a, id: 'al269572838-some-act', so: 1 as const }
    expect(appleUrl(so)).toBe('https://music.apple.com/us/album/269572838')
    expect(appleUrl(so, { id: 's42', n: 'x', al: so.id })).toBe(
      'https://music.apple.com/us/album/269572838?i=42',
    )
  })
})

describe('a song with a rating of its own', () => {
  it('is asked at its own rating in the song games; the album keeps its own', () => {
    const c = makeCatalog(4, 4)
    const album = c.albums[0]
    const [first, second] = c.songs.filter((s) => s.al === album.id)
    expect(album.t).toBe('easy')
    // One song a notch down (easy within decade and genre), one untouched.
    const marked = {
      ...first,
      t: 'medium' as const,
      de: 1 as const,
      ge: 1 as const,
    }
    const ix = buildIndex({
      ...c,
      songs: c.songs.map((s) => (s.id === first.id ? marked : s)),
    })
    for (const kind of ['clip', 'finish', 'lyric'] as const) {
      const it = ix.item.get(`${kind}:${first.id}`)
      if (!it) continue
      expect(it.tier).toBe('medium')
      expect(it.decadeEasy).toBe(true)
      expect(it.genreEasy).toBe(true)
    }
    expect(ix.item.get(`clip:${first.id}`)!.tier).toBe('medium')
    expect(ix.item.get(`clip:${second.id}`)!.tier).toBe('easy')
    expect(ix.item.get(`tracks:${album.id}`)!.tier).toBe('easy')
    expect(ix.item.get(`cover:${album.id}`)!.tier).toBe('easy')
  })

  it('a song rated plain medium on an album that is easy within its decade drops the flags', () => {
    const c = makeCatalog(4, 4)
    const album = {
      ...c.albums[0],
      t: 'medium' as const,
      de: 1 as const,
      ge: 1 as const,
    }
    const [first, second] = c.songs.filter((s) => s.al === album.id)
    const ix = buildIndex({
      ...c,
      albums: c.albums.map((a) => (a.id === album.id ? album : a)),
      songs: c.songs.map((s) =>
        s.id === first.id ? { ...s, t: 'medium' as const } : s,
      ),
    })
    const own = ix.item.get(`clip:${first.id}`)!
    expect([own.tier, own.decadeEasy, own.genreEasy]).toEqual([
      'medium',
      false,
      false,
    ])
    const inherits = ix.item.get(`clip:${second.id}`)!
    expect([inherits.tier, inherits.decadeEasy, inherits.genreEasy]).toEqual([
      'medium',
      true,
      true,
    ])
  })

  it('an easy song on a medium record is easy', () => {
    const c = makeCatalog(4, 0)
    const [first] = c.songs
    const ix = buildIndex({
      ...c,
      songs: c.songs.map((s) =>
        s.id === first.id ? { ...s, t: 'easy' as const } : s,
      ),
    })
    expect(ix.item.get(`clip:${first.id}`)!.tier).toBe('easy')
  })
})
