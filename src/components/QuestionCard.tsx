import { useEffect, useMemo, useState } from 'react'
import type { Index } from '../lib/catalog'
import { appleUrl, artUrl } from '../lib/catalog'
import {
  type QuestionState,
  LAST_STAGE,
  STAGE_POINTS,
  giveUp,
  guess,
  takeHint,
} from '../lib/game'
import {
  type Question,
  ANSWER_LIST,
  CLIP_SECONDS,
  COVER_PIXELS,
  NEXT_HINT,
  PLACEHOLDER,
  PROMPT,
  isRight,
  withFinish,
} from '../lib/question'
import { pickFinish, pickOpening } from '../lib/lyrics'
import { fetchLyrics } from '../lib/lyricsApi'
import { MODE_EMOJI, MODE_LABEL } from '../types'
import { AnswerInput } from './AnswerInput'
import { ClipPlayer } from './ClipPlayer'
import { TrackList } from './TrackList'

interface Props {
  ix: Index
  question: Question
  state: QuestionState
  onChange: (next: QuestionState) => void
}

type Lyrics =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; plain: string }

/** The song's lyrics, fetched when a lyric question is on screen. */
function useLyrics(id: number | undefined): [Lyrics, () => void] {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; lyrics: Lyrics }>()
  const key = `${id}:${attempt}`
  useEffect(() => {
    if (id === undefined) return
    let live = true
    fetchLyrics(id).then(
      (plain) => live && setResult({ key, lyrics: { status: 'ready', plain } }),
      () => live && setResult({ key, lyrics: { status: 'error' } }),
    )
    return () => {
      live = false
    }
  }, [id, key])
  const lyrics: Lyrics =
    id === undefined
      ? { status: 'none' }
      : result?.key === key
        ? result.lyrics
        : { status: 'loading' }
  return [lyrics, () => setAttempt((n) => n + 1)]
}

/** One question of any kind: the exhibit, the hint ladder, the answer box, the reveal. */
export function QuestionCard({ ix, question, state, onChange }: Props) {
  const { kind, album, artist, song } = question
  const { stage, done } = state
  const needsLyrics = kind === 'finish' || kind === 'lyric'
  const [lyrics, retry] = useLyrics(needsLyrics ? song?.ly : undefined)

  const finish = useMemo(
    () =>
      kind === 'finish' && lyrics.status === 'ready' && song
        ? pickFinish(lyrics.plain, song.n)
        : null,
    [kind, lyrics, song],
  )
  const opening = useMemo(
    () =>
      kind === 'lyric' && lyrics.status === 'ready'
        ? pickOpening(lyrics.plain, artist.n)
        : null,
    [kind, lyrics, artist],
  )
  const q = finish ? withFinish(question, finish) : question
  // The lyrics came back but no longer hold a usable line (they were edited
  // since the catalogue was built): same dead end as a failed fetch.
  const broken =
    needsLyrics &&
    (lyrics.status === 'error' ||
      (lyrics.status === 'ready' && !(kind === 'finish' ? finish : opening)))
  const waiting = needsLyrics && lyrics.status === 'loading'

  const hints: { at: number; label: string; value: string }[] = {
    tracks: [{ at: 2, label: 'Artist', value: `${artist.n} · ${album.y}` }],
    cover: [
      { at: 1, label: 'Released', value: `${album.y} · ${album.g}` },
      {
        at: 2,
        label: 'On it',
        value: (album.h.length ? album.h : [0, 1, 2])
          .slice(0, 3)
          .map((i) => album.tr[i])
          .filter(Boolean)
          .join(' · '),
      },
    ],
    clip: [
      { at: 1, label: 'Released', value: `${album.y} · ${album.g}` },
      { at: 2, label: 'Artist', value: artist.n },
    ],
    finish: [
      { at: 1, label: 'Artist', value: artist.n },
      { at: 2, label: 'Song', value: song?.n ?? '' },
    ],
    lyric: [{ at: 2, label: 'Song', value: `${song?.n ?? ''} (${album.y})` }],
  }[kind]

  const submit = (entered: string, tapped = false) =>
    onChange(guess(state, isRight(q, entered, tapped), entered))

  return (
    <div className={`question kind-${kind}`}>
      <div className="kind-tag">
        {MODE_EMOJI[kind]} {MODE_LABEL[kind]}
      </div>

      {kind === 'tracks' && (
        <TrackList album={album} showHits={stage >= 1} done={done} />
      )}

      {kind === 'cover' && (
        <div className="cover-wrap">
          <img
            // key: a new size must not flash the previous image stretched.
            key={done ? 'full' : stage}
            className={`cover ${done ? '' : 'pixelated'}`}
            src={artUrl(album, done ? 600 : COVER_PIXELS[stage])}
            alt={done ? `Cover of ${album.n}` : 'The album cover, pixelated'}
            width={260}
            height={260}
            draggable={false}
          />
          <div className="cover-title">
            <span className="muted small">The album</span>
            <strong>{album.n}</strong>
          </div>
        </div>
      )}

      {kind === 'clip' && song && (
        <ClipPlayer
          key={song.id}
          song={song}
          seconds={done ? CLIP_SECONDS[LAST_STAGE] : CLIP_SECONDS[stage]}
        />
      )}

      {needsLyrics && (
        <blockquote className="lyric" aria-live="polite">
          {waiting && <p className="muted">Cueing up the lyrics…</p>}
          {broken && (
            <p className="muted">
              The lyrics for this one won’t load right now.{' '}
              <button type="button" className="link" onClick={retry}>
                Try again
              </button>
            </p>
          )}
          {finish && (
            <>
              {finish.context && (
                <p className="lyric-context">{finish.context}</p>
              )}
              <p className="lyric-line">
                {finish.shown}{' '}
                {done ? (
                  <mark>{finish.answer}</mark>
                ) : (
                  <span className="blank" role="img" aria-label="blank">
                    {finish.answer
                      .split(' ')
                      .map(() => '_____')
                      .join(' ')}
                  </span>
                )}
              </p>
            </>
          )}
          {opening &&
            opening.slice(0, done || stage >= 1 ? 4 : 2).map((line, i) => (
              <p key={i} className="lyric-line">
                {line}
              </p>
            ))}
        </blockquote>
      )}

      {hints.some((h) => done || stage >= h.at) && (
        <ul className="hints">
          {hints
            .filter((h) => done || stage >= h.at)
            .map((h) => (
              <li key={h.label}>
                <span className="hint-label">{h.label}</span>
                <span className="hint-value">{h.value}</span>
              </li>
            ))}
        </ul>
      )}

      {state.wrong.length > 0 && (
        <div className="wrong" aria-label="Wrong guesses">
          {state.wrong.map((w, i) => (
            <span key={i} className="chip">
              ✗ {w}
            </span>
          ))}
        </div>
      )}

      {done ? (
        <div
          className={`reveal ${state.correct ? 'right' : 'miss'}`}
          role="status"
        >
          <img
            className="reveal-art"
            src={artUrl(album, 200)}
            alt=""
            width={72}
            height={72}
          />
          <div className="reveal-text">
            <div className="reveal-line">
              {state.correct ? '✅' : '❌'}{' '}
              {song ? (
                <>
                  <strong>“{song.n}”</strong> by <strong>{artist.n}</strong>
                </>
              ) : (
                <>
                  <strong>{album.n}</strong> by <strong>{artist.n}</strong>
                </>
              )}
            </div>
            <div className="reveal-also">
              {song ? `From ${album.n} · ` : ''}
              {album.y} · {album.g} ·{' '}
              <a href={appleUrl(album, song)} target="_blank" rel="noreferrer">
                Listen on Apple Music
              </a>
            </div>
          </div>
          <div className="reveal-points">+{state.points}</div>
        </div>
      ) : (
        <>
          <div className="worth">
            {PROMPT[kind]} <strong>{STAGE_POINTS[stage]} pts</strong>
          </div>
          {stage === LAST_STAGE ? (
            q.choices.length > 0 && (
              <Choices options={q.choices} onPick={(o) => submit(o, true)} />
            )
          ) : (
            <AnswerInput
              key={question.key}
              names={ANSWER_LIST[kind] ? ix[ANSWER_LIST[kind]] : null}
              exclude={state.wrong}
              placeholder={PLACEHOLDER[kind]}
              label={PROMPT[kind]}
              disabled={waiting || broken}
              onGuess={submit}
            />
          )}
          <div className="actions">
            {stage < LAST_STAGE && (
              <button type="button" onClick={() => onChange(takeHint(state))}>
                💡 {NEXT_HINT[kind][stage as 0 | 1 | 2]} (
                {STAGE_POINTS[stage + 1]} pts)
              </button>
            )}
            <button
              type="button"
              className="quiet"
              onClick={() => onChange(giveUp(state))}
            >
              I don’t know
            </button>
          </div>
        </>
      )}
    </div>
  )
}

/** How long the choice buttons ignore taps after they appear. */
export const CHOICE_ARM_MS = 400

/**
 * The four multiple-choice buttons. They appear exactly where the hint button
 * was, so a double-tap on "Show 4 choices" would land on an answer: taps are
 * ignored for a beat after mounting.
 */
function Choices(props: { options: string[]; onPick: (o: string) => void }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), CHOICE_ARM_MS)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className="choices">
      {props.options.map((o) => (
        <button
          key={o}
          type="button"
          className="choice"
          onClick={() => armed && props.onPick(o)}
        >
          {o}
        </button>
      ))}
    </div>
  )
}
