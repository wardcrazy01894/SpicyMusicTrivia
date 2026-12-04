import { describe, expect, it } from 'vitest'
import { pickCatalog, readVersions } from './catalogDay'

const VERSIONS = [
  { from: '2026-12-08', file: 'catalog.json' },
  { from: '2026-12-07', file: 'catalogs/2026-12-07.json' },
  { from: '2026-12-01', file: 'catalogs/2026-12-01.json' },
]

describe('pickCatalog (the catalogue a calendar day is played on)', () => {
  it('is the newest one whose day has come, for the player’s own date', () => {
    expect(pickCatalog(VERSIONS, '2026-12-08')).toBe('catalog.json')
    expect(pickCatalog(VERSIONS, '2026-12-25')).toBe('catalog.json')
    expect(pickCatalog(VERSIONS, '2026-12-07')).toBe('catalogs/2026-12-07.json')
    expect(pickCatalog(VERSIONS, '2026-12-06')).toBe('catalogs/2026-12-01.json')
    expect(pickCatalog(VERSIONS, '2026-12-01')).toBe('catalogs/2026-12-01.json')
  })

  it('does not change within a day: a refresh waiting for its day is not seen', () => {
    const before = VERSIONS.slice(1)
    for (const day of ['2026-12-02', '2026-12-06', '2026-12-07'])
      expect(pickCatalog(VERSIONS, day)).toBe(pickCatalog(before, day))
  })

  it('falls back to the oldest it has for a day before them all (a clock set back)', () => {
    expect(pickCatalog(VERSIONS, '2026-11-01')).toBe('catalogs/2026-12-01.json')
  })

  it('is plain catalog.json when there is no list (local dev, a failed fetch)', () => {
    expect(pickCatalog([], '2026-12-08')).toBe('catalog.json')
  })
})

describe('readVersions', () => {
  it('reads the published list, newest first whatever order it came in', () => {
    expect(
      readVersions({ versions: [VERSIONS[2], VERSIONS[0], VERSIONS[1]] }),
    ).toEqual(VERSIONS)
  })

  it('drops anything that is not a date and a catalogue file of this site', () => {
    expect(
      readVersions({
        versions: [
          { from: '2026-12-08', file: 'catalog.json' },
          { from: '2026-12-07', file: 'https://elsewhere.example/c.json' },
          { from: '2026-12-06', file: '../secrets.json' },
          { from: '2026-12-05', file: 'catalogs/../../x.json' },
          { from: 'soon', file: 'catalogs/2026-12-01.json' },
          { from: '2026-02-30', file: 'catalogs/2026-02-30.json' },
          null,
          7,
        ],
      }),
    ).toEqual([{ from: '2026-12-08', file: 'catalog.json' }])
    for (const junk of [null, 7, 'x', {}, { versions: 'x' }, []])
      expect(readVersions(junk)).toEqual([])
  })
})
