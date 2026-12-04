import { useEffect, useRef, useState } from 'react'
import type { Song } from '../types'
import { PREVIEW_COURTESY, PREVIEW_PREFIX } from '../types'
import { CLIP_SECONDS } from '../lib/question'
import { canSetVolume } from '../lib/audio'
import { CLIP_STALL_MS, clipTrouble } from '../lib/clip'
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
 * lifts the needle after `seconds`. The preview is streamed straight from
 * Apple — nothing is downloaded or stored.
 */
export function ClipPlayer({ song, seconds }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [at, setAt] = useState(0)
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
    audioRef.current?.pause()
    setPlaying(false)
  }
  const play = () => {
    const audio = audioRef.current
    if (!audio) return
    if (playing) return stop()
    try {
      audio.currentTime = 0
    } catch {
      // Not seekable yet — it starts from 0 anyway.
    }
    setAt(0)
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
      setPlaying(false)
    })
  }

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
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime
          setAt(t)
          if (t >= limit.current) stop()
        }}
        onPlaying={(e) => {
          clearTimeout(stall.current)
          setStalled(false)
          setPlaying(true)
          clearTimeout(cutoff.current)
          const left = limit.current - e.currentTarget.currentTime
          cutoff.current = setTimeout(stop, Math.max(0, left * 1000))
        }}
        // Paused by the system (a call, headphones pulled): show it.
        // Before any sound, that is not Apple stalling: no stall message.
        onPause={() => {
          clearTimeout(stall.current)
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
          className="clip-bar"
          role="progressbar"
          aria-label="Clip progress"
          aria-valuemin={0}
          aria-valuemax={FULL}
          aria-valuenow={Math.round(Math.min(at, seconds))}
        >
          <div
            className="clip-allowed"
            style={{ width: `${(seconds / FULL) * 100}%` }}
          />
          <div
            className="clip-played"
            style={{ width: `${(Math.min(at, seconds) / FULL) * 100}%` }}
          />
          {CLIP_SECONDS.slice(0, -1).map((s) => (
            <span
              key={s}
              className="clip-tick"
              style={{ left: `${(s / FULL) * 100}%` }}
            />
          ))}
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
