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
 * each game's Deep Cuts daily: a second daily, a board of its own (one per
 * music filter, like the dailies), with medium and hard questions every day
 * (see "Deep Cuts" below).
 *
 * The day rolls over at the PLAYER'S local midnight (Wordle-style).
 */
import type { Era, Kind, Mode, Tier } from '../types'
import { ALL_KINDS, ERAS, KINDS, MIX_KINDS, MODES, isMixed } from '../types'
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
 * The first day of the shuffled Mixtape: from it on, a day's Mixtape (the
 * official one, and every filtered and Deep Cuts one) is five of the seven
 * MIX_KINDS — a Needle Drop always, four of the other six by the day —
 * instead of one each of the five KINDS. Never move it back, and treat it
 * like the epoch: the days before it stay as they were drawn.
 */
export const MIX_SHUFFLE_START_DATE_KEY = '2026-12-15'

/** Is this day's Mixtape a shuffled one? */
export function mixShuffled(dateKey: string): boolean {
  return isValidDateKey(dateKey) && dateKey >= MIX_SHUFFLE_START_DATE_KEY
}

/** The kind every Mixtape has (the shuffled ones too). */
const MIX_ALWAYS: Kind = 'clip'

/**
 * The kinds a game's questions can be of on a day: its own, for a game of
 * one kind; the five KINDS for the decade games; for the Mixtape the five
 * until it was shuffled, and the seven MIX_KINDS since. What its cooldown
 * and a filtered board's "enough music" are counted over.
 */
export function kindsOf(mode: Mode, dateKey: string): readonly Kind[] {
  if (!isMixed(mode)) return [mode]
  return mode === 'mix' && mixShuffled(dateKey) ? MIX_KINDS : KINDS
}

/** The day a seed is for: every seed ends `:<date>`. */
const seedDate = (seed: string) => seed.slice(seed.lastIndexOf(':') + 1)

/**
 * The kind of question in each slot. A single-kind game: that kind, five
 * times. The decade games: one of each of the five KINDS, in an order
 * decided by the day (and the game: the seed carries its id). The Mixtape
 * was that too; from MIX_SHUFFLE_START_DATE_KEY it is a Needle Drop and the
 * day's pick of four of the other six MIX_KINDS, in the day's order.
 */
export function kindPlan(mode: Mode, seed: string): Kind[] {
  if (!isMixed(mode))
    return Array.from({ length: QUESTIONS_PER_DAY }, () => mode)
  const by = (salt: string) => (a: Kind, b: Kind) =>
    hashString(`${seed}|${salt}${a}`) - hashString(`${seed}|${salt}${b}`) ||
    (a < b ? -1 : 1)
  const kinds =
    mode === 'mix' && mixShuffled(seedDate(seed))
      ? [
          MIX_ALWAYS,
          ...MIX_KINDS.filter((k) => k !== MIX_ALWAYS)
            .sort(by('pick|'))
            .slice(0, QUESTIONS_PER_DAY - 1),
        ]
      : [...KINDS]
  return kinds.sort(by(''))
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
 * album is a medium one by tier). A Deep Cuts board's open slots too.
 */
const FILTERED_TIERS: readonly Tier[] = ['easy', 'medium', 'hard']

/** Tier lists a slot tries in turn, before the draw's `preferred` tiers. */
type TierChain = readonly (readonly Tier[])[]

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
 * that default must never change.
 *
 * `wants` is for Deep Cuts only: per slot, tier lists to try first, in turn
 * (a hard slot: a hard question, else a medium or hard one), each with the
 * same artist and era preferences, before `preferred` is tried at all.
 */
export function selectBoard(
  pools: Record<Kind, Item[]>,
  mode: Mode,
  seed: string,
  recent: ReadonlySet<string>,
  usedArtists: Set<string>,
  spreadArtists = false,
  preferred: readonly Tier[] = EASY_TIERS,
  wants?: readonly TierChain[],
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
    const of = (tiers: readonly Tier[]) => (it: Item) =>
      fresh(it) && tiers.includes(it.tier)
    // Named for the official dailies, where the preferred tier is the easy one.
    const easy = of(preferred)
    const there = (it: Item) => era === null || it.era === era
    /** The best question of these tiers, by a new artist and in the era. */
    const wanted = (fits: (it: Item) => boolean) =>
      best((it) => fits(it) && there(it) && !usedArtists.has(it.artist)) ??
      // Filtered boards: a different artist matters more than the era.
      (spreadArtists
        ? best((it) => fits(it) && !usedArtists.has(it.artist))
        : undefined) ??
      best((it) => fits(it) && there(it))
    let planned: Item | undefined
    for (const tiers of wants?.[slot] ?? [])
      if ((planned = wanted(of(tiers)))) break
    const pick =
      planned ??
      wanted(easy) ??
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
 * A game's cooldown on a day: what its thinnest pool can sustain. A
 * single-kind game takes five a day from one pool; the Mixtape at most one
 * a day from each kind it draws from (kindsOf: the day decides which
 * kinds); a decade game one a day from each kind's share of an era.
 */
export function cooldownWindow(ix: Index, mode: Mode, dateKey: string): number {
  return windowOf(
    (kind, era) =>
      ix.pools[kind].filter(
        (it) => it.tier === 'easy' && (!era || it.era === era),
      ).length,
    mode,
    kindsOf(mode, dateKey),
  )
}

/**
 * The same rule for any pool: `count` says how many a kind (and era) has,
 * `kinds` which kinds the game draws from that day (kindsOf).
 */
function windowOf(
  count: (kind: Kind, era?: Era) => number,
  mode: Mode,
  kinds: readonly Kind[],
): number {
  if (!isMixed(mode)) return cooldownFor(count(mode), QUESTIONS_PER_DAY)
  if (mode === 'mix')
    return Math.min(...kinds.map((k) => cooldownFor(count(k), 1)))
  return Math.min(
    ...kinds.flatMap((k) => ERAS.map((e) => cooldownFor(count(k, e), 1))),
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
    const window = cooldownWindow(ix, mode, dateKey)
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

/** What a board can sustain, drawing from one set of kinds. */
interface BoardRule {
  window: number
  /** Enough questions and artists for a daily (dailyAvailable). */
  available: boolean
}

/** A board drawn on its own: its pools, its cooldown, its days so far. */
interface BoardWalk {
  /** Per kind: the questions the board draws from (a filtered board: the
   *  EASY ones that pass the filter; Deep Cuts: everything that does). */
  pools: Record<Kind, Item[]>
  /** The board's rule for the kinds it draws from on a day (kindsOf): one
   *  for every game but the Mixtape, which has had two. */
  rule: (dateKey: string) => BoardRule
  history: Item[][]
}
type FilteredWalk = BoardWalk

/** A walk's `rule`: `judge` works a rule out, once per set of kinds. */
function ruleBy(
  mode: Mode,
  judge: (kinds: readonly Kind[]) => BoardRule,
): BoardWalk['rule'] {
  const known = new Map<readonly Kind[], BoardRule>()
  return (dateKey) => {
    const kinds = kindsOf(mode, dateKey)
    // kindsOf hands back one of a few fixed lists — or, for a game of one
    // kind, a fresh one that only ever says the same thing.
    const key = kinds.length === 1 ? ONE_KIND : kinds
    let rule = known.get(key)
    if (!rule) known.set(key, (rule = judge(kinds)))
    return rule
  }
}
const ONE_KIND: readonly Kind[] = []

/** The day a walk is judged on when none is given: the lasting rule. */
const LASTING = MIX_SHUFFLE_START_DATE_KEY
const filteredWalks = new WeakMap<Index, Map<string, FilteredWalk>>()

/**
 * A filtered board's cooldown: what the thinnest pool it draws from can
 * sustain — five a day from one kind's questions, or one a day from each
 * of the `kinds` a mixed game draws from (kindsOf). (The decade games' eras
 * are not counted: under a filter an era that has run dry just hands its
 * slot to another.)
 */
function filteredWindow(
  pools: Record<Kind, Item[]>,
  mode: Mode,
  kinds: readonly Kind[],
): number {
  return isMixed(mode)
    ? Math.min(...kinds.map((k) => cooldownFor(pools[k].length, 1)))
    : cooldownFor(pools[mode].length, QUESTIONS_PER_DAY)
}

/** The fewest different artists any of these kinds' pools holds. */
function fewestArtists(
  pools: Record<Kind, Item[]>,
  kinds: readonly Kind[],
): number {
  return Math.min(
    ...kinds.map((k) => new Set(pools[k].map((it) => it.artist)).size),
  )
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
    walk = {
      pools,
      rule: ruleBy(mode, (kinds) => {
        const window = filteredWindow(pools, mode, kinds)
        return {
          window,
          available:
            window >= MIN_FILTERED_WINDOW &&
            fewestArtists(pools, kinds) >= MIN_FILTERED_ARTISTS,
        }
      }),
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
 * `deep` asks about the game's Deep Cuts daily under that filter instead:
 * the same test, on the MEDIUM AND HARD questions the filter leaves (the
 * easy ones are in the draw, but a Deep Cuts daily must not lean on them),
 * with the cooldown that daily really has (deepCooldownWindow — with no
 * filter, a decade game needs every era able to rest a question for a
 * week). It says nothing about whether Deep Cuts has begun — see deepOpen.
 *
 * `dateKey` is the day asked about. It matters for the Mixtape alone, which
 * needs enough of all seven MIX_KINDS from MIX_SHUFFLE_START_DATE_KEY and
 * of the five KINDS before it; left out, the lasting rule is the answer.
 */
export function dailyAvailable(
  ix: Index,
  mode: Mode,
  filter: Filter,
  deep = false,
  dateKey: string = LASTING,
): boolean {
  const f = canonical(filter)
  if (deep) return deepWalk(ix, mode, f).rule(dateKey).available
  return !isActive(f) || filteredWalk(ix, mode, f).rule(dateKey).available
}

/**
 * A game's lineup for a day under the player's filter: the official daily
 * when nothing is filtered, that filter's own board otherwise — or null when
 * the filter leaves too little for a daily (dailyAvailable).
 *
 * `deep` asks for the game's Deep Cuts lineup under that filter instead:
 * null before DEEP_START_DATE_KEY, or when the filter leaves too little
 * medium and hard music.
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
  if (deep) return deepLineup(ix, mode, f, dateKey)
  if (!isActive(f)) return dailyLineup(ix, mode, dateKey)
  const walk = filteredWalk(ix, mode, f)
  // A board with a daily that day has had one every day before it: the
  // Mixtape's later rule asks for everything its first did, and more.
  if (!walk.rule(dateKey).available) return null
  const board = boardId(mode, f)
  const draw = (date: string, history: Item[][]) =>
    selectBoard(
      walk.pools,
      mode,
      `${board}:${date}`,
      new Set(
        history
          .slice(-walk.rule(date).window)
          .flatMap((d) => d.map((it) => it.key)),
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
// A second daily per game that digs past the household names: every day has
// MEDIUM and HARD questions. Its board is `<game>~deep` — or, under the
// player's music, `<game>~deep~d…~g…` (src/lib/board.ts): like the dailies,
// each filter has a Deep Cuts board of its own. A board is drawn like a
// filtered one — seeded by `<board id>:<date>`, with its own cooldown
// history — except that its history starts at DEEP_START_DATE_KEY, not the
// epoch: no deep day exists before that, and none is ever drawn.
//
// It draws from every tier the filter leaves. Each day one slot is planned
// for a hard question and two for medium ones (tierPlan); the other two take
// anything, easy included. Hard music is scarce (a decade may hold a
// handful), and nothing comes back inside the cooldown: a hard slot with no
// hard question left to ask takes a medium one, and the other way round. A
// planned slot is never an easy question: the board is only offered where
// its medium and hard questions alone can carry the cooldown (deepWalk).
//
// A day never asks what the dailies ask that day, so playing both never
// meets a question twice: everyone's Deep Cuts keeps off every official
// daily's questions, a filtered one off its own game's daily under that
// filter (ownDailies). Nothing else is shared with any other board, and no
// official or filtered lineup depends on a deep one.
//
// Everything here decides those days' puzzles, like the rules at the top.

/** The first Deep Cuts day. Never move it back: days are not drawn
 *  retroactively (and the worker holds the same date). */
export const DEEP_START_DATE_KEY = '2026-12-10'
/** The tiers a Deep Cuts daily is there for: its planned slots hold these,
 *  and these alone decide whether a board is offered. */
export const DEEP_TIERS: readonly Tier[] = ['medium', 'hard']
/** How many of a Deep Cuts day's slots are planned for a hard question… */
export const DEEP_HARD_SLOTS = 1
/** …and for a medium one. The rest take any tier. */
export const DEEP_MEDIUM_SLOTS = 2

/** Has Deep Cuts begun on this day? */
export function deepOpen(dateKey: string): boolean {
  return dateKey >= DEEP_START_DATE_KEY
}

/**
 * The tier each slot of a Deep Cuts day is planned for, or null for "any":
 * the slots are ranked by the day (and the board: the seed carries its id);
 * the first is the hard one, the next two the medium ones.
 */
export function tierPlan(seed: string): (Tier | null)[] {
  const slots = Array.from({ length: QUESTIONS_PER_DAY }, (_, i) => i)
  const order = [...slots].sort(
    (a, b) =>
      hashString(`${seed}|tier|${a}`) - hashString(`${seed}|tier|${b}`) ||
      a - b,
  )
  const plan: (Tier | null)[] = slots.map(() => null)
  order.forEach((slot, rank) => {
    if (rank < DEEP_HARD_SLOTS) plan[slot] = 'hard'
    else if (rank < DEEP_HARD_SLOTS + DEEP_MEDIUM_SLOTS) plan[slot] = 'medium'
  })
  return plan
}

/** What a slot planned for `tier` tries, in turn: that tier, then the other
 *  deep one. An open slot has no wish (the draw's `preferred`: any tier). */
function deepWants(tier: Tier | null): TierChain {
  return tier ? [[tier], DEEP_TIERS] : []
}

const deepWalks = new WeakMap<Index, Map<string, BoardWalk>>()

/** `f` is canonical. */
function deepWalk(ix: Index, mode: Mode, f: Filter): BoardWalk {
  let boards = deepWalks.get(ix)
  if (!boards) deepWalks.set(ix, (boards = new Map()))
  const board = boardId(mode, f, true)
  let walk = boards.get(board)
  if (!walk) {
    // Drawn from every tier the filter leaves; judged on the medium and
    // hard ones alone.
    const pools = {} as Record<Kind, Item[]>
    const harder = {} as Record<Kind, Item[]>
    for (const kind of ALL_KINDS) {
      pools[kind] = ix.pools[kind].filter((it) => matches(f, it))
      harder[kind] = pools[kind].filter((it) => DEEP_TIERS.includes(it.tier))
    }
    walk = {
      pools,
      rule: ruleBy(mode, (kinds) => {
        // What the medium and hard questions could sustain if every slot
        // took one — so a planned slot always has one to take. With no
        // filter it is the official rule (cooldownWindow): a decade game
        // counts each era, because there a slot stays in its era. Under a
        // filter it is a filtered board's rule: an era that has run dry
        // hands its slot on.
        const window = isActive(f)
          ? filteredWindow(harder, mode, kinds)
          : windowOf(
              (kind, era) =>
                harder[kind].filter((it) => !era || it.era === era).length,
              mode,
              kinds,
            )
        return {
          window,
          // Offered on the same terms as a filtered board — nothing from
          // the last week comes back, by enough different artists — judged
          // by the very window it is drawn with: a decade game with one
          // thin era (less than a week of cooldown there) is not offered
          // at all.
          available:
            window >= MIN_FILTERED_WINDOW &&
            fewestArtists(harder, kinds) >= MIN_FILTERED_ARTISTS,
        }
      }),
      history: [],
    }
    boards.set(board, walk)
  }
  return walk
}

/** How many past lineups a game's Deep Cuts daily keeps out on a day (the
 *  Mixtape's count changed when it was shuffled; left out: the lasting one). */
export function deepCooldownWindow(
  ix: Index,
  mode: Mode,
  filter: Filter = NO_FILTER,
  dateKey: string = LASTING,
): number {
  return deepWalk(ix, mode, canonical(filter)).rule(dateKey).window
}

/**
 * What a Deep Cuts day keeps off: with no filter, everything the day's
 * official dailies ask (every game's — they share questions' keys); under a
 * filter, what the same game's daily under that filter asks (nothing, where
 * it has none).
 */
function ownDailies(
  ix: Index,
  mode: Mode,
  f: Filter,
  dateKey: string,
): string[] {
  return (isActive(f) ? [mode] : MODES)
    .flatMap((m) => lineupFor(ix, m, f, dateKey) ?? [])
    .map((it) => it.key)
}

/** `f` is canonical. */
function deepLineup(
  ix: Index,
  mode: Mode,
  f: Filter,
  dateKey: string,
): Item[] | null {
  if (!deepOpen(dateKey)) return null
  const walk = deepWalk(ix, mode, f)
  // As on a filtered board: offered that day, it was offered every day before.
  if (!walk.rule(dateKey).available) return null
  const board = boardId(mode, f, true)
  const index = daysBetween(DEEP_START_DATE_KEY, dateKey)
  while (walk.history.length <= index) {
    const date = addDays(DEEP_START_DATE_KEY, walk.history.length)
    const seed = `${board}:${date}`
    const { window } = walk.rule(date)
    walk.history.push(
      selectBoard(
        walk.pools,
        mode,
        seed,
        new Set([
          ...(window > 0 ? walk.history.slice(-window) : []).flatMap((d) =>
            d.map((it) => it.key),
          ),
          ...ownDailies(ix, mode, f, date),
        ]),
        // Only this lineup's own artists are kept apart.
        new Set(),
        // Under a filter, as on a filtered board: a different artist
        // matters more than the slot's era.
        isActive(f),
        FILTERED_TIERS,
        tierPlan(seed).map(deepWants),
      ),
    )
  }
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
 * For a Deep Cuts daily (`deep`) it keeps to the slot's plan, by that board's
 * own ranks and cooldown: a medium or hard one for a planned slot (the
 * slot's own tier first), anything for an open one — and never a question
 * the game's own daily asks that day.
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
  const f = canonical(filter)
  const drawn = lineupFor(ix, mode, f, dateKey, deep, pins)
  if (!drawn) return null
  // A board drawn on its own (filtered, or Deep Cuts) — or the official one.
  const walk = deep
    ? deepWalk(ix, mode, f)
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
  const window = walk
    ? walk.rule(dateKey).window
    : cooldownWindow(ix, mode, dateKey)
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
    ...(deep ? ownDailies(ix, mode, f, dateKey) : []),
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

  // A filtered board's pools are narrowed to what is easy under its filter
  // already (easyUnder): only the whole catalogue's need the tier check. A
  // Deep Cuts slot has tiers of its own (below).
  const pool = (walk ? walk.pools : ix.pools)[kind].filter(
    (it) => (walk || EASY_TIERS.includes(it.tier)) && !out.has(it.key),
  )
  // The tiers to try, in turn: a planned Deep Cuts slot never takes an easy
  // question; everything else takes whatever its pool holds.
  const planned = deep ? tierPlan(seed)[slot] : null
  const chain: TierChain = planned ? deepWants(planned) : [FILTERED_TIERS]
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
  for (const tiers of chain) {
    const fits = (it: Item) => tiers.includes(it.tier)
    const pick =
      best((it) => fits(it) && there(it) && !today.has(it.artist)) ??
      best((it) => fits(it) && there(it) && !mine.has(it.artist)) ??
      best((it) => fits(it) && there(it)) ??
      best((it) => fits(it) && !mine.has(it.artist)) ??
      best(fits)
    if (pick) return pick
  }
  return null
}
