/**
 * Text normalisation shared by the app, the answer checks and the data build
 * (scripts/ import this file directly, so it must stay free of imports).
 */

/** Lowercase, strip accents and punctuation, collapse spaces. Apostrophes and
 *  periods vanish ("Don't Stop" → "dont stop") so they never have to be typed. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’‘.]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The key two titles are compared by. Normally `normalize`; a title made only
 * of symbols ("÷") would normalise to nothing, so it falls back to the
 * lowercased text itself.
 */
export function matchKey(s: string): string {
  return normalize(s) || s.toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Levenshtein distance, capped: returns `max + 1` as soon as it exceeds `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(
        prev[j] + 1,
        row[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
      row.push(v)
      if (v < best) best = v
    }
    if (best > max) return max + 1
    prev = row
  }
  return prev[b.length]
}
