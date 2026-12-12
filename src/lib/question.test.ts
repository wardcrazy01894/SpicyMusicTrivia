import { describe, expect, it } from 'vitest'
import { KINDS } from '../types'
import { buildIndex } from './catalog'
import { hashString } from './daily'
import { pickFinish } from './lyrics'
import {
  buildQuestion,
  isRight,
  recapLabel,
  withFinish,
  yearWindows,
} from './question'
import { FAKE_LYRICS, makeCatalog } from '../test/fixture'

const ix = buildIndex(makeCatalog(30, 20))

describe('buildQuestion', () => {
  it('is null for a key the catalogue does not have', () => {
    expect(buildQuestion(ix, 'tracks:al-nope')).toBeNull()
    expect(buildQuestion(ix, 'nonsense')).toBeNull()
  })

  it('offers four different options, the answer among them, in a fixed order', () => {
    for (const kind of KINDS) {
      if (kind === 'finish') continue
      for (const item of ix.pools[kind].slice(0, 25)) {
        const q = buildQuestion(ix, item.key)!
        expect(q.choices).toHaveLength(4)
        expect(new Set(q.choices).size).toBe(4)
        expect(q.choices).toContain(q.answer)
        expect(buildQuestion(ix, item.key)!.choices).toEqual(q.choices)
      }
    }
  })

  it('does not always put the answer in the same place', () => {
    const at = new Set(
      ix.pools.tracks.map((it) => {
        const q = buildQuestion(ix, it.key)!
        return q.choices.indexOf(q.answer)
      }),
    )
    expect(at.size).toBe(4)
  })

  it('asks the album for a track list, never offering the same artist’s other album', () => {
    const q = buildQuestion(ix, 'tracks:al1000')!
    expect(q.answer).toBe('Amber Nights Vol 1')
    expect(q.choices).not.toContain('Amber Nights Vol 2')
    expect(isRight(q, 'amber nights vol 1')).toBe(true)
    expect(isRight(q, 'Amber Nights Vol 2')).toBe(false)
  })

  it('asks the artist for a "Whose Album?" track list (issue #71)', () => {
    const q = buildQuestion(ix, 'whose:al1000')!
    expect(q.kind).toBe('whose')
    expect(q.answer).toBe('The Ambers')
    expect(q.song).toBeUndefined()
    expect(q.choices).toHaveLength(4)
    expect(new Set(q.choices).size).toBe(4)
    expect(q.choices).toContain('The Ambers')
    for (const c of q.choices) expect(ix.artistNames).toContain(c)
    expect(isRight(q, 'the ambers')).toBe(true)
    expect(isRight(q, 'Amber Nights Vol 1')).toBe(false)
    expect(recapLabel(q)).toBe('Amber Nights Vol 1 — The Ambers')
  })

  it('never offers a songs-only record as an album', () => {
    const c = makeCatalog(40, 30)
    // Every album but the one asked about and three others is songs-only.
    const keep = new Set(['al1000', 'al1010', 'al1020', 'al1030'])
    for (const al of c.albums) if (!keep.has(al.id)) al.so = 1
    const q = buildQuestion(buildIndex(c), 'tracks:al1000')!
    const titles = new Map(c.albums.map((al) => [al.n, al]))
    expect(q.choices).toHaveLength(4)
    for (const choice of q.choices)
      expect(titles.get(choice)?.so).toBeUndefined()
  })

  it('asks the artist for a cover and for "who sang it"', () => {
    const cover = buildQuestion(ix, 'cover:al1000')!
    expect(cover.answer).toBe('The Ambers')
    expect(isRight(cover, 'the ambers')).toBe(true)
    const lyric = buildQuestion(ix, 'lyric:s5000')!
    expect(lyric.answer).toBe('The Ambers')
    expect(lyric.song?.id).toBe('s5000')
  })

  it('asks the song title for a clip, with other hits as decoys', () => {
    const q = buildQuestion(ix, 'clip:s5000')!
    expect(q.answer).toBe('Amber Song 0-0')
    const hits = new Set(ix.catalog.songs.map((s) => s.n))
    expect(q.choices.every((c) => hits.has(c))).toBe(true)
  })

  it('accepts an album without its bracketed nickname', () => {
    const c = makeCatalog(30, 20)
    c.albums[0].n = 'Zanzibar (Blue Album)'
    const q = buildQuestion(buildIndex(c), 'tracks:al1000')!
    expect(isRight(q, 'Zanzibar')).toBe(true)
    expect(isRight(q, 'Zanzibar (Blue Album)')).toBe(true)
  })

  it('prefers decoys from the same genre and era', () => {
    const q = buildQuestion(ix, 'tracks:al1000')!
    const mine = ix.album.get('al1000')!
    const others = q.choices
      .filter((c) => c !== q.answer)
      .map((c) => ix.catalog.albums.find((a) => a.n === c)!)
    expect(others.every((a) => a.g === mine.g)).toBe(true)
  })
})

describe('What Year? (the year a song came out)', () => {
  it('asks the year of the song’s record, typed exactly', () => {
    const q = buildQuestion(ix, 'year:s5000')!
    const year = ix.album.get('al1000')!.y
    expect(q.kind).toBe('year')
    expect(q.song?.id).toBe('s5000')
    expect(q.answer).toBe(String(year))
    expect(isRight(q, String(year))).toBe(true)
    expect(isRight(q, ` ${year} `)).toBe(true)
    expect(isRight(q, String(year + 1))).toBe(false)
    expect(recapLabel(q)).toBe('“Amber Song 0-0” — The Ambers')
  })

  it('ends on three choices: the years of its three-year window, in order', () => {
    for (const item of ix.pools.year) {
      const q = buildQuestion(ix, item.key)!
      const [, , [lo, hi]] = q.windows!
      expect(q.choices).toEqual([lo, lo + 1, hi].map(String))
      expect(q.choices).toContain(q.answer)
      expect(isRight(q, q.answer, true)).toBe(true)
    }
  })

  it('narrows to ten years, then five, then three — each inside the last, the year in all', () => {
    const starts = new Set<number>()
    for (const y of [1964, 1987, 2003])
      for (let n = 0; n < 500; n++) {
        const key = `year:s${n}`
        const w = yearWindows(key, y, 2026)
        expect(w.map(([lo, hi]) => hi - lo + 1)).toEqual([10, 5, 3])
        w.forEach(([lo, hi], i) => {
          expect(lo <= y && y <= hi).toBe(true)
          if (i > 0) {
            expect(lo).toBeGreaterThanOrEqual(w[i - 1][0])
            expect(hi).toBeLessThanOrEqual(w[i - 1][1])
          }
        })
        starts.add(y - w[0][0])
        expect(yearWindows(key, y, 2026)).toEqual(w)
      }
    // The year sits anywhere in its ten: the window gives nothing away.
    expect(starts.size).toBe(10)
  })

  it('gives nothing away by where the year sits: evenly spread in the ten and in the five', () => {
    const N = 6000
    const in10 = Array<number>(10).fill(0)
    const in5 = Array<number>(5).fill(0)
    const in3 = Array<number>(3).fill(0)
    for (let n = 0; n < N; n++) {
      const [ten, five, three] = yearWindows(`year:s${n}`, 1985, 2026)
      in10[1985 - ten[0]]++
      in5[1985 - five[0]]++
      in3[1985 - three[0]]++
      // The five is a half of the ten; the three an end of the five.
      expect([ten[0], ten[0] + 5]).toContain(five[0])
      expect([five[0], five[0] + 2]).toContain(three[0])
    }
    // Each place within a fifth of its even share (summed offsets, the
    // first way this was written, put the middle at twice the ends).
    for (const n of in10) expect(Math.abs(n - N / 10)).toBeLessThan(N / 50)
    for (const n of in5) expect(Math.abs(n - N / 5)).toBeLessThan(N / 25)
    // Three cannot be cut evenly out of five: the shared middle year of the
    // five is the last of one three and the first of the other, so no place
    // in the three is likelier than two in five.
    for (const n of in3) expect(n / N).toBeLessThan(0.43)
  })

  it('never reaches past the newest year in the catalogue', () => {
    for (const key of ['year:s1', 'year:s2', 'year:s3', 'year:s4', 'year:s5'])
      for (const y of [2024, 2025, 2026]) {
        const w = yearWindows(key, y, 2026)
        expect(w.map(([lo, hi]) => hi - lo + 1)).toEqual([10, 5, 3])
        for (const [lo, hi] of w) {
          expect(hi).toBeLessThanOrEqual(2026)
          expect(lo <= y && y <= hi).toBe(true)
        }
        expect(w[1][0]).toBeGreaterThanOrEqual(w[0][0])
        expect(w[2][0]).toBeGreaterThanOrEqual(w[1][0])
      }
    const newest = Math.max(...ix.catalog.albums.map((a) => a.y))
    for (const item of ix.pools.year)
      for (const [, hi] of buildQuestion(ix, item.key)!.windows!)
        expect(hi).toBeLessThanOrEqual(newest)
  })
})

describe('finish the lyric', () => {
  const bare = buildQuestion(ix, 'finish:s5000')!
  it('has no answer until the lyrics arrive', () => {
    expect(bare.answer).toBe('')
    expect(bare.choices).toEqual([])
    expect(isRight(bare, 'anything')).toBe(false)
  })
  it('takes its answer and options from the lyrics', () => {
    const q = withFinish(bare, pickFinish(FAKE_LYRICS, 'x')!)
    expect(q.answer).toBe('glow')
    expect(q.choices).toHaveLength(4)
    expect(q.choices).toContain('glow')
    expect(isRight(q, 'Glow')).toBe(true)
    expect(isRight(q, 'mountains glow')).toBe(true)
    expect(isRight(q, 'shine')).toBe(false)
  })
})

describe('recapLabel', () => {
  it('names the album or the song, and the artist', () => {
    expect(recapLabel(buildQuestion(ix, 'tracks:al1000')!)).toBe(
      'Amber Nights Vol 1 — The Ambers',
    )
    expect(recapLabel(buildQuestion(ix, 'clip:s5000')!)).toBe(
      '“Amber Song 0-0” — The Ambers',
    )
  })
})

describe('a tapped choice gets no slack', () => {
  it('judges a tap strictly, a typed ending leniently', () => {
    const bare = buildQuestion(ix, 'finish:s5000')!
    const q = withFinish(bare, {
      context: '',
      shown: 'We danced all',
      answer: 'night',
      decoys: ['light', 'river', 'stone'],
    })
    expect(isRight(q, 'nigth')).toBe(false)
    expect(isRight(q, 'nights')).toBe(true)
    expect(isRight(q, 'light', true)).toBe(false)
    expect(isRight(q, 'night', true)).toBe(true)
  })
})

describe('the choices of every question (they decide puzzles: never change them)', () => {
  // decoys() is written for speed (the dataset guard builds every question
  // of the real catalogue); this pins what it must go on answering. The
  // digest is of every question's choices, in order, on two fixtures.
  const digest = (albums: number, artists: number) => {
    const big = buildIndex(makeCatalog(albums, artists))
    let all = ''
    for (const kind of KINDS)
      for (const item of big.pools[kind])
        all += `${item.key}=${buildQuestion(big, item.key)!.choices.join('|')}\n`
    return [all.length, hashString(all)]
  }

  it('are what they have always been', () => {
    expect(digest(30, 20)).toEqual([36004, 165163350])
    expect(digest(140, 120)).toEqual([187596, 2983625793])
  })
})
