/**
 * Is this chart entry that store result, that seed row? The chart, the store
 * and the seed each spell an act and a title their own way; these are the
 * small pure rules that see through it, for scripts/seed-from-charts.mjs
 * (lib/charts.mjs decides with them). No network, no file system — tested,
 * spelling by spelling, in match.test.mjs.
 *
 * Forgiving on spelling, never on identity: two acts that share a first
 * name are two acts.
 */
import { normalize } from '../../src/lib/text.ts'
import { bare, cleanName } from './catalog.mjs'

/**
 * Acts the store (or the chart) writes under another name: the key of one
 * spelling → the key of the other. Keys are as `plainAct` leaves them before
 * this table is read: lower case, no punctuation, no leading "the".
 */
export const ACT_ALIASES = {
  'p nk': 'pink',
  'huntr x': 'huntrix',
  'lady a': 'lady antebellum',
  'rick nelson': 'ricky nelson',
}

/** What comes between the acts of a credit that features somebody. */
const FEATURING = /\s+(?:featuring|feat\.?|ft\.?)\s+/i
/** What comes between the acts of any joint credit. */
const JOINER = /\s+(?:featuring|feat\.?|ft\.?|with|and|&)\s+/i

/** One act's name → its key: "The R. E. M." → "rem", "P!nk" → "pink". */
function plainAct(name) {
  const key = normalize(name)
    .replace(/^the /, '')
    // Initials written apart are one word: "t i" → "ti", "r e m" → "rem".
    .replace(/\b[a-z0-9](?: [a-z0-9]\b)+/g, (run) => run.replace(/ /g, ''))
  return ACT_ALIASES[key] ?? key
}

/** A credit's acts, each as its key, in the order they are named. */
function actsOf(credit) {
  return credit.split(JOINER).map(plainAct).filter(Boolean)
}

/**
 * The key an act is compared (and a row keyed) by: the lead of "A featuring
 * B", a joint credit whole ("a and b", however it is joined), no leading
 * "The", initials closed up, known other spellings as one. A name made only
 * of symbols ("!!!") is its own key.
 */
export function actKey(name) {
  const lead = name.split(FEATURING)[0]
  return actsOf(lead).join(' and ') || lead.toLowerCase().trim()
}

/**
 * Is a store (or seed) artist name the act a chart credit names?
 *
 *   - the same name, however it is spelled (`actKey`);
 *   - one act of a joint credit ("A and B" ↔ "A", ↔ "B": a duet the store
 *     credits to one of the two) — the lead always, another only by a name
 *     of two words or more: one word after an "&" is as likely the rest of
 *     a band's name ("Earth, Wind & Fire" is not "Fire");
 *   - the act with others joined on ("A" ↔ "A & The Band"), and two joint
 *     credits that lead with the same act ("A with B" ↔ "A & C").
 *
 * Whole names only, never a name that merely contains the act's: "Pink" is
 * not "Pink Floyd", "Ray Charles" is not "The Ray Charles Singers", "Yes"
 * is not "Yesterday's Men"; the "Simon" of "Simon & Garfunkel" is not "Paul
 * Simon", and a shared first name ("Johnny Rivers", "Johnny Reid") is
 * nothing at all. A tribute act named after the act it copies is so kept
 * out by its own name.
 */
export function sameAct(credit, storeName) {
  const ours = actsOf(credit)
  const theirs = actsOf(storeName)
  if (!ours.length || !theirs.length) {
    const a = credit.toLowerCase().trim()
    return a !== '' && a === storeName.toLowerCase().trim()
  }
  const their = actKey(storeName)
  // Their name is ours, or a run of our acts, whole: the lead, several of
  // them, or one that is more than a single word.
  const among = ours.some((_, from) =>
    ours.some(
      (_, to) =>
        to >= from &&
        ours.slice(from, to + 1).join(' and ') === their &&
        (from === 0 || to > from || ours[from].includes(' ')),
    ),
  )
  return among || ours[0] === theirs[0]
}

const NUMBERS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
]
const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6 }
/** What a censored letter is kept as while a title is normalised. */
const STAR = 'zqstarqz'

/**
 * A title's words as they are compared: lower case, no punctuation, "Pt."
 * as "part", the number after it and every number word as digits ("Part
 * II" → "part 2", "One, Two Step" → "1 2 step"), and a censored letter as
 * `*`. A title made only of symbols ("÷") is itself.
 */
function words(title) {
  const plain = normalize(title.replace(/\*/g, STAR))
  if (!plain) return title.toLowerCase().replace(/\s+/g, ' ').trim()
  const out = plain.split(' ').map((w) => (w === 'pt' ? 'part' : w))
  return out
    .map((w, i) => {
      if (NUMBERS.includes(w)) return String(NUMBERS.indexOf(w))
      if (out[i - 1] === 'part' && w in ROMAN) return String(ROMAN[w])
      return w
    })
    .join(' ')
    .replaceAll(STAR, '*')
}

/** A title as it is compared, edition noise gone: for a log, or a key. */
export function titleKey(title) {
  return words(cleanName(title))
}

/** Two keys alike, a `*` standing for any one letter. */
function alike(a, b) {
  if (a === b) return true
  if (a.length !== b.length || !(a.includes('*') || b.includes('*')))
    return false
  for (let i = 0; i < a.length; i++)
    if (a[i] !== b[i] && a[i] !== '*' && b[i] !== '*') return false
  return true
}

const MEDLEY = /^\s*medley\s*:\s*/i

/** "Medley: A / B" and "A/B" → ["A", "B"]; any other title → none. */
function sidesOf(title) {
  const sides = title
    .replace(MEDLEY, '')
    .split('/')
    .map((s) => s.trim())
  return sides.length > 1 && sides.every((s) => /[a-z]/i.test(s)) ? sides : []
}

/**
 * Every way a title may be written, spaces closed up ("Every Time" is
 * "Everytime"): whole and each side of a double side, each with its
 * parentheticals read out and with them left out.
 */
function forms(title) {
  const out = new Set()
  for (const side of [title.replace(MEDLEY, ''), ...sidesOf(title)]) {
    const clean = cleanName(side)
    for (const form of [clean, bare(clean)]) {
      const key = words(form).replace(/ /g, '')
      if (key) out.add(key)
    }
  }
  return [...out]
}

/** The fewest words of a parenthesised title another title may be. */
export const MIN_RUN = 3

/**
 * `short` is a run of at least MIN_RUN whole words — and at least half —
 * of `long`, a title with a parenthetical, and not of the parenthetical
 * alone: "(I Can't Help) Falling in Love With You" is "Can't Help Falling
 * in Love".
 */
function runOf(long, short) {
  const clean = cleanName(long)
  if (!/[([]/.test(clean)) return false
  const all = words(clean)
  const run = words(cleanName(short))
  const n = run.split(' ').length
  const within = (outer) => run !== '' && ` ${outer} `.includes(` ${run} `)
  // A run that lies wholly inside the parenthetical is that aside's words,
  // not the title's: "Let It Be (Let It Be Me Now)" is not "Let It Be Me".
  const asides = [...clean.matchAll(/[([]([^)\]]*)[)\]]/g)].map((m) =>
    words(m[1]),
  )
  if (asides.some(within)) return false
  return n >= MIN_RUN && n * 2 >= all.split(' ').length && within(all)
}

/**
 * The same song title?
 *
 *   - edition noise apart ("(Remastered 2011)", "(feat. X)");
 *   - a parenthetical on either side read out or left out, or the one title
 *     a run of the other's words (`runOf`);
 *   - "Part II" = "Pt. 2" = "Pt. II"; number words as digits;
 *   - a censored word ("F**k You" = "Fuck You"): a star is any one letter;
 *   - spacing and hyphens ("Everytime", "Loco-Motion");
 *   - "A/B" is A, is B, and is "Medley: A / B".
 */
export function sameTitle(a, b) {
  const theirs = forms(b)
  if (forms(a).some((x) => theirs.some((y) => alike(x, y)))) return true
  return runOf(a, b) || runOf(b, a)
}
