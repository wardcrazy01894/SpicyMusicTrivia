/**
 * Easter eggs: the owner's own rotation, hidden where people who know him
 * might catch it. Pure. None of it changes a score or a lineup. Song TITLES
 * and names only — never a line of anyone's lyrics (CLAUDE.md).
 */
import type { Index } from './catalog'
import { hashString } from './daily'
import { normalize } from './text'

/** Songs the house loves (title, artist). DJ OAF reaches for these first. */
export const HOUSE_FAVOURITES: [string, string][] = [
  ['So Sick', 'Ne-Yo'],
  ['Stressed Out', 'twenty one pilots'],
  ['Ride', 'twenty one pilots'],
  ['Car Radio', 'twenty one pilots'],
  ['Hurricane', 'Luke Combs'],
  ['When It Rains It Pours', 'Luke Combs'],
  ['Beer Never Broke My Heart', 'Luke Combs'],
  ['Here Tonight', 'Brett Young'],
  ['Skyscraper', 'Demi Lovato'],
  ['Kiss Me Thru the Phone', "Soulja Boy Tell 'Em"],
  ['BedRock', 'Young Money'],
  ['Sexy Can I', 'Ray J'],
  ['The Downeaster "Alexa"', 'Billy Joel'],
  ['Dancing Queen', 'ABBA'],
  ['Super Trouper', 'ABBA'],
  ['Lay All Your Love on Me', 'ABBA'],
]

/** The favourites that are actually in the catalogue, as song ids. */
export function favouriteSongs(ix: Index): string[] {
  const want = new Set(
    HOUSE_FAVOURITES.map(([t, a]) => `${normalize(t)}|${normalize(a)}`),
  )
  return ix.catalog.songs
    .filter((s) => {
      const album = ix.album.get(s.al)
      const artist = album && ix.artist.get(album.a)
      return !!artist && want.has(`${normalize(s.n)}|${normalize(artist.n)}`)
    })
    .map((s) => s.id)
}

/** What the loading line says while the catalogue arrives. */
export const LOADING_LINES = [
  'Dropping the needle…',
  'Rewinding the mixtape…',
  'Turning the car radio back on…',
  'Cueing up So Sick (again)…',
  'Kissing you thru the phone…',
  'Taking the Downeaster Alexa out…',
]
export function loadingLine(rand: () => number = Math.random): string {
  return LOADING_LINES[
    Math.min(
      LOADING_LINES.length - 1,
      Math.floor(rand() * LOADING_LINES.length),
    )
  ]
}

/**
 * A reply to something typed into an answer box that matches nothing — for
 * a few phrases only; everything else gets the plain message (null).
 */
export function typedEgg(text: string): string | null {
  const t = normalize(text)
  if (!t) return null
  if (t === 'dj oaf') return 'DJ OAF is in the building. Yes, they mash.'
  if (t === 'rascacielo')
    return 'Rascacielo. 🏙️ (It’s filed under “Skyscraper”.)'
  // The number from the song is typed, never shown: someone may own it.
  if (t === '6789998212' || t === '678 999 8212')
    return 'Kiss me thru the phone. 📱'
  if (t === 'here tonight acoustic')
    return 'The acoustic one. Correct taste. (Just “Here Tonight” here.)'
  if (t === 'alexa' || t === 'downeaster alexa')
    return 'She’s a Downeaster. ⚓ (Billy Joel filed it as The Downeaster “Alexa”.)'
  if (t === 'mamma mia') return 'Mamma mia, indeed. 💃'
  if (t === 'spicy al') return 'That’s the guy. 🌶️'
  return null
}

/** Display names nobody has taken yet (the name field's placeholder). */
export const NAME_IDEAS = [
  'Anonymous',
  'Blurryface',
  'DJ OAF',
  'Mr. Bedrock',
  'Mr. So Sick',
  'Dancing Queen',
  'Downeaster Alex',
]
export function nameIdea(dateKey: string): string {
  return NAME_IDEAS[hashString(`name|${dateKey}`) % NAME_IDEAS.length]
}

/** Tap the logo this many times, each within LOGO_TAP_MS of the last, for a secret. */
export const LOGO_TAPS = 7
export const LOGO_TAP_MS = 1500
/** The run of quick taps after one more at `now` (pure). */
export function tapRun(
  prev: { count: number; at: number },
  now: number,
): { count: number; at: number } {
  return { count: now - prev.at <= LOGO_TAP_MS ? prev.count + 1 : 1, at: now }
}
export const LOGO_SECRETS = [
  '🌶️ You found it. Now go play So Sick.',
  '📱 Kiss me thru the phone. (You know the number.)',
  '🎚️ DJ OAF says: everything mashes.',
  '🛏️ BedRock. Enough said.',
  '🎸 Here Tonight. The acoustic version. Always.',
  '⚓ Captain of the Downeaster Alexa, reporting for trivia.',
  '💃 Dancing Queen energy. Thank you for the music.',
]
export function logoSecret(n: number): string {
  return LOGO_SECRETS[n % LOGO_SECRETS.length]
}
