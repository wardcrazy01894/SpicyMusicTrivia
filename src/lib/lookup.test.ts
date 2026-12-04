import { describe, expect, it } from 'vitest'
import { buildIndex } from './catalog'
import {
  MAX_REQUEST_CHARS,
  canRequest,
  hitLabel,
  requestKey,
  searchAlbums,
} from './lookup'
import { makeCatalog } from '../test/fixture'

// Artists "The Ambers", "The Bisons", …; albums "Amber Nights Vol 1/2", …
const ix = buildIndex(makeCatalog(6, 6))
const labels = (q: string) => searchAlbums(ix, q).map(hitLabel)

describe('searchAlbums', () => {
  it('finds an album by its title, as "Album — Artist (year)"', () => {
    expect(labels('amber nights vol 2')).toEqual([
      'Amber Nights Vol 2 — The Ambers (1977)',
    ])
  })
  it('finds every album by an artist, oldest first; "the" is optional', () => {
    expect(labels('bisons')).toEqual([
      'Bison Nights Vol 1 — The Bisons (1973)',
      'Bison Nights Vol 2 — The Bisons (1980)',
    ])
    expect(labels('the bisons')).toEqual(labels('bisons'))
  })
  it('matches as you type, ignoring case and punctuation', () => {
    expect(labels('COB')).toEqual([
      'Cobalt Nights Vol 1 — The Cobalts (1976)',
      'Cobalt Nights Vol 2 — The Cobalts (1983)',
    ])
    expect(labels("d'une")).toEqual(labels('dune'))
  })
  it('finds "album artist" typed together, in either order', () => {
    const want = ['Ember Nights Vol 1 — The Embers (1982)']
    expect(labels('ember nights vol 1 the embers')).toEqual(want)
    expect(labels('embers vol 1')).toEqual(want)
  })
  it('puts a title match ahead of the rest of that artist’s albums', () => {
    expect(labels('fable nights vol 2')[0]).toBe(
      'Fable Nights Vol 2 — The Fables (1992)',
    )
  })
  it('lists an album once, even when title and artist both match', () => {
    const hits = searchAlbums(ix, 'amber')
    expect(new Set(hits.map((h) => h.id)).size).toBe(hits.length)
    expect(hits).toHaveLength(2)
  })
  it('finds nothing for an empty box or music that is not there', () => {
    expect(searchAlbums(ix, '')).toEqual([])
    expect(searchAlbums(ix, '   ')).toEqual([])
    expect(searchAlbums(ix, 'zzyzx')).toEqual([])
    expect(searchAlbums(ix, 'amber zzyzx')).toEqual([])
  })
  it('says only that an album is there — nothing about tiers or games', () => {
    expect(Object.keys(searchAlbums(ix, 'amber')[0]).sort()).toEqual([
      'artist',
      'id',
      'title',
      'year',
    ])
  })
  it('does not call a songs-only record an album in the game', () => {
    const catalog = makeCatalog(2, 2)
    catalog.albums[0].so = 1
    expect(
      searchAlbums(buildIndex(catalog), 'amber').map((h) => h.title),
    ).toEqual(['Amber Nights Vol 2'])
  })
  it('skips an album whose artist is missing from the catalogue', () => {
    const catalog = makeCatalog(2, 2)
    catalog.albums[0].a = 'nobody'
    expect(
      searchAlbums(buildIndex(catalog), 'amber').map((h) => h.title),
    ).toEqual(['Amber Nights Vol 2'])
  })
})

describe('canRequest', () => {
  it('needs at least two real characters', () => {
    expect(canRequest('')).toBe(false)
    expect(canRequest('  a  ')).toBe(false)
    expect(canRequest('"" ')).toBe(false)
    expect(canRequest('U2')).toBe(true)
    expect(canRequest('Kurt Warner')).toBe(true)
  })
  it('caps what can be typed', () => {
    expect(MAX_REQUEST_CHARS).toBeLessThanOrEqual(120)
  })
})

describe('requestKey', () => {
  it('is the same for the same request typed differently', () => {
    expect(requestKey('  The  Ambers ')).toBe(requestKey('the ambers'))
    expect(requestKey('Ambers')).not.toBe(requestKey('Bisons'))
  })
})
