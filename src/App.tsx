import { useEffect, useMemo, useRef, useState } from 'react'
import type { Catalog, Kind, Mode } from './types'
import { KINDS, MODES, MODE_BLURB, MODE_EMOJI, MODE_LABEL } from './types'
import { buildIndex } from './lib/catalog'
import { boardId } from './lib/board'
import {
  DEEP_START_DATE_KEY,
  dailyAvailable,
  deepOpen,
  getDateKey,
  longDate,
  puzzleNumber,
} from './lib/daily'
import { type Filter, describe, isActive } from './lib/filter'
import {
  type CatalogVersion,
  pickCatalog,
  readVersions,
} from './lib/catalogDay'
import { resolveDay } from './lib/day'
import { totalPoints } from './lib/game'
import { isWhole, resumable } from './lib/resume'
import {
  dropQueuedPrefs,
  flushPrefs,
  planPrefs,
  playingToday,
  prefsEdits,
  pushPrefs,
  queuePrefs,
  releasePrefs,
  sameFilter,
  unsentIsStale,
} from './lib/prefs'
import { linkLessSearch, readLink } from './lib/share'
import { decadeLabel, decades } from './lib/freeplay'
import { apiEnabled, fetchMe } from './lib/api'
import {
  type Identity,
  liveStreak,
  loadDaily,
  loadFilter,
  loadIdentity,
  loadPrefsOwner,
  loadPrefsUnsent,
  loadStats,
  saveFilter,
  saveIdentity,
  savePrefsOwner,
  savePrefsUnsent,
} from './lib/storage'
import { log } from './lib/log'
import { syncProgress } from './lib/sync'
import {
  VERSION_CHECK_MS,
  fetchDeployedHash,
  readAttempt,
  recordAttempt,
  shouldReload,
} from './lib/version'
import { DailyGame } from './components/DailyGame'
import { FilterPanel } from './components/FilterPanel'
import { FreePlay } from './components/FreePlay'
import { Leaderboard } from './components/Leaderboard'
import { AccountDialog } from './components/AccountDialog'
import { AlbumSearch } from './components/AlbumSearch'
import { BugReport } from './components/BugReport'
import { Logo } from './components/Logo'
import { Mash } from './components/Mash'
import { Stats } from './components/Stats'
import { LOGO_TAPS, loadingLine, logoSecret, tapRun } from './lib/eggs'

type View =
  | { screen: 'home' }
  // `deep`: the game's Deep Cuts board (medium and hard albums) instead.
  | { screen: 'daily'; mode: Mode; deep?: boolean }
  | { screen: 'free'; mode: Mode; decade?: number }
  | { screen: 'board'; mode: Mode }
  | { screen: 'mash' }
  // The player's own scores and streaks, from this device's saves.
  | { screen: 'stats' }

export function App() {
  // The catalogue in memory, and the file it came from (catalog.json, or a
  // day's own: src/lib/catalogDay.ts).
  const [loaded, setLoaded] = useState<{
    file: string
    catalog: Catalog
  } | null>(null)
  /** The load (file and try) that failed, if the last one did. */
  const [failedLoad, setFailedLoad] = useState<string | null>(null)
  /** Bumped to ask for the catalogue again after a failed load. */
  const [loadAsk, setLoadAsk] = useState(0)
  const [view, setView] = useState<View>({ screen: 'home' })
  const [identity, setIdentity] = useState<Identity>(loadIdentity)
  const [accountOpen, setAccountOpen] = useState(false)
  const [bugOpen, setBugOpen] = useState(false)
  // Any dialog over the page (they may hold half-typed text).
  const dialogOpen = accountOpen || bugOpen
  // The "Is it in the game?" box holds typed text, or is sending a request.
  const [lookupBusy, setLookupBusy] = useState(false)
  const [{ dateKey, official }, setDay] = useState(() =>
    resolveDay(window.location.search, new Date()),
  )

  // The player's music (decades, genres): narrows free play AND picks which
  // daily each game offers — a filtered daily is a board of its own.
  // Signed in, they are saved on the account too and follow the player to
  // other devices (src/lib/prefs.ts); signed out, they stay on this one.
  const [prefs, setPrefs] = useState<Filter>(loadFilter)
  const changePrefs = (next: Filter) => {
    setPrefs(next)
    saveFilter(next)
    // One save for a burst of ticks, about a second after the last.
    if (apiEnabled && identity.username)
      queuePrefs(identity.token, identity.username, next)
  }
  // A share link names its daily (`?play=clip~d1980~grock`, see
  // src/lib/share.ts): opening one goes straight into that daily, playing
  // its music for this visit only. The player's own music (above, and on the
  // account) is never touched: ticks made meanwhile change the visit's
  // music, and a reload, or "Back to your music", ends it. Read once and
  // taken out of the address, so a reload does not apply it again. (An old
  // `?music=` link carries the music alone and opens the home screen.)
  const [link] = useState(() => readLink(window.location.search))
  /** The daily a link names has been opened (or found not to be offered).
   *  Until then an auto-update reload would lose the link: it waits. */
  const [linkDone, setLinkDone] = useState(() => !link?.mode)
  const [visit, setVisit] = useState<Filter | undefined>(() =>
    // Deep Cuts ignores the music: nothing to borrow.
    link && !link.deep && !sameFilter(link.filter, loadFilter())
      ? link.filter
      : undefined,
  )
  useEffect(() => {
    const { search, pathname, hash } = window.location
    const rest = linkLessSearch(search)
    if (rest !== search)
      window.history.replaceState(
        window.history.state,
        '',
        pathname + rest + hash,
      )
  }, [])
  /** The music being played: the visit's, else the player's own. */
  const music = visit ?? prefs
  const changeMusic = (next: Filter) =>
    visit ? setVisit(next) : changePrefs(next)
  // A save still waiting goes out as the page is left (it stays marked
  // unsent either way, so the next sync would send it again).
  useEffect(() => {
    const leave = () => void flushPrefs()
    const hidden = () => {
      if (document.visibilityState === 'hidden') leave()
    }
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', hidden)
      dropQueuedPrefs()
    }
  }, [])

  const changeIdentity = (next: Identity) => {
    setIdentity(next)
    saveIdentity(next)
  }

  // Which catalogue each calendar day is played on (src/lib/catalogDay.ts):
  // the list a deploy publishes. Tied to the build, like the catalogue. No
  // list (local dev, a failed fetch) is the newest catalogue, as before.
  const [versions, setVersions] = useState<CatalogVersion[] | null>(null)
  useEffect(() => {
    fetch(
      `${import.meta.env.BASE_URL}catalog-days.json?v=${import.meta.env.VITE_BUILD_HASH ?? 'dev'}`,
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const list = readVersions(raw)
        // Expected in local dev; on the live site it means the day's lock
        // is off for this tab (it plays the newest catalogue).
        if (!list.length)
          log.warn('data', 'no catalogue list: playing the newest catalogue')
        setVersions(list)
      })
      .catch((e) => {
        log.warn('data', 'catalogue list load failed', { error: String(e) })
        setVersions([])
      })
  }, [])
  // The player's own date, as of the last time the home screen was shown:
  // a day's catalogue never changes under a game in progress.
  const [playDate, setPlayDate] = useState(() => getDateKey())
  const catalogFile = versions ? pickCatalog(versions, playDate) : null
  const loadKey = `${catalogFile}#${loadAsk}`
  const loadError = failedLoad === loadKey
  useEffect(() => {
    if (!catalogFile) return
    let live = true
    // Tied to the build: a new deploy never reuses an older cached catalogue.
    fetch(
      `${import.meta.env.BASE_URL}${catalogFile}?v=${import.meta.env.VITE_BUILD_HASH ?? 'dev'}`,
    )
      .then((r) => {
        if (!r.ok) throw new Error(`${catalogFile}: HTTP ${r.status}`)
        return r.json()
      })
      .then((catalog: Catalog) => {
        if (live) setLoaded({ file: catalogFile, catalog })
      })
      .catch((e) => {
        log.error('data', 'catalogue load failed', {
          file: catalogFile,
          error: String(e),
        })
        if (live) setFailedLoad(loadKey)
      })
    return () => {
      live = false
    }
  }, [catalogFile, loadKey])
  // Only ever the catalogue of the day being played: while another day's is
  // still in memory (the new one on its way, or not to be had) there is no
  // index, and so no game — a lineup drawn from yesterday's catalogue and
  // saved under today's date would be the very thing the day's lock forbids.
  const catalog = loaded && loaded.file === catalogFile ? loaded.catalog : null
  const ix = useMemo(() => (catalog ? buildIndex(catalog) : null), [catalog])

  const onHome = view.screen === 'home'
  // Cross-device sync (src/lib/sync.ts): ask the server who this is and what
  // they have done — a name changed, a daily finished or a streak extended
  // on another device — and fold it into this one. On load, on every return
  // to the home screen and when the tab comes back; only ever from the home
  // screen, so a game on screen is never swapped out from under the player.
  const [syncAsk, setSyncAsk] = useState(0)
  const [, setSynced] = useState(0)
  // Hand-overs the server refused this session (not retried every visit).
  const refused = useRef(new Set<string>())
  useEffect(() => {
    if (!apiEnabled || !ix || !onHome) return
    let live = true
    const { token } = identity
    const editsAtAsk = prefsEdits()
    fetchMe(token).then(async (r) => {
      if (!live || !r.ok) return
      const next = {
        ...identity,
        name: r.name || identity.name,
        username: r.username ?? undefined,
      }
      if (next.name !== identity.name || next.username !== identity.username)
        changeIdentity(next)
      // The music: the account's wins if it has any, else the device's is
      // handed over. Only here, on the home screen (`live`), so the music is
      // never changed under a daily on screen. Read from storage, not from
      // this render's state: a tick made while /me was in flight counts.
      let pending = loadPrefsUnsent()
      // An unsent change is only ever sent as the account it was made under.
      if (unsentIsStale(pending, r.username)) {
        dropQueuedPrefs()
        savePrefsUnsent(undefined)
        pending = undefined
      }
      const device = loadFilter()
      // An answer asked for before a tick knows nothing of it — and the
      // tick may already be saved and confirmed, so nothing else would stop
      // this older value undoing it. Leave the music to the next sync.
      const outdated = !!r.username && prefsEdits() !== editsAtAsk
      const plan: ReturnType<typeof planPrefs> = outdated
        ? { do: 'wait' }
        : planPrefs({
            username: r.username,
            account: r.prefs,
            device,
            pending,
            owner: loadPrefsOwner(),
            // The real local day: a started daily is not left behind.
            busy: playingToday(device, getDateKey()),
          })
      if (plan.do === 'adopt' && r.username) {
        setPrefs(plan.prefs)
        saveFilter(plan.prefs)
        savePrefsUnsent(undefined)
        savePrefsOwner(r.username)
      } else if (plan.do === 'upload' && r.username)
        void pushPrefs(token, r.username, plan.prefs)
      else if (plan.do === 'reset') {
        // The account this music belonged to is not signed in here any more.
        const cleared = releasePrefs()
        if (cleared) setPrefs(cleared)
      } else if (plan.do === 'nothing' && r.username && r.prefs !== undefined)
        // The two agree: the device's music is this account's.
        savePrefsOwner(r.username)
      // The real local day, never a ?date= practice day.
      const changed = await syncProgress(
        ix,
        r,
        token,
        getDateKey(),
        refused.current,
      )
      if (live && changed) setSynced((n) => n + 1)
    })
    return () => {
      live = false
    }
    // Per token, per visit to the home screen — not per identity edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity.token, ix, onHome, syncAsk])

  // Roll over to the new day when the tab comes back after midnight — but
  // only on the home screen, never under a game in progress.
  useEffect(() => {
    if (!onHome) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      setDay(resolveDay(window.location.search, new Date()))
      setPlayDate(getDateKey())
      // A catalogue that could not be had is asked for again — and only
      // then: one that loaded is never fetched twice.
      if (loadError) setLoadAsk((n) => n + 1)
      setSyncAsk((n) => n + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [onHome, loadError])

  // Auto-update: learn when a newer build is live (on load, on returning to
  // the tab, every few minutes) and reload onto it — but only from the home
  // screen, never under a question. See src/lib/version.ts.
  const [deployed, setDeployed] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const check = () => {
      if (document.visibilityState !== 'visible') return
      fetchDeployedHash(import.meta.env.BASE_URL).then((hash) => {
        if (live && hash) setDeployed(hash)
      })
    }
    check()
    const timer = setInterval(check, VERSION_CHECK_MS)
    document.addEventListener('visibilitychange', check)
    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  const current = import.meta.env.VITE_BUILD_HASH ?? 'dev'
  const stale = !!deployed && current !== 'dev' && deployed !== current
  useEffect(() => {
    if (!deployed) return
    if (
      !shouldReload({
        current,
        deployed,
        attempted: readAttempt(),
        // The bare home screen only. The profile and bug-report dialogs open
        // over it and may hold half-typed text, so they count as busy — and
        // so does the album search while it has text in it.
        // A share link not yet acted on is busy too: it has left the
        // address, so a reload would lose it.
        safe: onHome && !dialogOpen && !lookupBusy && linkDone,
      })
    )
      return
    recordAttempt(deployed)
    // Only reload if the guard was really stored (no storage → no loop guard).
    if (readAttempt() === deployed) {
      log.info('App', 'new build deployed, reloading', {
        from: current,
        to: deployed,
      })
      window.location.reload()
    }
  }, [deployed, onHome, dialogOpen, lookupBusy, linkDone, current])

  // Tap the logo seven times: a secret for people who know the owner.
  const [taps, setTaps] = useState({ count: 0, at: 0 })
  const [secrets, setSecrets] = useState(0)
  const [loading] = useState(loadingLine)
  const goHome = () => {
    setDay(resolveDay(window.location.search, new Date()))
    setPlayDate(getDateKey())
    if (loadError) setLoadAsk((n) => n + 1)
    setView({ screen: 'home' })
  }

  /**
   * What a game's daily button says, from the save on this device — for the
   * board the player's music picks (the game's own daily when nothing is
   * ticked), or for the game's Deep Cuts board, which ignores the music.
   */
  const dailyState = (mode: Mode, deep = false) => {
    const board = boardId(mode, music, deep)
    const loaded = official ? loadDaily(board, dateKey) : undefined
    // A malformed save (not five questions and five answers) is one the game
    // would not resume: it counts as no save at all.
    const saved = loaded && isWhole(loaded) ? loaded : undefined
    const done = !!saved?.questions.every((q) => q.done)
    const started = !!saved?.questions.some((q) => q.done || q.stage > 0)
    return {
      done,
      started,
      // Too little of that music for a daily. A day already finished can
      // still be looked at, and one already started can be finished (it
      // keeps its own lineup), whatever has happened to the catalogue since.
      blocked:
        !!ix &&
        !done &&
        !dailyAvailable(ix, mode, music, deep) &&
        // The rule DailyGame resumes a save by (src/lib/resume.ts).
        !(started && !!saved && resumable(ix, saved)),
      points: saved ? totalPoints(saved.questions) : 0,
      streak: liveStreak(loadStats(board), dateKey),
    }
  }
  const mix = dailyState('mix')
  const drop = dailyState('clip')
  const anyBlocked = MODES.some((m) => dailyState(m).blocked)

  // The daily a share link names is opened once the music has loaded — the
  // first time only, and only one the home screen would offer (a daily too
  // thin for that music, or Deep Cuts before it opens, stays on the home
  // screen, with the link's music).
  useEffect(() => {
    if (!ix || linkDone || !link?.mode) return
    setLinkDone(true)
    const deep = !!link.deep
    if (view.screen !== 'home' || (deep && !deepOpen(dateKey))) return
    if (!dailyState(link.mode, deep).blocked)
      setView({ screen: 'daily', mode: link.mode, deep })
    // Once, when the catalogue is first there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ix])

  return (
    <div className="app">
      <header className="top">
        <button
          type="button"
          className="brand"
          onClick={() => {
            const run = tapRun(taps, Date.now())
            setTaps(run)
            if (run.count === LOGO_TAPS) setSecrets((n) => n + 1)
            goHome()
          }}
        >
          <Logo size={34} />
          <span className="brand-name">
            Spicy<em>Music</em>Trivia
          </span>
        </button>
        <div className="top-actions">
          <button
            type="button"
            className="icon-button"
            aria-label="Your stats"
            title="Your stats"
            onClick={() => setView({ screen: 'stats' })}
          >
            📊
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Report a bug"
            title="Report a bug"
            onClick={() => setBugOpen(true)}
          >
            🐛
          </button>
          <button
            type="button"
            className="me"
            // The name is hidden on a narrow screen (three buttons share the
            // header); the label keeps it for everyone who cannot see it.
            aria-label={`Profile: ${identity.name || 'Set name'}`}
            onClick={() => setAccountOpen(true)}
          >
            👤<span className="me-name"> {identity.name || 'Set name'}</span>
          </button>
        </div>
      </header>

      <main>
        {loadError && (
          <p className="error">
            Couldn’t load the music. Check your connection and reload.
          </p>
        )}
        {!ix && !loadError && <p className="muted">{loading}</p>}
        {taps.count >= LOGO_TAPS && onHome && (
          <p className="secret" role="status">
            {logoSecret(secrets - 1)}
          </p>
        )}

        {ix && view.screen === 'home' && (
          <div className="home">
            <div className="home-intro">
              <div className="eq" aria-hidden="true">
                {Array.from({ length: 5 }, (_, i) => (
                  <i key={i} />
                ))}
              </div>
              <p className="tagline">
                Name that tune in two seconds. Then albums, covers and lyrics.
                Five questions a day — fewer hints, more points.
              </p>
              {!official && (
                <p className="muted">
                  Practice day {dateKey} (puzzle #{puzzleNumber(dateKey)}) — not
                  recorded.
                </p>
              )}
            </div>

            {visit && (
              <p
                className="dialog-message"
                role="status"
                aria-label="Music from a shared link"
              >
                🔗 From a shared link: playing{' '}
                <strong>{describe(visit)}</strong> for this visit. Your own
                music is unchanged.{' '}
                <button
                  type="button"
                  className="link"
                  onClick={() => setVisit(undefined)}
                >
                  Back to your music ({describe(prefs)})
                </button>
              </p>
            )}
            <FilterPanel
              filter={music}
              decades={decades(ix, 5)}
              onChange={changeMusic}
              summary={
                <>
                  {visit ? '🔗 Shared music' : '🎚️ Your music'}:{' '}
                  <strong>{describe(music)}</strong>
                </>
              }
              note="Nothing ticked means everything. Tick what you like and your dailies and free play stick to it — each mix of music has its own daily, streak and leaderboard."
            >
              {anyBlocked && (
                <p className="dialog-message" role="status">
                  We don’t have enough {describe(music)} for every daily yet.
                  Tick a little more to bring the rest back.
                </p>
              )}
              {apiEnabled && identity.username && !visit && (
                // Ticks here go to the account (src/lib/prefs.ts) — say so.
                <p className="muted small">
                  ✓ Saved to your account ({identity.username}) — your music
                  follows you to any device you sign in on.
                </p>
              )}
              {apiEnabled && !identity.username && (
                <p className="muted small">
                  Want to keep your music preferences everywhere?{' '}
                  <button
                    type="button"
                    className="link"
                    onClick={() => setAccountOpen(true)}
                  >
                    Create an account.
                  </button>
                </p>
              )}
            </FilterPanel>

            {/* The headliner: Needle Drop. The Mixtape plays support. */}
            <section className="headliner">
              <div className="headliner-vinyl" aria-hidden="true">
                <span />
              </div>
              <div className="headliner-body">
                <p className="headliner-kicker">Today’s headliner</p>
                <h2>
                  {MODE_EMOJI.clip} {MODE_LABEL.clip}
                </h2>
                <p className="muted">
                  Two seconds of a song. Name that tune. Five drops a day.
                </p>
                <p className="mode-streak">
                  {drop.streak > 0 ? `🔥 ${drop.streak}-day streak` : ' '}
                </p>
                <div className="row">
                  <button
                    type="button"
                    className="primary big"
                    disabled={drop.blocked}
                    onClick={() => setView({ screen: 'daily', mode: 'clip' })}
                  >
                    {drop.blocked
                      ? 'Not enough music'
                      : drop.done
                        ? `Done · ${drop.points} pts`
                        : drop.started
                          ? 'Continue Needle Drop'
                          : 'Play today’s Needle Drop'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setView({ screen: 'free', mode: 'clip' })}
                  >
                    Free play
                  </button>
                </div>
              </div>
            </section>

            <section className="mixtape">
              <div className="cassette" aria-hidden="true">
                <div className="cassette-label">
                  <span>SIDE A</span>
                  <strong>Daily Mixtape #{puzzleNumber(dateKey)}</strong>
                </div>
                <div className="cassette-window">
                  <i className="reel" />
                  <span className="tape" />
                  <i className="reel" />
                </div>
              </div>
              <div className="mixtape-body">
                <h2>
                  {MODE_EMOJI.mix} {MODE_LABEL.mix}
                </h2>
                <p className="muted">{MODE_BLURB.mix}</p>
                <p className="mode-streak">
                  {mix.streak > 0 ? `🔥 ${mix.streak}-day streak` : ' '}
                </p>
                <div className="row">
                  <button
                    type="button"
                    className="primary big"
                    disabled={mix.blocked}
                    onClick={() => setView({ screen: 'daily', mode: 'mix' })}
                  >
                    {mix.blocked
                      ? 'Not enough music'
                      : mix.done
                        ? `Done · ${mix.points} pts`
                        : mix.started
                          ? 'Continue the Mixtape'
                          : 'Play today’s Mixtape'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setView({ screen: 'free', mode: 'mix' })}
                  >
                    Free play
                  </button>
                </div>
              </div>
            </section>

            <h3 className="shelf-title">Or pick your game</h3>
            <div className="modes">
              {/* Needle Drop has the top of the page to itself; Whose
                  Album? sits beside its sibling, Track List. */}
              {KINDS.filter((k) => k !== 'clip')
                .flatMap((k): Kind[] => (k === 'tracks' ? [k, 'whose'] : [k]))
                .map((kind: Kind) => {
                  const d = dailyState(kind)
                  return (
                    <section key={kind} className={`mode mode-${kind}`}>
                      <div className="mode-emoji" aria-hidden="true">
                        {MODE_EMOJI[kind]}
                      </div>
                      <h2>{MODE_LABEL[kind]}</h2>
                      <p className="muted">{MODE_BLURB[kind]}</p>
                      <p className="mode-streak">
                        {d.streak > 0 ? `🔥 ${d.streak}-day streak` : ' '}
                      </p>
                      <button
                        type="button"
                        className="primary"
                        disabled={d.blocked}
                        onClick={() => setView({ screen: 'daily', mode: kind })}
                      >
                        {d.blocked
                          ? 'Not enough music'
                          : d.done
                            ? `Daily done · ${d.points}`
                            : d.started
                              ? 'Continue daily'
                              : 'Play daily'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setView({ screen: 'free', mode: kind })}
                      >
                        Free play
                      </button>
                    </section>
                  )
                })}
            </div>

            <h3 className="shelf-title">Through the decades</h3>
            <div className="modes">
              {(['eras', 'spin'] as const).map((game) => {
                const d = dailyState(game)
                return (
                  <section key={game} className={`mode mode-${game}`}>
                    <div className="mode-emoji" aria-hidden="true">
                      {MODE_EMOJI[game]}
                    </div>
                    <h2>{MODE_LABEL[game]}</h2>
                    <p className="muted">{MODE_BLURB[game]}</p>
                    <p className="mode-streak">
                      {d.streak > 0 ? `🔥 ${d.streak}-day streak` : ' '}
                    </p>
                    <button
                      type="button"
                      className="primary"
                      disabled={d.blocked}
                      onClick={() => setView({ screen: 'daily', mode: game })}
                    >
                      {d.blocked
                        ? 'Not enough music'
                        : d.done
                          ? `Daily done · ${d.points}`
                          : d.started
                            ? 'Continue daily'
                            : 'Play daily'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setView({ screen: 'free', mode: game })}
                    >
                      Free play
                    </button>
                  </section>
                )
              })}
              <section className="mode mode-crates">
                <div className="mode-emoji" aria-hidden="true">
                  📦
                </div>
                <h2>Decade Crates</h2>
                <p className="muted">
                  Pick a decade and dig. Free play, every kind of question.
                </p>
                <div className="crates">
                  {decades(ix).map((decade) => (
                    <button
                      key={decade}
                      type="button"
                      className="crate"
                      aria-label={`Play the ${decadeLabel(decade)}`}
                      onClick={() =>
                        setView({ screen: 'free', mode: 'mix', decade })
                      }
                    >
                      {decadeLabel(decade)}
                    </button>
                  ))}
                </div>
              </section>
            </div>

            <h3 className="shelf-title">Deep Cuts</h3>
            <section className="mode deep-cuts wide">
              <p className="muted">
                The same games, without the household names.
              </p>
              {deepOpen(dateKey) ? (
                <>
                  <div className="deep-games">
                    {MODES.map((game) => {
                      const d = dailyState(game, true)
                      const state = d.blocked
                        ? 'not enough music'
                        : d.done
                          ? `done · ${d.points} points`
                          : d.started
                            ? 'continue'
                            : 'play'
                      return (
                        <button
                          key={game}
                          type="button"
                          className={d.done ? 'deep-game done' : 'deep-game'}
                          disabled={d.blocked}
                          aria-label={`Deep Cuts ${MODE_LABEL[game]}: ${state}`}
                          onClick={() =>
                            setView({ screen: 'daily', mode: game, deep: true })
                          }
                        >
                          <span aria-hidden="true">{MODE_EMOJI[game]}</span>
                          <strong>{MODE_LABEL[game]}</strong>
                          <small>
                            {d.blocked
                              ? 'Not enough music'
                              : d.done
                                ? `Done · ${d.points}`
                                : d.started
                                  ? 'Continue'
                                  : 'Play'}
                          </small>
                        </button>
                      )
                    })}
                  </div>
                  <p className="muted small">
                    One a day for each game, with its own streak and
                    leaderboard.
                    {isActive(music) &&
                      ' Deep Cuts ignores your music: it is the same five for everyone.'}
                  </p>
                </>
              ) : (
                <p className="muted small">
                  Starts {longDate(DEEP_START_DATE_KEY)}.
                </p>
              )}
            </section>

            <h3 className="shelf-title">Bonus track</h3>
            <section className="mode mode-mash wide">
              <div className="mode-emoji" aria-hidden="true">
                🎛️
              </div>
              <h2>DJ OAF: Do They Mash?</h2>
              <p className="muted">
                Two songs at random. Could DJ OAF mash them together? Think
                hard.
              </p>
              <button
                type="button"
                className="primary"
                onClick={() => setView({ screen: 'mash' })}
              >
                Ask DJ OAF
              </button>
            </section>

            <AlbumSearch
              ix={ix}
              context={{ screen: 'home', date: dateKey }}
              onBusy={setLookupBusy}
            />

            <details className="how">
              <summary>How it works</summary>
              <ul>
                <li>
                  Every question starts bare and is worth 100 points. Each hint
                  you take drops it: 75, then 50.
                </li>
                <li>The last hint is four choices to tap, for 25.</li>
                <li>
                  A wrong typed guess uses up a hint. A wrong tap, or “I don’t
                  know”, ends it for 0.
                </li>
                <li>
                  Dailies are household names and reset at midnight, your time.
                  Free play digs into the deep cuts.
                </li>
                <li>
                  Deep Cuts is a second daily for every game, without the
                  household names — the same five for everyone, whatever music
                  you have ticked.
                </li>
                <li>
                  Only want the 80s, or only hip-hop? Tick it under “Your music”
                  and your dailies and free play stick to it. Each mix has its
                  own daily, streak and leaderboard.
                </li>
                <li>
                  Clips and covers come straight from Apple’s previews; lyrics
                  are fetched from LRCLIB as you play.
                </li>
              </ul>
            </details>

            <div className="row center home-links">
              {apiEnabled && (
                <button
                  type="button"
                  onClick={() => setView({ screen: 'board', mode: 'mix' })}
                >
                  🏆 Leaderboards
                </button>
              )}
              {/* The device's own saves: there with or without the API. */}
              <button
                type="button"
                onClick={() => setView({ screen: 'stats' })}
              >
                📊 Your stats
              </button>
            </div>
          </div>
        )}

        {ix && view.screen === 'daily' && (
          <DailyGame
            key={`${boardId(view.mode, music, view.deep)}:${dateKey}`}
            ix={ix}
            mode={view.mode}
            filter={music}
            deep={view.deep}
            dateKey={dateKey}
            official={official}
            identity={identity}
            onNeedName={() => setAccountOpen(true)}
          />
        )}
        {ix && view.screen === 'free' && (
          <FreePlay
            key={`${view.mode}:${view.decade ?? ''}`}
            ix={ix}
            mode={view.mode}
            decade={view.decade}
            prefs={music}
            onPrefsChange={changeMusic}
          />
        )}
        {ix && view.screen === 'mash' && <Mash ix={ix} />}
        {view.screen === 'board' && (
          <Leaderboard
            mode={view.mode}
            filter={music}
            dateKey={dateKey}
            token={identity.token}
            refreshKey={identity.name.length}
            onModeChange={(mode) => setView({ screen: 'board', mode })}
          />
        )}
        {/* The real local day, never a ?date= practice day. */}
        {view.screen === 'stats' && (
          // Keyed by the account: signing in or out while the page is open
          // (the profile button is in the header) shows that account's view.
          <Stats
            key={identity.username ?? ''}
            today={getDateKey()}
            username={identity.username}
          />
        )}

        {view.screen !== 'home' && (
          <button type="button" className="quiet back" onClick={goHome}>
            ← All games
          </button>
        )}
        {stale && view.screen !== 'home' && (
          <p className="update-note" role="status">
            A new version is ready — it loads when you go back to All games.
          </p>
        )}
        {stale && onHome && dialogOpen && (
          <p className="update-note" role="status">
            A new version is ready — it loads when you close this dialog.
          </p>
        )}
        {stale && onHome && !dialogOpen && lookupBusy && (
          <p className="update-note" role="status">
            A new version is ready — it loads when you clear the search box.
          </p>
        )}
      </main>

      {accountOpen && (
        <AccountDialog
          identity={identity}
          onStats={() => {
            setAccountOpen(false)
            setView({ screen: 'stats' })
          }}
          onChange={(next) => {
            changeIdentity(next)
            // Signed in, registered or signed out: ask the server again now
            // (registering keeps the token, so nothing else would), so the
            // music is settled with the account straight away.
            if (next.username !== identity.username) {
              if (!next.username) {
                // Signed out: the account's music leaves with it (the
                // dialog sent any change still waiting first), so the next
                // account to sign in here is not handed it. A daily on
                // screen was that music's: back to the home screen.
                const cleared = releasePrefs()
                if (cleared) {
                  setPrefs(cleared)
                  if (view.screen === 'daily') goHome()
                }
              }
              setSyncAsk((n) => n + 1)
            }
          }}
          onClose={() => setAccountOpen(false)}
        />
      )}

      {bugOpen && (
        <BugReport
          context={{
            screen:
              view.screen === 'home' ||
              view.screen === 'mash' ||
              view.screen === 'stats'
                ? view.screen
                : `${view.screen} ${view.screen === 'free' ? view.mode : boardId(view.mode, music, view.screen === 'daily' && view.deep)}${view.screen === 'free' && view.decade ? ` ${view.decade}` : ''}`,
            date: dateKey,
          }}
          onClose={() => setBugOpen(false)}
        />
      )}

      <footer className="site-footer">
        <div>
          <button
            type="button"
            className="link"
            onClick={() => setBugOpen(true)}
          >
            🐛 Report a bug
          </button>
        </div>
        <div>
          Not affiliated with Apple, any artist or any label. Album data,
          artwork and 30-second previews from the{' '}
          <a
            href="https://performance-partners.apple.com/search-api"
            target="_blank"
            rel="noreferrer"
          >
            iTunes Search API
          </a>
          ; lyrics from{' '}
          <a href="https://lrclib.net/" target="_blank" rel="noreferrer">
            LRCLIB
          </a>
          .
        </div>
        <div>
          <a
            className="studio-credit"
            href="https://spicyals.com"
            target="_blank"
            rel="noopener"
          >
            A Spicy Al Software Solution
          </a>
        </div>
      </footer>
    </div>
  )
}
