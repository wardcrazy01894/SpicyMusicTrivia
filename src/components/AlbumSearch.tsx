import { useEffect, useMemo, useRef, useState } from 'react'
import type { Index } from '../lib/catalog'
import {
  MAX_REQUEST_CHARS,
  canRequest,
  hitLabel,
  requestKey,
  searchAlbums,
} from '../lib/lookup'
import {
  type ReportContext,
  requestMessage,
  submitBugReport,
} from '../lib/report'

/** Most albums listed at once; the rest are counted. */
const SHOWN = 8

interface Props {
  ix: Index
  context: ReportContext
  /** Told true while the box holds text or a request is being sent — the
   *  page must not reload under either. */
  onBusy?: (busy: boolean) => void
}

/**
 * "Is it in the game?": search the catalogue's albums and artists as you
 * type, and ask for what is missing in one tap. The request becomes a GitHub
 * issue through the worker's /bug route; if that can't happen the player
 * gets a prefilled issue link instead (as in BugReport).
 *
 * It lists only that an album is in the catalogue — never where it is used.
 */
export function AlbumSearch({ ix, context, onBusy }: Props) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  // Requests filed this visit: request key → the issue's URL ('' if unknown).
  const [sent, setSent] = useState<ReadonlyMap<string, string>>(new Map())
  // The prefilled link for the text that just failed to send.
  const [fallback, setFallback] = useState<string | null>(null)
  // State lags a render behind; this stops a second tap in the same tick.
  const inFlight = useRef(false)

  const hits = useMemo(() => searchAlbums(ix, text), [ix, text])
  const typed = text.trim() !== ''
  const key = requestKey(text)
  const done = typed && sent.has(key)

  const busy = sending || typed
  useEffect(() => {
    onBusy?.(busy)
  }, [busy, onBusy])
  useEffect(() => () => onBusy?.(false), [onBusy])

  const request = async () => {
    if (inFlight.current || !canRequest(text) || sent.has(key)) return
    inFlight.current = true
    setSending(true)
    setFallback(null)
    // No session log: a request needs none, and the issue is public.
    const result = await submitBugReport(
      requestMessage(text),
      context,
      false,
      fetch,
      'request',
    )
    if (result.ok) setSent((m) => new Map(m).set(key, result.url))
    else setFallback(result.fallbackUrl)
    inFlight.current = false
    setSending(false)
  }

  return (
    <section className="lookup">
      <h3 id="lookup-title">Is it in the game?</h3>
      <p className="muted">
        Search for an album or an artist. If it’s missing, ask for it.
      </p>
      <input
        type="text"
        value={text}
        aria-labelledby="lookup-title"
        placeholder="Album or artist"
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        enterKeyHint="search"
        maxLength={MAX_REQUEST_CHARS}
        // The text a failed request was for must not change under the send.
        readOnly={sending}
        onChange={(e) => {
          setText(e.target.value)
          setFallback(null)
        }}
      />

      {hits.length > 0 && (
        <>
          <ul className="lookup-hits" aria-label="Albums in the game">
            {hits.slice(0, SHOWN).map((hit) => (
              <li key={hit.id}>{hitLabel(hit)}</li>
            ))}
          </ul>
          {hits.length > SHOWN && (
            <p className="muted lookup-more">
              …and {hits.length - SHOWN} more. Keep typing to narrow it down.
            </p>
          )}
        </>
      )}

      {typed && (
        <div className="lookup-request">
          {done ? (
            <p role="status">
              Thanks — we’ll look at “{text.trim()}”.{' '}
              {sent.get(key) && (
                <a href={sent.get(key)} target="_blank" rel="noreferrer">
                  View it on GitHub
                </a>
              )}
            </p>
          ) : (
            <>
              <p className="muted">
                {!canRequest(text)
                  ? 'Type a little more to ask for it.'
                  : hits.length > 0
                    ? 'Not the one you meant?'
                    : 'Not in the game yet.'}
              </p>
              <button
                type="button"
                className={hits.length > 0 ? undefined : 'primary'}
                disabled={sending || !canRequest(text)}
                aria-label="Request it"
                onClick={request}
              >
                {sending ? 'Sending…' : 'Request it'}
              </button>
              {canRequest(text) && (
                <p className="muted lookup-note">
                  Requests are posted publicly on GitHub, with what you typed
                  and your browser type.
                </p>
              )}
              {fallback && (
                <p className="dialog-message" role="status">
                  Couldn’t send it automatically.{' '}
                  <a href={fallback} target="_blank" rel="noreferrer">
                    Open a prefilled GitHub issue instead
                  </a>
                  .
                </p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  )
}
