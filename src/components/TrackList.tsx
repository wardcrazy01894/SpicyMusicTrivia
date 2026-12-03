import type { Album } from '../types'
import { hiddenTracks, isTitleTrack } from '../lib/catalog'

interface Props {
  album: Album
  /** Hits are on show (hint 1 taken). */
  showHits: boolean
  /** The question is over: everything is on show. */
  done: boolean
}

/**
 * The back of the record sleeve. At first the hits are blacked out — only the
 * deep cuts show; hint 1 brings the hits back. A track that carries the
 * album's own title stays blacked out until the answer is revealed.
 */
export function TrackList({ album, showHits, done }: Props) {
  const hits = new Set(album.h)
  const hidden = hiddenTracks(album)
  return (
    <div className="sleeve">
      <div className="sleeve-head">
        <span>Side A · Side B</span>
        <span>{album.tr.length} tracks</span>
      </div>
      <ol className="tracks">
        {album.tr.map((name, i) => {
          const title = isTitleTrack(album, name)
          const masked = !done && hidden.has(i) && (title || !showHits)
          return (
            <li key={i} className={hits.has(i) ? 'hit' : undefined}>
              {masked ? (
                <span
                  className="masked"
                  role="img"
                  aria-label={
                    title ? 'Hidden: the title track' : 'Hidden: a hit'
                  }
                >
                  {/* As wide as the name, so its length is a small clue. */}
                  <span aria-hidden="true">
                    {'█'.repeat(Math.max(4, Math.min(22, name.length)))}
                  </span>
                  <small>{title ? 'title track' : 'a hit'}</small>
                </span>
              ) : (
                <span>
                  {name}
                  {(done || showHits) && hits.has(i) && (
                    <span className="star" role="img" aria-label="hit">
                      {' '}
                      ★
                    </span>
                  )}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
