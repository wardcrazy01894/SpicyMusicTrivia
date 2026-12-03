import { describe, expect, it } from 'vitest'
import type { Album } from '../types'
import {
  appleUrl,
  artUrl,
  buildIndex,
  coverSongs,
  hiddenTracks,
  isSelfTitled,
  isTitleTrack,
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
      artist: 'artist-0',
      year: 1970,
      era: 'classic',
      genre: 'Pop',
    })
    expect(ix.item.get('clip:s5000')?.artist).toBe('artist-0')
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
  })
})
