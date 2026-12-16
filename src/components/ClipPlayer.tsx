import { useEffect, useRef, useState } from 'react'
import type { Song } from '../types'
import { PREVIEW_COURTESY, PREVIEW_PREFIX } from '../types'
import { CLIP_SECONDS } from '../lib/question'
import { canSetVolume } from '../lib/audio'
import { CLIP_STALL_MS, clipTrouble, scrubTime, startAt } from '../lib/clip'
import { loadVolume, saveVolume } from '../lib/storage'
import { log } from '../lib/log'

interface Props {
  song: Song
  /** How many seconds may be heard right now. */
  seconds: number
}

const FULL = CLIP_SECONDS[CLIP_SECONDS.length - 1]

/**
 * Apple's preview URLs are stable but not eternal. If the one in the
 * catalogue has gone, ask iTunes for the track's current preview.
 */
async function freshPreview(song: Song): Promise<string | null> {
  try {
    const res = await fetch(
      `https://itunes.apple.com/lookup?id=${song.id.slice(1)}&country=US`,
    )
    const data = (await res.json()) as { results?: { previewUrl?: string }[] }
    const url = data.results?.[0]?.previewUrl
    return typeof url === 'string' && url.startsWith('https://') ? url : null
  } catch {
    return null
  }
}

/**
 * The record player: plays the song's 30-second preview from the start and
 * lifts the needle after `seconds`. The bar under the title is the needle's
 * position: drag it (within `seconds`) and the next tap on the record plays
 * from there. The preview is streamed straight from Apple — nothing is
 * downloaded or stored.
 */
export function ClipPlayer({ song, seconds }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [at, setAt] = useState(0)
  // Where the player dragged the needle to while the record was still: the
  // next play starts there. Null: they didn't, and it starts at the top.
  const cue = useRef<number | null>(null)
  // Where the running play was told to be. A phone may drop a seek made
  // before the preview has loaded; it is made again once the sound comes.
  const want = useRef<number | null>(null)
  const dragging = useRef(false)
  const [src, setSrc] = useState(PREVIEW_PREFIX + (song.p ?? ''))
  const [failed, setFailed] = useState(false)
  // Tapped, but no sound came: Apple's server hung. Not final, unlike failed.
  const [stalled, setStalled] = useState(false)
  const stall = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(stall.current), [])
  const retried = useRef(false)
  const [volume, setVolume] = useState(loadVolume)
  // Safari on iPhone and iPad ignores `audio.volume`: no slider there.
  const [adjustable] = useState(() => canSetVolume())
  // `timeupdate` only fires a few times a second (less on some phones), so
  // on its own a "2 second" clip could run long: a timer lifts the needle.
  const cutoff = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(cutoff.current), [])
  // The limit the running playback must respect, readable from the event
  // handler without re-binding it on every stage change.
  const limit = useRef(seconds)
  useEffect(() => {
    limit.current = seconds
    // A hint taken mid-play extends the clip that is already running.
    const audio = audioRef.current
    if (audio && !audio.paused && cutoff.current !== undefined) {
      clearTimeout(cutoff.current)
      cutoff.current = setTimeout(
        () => audio.pause(),
        Math.max(0, (seconds - audio.currentTime) * 1000),
      )
    }
  }, [seconds])

  useEffect(() => {
    const audio = audioRef.current
    if (audio) audio.volume = volume
  }, [volume])

  const stop = () => {
    clearTimeout(stall.current)
    clearTimeout(cutoff.current)
    cutoff.current = undefined
    want.current = null
    audioRef.current?.pause()
    setPlaying(false)
  }
  const play = () => {
    const audio = audioRef.current
    if (!audio) return
    if (playing) return stop()
    const from = startAt(cue.current, seconds)
    cue.current = null
    want.current = from
    try {
      audio.currentTime = from
    } catch {
      // Not seekable yet: `settle` seeks once it is.
    }
    setAt(from)
    setPlaying(true)
    setStalled(false)
    clearTimeout(stall.current)
    stall.current = setTimeout(() => {
      log.warn('clip', 'preview stalled', { id: song.id })
      // Say so, but let the load go on: on a slow phone connection the sound
      // may still come, and `onPlaying` then clears the message.
      setPlaying(false)
      setStalled(true)
    }, CLIP_STALL_MS)
    // Not implemented in some test/embedded environments.
    Promise.resolve(audio.play?.()).catch(() => {
      clearTimeout(stall.current)
      want.current = null
      setPlaying(false)
    })
  }

  /** Makes a seek the browser dropped (asked before the preview loaded). */
  const settle = (audio: HTMLAudioElement) => {
    const t = want.current
    want.current = null
    if (t === null || Math.abs(audio.currentTime - t) < 0.5) return
    try {
      audio.currentTime = t
    } catch {
      // Still not seekable: play on from where it is.
    }
  }

  /** Moves the needle: at once if the record is spinning, else for next play. */
  const seek = (t: number) => {
    const audio = audioRef.current
    if (!audio || failed) return
    setAt(t)
    if (!playing) {
      // A stalled clip is still loading (`want` is set): if its sound comes
      // after all, it comes here. Otherwise this is for the next play.
      if (want.current !== null) want.current = t
      else cue.current = t
      return
    }
    if (t >= seconds) return stop()
    // No sound yet (still loading): the seek may be dropped, so it is made
    // again when the sound comes. Once it is running, it lands as asked.
    want.current = cutoff.current === undefined ? t : null
    try {
      audio.currentTime = t
    } catch {
      return
    }
    if (cutoff.current !== undefined) {
      clearTimeout(cutoff.current)
      cutoff.current = setTimeout(stop, (seconds - t) * 1000)
    }
  }
  const seekToPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    if (box.width <= 0) return
    seek(scrubTime((e.clientX - box.left) / box.width, seconds, FULL))
  }
  const shown = Math.min(at, seconds)

  const onError = async () => {
    clearTimeout(stall.current)
    setStalled(false)
    setPlaying(false)
    if (retried.current) return setFailed(true)
    retried.current = true
    const next = await freshPreview(song)
    if (next && next !== src) {
      log.info('clip', 'preview refreshed', { id: song.id })
      setSrc(next)
    } else {
      log.warn('clip', 'preview unavailable', { id: song.id })
      setFailed(true)
    }
  }

  return (
    <div className={`deck ${playing ? 'spinning' : ''}`}>
      <audio
        ref={audioRef}
        src={src}
        preload="auto"
        onLoadedMetadata={(e) => settle(e.currentTarget)}
        onTimeUpdate={(e) => {
          // A dropped seek leaves the sound at 0 for a moment: the bar
          // stays where the needle was put until `settle` has moved it.
          if (want.current !== null) return
          const t = e.currentTarget.currentTime
          setAt(t)
          if (t >= limit.current) stop()
        }}
        onPlaying={(e) => {
          clearTimeout(stall.current)
          setStalled(false)
          setPlaying(true)
          clearTimeout(cutoff.current)
          settle(e.currentTarget)
          const left = limit.current - e.currentTarget.currentTime
          cutoff.current = setTimeout(stop, Math.max(0, left * 1000))
        }}
        // Paused by the system (a call, headphones pulled): show it.
        // Before any sound, that is not Apple stalling: no stall message.
        onPause={() => {
          clearTimeout(stall.current)
          // No sound is running now: the next play starts its own timer,
          // and `seek` reads a set cutoff as "the sound has started".
          clearTimeout(cutoff.current)
          cutoff.current = undefined
          want.current = null
          setPlaying(false)
        }}
        onEnded={() => setPlaying(false)}
        onError={onError}
      />
      <button
        type="button"
        className="vinyl"
        aria-label={playing ? 'Stop the clip' : `Play ${seconds} seconds`}
        onClick={play}
        disabled={failed}
      >
        <span className="vinyl-label">{playing ? '❚❚' : '▶'}</span>
      </button>
      <div className="deck-side">
        <div className="deck-title">
          {failed
            ? // Read on the render that shows the message: fresh enough.
              clipTrouble('gone', navigator.onLine)
            : stalled
              ? clipTrouble('stall', navigator.onLine)
              : playing
                ? 'Now playing…'
                : `Tap the record: ${seconds} second${seconds === 1 ? '' : 's'}`}
        </div>
        <div
          className="clip-scrub"
          role="slider"
          tabIndex={failed ? -1 : 0}
          aria-label="Clip position"
          aria-disabled={failed || undefined}
          aria-valuemin={0}
          aria-valuemax={seconds}
          aria-valuenow={Math.round(shown)}
          aria-valuetext={`${Math.round(shown)} of ${seconds} seconds`}
          onPointerDown={(e) => {
            // Left button, finger or pen: a right click is not a drag.
            if (e.button !== 0) return
            dragging.current = true
            // Keeps the drag when the finger slides off the bar. Capture is a
            // nicety: it throws NotFoundError when the pointer is no longer
            // active (already lifted, or a synthetic event), and the seek
            // must not be lost to that.
            try {
              e.currentTarget.setPointerCapture?.(e.pointerId)
            } catch {
              // No capture: the drag just ends at the bar's edge.
            }
            seekToPointer(e)
          }}
          onPointerMove={(e) => {
            if (dragging.current) seekToPointer(e)
          }}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
          // A drag that has no capture ends at the bar's edge, because the up
          // that would end it may land where the bar cannot hear it. A
          // captured one must not: React makes this event from `pointerout`,
          // and taking the capture fires one (no related target) at whatever
          // inside the bar was pressed — a "leave" with the pointer still on.
          onPointerLeave={(e) => {
            if (!e.currentTarget.hasPointerCapture?.(e.pointerId))
              dragging.current = false
          }}
          // It bubbles: only the bar's own capture ending ends the drag, not
          // one a finger's press gave to something inside it.
          onLostPointerCapture={(e) => {
            if (e.target === e.currentTarget) dragging.current = false
          }}
          onKeyDown={(e) => {
            const to =
              e.key === 'ArrowRight' || e.key === 'ArrowUp'
                ? shown + 1
                : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
                  ? shown - 1
                  : e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? seconds
                      : null
            if (to === null) return
            e.preventDefault()
            seek(scrubTime(to / FULL, seconds, FULL))
          }}
        >
          <div className="clip-bar">
            <div
              className="clip-allowed"
              style={{ width: `${(seconds / FULL) * 100}%` }}
            />
            <div
              className="clip-played"
              style={{ width: `${(shown / FULL) * 100}%` }}
            />
            {CLIP_SECONDS.slice(0, -1).map((s) => (
              <span
                key={s}
                className="clip-tick"
                style={{ left: `${(s / FULL) * 100}%` }}
              />
            ))}
          </div>
        </div>
        {adjustable && (
          <label className="volume">
            <span aria-hidden="true">🔈</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              aria-label="Volume"
              onChange={(e) => {
                const v = Number(e.target.value)
                setVolume(v)
                saveVolume(v)
              }}
            />
          </label>
        )}
      </div>
      {/* Apple's terms for its previews ask for this line where one plays. */}
      <p className="muted small courtesy">{PREVIEW_COURTESY}</p>
    </div>
  )
}
