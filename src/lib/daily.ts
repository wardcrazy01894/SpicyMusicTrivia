/**
 * Deterministic daily question selection — the same five questions for
 * everyone on a given day and game, with no backend.
 *
 * Each item gets a per-day rank, hash(`<game>:<date>|<key>`); a slot takes
 * the best-ranked item it may use. Ranks are per item, NOT a shuffle of the
 * pool, so a catalogue rebuild that adds albums leaves everything else's rank
 * untouched.
 *
 * A day's games are drawn together, in MODES order, so that they can stay
 * out of each other's way: a game prefers an artist no other game has used
 * that day (playing all six never asks about the same artist twice while the
 * catalogue allows it).
 *
 * Recency cooldown: an item that appeared in that game's previous lineups is
 * skipped — up to 30 days, fewer while the pool is small (cooldownFor). The lineups
 * are computed by walking the days from EPOCH_DATE_KEY, so the result is a
 * pure function of (catalogue, date) — no storage, identical in every
 * browser.
 *
 * Dailies are drawn from the EASY tier only (household names). Medium and
 * hard albums are played in free play — and, from DEEP_START_DATE_KEY, in
 * each game's Deep Cuts daily: a second daily, a board of its own, drawn
 * apart from everything else (see "Deep Cuts" below).
 *
 * The day rolls over at the PLAYER'S local midnight (Wordle-style).
 */
import type { Era, Kind, Mode, Tier } from '../types'
import { ALL_KINDS, ERAS, KINDS, MODES, isMixed } from '../types'
import type { Index, Item } from './catalog'
import { boardId } from './board'
import { type Filter, NO_FILTER, canonical, isActive, matches } from './filter'
import { PINNED_LINEUPS, type Pins, pinnedLineup } from './pins'

export const QUESTIONS_PER_DAY = 5
/**
 * Puzzle #1: the day the site opened. (It was 2026-12-01 until the night of
 * the 3rd, when the owner asked that opening day be #1; by the time that
 * change deployed no time zone was on a day before the 3rd any more.) Never
 * move it again: every lineup is drawn by walking forward from it.
 */
export const EPOCH_DATE_KEY = '2026-12-03'
export const COOLDOWN_DAYS = 30

export function addDays(dateKey: string, n: number): string {
  return new Date(Date.parse(dateKey + 'T00:00:00Z') + n * 86_400_000)
    .toISOString()
    .slice(0, 10)
}

/** Calendar day "YYYY-MM-DD" in `timeZone` (default: the player's own). */
export function getDateKey(now: Date = new Date(), timeZone?: string): string {
  // Built from numeric parts: a locale's short-date pattern is not stable.
  const parts = new Intl.DateTimeFormat('en-US', {
    ...(timeZone ? { timeZone } : {}),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** True for a REAL calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isValidDateKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false
  const d = new Date(key + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === key
}

/** Whole days from one date key to another. */
function daysBetween(from: string, to: string): number {
  const ms = Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')
  return Math.round(ms / 86_400_000)
}

/** Wordle-style puzzle number: days since the epoch, 1-based. */
export function puzzleNumber(dateKey: string): number {
  return daysBetween(EPOCH_DATE_KEY, dateKey) + 1
}

/** "December 10": a date key for people (no year, no time zone games). */
export function longDate(dateKey: string): string {
  return new Date(dateKey + 'T00:00:00Z').toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

/** cyrb53 string hash → unsigned 32-bit. https://stackoverflow.com/a/52171480 */
export function hashString(str: string): number {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return ((h2 >>> 0) ^ (h1 >>> 0)) >>> 0
}

export function dateSeed(mode: Mode, dateKey: string): string {
  return `${mode}:${dateKey}`
}

/**
 * The kind of question in each slot. A single-kind game: that kind, five
 * times. The Mixtape and the decade games: one of each, in an order decided
 * by the day (and the game: the seed carries its id).
 */
export function kindPlan(mode: Mode, seed: string): Kind[] {
  if (!isMixed(mode))
    return Array.from({ length: QUESTIONS_PER_DAY }, () => mode)
  return [...KINDS].sort(
    (a, b) =>
      hashString(`${seed}|${a}`) - hashString(`${seed}|${b}`) ||
      (a < b ? -1 : 1),
  )
}

/**
 * The era each slot must come from, or null for "any". The Time Machine
 * walks the eras oldest to newest; Decade Roulette spins for each slot (the
 * same spins for everyone that day; an era may come up more than once).
 */
export function eraPlan(mode: Mode, seed: string): (Era | null)[] {
  if (mode === 'eras') return [...ERAS]
  if (mode === 'spin')
    return Array.from(
      { length: QUESTIONS_PER_DAY },
      (_, i) => ERAS[hashString(`${seed}|spin|${i}`) % ERAS.length],
    )
  return Array.from({ length: QUESTIONS_PER_DAY }, () => null)
}

/** The tier every official and filtered daily is drawn from. */
const EASY_TIERS: readonly Tier[] = ['easy']

/**
 * What a filtered board's draw prefers: everything in its pools, which are
 * narrowed to what is easy under the filter before the draw (a decade-easy
 * album is a medium one by tier).
 */
const FILTERED_TIERS: readonly Tier[] = ['easy', 'medium', 'hard']

/** The share of a game's easy pool the cooldown may lock away at most. */
export const COOLDOWN_SHARE = 0.6

/**
 * How many past lineups a game keeps out: COOLDOWN_DAYS, or fewer while the
 * catalogue is small — the window never locks away more than COOLDOWN_SHARE
 * of the easy pool, so every day still has room to choose (and to keep the
 * day's artists different from each other).
 */
export function cooldownFor(easyCount: number, perDay: number): number {
  return Math.max(
    0,
    Math.min(
      COOLDOWN_DAYS,
      Math.floor((easyCount * COOLDOWN_SHARE) / perDay) - 1,
    ),
  )
}

/**
 * Pick one game's five for `seed`. Skips keys in `recent`; prefers an artist
 * not in `usedArtists` (which it adds to). Falls back step by step — a used
 * artist, then a harder tier, then a recent item — so a full lineup comes
 * back for any pool that has enough items of each kind.
 *
 * `spreadArtists` is for filtered boards only, where a slot's era is often
 * one the filter has shut out or left thin: an artist not yet asked about
 * today is preferred over staying in the era. Off for the official dailies,
 * whose draw must not change.
 *
 * `preferred` is the tiers the draw wants (every other tier is a fallback).
 * It defaults to the easy tier — every official and filtered daily — and
 * that default must never change; Deep Cuts passes DEEP_TIERS.
 */
export function selectBoard(
  pools: Record<Kind, Item[]>,
  mode: Mode,
  seed: string,
  recent: ReadonlySet<string>,
  usedArtists: Set<string>,
  spreadArtists = false,
  preferred: readonly Tier[] = EASY_TIERS,
): Item[] {
  const chosen: Item[] = []
  const used = new Set<string>()
  const ranks = new Map<Kind, number[]>()
  const eras = eraPlan(mode, seed)
  kindPlan(mode, seed).forEach((kind, slot) => {
    const era = eras[slot]
    const pool = pools[kind]
    let rank = ranks.get(kind)
    if (!rank)
      ranks.set(
        kind,
        (rank = pool.map((it) => hashString(`${seed}|${it.key}`))),
      )
    const ranked = rank
    const best = (ok: (it: Item) => boolean): Item | undefined => {
      let at = -1
      for (let i = 0; i < pool.length; i++) {
        if (!ok(pool[i])) continue
        if (
          at === -1 ||
          ranked[i] < ranked[at] ||
          (ranked[i] === ranked[at] && pool[i].key < pool[at].key)
        )
          at = i
      }
      return at === -1 ? undefined : pool[at]
    }
    const free = (it: Item) => !used.has(it.key)
    const fresh = (it: Item) => free(it) && !recent.has(it.key)
    // Named for the official dailies, where the preferred tier is the easy one.
    const easy = (it: Item) => fresh(it) && preferred.includes(it.tier)
    const there = (it: Item) => era === null || it.era === era
    const pick =
      best((it) => easy(it) && there(it) && !usedArtists.has(it.artist)) ??
      // Filtered boards: a different artist matters more than the era.
      (spreadArtists
        ? best((it) => easy(it) && !usedArtists.has(it.artist))
        : undefined) ??
      best((it) => easy(it) && there(it)) ??
      best((it) => fresh(it) && there(it)) ??
      // The era has run dry (a tiny catalogue): any era will do.
      best(easy) ??
      best(fresh) ??
      best(free)
    if (!pick) throw new Error(`Not enough ${kind} questions for ${mode}.`)
    used.add(pick.key)
    usedArtists.add(pick.artist)
    chosen.push(pick)
  })
  return chosen
}

/**
 * A game's cooldown: what its thinnest pool can sustain. A single-kind game
 * takes five a day from one pool; a mixed game one a day from each kind's;
 * a decade game one a day from each kind's share of an era.
 */
export function cooldownWindow(ix: Index, mode: Mode): number {
  return windowOf(
    (kind, era) =>
      ix.pools[kind].filter(
        (it) => it.tier === 'easy' && (!era || it.era === era),
      ).length,
    mode,
  )
}

/** The same rule for any pool: `count` says how many a kind (and era) has. */
function windowOf(
  count: (kind: Kind, era?: Era) => number,
  mode: Mode,
): number {
  if (!isMixed(mode)) return cooldownFor(count(mode), QUESTIONS_PER_DAY)
  if (mode === 'mix')
    return Math.min(...KINDS.map((k) => cooldownFor(count(k), 1)))
  return Math.min(
    ...KINDS.flatMap((k) => ERAS.map((e) => cooldownFor(count(k, e), 1))),
  )
}

export type DayLineups = Record<Mode, Item[]>

function drawDay(
  ix: Index,
  dateKey: string,
  history: DayLineups[],
): DayLineups {
  const usedArtists = new Set<string>()
  const day = {} as DayLineups
  for (const mode of MODES) {
    const window = cooldownWindow(ix, mode)
    const recent = new Set(
      (window > 0 ? history.slice(-window) : []).flatMap((d) =>
        d[mode].map((it) => it.key),
      ),
    )
    day[mode] = selectBoard(
      ix.pools,
      mode,
      dateSeed(mode, dateKey),
      recent,
      usedArtists,
    )
  }
  return day
}

/** One walk per catalogue index. */
const walks = new WeakMap<Index, DayLineups[]>()

/** Every game's official lineup for a day. */
export function dayLineups(ix: Index, dateKey: string): DayLineups {
  // Days before the epoch (only reachable in tests) get a plain draw.
  if (dateKey < EPOCH_DATE_KEY) return drawDay(ix, dateKey, [])
  let history = walks.get(ix)
  if (!history) walks.set(ix, (history = []))
  const index = puzzleNumber(dateKey) - 1
  while (history.length <= index)
    history.push(drawDay(ix, addDays(EPOCH_DATE_KEY, history.length), history))
  return history[index]
}

/** The official lineup of one game on one day. */
export function dailyLineup(ix: Index, mode: Mode, dateKey: string): Item[] {
  return dayLineups(ix, dateKey)[mode]
}

// ---- Filtered dailies ---------------------------------------------------------
//
// A daily narrowed by the player's music preferences is a board of its own
// (src/lib/board.ts): everyone with the same filter gets the same five. It
// is drawn like an official daily, from the pools the filter leaves, seeded
// by `<board id>:<date>` — and apart from everything above: an official
// lineup never depends on a filtered one, and a filtered board has its own
// cooldown history, walked from the epoch the first time it is asked for.

/** A board drawn on its own: its pools, its cooldown, its days so far. */
interface BoardWalk {
  /** Per kind: the questions the board draws from (a filtered board: the
   *  EASY ones that pass the filter; Deep Cuts: the medium and hard ones). */
  pools: Record<Kind, Item[]>
  window: number
  /** Enough questions and artists for a daily (dailyAvailable). */
  available: boolean
  history: Item[][]
}
type FilteredWalk = BoardWalk
const filteredWalks = new WeakMap<Index, Map<string, FilteredWalk>>()

/**
 * A filtered board's cooldown: what the thinnest pool it draws from can
 * sustain — five a day from one kind's questions, or one a day from each
 * kind's. (The decade games' eras are not counted: under a filter an era
 * that has run dry just hands its slot to another.)
 */
function filteredWindow(pools: Record<Kind, Item[]>, mode: Mode): number {
  return isMixed(mode)
    ? Math.min(...KINDS.map((k) => cooldownFor(pools[k].length, 1)))
    : cooldownFor(pools[mode].length, QUESTIONS_PER_DAY)
}

/**
 * The fewest different artists a filtered board needs in each pool it draws
 * from: two days' worth, so a day can be five different artists even with
 * yesterday's questions resting.
 */
export const MIN_FILTERED_ARTISTS = 2 * QUESTIONS_PER_DAY

/**
 * How long a filtered or Deep Cuts board must be able to rest a question
 * for it to be offered at all: a week. A daily that brings a question back
 * within days is not worth having — the owner's rule (2026-12-03): better
 * "not enough music yet" than repeats. With `cooldownFor` that is 67
 * questions for a game of one kind (five a day) and 14 of each kind for a
 * mixed one.
 */
export const MIN_FILTERED_WINDOW = 7

/**
 * Is this easy, for a daily under this filter? The easy tier always is. An
 * album that is easy within its decade (`decadeEasy`: a hit of its time,
 * no household name now) is too — but only where the player picked decades:
 * whoever asks for the 60s gets the 60s' own hits. With no decade picked
 * (the official daily, a genre on its own) it is what its tier says, a
 * medium one, so those dailies lean to what is known today — and it is in
 * Deep Cuts. Part of what decides a filtered board's lineup, like `matches`.
 *
 * The same goes for an album that is easy within its genre (`genreEasy`: a
 * worship song everyone in church knows): easy where the player picked
 * genres, medium where they did not.
 */
export function easyUnder(
  filter: Filter,
  it: Pick<Item, 'tier' | 'decadeEasy' | 'genreEasy'>,
): boolean {
  return (
    it.tier === 'easy' ||
    (it.decadeEasy && filter.decades.length > 0) ||
    (it.genreEasy && filter.genres.length > 0)
  )
}

function filteredWalk(ix: Index, mode: Mode, filter: Filter): FilteredWalk {
  let boards = filteredWalks.get(ix)
  if (!boards) filteredWalks.set(ix, (boards = new Map()))
  const board = boardId(mode, filter)
  let walk = boards.get(board)
  if (!walk) {
    // Easy tier only, like every daily — and with no harder tier to fall
    // back on: a board that could run out of easy questions is simply not
    // offered (dailyAvailable).
    const pools = {} as Record<Kind, Item[]>
    for (const kind of ALL_KINDS)
      pools[kind] = ix.pools[kind].filter(
        (it) => easyUnder(filter, it) && matches(filter, it),
      )
    const window = filteredWindow(pools, mode)
    const artists = Math.min(
      ...(isMixed(mode) ? KINDS : [mode]).map(
        (k) => new Set(pools[k].map((it) => it.artist)).size,
      ),
    )
    walk = {
      pools,
      window,
      available:
        window >= MIN_FILTERED_WINDOW && artists >= MIN_FILTERED_ARTISTS,
      history: [],
    }
    boards.set(board, walk)
  }
  return walk
}

/**
 * Is there a daily for this game under this filter? Always, with no filter.
 * With one: only if the filter leaves enough easy questions that nothing
 * asked in the last week comes back (MIN_FILTERED_WINDOW), by enough
 * different artists (MIN_FILTERED_ARTISTS) that a day need not lean on one
 * of them.
 *
 * `deep` asks about the game's Deep Cuts daily instead (the filter is
 * ignored): the same test, on the medium and hard questions, with the
 * cooldown that daily really has (deepCooldownWindow — for a decade game,
 * every era must be able to rest a question for a week). It says nothing
 * about the date — see deepOpen.
 */
export function dailyAvailable(
  ix: Index,
  mode: Mode,
  filter: Filter,
  deep = false,
): boolean {
  if (deep) return deepWalk(ix, mode).available
  const f = canonical(filter)
  return !isActive(f) || filteredWalk(ix, mode, f).available
}

/**
 * A game's lineup for a day under the player's filter: the official daily
 * when nothing is filtered, that filter's own board otherwise — or null when
 * the filter leaves too little for a daily (dailyAvailable).
 *
 * `deep` asks for the game's Deep Cuts lineup instead (the filter is
 * ignored): null before DEEP_START_DATE_KEY, or when the catalogue has too
 * little medium and hard music.
 *
 * A pinned board (pins.ts) is played on its pin, whatever would be drawn.
 */
export function lineupFor(
  ix: Index,
  mode: Mode,
  filter: Filter,
  dateKey: string,
  deep = false,
  pins: Pins = PINNED_LINEUPS,
): Item[] | null {
  const f = canonical(filter)
  // The day is drawn first, pin or no pin: the draw walks the board's
  // history up to the day, which a swap on that day rests (spareFor), and a
  // board with no daily has none whatever is pinned.
  const drawn = drawLineup(ix, mode, f, dateKey, deep)
  // A board somebody had already played when its day's catalogue changed is
  // held to what they were asked (pins.ts).
  return (
    drawn && (pinnedLineup(ix, boardId(mode, f, deep), dateKey, pins) ?? drawn)
  )
}

/** lineupFor's draw: the day's lineup as the catalogue gives it. */
function drawLineup(
  ix: Index,
  mode: Mode,
  f: Filter,
  dateKey: string,
  deep: boolean,
): Item[] | null {
  if (deep) return deepLineup(ix, mode, dateKey)
  if (!isActive(f)) return dailyLineup(ix, mode, dateKey)
  const walk = filteredWalk(ix, mode, f)
  if (!walk.available) return null
  const board = boardId(mode, f)
  const draw = (date: string, history: Item[][]) =>
    selectBoard(
      walk.pools,
      mode,
      `${board}:${date}`,
      new Set(
        history.slice(-walk.window).flatMap((d) => d.map((it) => it.key)),
      ),
      // Nothing is shared with the day's other boards: only this lineup's
      // own artists are kept apart.
      new Set(),
      true,
      // The pools hold only what is easy under this filter (easyUnder),
      // whatever tier it carries: all of it is what the draw wants.
      FILTERED_TIERS,
    )
  if (dateKey < EPOCH_DATE_KEY) return draw(dateKey, [])
  const index = puzzleNumber(dateKey) - 1
  while (walk.history.length <= index)
    walk.history.push(
      draw(addDays(EPOCH_DATE_KEY, walk.history.length), walk.history),
    )
  return walk.history[index]
}

// ---- Deep Cuts ----------------------------------------------------------------
//
// A second daily per game, drawn from the MEDIUM and HARD tiers: the same
// games, without the household names. Its board is `<game>~deep`
// (src/lib/board.ts) and it is drawn like a filtered board — seeded by
// `<board id>:<date>`, with its own cooldown history and nothing shared with
// any other board — except that its history starts at DEEP_START_DATE_KEY,
// not the epoch: no deep day exists before that, and none is ever drawn. It
// is never filtered.
//
// Everything here decides those days' puzzles, like the rules at the top.

/** The first Deep Cuts day. Never move it back: days are not drawn
 *  retroactively (and the worker holds the same date). */
export const DEEP_START_DATE_KEY = '2026-12-10'
/** The tiers a Deep Cuts daily is drawn from. */
export const DEEP_TIERS: readonly Tier[] = ['medium', 'hard']

/** Has Deep Cuts begun on this day? */
export function deepOpen(dateKey: string): boolean {
  return dateKey >= DEEP_START_DATE_KEY
}

const deepWalks = new WeakMap<Index, Map<Mode, BoardWalk>>()

function deepWalk(ix: Index, mode: Mode): BoardWalk {
  let boards = deepWalks.get(ix)
  if (!boards) deepWalks.set(ix, (boards = new Map()))
  let walk = boards.get(mode)
  if (!walk) {
    const pools = {} as Record<Kind, Item[]>
    for (const kind of ALL_KINDS)
      pools[kind] = ix.pools[kind].filter((it) => DEEP_TIERS.includes(it.tier))
    const artists = Math.min(
      ...(isMixed(mode) ? KINDS : [mode]).map(
        (k) => new Set(pools[k].map((it) => it.artist)).size,
      ),
    )
    // The official rule (cooldownWindow) on this board's own pools: a
    // decade game counts each era, because here a slot stays in its era.
    const window = windowOf(
      (kind, era) => pools[kind].filter((it) => !era || it.era === era).length,
      mode,
    )
    walk = {
      pools,
      window,
      // Offered on the same terms as a filtered board — nothing from the
      // last week comes back, by enough different artists — judged by the
      // very window it is drawn with: a decade game with one thin era (less
      // than a week of cooldown there) is not offered at all.
      available:
        window >= MIN_FILTERED_WINDOW && artists >= MIN_FILTERED_ARTISTS,
      history: [],
    }
    boards.set(mode, walk)
  }
  return walk
}

/** How many past lineups a game's Deep Cuts daily keeps out. */
export function deepCooldownWindow(ix: Index, mode: Mode): number {
  return deepWalk(ix, mode).window
}

function deepLineup(ix: Index, mode: Mode, dateKey: string): Item[] | null {
  if (!deepOpen(dateKey)) return null
  const walk = deepWalk(ix, mode)
  if (!walk.available) return null
  const board = boardId(mode, NO_FILTER, true)
  const index = daysBetween(DEEP_START_DATE_KEY, dateKey)
  while (walk.history.length <= index)
    walk.history.push(
      selectBoard(
        walk.pools,
        mode,
        `${board}:${addDays(DEEP_START_DATE_KEY, walk.history.length)}`,
        new Set(
          (walk.window > 0 ? walk.history.slice(-walk.window) : []).flatMap(
            (d) => d.map((it) => it.key),
          ),
        ),
        // Only this lineup's own artists are kept apart.
        new Set(),
        false,
        DEEP_TIERS,
      ),
    )
  return walk.history[index]
}

// ---- Spares ------------------------------------------------------------------
//
// A question that cannot be asked (a lyric question whose lyrics will not
// load) may be swapped for a spare. Nothing above knows about spares: a spare
// is worked out FROM a day's lineup, after the fact, and never feeds back into
// a draw or a cooldown — so no lineup depends on who swapped what.

/**
 * The spare for one slot of a day's game: the best-ranked question (the
 * day's own ranks) of the slot's kind that the draw could have used and did
 * not — easy, outside the cooldown, in neither the day's lineup nor
 * `lineup` (the player's own, which may already hold another spare). The
 * slot's era and an artist not asked about today are preferred, the way the
 * draw prefers them. The same for everyone who swaps the same question; null
 * when nothing is fit to swap in (a spare is never a harder or a recent one).
 * For a Deep Cuts daily (`deep`) it is a medium or hard one, by that board's
 * own ranks and cooldown.
 */
export function spareFor(
  ix: Index,
  mode: Mode,
  filter: Filter,
  dateKey: string,
  lineup: readonly string[],
  slot: number,
  deep = false,
  pins: Pins = PINNED_LINEUPS,
): Item | null {
  const f = deep ? NO_FILTER : canonical(filter)
  const drawn = lineupFor(ix, mode, f, dateKey, deep, pins)
  if (!drawn) return null
  // A board drawn on its own (filtered, or Deep Cuts) — or the official one.
  const walk = deep
    ? deepWalk(ix, mode)
    : isActive(f)
      ? filteredWalk(ix, mode, f)
      : null
  const seed = walk
    ? `${boardId(mode, f, deep)}:${dateKey}`
    : dateSeed(mode, dateKey)
  const kind: Kind | undefined = kindPlan(mode, seed)[slot]
  if (!kind) return null
  const era = eraPlan(mode, seed)[slot]

  // What the draw had to rest that day: the lineups in its cooldown window.
  const window = walk ? walk.window : cooldownWindow(ix, mode)
  const index = daysBetween(
    deep ? DEEP_START_DATE_KEY : EPOCH_DATE_KEY,
    dateKey,
  )
  const before =
    index > 0 && window > 0
      ? walk
        ? walk.history.slice(Math.max(0, index - window), index)
        : (walks.get(ix) ?? [])
            .slice(Math.max(0, index - window), index)
            .map((d) => d[mode])
      : []
  const out = new Set([
    ...before.flatMap((d) => d.map((it) => it.key)),
    ...drawn.map((it) => it.key),
    ...lineup,
  ])

  // The artists the player's game asks about (the question being replaced
  // aside), and — for an official daily — the day's other games' too.
  const mine = new Set<string>()
  lineup.forEach((key, i) => {
    const it = ix.item.get(key)
    if (it && i !== slot) mine.add(it.artist)
  })
  const today = new Set(mine)
  if (!walk)
    for (const m of MODES)
      for (const it of lineupFor(ix, m, NO_FILTER, dateKey, false, pins) ?? [])
        today.add(it.artist)

  const tiers = deep ? DEEP_TIERS : EASY_TIERS
  // A filtered board's pools are narrowed to what is easy under its filter
  // already (easyUnder): only the whole catalogue's need the tier check.
  const pool = (walk ? walk.pools : ix.pools)[kind].filter(
    (it) =>
      (walk && !deep ? true : tiers.includes(it.tier)) && !out.has(it.key),
  )
  const best = (ok: (it: Item) => boolean): Item | undefined => {
    let pick: Item | undefined
    let rank = 0
    for (const it of pool) {
      if (!ok(it)) continue
      const r = hashString(`${seed}|${it.key}`)
      if (!pick || r < rank || (r === rank && it.key < pick.key)) {
        pick = it
        rank = r
      }
    }
    return pick
  }
  const there = (it: Item) => era === null || it.era === era
  return (
    best((it) => there(it) && !today.has(it.artist)) ??
    best((it) => there(it) && !mine.has(it.artist)) ??
    best(there) ??
    best((it) => !mine.has(it.artist)) ??
    best(() => true) ??
    null
  )
}
