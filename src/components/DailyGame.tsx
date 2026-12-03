import { useEffect, useMemo, useState } from 'react'
import type { Mode } from '../types'
import { MODE_EMOJI, MODE_LABEL } from '../types'
import type { Index } from '../lib/catalog'
import { type BoardId, boardId, boardLabel } from '../lib/board'
import {
  QUESTIONS_PER_DAY,
  lineupFor,
  puzzleNumber,
  spareFor,
} from '../lib/daily'
import type { Filter } from '../lib/filter'
import {
  type QuestionState,
  MAX_QUESTION_POINTS,
  newQuestion,
  totalPoints,
  untouched,
} from '../lib/game'
import { type Question, buildQuestion, recapLabel } from '../lib/question'
import {
  type DailyGame as Saved,
  type Identity,
  bumpStats,
  liveStreak,
  loadDaily,
  loadStats,
  saveDaily,
  saveStats,
} from '../lib/storage'
import { type Standing, apiEnabled, submitScore } from '../lib/api'
import { marks, shareText, squares, verdict } from '../lib/share'
import { QuestionCard } from './QuestionCard'
import { EraStrip, Reel } from './Reel'
import { Leaderboard } from './Leaderboard'

interface Props {
  ix: Index
  mode: Mode
  /** The player's music. Anything ticked makes this that filter's own daily:
   *  its own lineup, save, streak and leaderboard (src/lib/board.ts). The
   *  caller only opens a daily that exists (dailyAvailable) or is finished. */
  filter: Filter
  /** The game's Deep Cuts daily instead: the medium and hard albums, a board
   *  of its own that ignores `filter` (src/lib/daily.ts). The caller only
   *  opens one from its start date on. */
  deep?: boolean
  dateKey: string
  /** False for ?date= playtest days: nothing is recorded or submitted. */
  official: boolean
  identity: Identity
  onNeedName: () => void
}

/** Resolve a saved game against the catalogue, or start today's fresh. */
function startGame(
  ix: Index,
  mode: Mode,
  filter: Filter,
  dateKey: string,
  deep: boolean,
): Saved {
  const board: BoardId = boardId(mode, filter, deep)
  const saved = loadDaily(board, dateKey)
  // A catalogue update may have changed today's lineup after this player
  // started: keep THEIR lineup as long as every question in it still exists.
  // A FINISHED day is kept whatever happened to the catalogue: its result
  // stands (the recap just leaves out a question that no longer exists).
  if (
    saved &&
    saved.lineup.length === QUESTIONS_PER_DAY &&
    saved.questions.length === QUESTIONS_PER_DAY &&
    (saved.questions.every((q) => q.done) ||
      saved.lineup.every((key) => buildQuestion(ix, key)))
  )
    return saved
  return {
    mode,
    // The game's own daily carries no board: its saves read as they always did.
    ...(board === mode ? {} : { board }),
    dateKey,
    lineup: (lineupFor(ix, mode, filter, dateKey, deep) ?? []).map(
      (it) => it.key,
    ),
    questions: Array.from({ length: QUESTIONS_PER_DAY }, newQuestion),
  }
}

export function DailyGame(props: Props) {
  const { ix, mode, filter, dateKey, official, identity } = props
  const deep = !!props.deep
  const board = boardId(mode, filter, deep)
  const label = boardLabel(board)
  const [game, setGame] = useState<Saved>(() =>
    startGame(ix, mode, filter, dateKey, deep),
  )
  // Which question is on screen. Starts at the first unanswered one.
  const [index, setIndex] = useState(() => {
    const i = game.questions.findIndex((q) => !q.done)
    return i === -1 ? QUESTIONS_PER_DAY : i
  })
  const [standing, setStanding] = useState<Standing | null>(null)
  const [copied, setCopied] = useState(false)
  const [boardKey, setBoardKey] = useState(0)
  // Decade Roulette: the questions whose wheel has already been spun.
  const [spun, setSpun] = useState<number[]>([])

  const lineup = useMemo(
    () => game.lineup.map((key) => buildQuestion(ix, key)),
    [ix, game.lineup],
  )

  const finished = game.questions.every((q) => q.done)
  const total = totalPoints(game.questions)
  // Also when the question asked for no longer exists in the catalogue.
  const showResults = finished && (index >= QUESTIONS_PER_DAY || !lineup[index])

  // Another tab may have synced this day in as finished on another device
  // while this one sat on a question. That result is the one the server
  // keeps, so show it rather than overwrite it with what is done here.
  const overtaken = (): boolean => {
    const stored = official ? loadDaily(board, dateKey) : undefined
    if (!stored?.synced || !stored.questions.every((x) => x.done)) return false
    setGame(stored)
    setIndex(QUESTIONS_PER_DAY)
    return true
  }

  const update = (i: number, q: QuestionState) => {
    if (overtaken()) return
    const questions = game.questions.map((x, j) => (j === i ? q : x))
    const next = {
      ...game,
      questions,
      // A finished day belongs to the account signed in when it ended.
      ...(identity.username && questions.every((x) => x.done)
        ? { owner: identity.username }
        : {}),
    }
    setGame(next)
    if (official) saveDaily(next)
    if (official && next.questions.every((x) => x.done)) {
      // Finishing records the day once (bumpStats ignores a repeat).
      saveStats(
        board,
        bumpStats(loadStats(board), dateKey, totalPoints(next.questions)),
      )
    }
  }

  // Send the finished day to the leaderboard (idempotent server-side: the
  // first result stands), and retry on a later visit if it didn't get through.
  useEffect(() => {
    if (!finished || !official || !apiEnabled) return
    // A day that belongs to an account is only ever sent as that account:
    // signing out, or in as someone else, with the results on screen must
    // not post it under the new identity (same rule as src/lib/sync.ts).
    if (game.owner && game.owner !== identity.username) return
    const { username } = identity
    let live = true
    submitScore({
      token: identity.token,
      board,
      date: dateKey,
      score: total,
      marks: marks(game.questions),
    }).then((r) => {
      if (!live || !r.ok) return
      setStanding({ rank: r.rank, total: r.total, streak: r.streak })
      setBoardKey((k) => k + 1)
      // Accepted under an account: from now on the day is that account's.
      const claim = username && !game.owner ? { owner: username } : {}
      if (!game.submitted || claim.owner) {
        const done = { ...game, submitted: true, ...claim }
        setGame(done)
        saveDaily(done)
      }
    })
    return () => {
      live = false
    }
    // Only when the day completes or the identity changes: a sign-in (new
    // token) or creating an account (same token, new username — the day
    // must be stamped as that account's).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, identity.token, identity.username])

  // The spare for the question on screen (src/lib/daily.ts): one per
  // question, and only while nobody has touched it. The card offers it only
  // if the question cannot be asked (its lyrics will not load).
  const asked = game.questions[index]
  const wasSwapped = !!game.swapped?.includes(index)
  // Only a lyric question can ever be swapped: no spare is looked up for
  // the other kinds.
  const askedKind = lineup[index]?.kind
  const swappable = askedKind === 'finish' || askedKind === 'lyric'
  const spare = useMemo(
    () =>
      swappable && asked && untouched(asked) && !wasSwapped
        ? spareFor(ix, mode, filter, dateKey, game.lineup, index, deep)
        : null,
    [
      ix,
      mode,
      filter,
      deep,
      dateKey,
      game.lineup,
      index,
      asked,
      wasSwapped,
      swappable,
    ],
  )
  const swap = (i: number, key: string) => {
    if (overtaken()) return
    const next = {
      ...game,
      // The swapped lineup is this game's from here on, like any lineup a
      // game was started on.
      lineup: game.lineup.map((k, j) => (j === i ? key : k)),
      swapped: [...(game.swapped ?? []), i],
    }
    setGame(next)
    if (official) saveDaily(next)
  }

  const stats = loadStats(board)
  const streak = Math.max(
    liveStreak(stats, dateKey),
    standing?.streak?.current ?? 0,
  )

  const share = async () => {
    const url = window.location.origin + import.meta.env.BASE_URL
    const text = shareText(board, dateKey, game.questions, url)
    try {
      if (navigator.share && /Mobi|Android/i.test(navigator.userAgent))
        await navigator.share({ text })
      else {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      }
    } catch {
      // Share sheet dismissed or clipboard blocked — nothing to do.
    }
  }

  if (showResults) {
    const max = QUESTIONS_PER_DAY * MAX_QUESTION_POINTS
    return (
      <div className="results">
        <h2>
          {MODE_EMOJI[mode]} {label} #{puzzleNumber(dateKey)}
        </h2>
        <div className="big-score">
          {total}
          <span className="muted"> / {max}</span>
        </div>
        <p className="verdict">{verdict(total / max)}</p>
        <div className="big-squares" aria-label="Result by question">
          {squares(marks(game.questions))}
        </div>
        {!official && <p className="muted">Practice day — not recorded.</p>}
        {game.synced && (
          <p className="muted small">Played on another device.</p>
        )}
        {official && (
          <p className="streak-line">
            🔥 {streak}-day streak · best{' '}
            {Math.max(stats.best, standing?.streak?.best ?? 0)}
          </p>
        )}
        {standing && (
          <p className="standing">
            You’re #{standing.rank} of {standing.total} today.
          </p>
        )}
        <div className="row center">
          <button type="button" className="primary" onClick={share}>
            {copied ? 'Copied!' : 'Share result'}
          </button>
          {apiEnabled && official && !identity.name && (
            <button type="button" onClick={props.onNeedName}>
              Add your name
            </button>
          )}
        </div>
        <ol className="recap">
          {lineup.map((question, i) => {
            const q = game.questions[i]
            if (!question)
              return (
                <li key={i} className="recap-row gone">
                  <span>{squares(marks([q]))}</span>
                  <span className="recap-name muted">
                    No longer in the catalogue
                  </span>
                  <span className="pts">+{q.points}</span>
                </li>
              )
            return (
              <li key={question.key}>
                <button
                  type="button"
                  className="recap-row"
                  onClick={() => setIndex(i)}
                >
                  <span>{squares(marks([q]))}</span>
                  <span
                    className="recap-kind"
                    title={MODE_LABEL[question.kind]}
                  >
                    {MODE_EMOJI[question.kind]}
                  </span>
                  <span className="recap-name">{recapLabel(question)}</span>
                  <span className="pts">+{q.points}</span>
                </button>
              </li>
            )
          })}
        </ol>
        <p className="muted small">A new set drops at midnight, your time.</p>
        {apiEnabled && official && (
          <Leaderboard
            mode={mode}
            filter={filter}
            deep={deep}
            dateKey={dateKey}
            token={identity.token}
            refreshKey={boardKey + (identity.name ? 1000 : 0)}
          />
        )}
      </div>
    )
  }

  // No daily to play: a board with no lineup for this day (a Deep Cuts day
  // before Deep Cuts began, a filter with too little music). The home screen
  // never opens one; this is the backstop.
  if (game.lineup.length !== QUESTIONS_PER_DAY)
    return (
      <p className="muted">
        There is no {label} daily for {dateKey}.
      </p>
    )

  const q = game.questions[index]
  const current = lineup[index] as Question
  const era = ix.item.get(current.key)?.era
  const decadeGame = mode === 'eras' || mode === 'spin'
  // The wheel spins once per question, and never over one already begun.
  const spinning =
    mode === 'spin' &&
    !!era &&
    !spun.includes(index) &&
    !q.done &&
    q.stage === 0 &&
    q.wrong.length === 0
  return (
    <div className="daily">
      <div className="progress">
        <span>
          {label} · {index + 1} of {QUESTIONS_PER_DAY}
        </span>
        <span className="dots" aria-hidden="true">
          {game.questions.map((x, i) => (
            <i
              key={i}
              className={
                i === index ? 'now' : x.done ? (x.correct ? 'ok' : 'no') : ''
              }
            />
          ))}
        </span>
        <span>{total} pts</span>
      </div>
      {decadeGame && era && !spinning && <EraStrip era={era} />}
      {spinning ? (
        <Reel
          key={index}
          era={era}
          onDone={() => setSpun((s) => [...s, index])}
        />
      ) : (
        <QuestionCard
          key={current.key}
          ix={ix}
          question={current}
          state={q}
          onChange={(next) => update(index, next)}
          onSwap={spare ? () => swap(index, spare.key) : undefined}
          spare={wasSwapped}
        />
      )}
      {q.done && (
        <button
          type="button"
          className="primary next"
          autoFocus
          onClick={() =>
            setIndex(
              finished
                ? QUESTIONS_PER_DAY
                : game.questions.findIndex((x) => !x.done),
            )
          }
        >
          {finished ? 'See results' : 'Next question'}
        </button>
      )}
    </div>
  )
}
