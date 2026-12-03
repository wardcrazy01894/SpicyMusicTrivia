/**
 * A synthetic catalogue for tests: made-up artists, albums and songs, so the
 * game logic is tested without depending on the real dataset (which has its
 * own guard tests in src/lib/dataset.test.ts).
 */
import type { Album, Catalog, Song, Tier } from '../types'

const GENRES = ['Pop', 'Rock', 'Hip-Hop/Rap']
const WORDS = [
  'Amber',
  'Bison',
  'Cobalt',
  'Dune',
  'Ember',
  'Fable',
  'Glacier',
  'Harbor',
  'Indigo',
  'Juniper',
  'Krypton',
  'Lantern',
  'Meadow',
  'Nectar',
  'Orchid',
  'Pebble',
  'Quartz',
  'Ripple',
  'Saffron',
  'Thistle',
  'Umbra',
  'Velvet',
  'Willow',
  'Xenon',
  'Yonder',
  'Zephyr',
]
/** A distinct made-up word per number: Amber, Bison, … then Amberx, Bisonx, … */
const word = (n: number) =>
  WORDS[n % WORDS.length] + 'x'.repeat(Math.floor(n / WORDS.length))

/**
 * `artists` artists, two albums each (ten tracks, three hits). The first
 * `easyArtists` artists are easy, the rest medium/hard alternately.
 */
export function makeCatalog(artists = 40, easyArtists = 30): Catalog {
  const catalog: Catalog = { artists: [], albums: [], songs: [] }
  let n = 0
  for (let a = 0; a < artists; a++) {
    const artistId = `artist-${a}`
    catalog.artists.push({ id: artistId, n: `The ${word(a)}s` })
    const tier: Tier =
      a < easyArtists ? 'easy' : a % 2 === 0 ? 'medium' : 'hard'
    for (let b = 0; b < 2; b++) {
      const id = `al${1000 + a * 2 + b}`
      const album: Album = {
        id,
        n: `${word(a)} Nights Vol ${b + 1}`,
        a: artistId,
        y: 1970 + ((a * 3 + b * 7) % 50),
        g: GENRES[a % GENRES.length],
        t: tier,
        art: `img.example/${id}`,
        tr: Array.from({ length: 10 }, (_, i) => `${word(a)} Song ${b}-${i}`),
        h: [0, 3, 6],
      }
      catalog.albums.push(album)
      for (const i of album.h) {
        const song: Song = {
          id: `s${5000 + n++}`,
          n: album.tr[i],
          al: id,
          p: `preview/${id}-${i}.m4a`,
          ly: 9000 + n,
          lm: 'fo',
        }
        catalog.songs.push(song)
      }
    }
  }
  return catalog
}

/** Invented lyrics (nothing real): a repeated hook, verses, noise lines. */
export const FAKE_LYRICS = `[Verse 1]
Walking down to the river in the morning light
Carrying my lantern through the silver trees
Oh oh oh oh
Nobody told me the water runs so cold
I kept on walking with my pockets full of stone

[Chorus]
Meet me where the copper mountains glow
Bring your lantern to the valley floor
Meet me where the copper mountains glow
(x2)

[Verse 2]
Seven little sparrows sitting on the wire
Counting all the reasons I should turn around
Meet me where the copper mountains glow
La la la la la
`
