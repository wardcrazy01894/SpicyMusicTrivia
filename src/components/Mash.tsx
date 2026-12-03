import { useEffect, useRef, useState } from 'react'
import { PREVIEW_COURTESY, PREVIEW_PREFIX } from '../types'
import type { Index } from '../lib/catalog'
import { appleUrl, artUrl } from '../lib/catalog'
import {
  type Pair,
  isMashAnswer,
  mashReason,
  mashScold,
  pickPair,
} from '../lib/mash'
import { loadFreeBest, loadVolume, saveFreeBest } from '../lib/storage'

interface Verdict {
  right: boolean
  line: string
  reason: string
}

/** Start one deck from the top, a little under the player's usual volume. */
function start(audio: HTMLAudioElement): Promise<void> {
  audio.volume = loadVolume() * 0.8
  try {
    audio.currentTime = 0
  } catch {
    // Not seekable yet — it starts from 0 anyway.
  }
  // play() is missing in some test/embedded environments.
  return Promise.resolve(audio.play?.())
}

/**
 * DJ OAF — "Do They Mash?" Two songs at random, one question: could DJ OAF
 * mash them together? The answer is always yes. Nothing here is scored, saved to a leaderboard or serious.
 */
export function Mash({ ix }: { ix: Index }) {
  const [pair, setPair] = useState<Pair>(() => pickPair(ix))
  const [verdict, setVerdict] = useState<Verdict | null>(null)
  const [approved, setApproved] = useState(0)
  const [best, setBest] = useState(() => loadFreeBest('mash').streak)
  const [dropping, setDropping] = useState(false)
  const decks = useRef<(HTMLAudioElement | null)[]>([null, null])

  const silence = () => {
    for (const a of decks.current) a?.pause()
    setDropping(false)
  }
  // Leaving the screen stops the music (the elements are captured here: by
  // the time a cleanup runs React has already cleared the refs).
  useEffect(() => {
    const playing = decks.current
    return () => {
      for (const a of [...playing]) a?.pause()
    }
  }, [pair])

  const answer = (said: string) => {
    if (verdict) return
    const right = isMashAnswer(said)
    setVerdict({
      right,
      line: right ? 'Correct. DJ OAF can mash anything.' : mashScold(),
      reason: mashReason(),
    })
    const run = right ? approved + 1 : 0
    setApproved(run)
    if (run > best) {
      setBest(run)
      saveFreeBest('mash', { streak: run })
    }
  }
  const next = () => {
    silence()
    setPair(pickPair(ix))
    setVerdict(null)
  }
  /** Both decks at once. This is what DJ OAF calls a transition. */
  const drop = () => {
    if (dropping) return silence()
    setDropping(true)
    for (const a of decks.current) if (a) start(a).catch(silence)
  }

  return (
    <div className="daily">
      <div className="progress">
        <span>DJ OAF · Do They Mash?</span>
        <span>
          🎚️ {approved} in a row <span className="muted">(best {best})</span>
        </span>
      </div>
      <div className="question mash">
        <div className="kind-tag">🎛️ DJ OAF presents</div>
        <div className={`mash-decks ${dropping ? 'dropping' : ''}`}>
          {pair.map((d, i) => (
            <figure key={d.song.id} className="mash-deck">
              <img
                src={artUrl(d.album, 300)}
                alt={`Cover of ${d.album.n}`}
                width={150}
                height={150}
              />
              <figcaption>
                <strong>{d.song.n}</strong>
                <span className="muted">{d.artist.n}</span>
              </figcaption>
              <audio
                ref={(el) => {
                  decks.current[i] = el
                }}
                src={PREVIEW_PREFIX + d.song.p}
                preload="none"
                // One deck ending or failing ends the mash: never half a drop.
                onEnded={silence}
                onError={silence}
              />
            </figure>
          ))}
          <div className="mash-x" aria-hidden="true">
            ×
          </div>
        </div>

        <p className="muted small courtesy">{PREVIEW_COURTESY}</p>
        <div className="worth">Could DJ OAF mash these two together?</div>
        {verdict ? (
          <div
            className={`reveal ${verdict.right ? 'right' : 'miss'}`}
            role="status"
          >
            <div className="reveal-text">
              <div className="reveal-line">
                {verdict.right ? '✅' : '❌'} <strong>{verdict.line}</strong>
              </div>
              <div className="reveal-also">
                {verdict.reason}{' '}
                {pair.map((d, i) => (
                  <span key={d.song.id}>
                    {i > 0 && ' · '}
                    <a
                      href={appleUrl(d.album, d.song)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {d.song.n}
                    </a>
                  </span>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="choices">
            <button
              type="button"
              className="choice"
              onClick={() => answer('yes')}
            >
              Yes
            </button>
            <button
              type="button"
              className="choice"
              onClick={() => answer('no')}
            >
              No
            </button>
          </div>
        )}
        <div className="actions">
          <button type="button" onClick={drop}>
            {dropping ? '⏹ Kill it' : '🎚️ Drop them both at once'}
          </button>
        </div>
      </div>
      {verdict && (
        <button type="button" className="primary next" autoFocus onClick={next}>
          Next mashup
        </button>
      )}
      <p className="muted small mash-note">
        Satire. The answer is always yes. DJ OAF takes no responsibility for
        what you hear when you drop them both.
      </p>
    </div>
  )
}
