/**
 * The genre charts: a decade's list of number ones → a year's chart entries.
 * Every act and song here is invented.
 */
import { describe, expect, it } from 'vitest'
import { CHARTS, chartNamed, readNumberOnes } from './number-ones.mjs'

// The layout of the alternative lists: song, artist, the date, the weeks.
const BY_SONG = `Prose that must never be read: "Not A Song" by Nobody.
{|id="toc" class="toc"
| {{hlist|[[#2004|2004]]|[[#2005|2005]]}}
|}
{| class="plainrowheaders sortable wikitable"
! scope="col" style="width:21em;"| Song
! scope="col"| Artist
! scope="col"| Reached number one<ref name="a">{{cite web |url=x |title=y}}</ref>
! scope="col"| Weeks at<br />number one
|-
! scope="row"| "[[Zzyx Carry (song)|Zzyx Carry]]"
| [[Qvarn Harbors]]
| {{dts|format=mdy|2003|12|27}}
| align="center"| 4
|-
! scope="row"| {{anchor|2004}}"[[Zzyx One]]"
| [[Qvarn Harbors]]
| {{dts|format=mdy|2004|01|24}}
| align="center"| 2
|-
| bgcolor="#FFFF99"| "[[Zzyx Two (song)|Zzyx Two]]" {{dagger}}<ref>{{cite web |url=x |title=y}}</ref>
| [[The Plim Sollers (band)|The Plim Sollers]]
| {{dts|format=mdy|2004|02|07}}
| align="center"| 3
|-
! scope="row"| "[[Zzyx Three]]"
| {{sortname|Odda|Vank}}
| {{dts|format=mdy|2004|02|28}}
| align="center"| 9
|-
! scope="row"| "[[Zzyx One]]" ↑
| [[Qvarn Harbors]]
| {{dts|format=mdy|2004|05|01}}
| align="center"| 5
|-
! scope="row"| {{anchor|2005}}"[[Zzyx Four]]"
| [[Qvarn Harbors]] featuring [[Odda Vank]]
| {{dts|format=mdy|2005|01|08}}
| align="center"| 1
| align="center"| <ref>References for "Not A Title": {{cite web |url=x}}</ref>
|}
`

// The layout of the mainstream rock lists: a heading for each year, the
// issue date without its year.
const BY_DATE = `{| class="wikitable" style="text-align:center;"
|-
!Issue date
!Song
!Artist(s)
!Weeks at<br />number one{{efn|Weeks spent at number one in this decade}}
!Ref.
|-
!colspan=5|{{anchor|2004}}2004
|-
| January 3
| "[[Zzyx One]]"
| [[Qvarn Harbors]]
| 6
|<ref>"Zzyx One" January 3: {{cite magazine|url=x |title=Rock: Jan 3, 2004}}</ref>
|-
| February 14
| bgcolor=#FFFF99| "[[Zzyx Two]]"{{dagger}}<ref>{{cite magazine|url=x}}</ref>
| [[The Plim Sollers]]
| 2
|
|-
!colspan=5|{{anchor|2005}}2005<ref>{{cite magazine|url=x}}</ref>
|-
| January 1
| "[[Zzyx Two]]"
| [[The Plim Sollers]]
| 1
|
|-
| January 8
| "[[Zzyx Five]]"
| [[Odda Vank]]
| 12
|
|}
`

const brief = (entries) =>
  entries.map((e) => `${e.year}#${e.rank} ${e.artist} — ${e.title} ×${e.weeks}`)

describe('readNumberOnes', () => {
  it("gives a year's number ones, the most weeks at the top first", () => {
    const { entries, problems } = readNumberOnes(BY_SONG, 2004)
    expect(problems).toEqual([])
    expect(brief(entries)).toEqual([
      '2004#1 Odda Vank — Zzyx Three ×9',
      // Two spells at number one are one song: 2 + 5 weeks.
      '2004#2 Qvarn Harbors — Zzyx One ×7',
      '2004#3 The Plim Sollers — Zzyx Two ×3',
    ])
    // The page's mark for Billboard's number one of a year is kept, and
    // moves no rank: the year it is the mark OF is often the one after.
    expect(entries.map((e) => e.top)).toEqual([undefined, undefined, true])
  })

  it('files a song under the year it first reached number one, and nowhere else', () => {
    expect(brief(readNumberOnes(BY_SONG, 2005).entries)).toEqual([
      '2005#1 Qvarn Harbors featuring Odda Vank — Zzyx Four ×1',
    ])
    // The song still at the top as the decade began belongs to 2003.
    expect(brief(readNumberOnes(BY_SONG, 2003).entries)).toEqual([
      '2003#1 Qvarn Harbors — Zzyx Carry ×4',
    ])
  })

  it('reads the layout with a heading for each year', () => {
    const { entries, problems } = readNumberOnes(BY_DATE, 2004)
    expect(problems).toEqual([])
    expect(brief(entries)).toEqual([
      '2004#1 Qvarn Harbors — Zzyx One ×6',
      // Its week in 2005 counts: 2 + 1.
      '2004#2 The Plim Sollers — Zzyx Two ×3',
    ])
    expect(brief(readNumberOnes(BY_DATE, 2005).entries)).toEqual([
      '2005#1 Odda Vank — Zzyx Five ×12',
    ])
  })

  it("takes the song at the top in a decade's first week for the year before: it is on that decade's page too", () => {
    const page = `{| class="wikitable"
!Issue date
!Song
!Artist(s)
!Weeks at number one
|-
!colspan=4|2010
|-
| January 2
| "[[Zzyx Old]]"
| [[Qvarn Harbors]]
| 3
|-
| February 6
| "[[Zzyx New]]"
| [[Qvarn Harbors]]
| 2
|-
!colspan=4|2011
|-
| January 1
| "[[Zzyx Newer]]"
| [[Qvarn Harbors]]
| 2
|}
`
    expect(brief(readNumberOnes(page, 2010).entries)).toEqual([
      '2010#1 Qvarn Harbors — Zzyx New ×2',
    ])
    expect(brief(readNumberOnes(page, 2009).entries)).toEqual([
      '2009#1 Qvarn Harbors — Zzyx Old ×3',
    ])
    // Only the page's first row: any other year's first week is its own.
    expect(brief(readNumberOnes(page, 2011).entries)).toEqual([
      '2011#1 Qvarn Harbors — Zzyx Newer ×2',
    ])
  })

  it('says so when the page has no such table, or the year no number one', () => {
    expect(readNumberOnes('Only prose.', 2004)).toEqual({
      entries: [],
      problems: ['no table of number ones found on the page'],
    })
    expect(readNumberOnes(BY_SONG, 2007)).toEqual({
      entries: [],
      problems: ['no number one found for 2007'],
    })
  })

  it('reports a row it could not read rather than lose it quietly', () => {
    const broken = BY_SONG.replace('| {{sortname|Odda|Vank}}', '| {{flag|X}}')
    const { entries, problems } = readNumberOnes(broken, 2004)
    expect(entries).toHaveLength(2)
    expect(problems).toEqual([
      '1 row dropped for an empty song, artist or year: "Zzyx Three"',
    ])
  })
})

describe('CHARTS', () => {
  it('names the page and the cache file of a year', () => {
    expect(CHARTS.hot100.page(1984)).toBe(
      'Billboard Year-End Hot 100 singles of 1984',
    )
    expect(CHARTS.hot100.file(1984)).toBe('charts/wikipedia-1984.json')
    expect(CHARTS.alternative.page(2004)).toBe(
      'List of Billboard Modern Rock Tracks number ones of the 2000s',
    )
    expect(CHARTS.alternative.page(2019)).toBe(
      'List of Billboard Alternative Songs number ones of the 2010s',
    )
    // One page a decade: its years share a cache file.
    expect(CHARTS.alternative.file(2004)).toBe(
      'charts/wikipedia-alternative-2000s.json',
    )
    expect(CHARTS.alternative.file(2009)).toBe(CHARTS.alternative.file(2004))
    expect(CHARTS.rock.page(1995)).toBe(
      'List of Billboard Mainstream Rock number-one songs of the 1990s',
    )
    expect(CHARTS.rock.file(2021)).toBe('charts/wikipedia-rock-2020s.json')
  })

  it('has no page for a year before its lists begin', () => {
    expect(CHARTS.alternative.page(1985)).toBeNull()
    expect(CHARTS.rock.page(1975)).toBeNull()
  })

  it('reads its own kind of page', () => {
    expect(CHARTS.alternative.read(BY_SONG, 2005).entries).toHaveLength(1)
    expect(CHARTS.rock.read(BY_DATE, 2005).entries).toHaveLength(1)
  })

  it('is easy for the top of a year-end chart, but only for the number one of a genre chart', () => {
    expect(CHARTS.hot100.easy).toEqual({ top: 10, minHits: 2 })
    expect(CHARTS.alternative.easy).toEqual({ top: 1, minHits: Infinity })
    expect(CHARTS.rock.easy).toEqual(CHARTS.alternative.easy)
  })

  it('is found by its name, and only a known one', () => {
    expect(chartNamed('rock')).toBe(CHARTS.rock)
    expect(chartNamed(undefined)).toBe(CHARTS.hot100)
    expect(chartNamed('polka')).toBeUndefined()
    expect(chartNamed('constructor')).toBeUndefined()
  })
})
