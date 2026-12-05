import type { Album, Artist } from '../types'
import {
  hiddenTracks,
  isTitleTrack,
  namesArtist,
  whoseHidden,
} from '../lib/catalog'

interface Props {
  album: Album
  /**
   * "Whose Album?": the artist is the answer, so a track that names the
   * artist is the one kept back (the title track is no clue). Unset: Track
   * List, where the album is the answer and its title track is kept back.
   */
  artist?: Pick<Artist, 'n'>
  /** Hits are on show (hint 1 taken). */
  showHits: boolean
  /** The question is over: everything is on show. */
  done: boolean
}

/**
 * The back of the record sleeve. At first the hits are blacked out — only the
 * deep cuts show; hint 1 brings the hits back. A track that carries the
 * album's own title stays blacked out until the answer is revealed (in
 * "Whose Album?", a track that names the artist does instead).
 */
export function TrackList({ album, artist, showHits, done }: Props) {
  const hits = new Set(album.h)
  const hidden = artist ? whoseHidden(album, artist) : hiddenTracks(album)
  const givesAway = (name: string) =>
    artist ? namesArtist(name, artist) : isTitleTrack(album, name)
  const keptLabel = artist ? 'names the artist' : 'title track'
  return (
    <div className="sleeve">
      <div className="sleeve-head">
        <span>Side A · Side B</span>
        <span>{album.tr.length} tracks</span>
      </div>
      <ol className="tracks">
        {album.tr.map((name, i) => {
          const title = givesAway(name)
          const masked = !done && hidden.has(i) && (title || !showHits)
          return (
            <li key={i} className={hits.has(i) ? 'hit' : undefined}>
              {masked ? (
                <span
                  className="masked"
                  role="img"
                  aria-label={
                    title
                      ? artist
                        ? 'Hidden: names the artist'
                        : 'Hidden: the title track'
                      : 'Hidden: a hit'
                  }
                >
                  {/* As wide as the name, so its length is a small clue. */}
                  <span aria-hidden="true">
                    {'█'.repeat(Math.max(4, Math.min(22, name.length)))}
                  </span>
                  <small>{title ? keptLabel : 'a hit'}</small>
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
