/** Answer autocomplete — pure. */
import { normalize } from './text'

/**
 * Names matching `query`, best first: exact, then a name that starts with it,
 * then a later word that starts with it, then any substring. Ties keep the
 * list's own (alphabetical) order. Empty query → [].
 *
 * A leading "the" is optional either way ("beatles" finds "The Beatles").
 */
export function searchNames(
  names: readonly string[],
  query: string,
  limit = 8,
): string[] {
  const q = normalize(query)
  if (!q) return []
  const bare = q.replace(/^the /, '')
  const scored: { name: string; score: number; at: number }[] = []
  names.forEach((name, at) => {
    const n = normalize(name)
    const nb = n.replace(/^the /, '')
    let score = -1
    if (n === q || nb === bare) score = 0
    else if (n.startsWith(q) || nb.startsWith(bare)) score = 1
    else if (n.split(' ').some((w) => w.startsWith(q)) || n.includes(' ' + q))
      score = 2
    else if (n.includes(q)) score = 3
    if (score >= 0) scored.push({ name, score, at })
  })
  return scored
    .sort((a, b) => a.score - b.score || a.at - b.at)
    .slice(0, limit)
    .map((s) => s.name)
}
