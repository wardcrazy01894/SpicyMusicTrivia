import { describe, expect, it } from 'vitest'
import { buildIndex } from './catalog'
import {
  HOUSE_FAVOURITES,
  LOADING_LINES,
  LOGO_SECRETS,
  NAME_IDEAS,
  favouriteSongs,
  loadingLine,
  logoSecret,
  nameIdea,
  typedEgg,
} from './eggs'
import { makeCatalog } from '../test/fixture'

describe('easter eggs', () => {
  it('finds the house favourites that are in the catalogue, by title and artist', () => {
    const c = makeCatalog(4, 4)
    c.artists[0].n = 'Ne-Yo'
    c.songs[0].n = 'So Sick'
    c.albums[0].tr[0] = 'So Sick'
    // Same title, someone else: not a favourite.
    c.songs[10].n = 'So Sick'
    expect(favouriteSongs(buildIndex(c))).toEqual([c.songs[0].id])
    expect(favouriteSongs(buildIndex(makeCatalog(4, 4)))).toEqual([])
    expect(HOUSE_FAVOURITES.map(([t]) => t)).toContain('Here Tonight')
  })
  it('answers a few typed phrases and stays quiet otherwise', () => {
    expect(typedEgg('DJ OAF')).toMatch(/mash/)
    expect(typedEgg('Rascacielo')).toMatch(/Skyscraper/)
    expect(typedEgg('678-999-8212')).toMatch(/phone/)
    expect(typedEgg('thriller')).toBeNull()
    expect(typedEgg('  ')).toBeNull()
  })
  it('picks loading lines, name ideas and logo secrets within their lists', () => {
    expect(loadingLine(() => 0)).toBe(LOADING_LINES[0])
    expect(LOADING_LINES).toContain(loadingLine(() => 1))
    expect(NAME_IDEAS).toContain(nameIdea('2026-12-03'))
    expect(nameIdea('2026-12-03')).toBe(nameIdea('2026-12-03'))
    expect(logoSecret(0)).toBe(LOGO_SECRETS[0])
    expect(logoSecret(LOGO_SECRETS.length)).toBe(LOGO_SECRETS[0])
  })
})
