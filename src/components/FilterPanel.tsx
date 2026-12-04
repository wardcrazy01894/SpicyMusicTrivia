import type { ReactNode } from 'react'
import {
  type Filter,
  GENRE_CHOICES,
  NO_FILTER,
  isActive,
  toggle,
} from '../lib/filter'
import { decadeLabel } from '../lib/freeplay'

interface Props {
  filter: Filter
  /** The decades on offer (those the catalogue has enough of). */
  decades: number[]
  onChange: (next: Filter) => void
  /** The always-visible line: what is being played. */
  summary: ReactNode
  /** The small print beside "Clear filters". */
  note: ReactNode
  /** Anything to say about the current choice (e.g. nothing fits). */
  children?: ReactNode
}

/** The music preferences: tick decades and genres. Shared by the home screen and free play. */
export function FilterPanel(props: Props) {
  const { filter, onChange } = props
  // A decade that is ticked is always shown, offered or not (a preference
  // saved under an older catalogue): otherwise it could not be unticked.
  const decades = [...new Set([...props.decades, ...filter.decades])].sort(
    (a, b) => a - b,
  )
  return (
    <details className="filters">
      <summary>{props.summary}</summary>
      <fieldset>
        <legend>Decades</legend>
        {decades.map((d) => (
          <label key={d} className="tick">
            <input
              type="checkbox"
              checked={filter.decades.includes(d)}
              onChange={() =>
                onChange({ ...filter, decades: toggle(filter.decades, d) })
              }
            />
            <span>{decadeLabel(d)}</span>
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Genres</legend>
        {GENRE_CHOICES.map((g) => (
          <label key={g} className="tick">
            <input
              type="checkbox"
              checked={filter.genres.includes(g)}
              onChange={() =>
                onChange({ ...filter, genres: toggle(filter.genres, g) })
              }
            />
            <span>{g}</span>
          </label>
        ))}
      </fieldset>
      {props.children}
      <div className="row">
        {isActive(filter) && (
          <button
            type="button"
            className="quiet"
            onClick={() => onChange(NO_FILTER)}
          >
            Clear filters
          </button>
        )}
        <span className="muted small">{props.note}</span>
      </div>
    </details>
  )
}
