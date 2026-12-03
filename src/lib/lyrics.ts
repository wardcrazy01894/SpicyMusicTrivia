/**
 * Turning a song's lyrics into questions — pure, no DOM, no network.
 *
 * The repo holds NO lyric text. The catalogue only records which LRCLIB entry
 * a song's lyrics live in (docs/DATA.md §Lyrics); the browser fetches them
 * when a lyric question comes up, and these functions pick the lines. They
 * are deterministic, so everyone gets the same question from the same lyrics,
 * and the data build runs the very same code to learn which songs can be
 * asked at all.
 *
 * Imported by scripts/ too: keep it free of imports other than ./text.ts.
 */
import { editDistance, normalize } from './text.ts'

/** Sounds that carry no information ("oh oh oh", "la la la"). */
const FILLER = new Set(
  (
    'oh ooh oooh ah aah ahh la na nah yeah yea ya hey ho mm mmm hmm uh huh ' +
    'whoa woah da do doo dum ha baby ay ayy eh woo ooo yo'
  ).split(' '),
)

/**
 * Words that keep a line out of the game (it is played at work and with
 * kids around). Whole-word matches on the normalised line.
 */
const BLOCKED = new Set(
  (
    'fuck fucks fucked fucking fuckin fucker fuckers motherfucker ' +
    'motherfuckers motherfucking motherfuckin shit shits shitty bullshit ' +
    'bitch bitches bitchin ass asses asshole assholes dick dicks cock cocks ' +
    'pussy pussies cunt cunts whore whores hoe hoes ho slut sluts nigga ' +
    'niggas nigger niggers faggot faggots fag fags retard retarded cum ' +
    'titties tits dyke kike spic chink bastard bastards goddamn ' +
    'piss pissed rape raped'
  ).split(' '),
)

const words = (line: string) => normalize(line).split(' ').filter(Boolean)

/** The sung lines: no blanks, no "[Chorus]" markers, no bare "(x2)" asides. */
export function lyricLines(plain: string): string[] {
  return plain
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l && !/^\[.*\]$/.test(l) && !/^\(.*\)$/.test(l))
}

export function isClean(line: string): boolean {
  return !words(line).some((w) => BLOCKED.has(w))
}

/** A line worth showing: a few real words, no blocked ones, not a paragraph. */
export function isGoodLine(line: string): boolean {
  const w = words(line)
  return (
    w.length >= 4 &&
    w.filter((x) => !FILLER.has(x)).length >= 3 &&
    line.length <= 90 &&
    isClean(line)
  )
}

/** How many lines the "who sang it?" mode shows at most. */
export const OPENING_LINES = 4

/**
 * The first four good lines of the song (for "Who sang it?"), or null when
 * the song has too few or they name the artist.
 */
export function pickOpening(plain: string, artist: string): string[] | null {
  const good: string[] = []
  for (const line of lyricLines(plain)) {
    if (!isGoodLine(line)) continue
    // The same line twice in a row adds nothing.
    if (good.length && normalize(good[good.length - 1]) === normalize(line))
      continue
    good.push(line)
    if (good.length === OPENING_LINES) break
  }
  if (good.length < OPENING_LINES) return null
  const name = normalize(artist)
  if (name && good.some((l) => ` ${normalize(l)} `.includes(` ${name} `)))
    return null
  return good
}

export interface Finish {
  /** The line before, for context ('' when there is none worth showing). */
  context: string
  /** The line with its ending removed. */
  shown: string
  /** The missing ending, as sung. */
  answer: string
  /** Three wrong endings, taken from other lines of the same song. */
  decoys: string[]
}

const trimPunct = (s: string) =>
  s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

/** The last `n` words of a line, and what is left. */
function splitEnding(line: string, n: number) {
  const tokens = line.split(' ')
  return {
    shown: tokens.slice(0, -n).join(' '),
    ending: trimPunct(tokens.slice(-n).join(' ')),
  }
}

/** How many words to blank: one, or two when the last word is tiny. */
function blankCount(line: string): number {
  const w = words(line)
  return w[w.length - 1].length >= 4 ? 1 : 2
}

function endingOk(ending: string, titleWords: Set<string>): boolean {
  const w = words(ending)
  return (
    w.join('').length >= 4 &&
    w.some((x) => !FILLER.has(x)) &&
    // A word of the title in the ending would be given away by the title hint.
    !w.some((x) => x.length >= 3 && titleWords.has(x))
  )
}

/**
 * The line to finish (for "Finish the lyric"): the most repeated good line —
 * usually the hook — with its last word or two blanked. Null when the song
 * has no such line or too few other endings to offer as wrong answers.
 */
export function pickFinish(plain: string, title: string): Finish | null {
  const lines = lyricLines(plain)
  const titleWords = new Set(words(title))
  const count = new Map<string, number>()
  for (const l of lines)
    count.set(normalize(l), (count.get(normalize(l)) ?? 0) + 1)

  let at = -1
  let best = 0
  lines.forEach((line, i) => {
    if (!isGoodLine(line)) return
    const n = blankCount(line)
    if (words(line).length < 4 + n) return
    if (line.split(' ').length <= n) return
    if (!endingOk(splitEnding(line, n).ending, titleWords)) return
    const c = count.get(normalize(line)) ?? 1
    if (c > best) {
      best = c
      at = i
    }
  })
  if (at === -1) return null

  const line = lines[at]
  const n = blankCount(line)
  const { shown, ending } = splitEnding(line, n)
  const taken = new Set([normalize(ending)])
  const decoys: string[] = []
  for (const other of lines) {
    if (decoys.length === 3) break
    if (!isGoodLine(other) || other.split(' ').length <= n) continue
    const e = splitEnding(other, n).ending
    const key = normalize(e)
    if (!key || taken.has(key) || !endingOk(e, new Set())) continue
    // Nothing a typed answer's slack would accept as right (night / light).
    if (isLyricAnswer(e, ending) || isLyricAnswer(ending, e)) continue
    taken.add(key)
    decoys.push(e.toLowerCase())
  }
  if (decoys.length < 3) return null

  const before = at > 0 ? lines[at - 1] : ''
  const context =
    before && isClean(before) && normalize(before) !== normalize(line)
      ? before
      : ''
  return { context, shown, answer: ending.toLowerCase(), decoys }
}

/**
 * Is a typed ending right? Same words after normalising; a single typo is
 * forgiven in an answer of five letters or more; and typing more of the line
 * than was asked for is fine as long as it ends with the answer.
 */
export function isLyricAnswer(guess: string, answer: string): boolean {
  const g = normalize(guess)
  const a = normalize(answer)
  if (!g || !a) return false
  if (g === a || g.endsWith(' ' + a)) return true
  return a.length >= 5 && editDistance(g, a, 1) <= 1
}
