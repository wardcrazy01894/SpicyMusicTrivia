/**
 * Pure helpers, validation and D1 queries for the SpicyMusicTrivia API worker.
 *
 * Kept OUT of the entry module on purpose: the Workers runtime rejects any
 * non-handler named export on the entry, and everything here is unit-tested
 * without a Worker (worker/*.test.mjs run the real migrations on node:sqlite).
 *
 * Trust model (docs/PLAN.md §Leaderboard): scores are computed in the browser,
 * so a determined cheat can post a perfect day. Anti-cheat is a non-goal; the
 * controls here stop accidents, drive-by abuse and account takeover.
 */

// One per daily game (`Mode` in src/types.ts): the Mixtape, the five
// single-kind dailies, the two decade games, Whose Album? and What Year?. An
// id keys every save, streak and leaderboard row, so never rename one; a new
// game only has to be listed.
export const BOARDS = new Set([
  'mix',
  'tracks',
  'cover',
  'clip',
  'finish',
  'lyric',
  'eras',
  'spin',
  'whose',
  'year',
])
/**
 * A filtered daily is a board of its own (src/lib/board.ts): a game id, then
 * optionally `~d<decades>` and `~g<genres>`, dot-separated — decades
 * ascending, genres in this order — e.g. `mix~d1980.1990~gpop.rock`. These
 * slugs mirror GENRE_SLUG in src/lib/filter.ts; never rename one.
 */
export const GENRE_SLUGS = [
  'pop',
  'rock',
  'alternative',
  'hiphop',
  'rnb',
  'country',
  'other',
  'gospel',
]
export const MAX_BOARD_ID = 200
/**
 * A game's Deep Cuts daily is `<game>~deep` — the second daily, with medium
 * and hard questions every day — and under a player's music
 * `<game>~deep~d…~g…`: `~deep` straight after the game, then the filter
 * (`mix~d1980~deep` is no board). Its first day mirrors DEEP_START_DATE_KEY
 * in src/lib/daily.ts (worker/api.test.mjs holds the two to each other):
 * there is no deep daily before it, so no result for one is taken.
 */
export const DEEP_SUFFIX = '~deep'
export const DEEP_START_DATE_KEY = '2026-12-10'
export const isDeepBoard = (id) =>
  isBoard(id) && `~${id.split('~')[1]}` === DEEP_SUFFIX

/** True for a strictly increasing list of numbers. */
const ascending = (list) => list.every((n, i) => i === 0 || n > list[i - 1])

/**
 * Is this a board the client could have built? A known game, optionally
 * followed by a filter in its ONE canonical spelling — so a filter can never
 * be split across two leaderboards by ticking it in a different order. A
 * Deep Cuts board has `~deep` between the two.
 */
export function isBoard(id) {
  if (typeof id !== 'string' || id.length > MAX_BOARD_ID) return false
  const m = /^([a-z]+)(?:~deep)?(?:~d([0-9.]+))?(?:~g([a-z.]+))?$/.exec(id)
  if (!m || !BOARDS.has(m[1])) return false
  if (m[2] !== undefined) {
    const parts = m[2].split('.')
    if (!parts.every((p) => /^(19|20)[0-9]0$|^2100$/.test(p))) return false
    if (!ascending(parts.map(Number))) return false
  }
  if (m[3] !== undefined) {
    const at = m[3].split('.').map((g) => GENRE_SLUGS.indexOf(g))
    if (at.includes(-1) || !ascending(at)) return false
    // Every genre is no filter: the client writes that as none at all.
    if (at.length === GENRE_SLUGS.length) return false
  }
  return true
}

export const QUESTIONS = 5
/** Longest guess kept, in UTF-16 units. Mirrors MAX_GUESS in
 *  src/lib/guesses.ts (worker/api.test.mjs holds the two to each other). */
export const MAX_GUESS = 80
/** Longest stored guesses, as JSON: well above twenty full-length guesses
 *  (~2,100 characters), well below what escapes could spell them with — a
 *  board serves up to TOP_LIMIT of these in one answer. */
export const MAX_GUESSES_JSON = 3000
/** A question's key as the client writes it: `<kind>:<id>`. */
const QUESTION_KEY = /^[a-z]+:[A-Za-z0-9_.-]{1,48}$/
/** Points per mark character ('4' = no hints … '1' = multiple choice). */
export const MARK_POINTS = { 4: 100, 3: 75, 2: 50, 1: 25, 0: 0 }
export const TOP_LIMIT = 50
/** Most results `/player` serves, newest first: over three boards a day for
 *  every day kept (RETENTION_DAYS). */
export const PLAYER_SCORES_LIMIT = 1500
/** Most boards `/boards` lists for one game on one day. */
export const BOARDS_LIMIT = 100
export const RETENTION_DAYS = 400
export const MAX_TOKENS_PER_ACCOUNT = 10
/** Server half of the split KDF — small because Workers Free allows ~10 ms CPU. */
export const SERVER_KDF_ITERATIONS = 1000

// ---- CORS / origin ------------------------------------------------------------

export function allowedOrigins(env) {
  return (env.ALLOWED_ORIGIN || '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}
export function originAllowed(env, origin) {
  const list = allowedOrigins(env)
  return list.includes('*') || (origin && list.includes(origin))
}
export function cors(env, origin) {
  const list = allowedOrigins(env)
  const allow = list.includes('*')
    ? '*'
    : origin && list.includes(origin)
      ? origin
      : list[0] || '*'
  return {
    'Access-Control-Allow-Origin': allow,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  }
}

// ---- Dates --------------------------------------------------------------------

export function utcDateKey(now) {
  return now.toISOString().slice(0, 10)
}
export function isValidDateKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false
  const d = new Date(key + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === key
}
/**
 * Puzzle days accepted for a submission at `now`. The puzzle day is the
 * player's LOCAL day (UTC−12..UTC+14), and someone may finish just after
 * their midnight, so the window is [UTC today − 2, UTC today + 1].
 */
export function validDateKeys(now) {
  const DAY = 86_400_000
  return new Set(
    [-2, -1, 0, 1].map((d) => utcDateKey(new Date(now.getTime() + d * DAY))),
  )
}
export function previousDateKey(dateKey) {
  const d = new Date(dateKey + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}
export function cutoffDateKey(now, days = RETENTION_DAYS) {
  return utcDateKey(new Date(now.getTime() - days * 86_400_000))
}

// ---- Validation ---------------------------------------------------------------

const fail = (status, error) => ({ ok: false, status, error })

export function isValidToken(t) {
  return typeof t === 'string' && /^[0-9a-f]{48}$/.test(t)
}

export function scoreForMarks(marks) {
  return [...marks].reduce((sum, m) => sum + MARK_POINTS[m], 0)
}

/**
 * The guesses behind a result (`Guesses` in src/lib/guesses.ts), as the row
 * stores them: compact JSON, or null for anything that is not exactly one
 * `{ k, s }` per question — `k` the question's key, `s` what happened before
 * it ended, in order: a wrong guess as entered (a short string of printable
 * text) or null for a hint taken. The steps must be ones the marks allow: a
 * question got right at stage n has exactly n before it, a missed one at
 * most one per stage. Never an error: bad guesses are dropped and the score
 * stands without them. This text is shown to other players, as text.
 */
export function validateGuesses(raw, marks) {
  if (!Array.isArray(raw) || raw.length !== QUESTIONS) return null
  const stages = Object.keys(MARK_POINTS).length - 1
  const out = []
  for (const [i, q] of raw.entries()) {
    if (!q || typeof q.k !== 'string' || !QUESTION_KEY.test(q.k)) return null
    if (!Array.isArray(q.s)) return null
    const mark = Number(marks[i])
    if (mark > 0 ? q.s.length !== stages - mark : q.s.length > stages)
      return null
    for (const step of q.s) {
      if (step === null) continue
      if (typeof step !== 'string' || step.length > MAX_GUESS) return null
      // eslint-disable-next-line no-control-regex -- control characters are the point
      if (/[\u0000-\u001f\u007f]/.test(step)) return null
    }
    out.push({ k: q.k, s: [...q.s] })
  }
  const json = JSON.stringify(out)
  return json.length > MAX_GUESSES_JSON ? null : json
}

export function validateScore(body, now = new Date()) {
  if (!isValidToken(body?.token)) return fail(400, 'invalid token')
  const board = String(body?.board ?? '')
  if (!isBoard(board)) return fail(400, 'unknown board')
  const date = String(body?.date ?? '')
  if (!isValidDateKey(date) || !validDateKeys(now).has(date))
    return fail(400, 'date out of range')
  // Deep Cuts has a first day: nothing was drawn before it.
  if (isDeepBoard(board) && date < DEEP_START_DATE_KEY)
    return fail(400, 'date out of range')
  const marks = body?.marks
  if (
    typeof marks !== 'string' ||
    !new RegExp(`^[0-4]{${QUESTIONS}}$`).test(marks)
  )
    return fail(400, 'invalid marks')
  // The score must be exactly what the marks add up to.
  if (body?.score !== scoreForMarks(marks)) return fail(400, 'invalid score')
  return {
    ok: true,
    value: {
      token: body.token,
      board,
      date,
      marks,
      score: body.score,
      guesses: validateGuesses(body?.guesses, marks),
    },
  }
}

export function validateBoardQuery(body) {
  const board = String(body?.board ?? '')
  if (!isBoard(board)) return fail(400, 'unknown board')
  const date = String(body?.date ?? '')
  if (!isValidDateKey(date)) return fail(400, 'invalid date')
  const token = isValidToken(body?.token) ? body.token : null
  return { ok: true, value: { board, date, token } }
}

/** `/player`: a row of a day's board — the board, the day, the row's id. */
export function validatePlayerQuery(body) {
  const board = body?.board
  if (!isBoard(board)) return fail(400, 'unknown board')
  const date = body?.date
  if (!isValidDateKey(date)) return fail(400, 'invalid date')
  const id = body?.id
  if (!Number.isSafeInteger(id) || id < 1) return fail(400, 'invalid player')
  return { ok: true, value: { board, date, id } }
}

/** `/boards`: a game (never a filtered board) and a day. */
export function validateBoardsQuery(body) {
  const mode = body?.mode
  if (typeof mode !== 'string' || !BOARDS.has(mode))
    return fail(400, 'unknown game')
  const date = body?.date
  if (!isValidDateKey(date)) return fail(400, 'invalid date')
  return { ok: true, value: { mode, date } }
}

/**
 * The genres a player can tick, in the order they are stored. Mirrors GENRES
 * in src/lib/filter.ts (worker/api.test.mjs holds the two to each other).
 */
export const GENRE_NAMES = [
  'Pop',
  'Rock',
  'Alternative',
  'Hip-Hop',
  'R&B',
  'Country',
  'Other',
  'Gospel & Worship',
]
/** More entries than any real filter has (21 decades, 8 genres). */
export const MAX_PREFS_ITEMS = 32

/**
 * Music preferences (`Filter` in src/lib/filter.ts) as the account stores
 * them: compact JSON in the one canonical spelling — decades ascending,
 * genres in GENRE_NAMES order, no repeats, every genre written as none —
 * the client's `canonical(sanitize(…))`. Unlike the client's `sanitize`,
 * junk is refused rather than dropped: this is a write to the database.
 * Nothing but the two lists is kept, so the value is at most ~200 bytes.
 */
export function validatePrefs(raw) {
  const bad = fail(400, 'invalid preferences')
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad
  const { decades, genres } = raw
  if (!Array.isArray(decades) || !Array.isArray(genres)) return bad
  if (decades.length > MAX_PREFS_ITEMS || genres.length > MAX_PREFS_ITEMS)
    return bad
  if (
    !decades.every(
      (d) => Number.isInteger(d) && d % 10 === 0 && d >= 1900 && d <= 2100,
    )
  )
    return bad
  if (!genres.every((g) => GENRE_NAMES.includes(g))) return bad
  const kept = GENRE_NAMES.filter((g) => genres.includes(g))
  return {
    ok: true,
    value: JSON.stringify({
      decades: [...new Set(decades)].sort((a, b) => a - b),
      genres: kept.length === GENRE_NAMES.length ? [] : kept,
    }),
  }
}

/**
 * Words a display name or username may not contain (matched on the letters
 * only, so "f.u.c.k" and "FUCK" are caught). Deliberately short, and free of
 * short fragments that sit inside real names (Hancock, Dickinson, "Spicy"):
 * this stops the obvious, it is not a moderation system (an admin can rename by hand —
 * docs/OPERATIONS.md).
 */
const BLOCKED = [
  'fuck',
  'shit',
  'cunt',
  'nigg',
  'faggot',
  'bitch',
  'whore',
  'slut',
  'rapist',
  'nazi',
  'hitler',
  'kike',
  'porn',
  'pussy',
]
/** Digits and symbols commonly swapped in for letters. */
const LEET = {
  0: 'o',
  1: 'i',
  3: 'e',
  4: 'a',
  5: 's',
  7: 't',
  '@': 'a',
  $: 's',
  '!': 'i',
}

export function isClean(text) {
  // Fold compatibility forms (fullwidth letters) and accents, undo leetspeak,
  // then match on the bare letters. Names are Latin-script only (see
  // validateName), so lookalike letters from other scripts never get here.
  const letters = text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[0134578@$!]/g, (c) => LEET[c])
    .replace(/[^a-z]/g, '')
  return !BLOCKED.some((w) => letters.includes(w))
}

/**
 * Display name: 2–20 chars of Latin letters (accents allowed), digits, space
 * and _ . - '. NFKC first, so fullwidth and other compatibility forms become
 * plain characters; Latin-only, so a Cyrillic or Greek lookalike cannot
 * impersonate another player or slip a blocked word past the filter.
 */
export function validateName(raw) {
  if (typeof raw !== 'string') return fail(400, 'invalid name')
  const name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim()
  if (name.length < 2 || name.length > 20)
    return fail(400, 'name must be 2 to 20 characters')
  if (!/^[\p{Script=Latin}0-9 _.'-]+$/u.test(name))
    return fail(400, "name can use letters, numbers, spaces and _ . - '")
  if (!isClean(name)) return fail(400, 'pick a different name')
  return { ok: true, value: name }
}

/** Username: 3–20 of a-z 0-9 _ (stored lowercased). */
export function validateUsername(raw) {
  if (typeof raw !== 'string') return fail(400, 'invalid username')
  const username = raw.trim().toLowerCase()
  if (!/^[a-z0-9_]{3,20}$/.test(username))
    return fail(400, 'username must be 3 to 20 letters, numbers or _')
  if (!isClean(username)) return fail(400, 'pick a different username')
  return { ok: true, value: username }
}

/** The client-derived password key: 64 hex chars (PBKDF2-SHA256 output). */
export function isValidPass(p) {
  return typeof p === 'string' && /^[0-9a-f]{64}$/.test(p)
}

// ---- Crypto -------------------------------------------------------------------

const hex = (buf) =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  )

export async function sha256Hex(text) {
  return hex(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
  )
}
export function randomHex(bytes) {
  const b = new Uint8Array(bytes)
  crypto.getRandomValues(b)
  return hex(b)
}

/**
 * Passwords use a SPLIT KDF: the browser stretches the password (PBKDF2,
 * 150k iterations, salted with the username) and sends only that derived key;
 * the server stretches it again with a random per-account salt before
 * storing. The plaintext password never leaves the device, the expensive
 * part runs on the client (Workers Free = ~10 ms CPU), and the stored hash is
 * not directly replayable as a login.
 */
export async function hashPass(pass, saltHex) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(pass),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: enc.encode(saltHex),
      iterations: SERVER_KDF_ITERATIONS,
    },
    key,
    256,
  )
  return hex(bits)
}

/** Constant-time comparison of two equal-length hex strings. */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length)
    return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

// ---- Players + tokens ---------------------------------------------------------

/** The player row for a bearer token, or null. */
export async function playerForToken(db, token) {
  const row = await db
    .prepare(
      `SELECT p.id, p.name, p.username FROM tokens t
       JOIN players p ON p.id = t.player_id WHERE t.token_hash = ?1`,
    )
    .bind(await sha256Hex(token))
    .first()
  return row ?? null
}

/** Like playerForToken, but creates an anonymous player on first sight. */
export async function ensurePlayer(db, token, now) {
  const existing = await playerForToken(db, token)
  if (existing) return existing
  const tokenHash = await sha256Hex(token)
  const created = await db
    .prepare(
      `INSERT INTO players (name, created_at) VALUES ('', ?1) RETURNING id`,
    )
    .bind(now)
    .first()
  // Two first requests can race; the loser's INSERT is ignored and its
  // orphan player row is harmless (no token points at it).
  await db
    .prepare(
      `INSERT OR IGNORE INTO tokens (token_hash, player_id, created_at) VALUES (?1, ?2, ?3)`,
    )
    .bind(tokenHash, created.id, now)
    .run()
  return playerForToken(db, token)
}

export async function renamePlayer(db, playerId, name) {
  await db
    .prepare(`UPDATE players SET name = ?1 WHERE id = ?2`)
    .bind(name, playerId)
    .run()
}

/**
 * Save an ACCOUNT's music preferences (`json` from validatePrefs). False when
 * the player is not an account: an anonymous device keeps its own.
 */
export async function savePrefs(db, playerId, json) {
  const res = await db
    .prepare(
      `UPDATE players SET prefs = ?1 WHERE id = ?2 AND username IS NOT NULL`,
    )
    .bind(json, playerId)
    .run()
  return (res?.meta?.changes ?? 0) === 1
}

/**
 * An account's saved music preferences, or null when it has none. Read on
 * its own (not in playerForToken) and never thrown from: `/me` must keep
 * answering on a database that has not had migration 0002 yet. Whatever is
 * stored goes back through validatePrefs, so only a real filter is served.
 */
export async function readPrefs(db, playerId) {
  if (playerId == null) return null
  try {
    const row = await db
      .prepare(
        `SELECT prefs FROM players WHERE id = ?1 AND username IS NOT NULL`,
      )
      .bind(playerId)
      .first()
    if (typeof row?.prefs !== 'string') return null
    const v = validatePrefs(JSON.parse(row.prefs))
    return v.ok ? JSON.parse(v.value) : null
  } catch (e) {
    console.warn('prefs read failed', { error: String(e) })
    return null
  }
}

/**
 * Turn the token's player into an account. Returns `{ ok }` or a 409 when the
 * player already has one or the username is taken (the UNIQUE index decides
 * races). An empty display name defaults to the username.
 */
export async function registerAccount(db, player, username, pass) {
  if (player.username) return fail(409, 'this device is already signed in')
  const taken = await db
    .prepare(`SELECT 1 AS x FROM players WHERE username = ?1`)
    .bind(username)
    .first()
  if (taken) return fail(409, 'that username is taken')
  const salt = randomHex(16)
  const hash = await hashPass(pass, salt)
  const name = player.name || username
  let changed
  try {
    const res = await db
      .prepare(
        `UPDATE players SET username = ?1, pass_salt = ?2, pass_hash = ?3, name = ?4
         WHERE id = ?5 AND username IS NULL`,
      )
      .bind(username, salt, hash, name, player.id)
      .run()
    changed = res?.meta?.changes ?? 0
  } catch {
    return fail(409, 'that username is taken')
  }
  // 0 rows: a concurrent request registered this player first.
  if (changed !== 1) return fail(409, 'this device is already signed in')
  return { ok: true, value: { name, username } }
}

/** A salt to burn equal work on when the username does not exist. */
const DUMMY_SALT = '00000000000000000000000000000000'

/**
 * Verify a login and mint a fresh token for this device. The same error and
 * the same amount of hashing whether the username exists or not.
 */
export async function loginAccount(db, username, pass, now, deviceToken) {
  const row = await db
    .prepare(
      `SELECT id, name, username, pass_salt, pass_hash FROM players WHERE username = ?1`,
    )
    .bind(username)
    .first()
  const hash = await hashPass(pass, row?.pass_salt ?? DUMMY_SALT)
  if (!row || !safeEqual(hash, row.pass_hash))
    return fail(401, 'wrong username or password')
  // What this device did before signing in becomes the account's.
  await adoptAnonymous(db, deviceToken, row.id, now)
  const token = randomHex(24)
  await db
    .prepare(
      `INSERT INTO tokens (token_hash, player_id, created_at) VALUES (?1, ?2, ?3)`,
    )
    .bind(await sha256Hex(token), row.id, now)
    .run()
  // Keep only the newest few device sessions per account.
  await db
    .prepare(
      `DELETE FROM tokens WHERE player_id = ?1 AND token_hash NOT IN (
         SELECT token_hash FROM tokens WHERE player_id = ?1
         ORDER BY created_at DESC, token_hash LIMIT ?2)`,
    )
    .bind(row.id, MAX_TOKENS_PER_ACCOUNT)
    .run()
  return { ok: true, value: { token, name: row.name, username: row.username } }
}

/**
 * Two streak rows for the same board, as one. The later last-played day
 * decides the count (same day: the larger); when the two days are
 * consecutive the run is unbroken, so it is at least the earlier count + 1.
 */
export function mergeStreaks(a, b) {
  if (!a) return b
  if (!b) return a
  const [older, newer] =
    a.last_played_date <= b.last_played_date ? [a, b] : [b, a]
  let current
  if (older.last_played_date === newer.last_played_date)
    current = Math.max(older.current, newer.current)
  else if (previousDateKey(newer.last_played_date) === older.last_played_date)
    current = Math.max(newer.current, older.current + 1)
  else current = newer.current
  return {
    current,
    best: Math.max(a.best, b.best, current),
    last_played_date: newer.last_played_date,
  }
}

/**
 * Fold the ANONYMOUS player behind `deviceToken` into account `accountId`:
 * its results move over (where the account already has one for that board
 * and day, the account's stands), its streaks are merged, and the anonymous
 * player and its tokens are deleted — so signing in after playing leaves one
 * row on the leaderboard, not an "Anonymous" twin. Holding the token is the
 * proof of owning that anonymous identity. Does nothing for a bad or unknown
 * token, or one that belongs to an account (accounts are never merged).
 */
export async function adoptAnonymous(db, deviceToken, accountId, now) {
  if (!isValidToken(deviceToken)) return false
  const from = await playerForToken(db, deviceToken)
  if (!from || from.username || from.id === accountId) return false
  await db
    .prepare(
      `INSERT OR IGNORE INTO scores (board, date, player_id, score, marks, created_at, guesses)
       SELECT board, date, ?2, score, marks, created_at, guesses FROM scores WHERE player_id = ?1`,
    )
    .bind(from.id, accountId)
    .run()
  const streaks = (id) =>
    db
      .prepare(
        `SELECT board, current, best, last_played_date FROM streaks WHERE player_id = ?1`,
      )
      .bind(id)
      .all()
  const theirs = (await streaks(from.id)).results ?? []
  const mine = new Map(
    ((await streaks(accountId)).results ?? []).map((r) => [r.board, r]),
  )
  for (const row of theirs) {
    const next = mergeStreaks(mine.get(row.board), row)
    await db
      .prepare(
        `INSERT INTO streaks (board, player_id, current, best, last_played_date, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(board, player_id) DO UPDATE SET
           current = excluded.current, best = excluded.best,
           last_played_date = excluded.last_played_date, updated_at = excluded.updated_at`,
      )
      .bind(
        row.board,
        accountId,
        next.current,
        next.best,
        next.last_played_date,
        now,
      )
      .run()
  }
  // Still-anonymous only: if the same device registered this player as an
  // account in the meantime, nothing of it is deleted. (A score posted with
  // the old token in this instant would be lost — acceptable for a game.)
  // Asked as "is THIS player anonymous?" (one read by id): `player_id IN
  // (SELECT id … WHERE username IS NULL)` made SQLite list every anonymous
  // player first, three times per sign-in.
  for (const table of ['scores', 'streaks', 'tokens'])
    await db
      .prepare(
        `DELETE FROM ${table} WHERE player_id = ?1
           AND EXISTS (SELECT 1 FROM players p WHERE p.id = ?1 AND p.username IS NULL)`,
      )
      .bind(from.id)
      .run()
  await db
    .prepare(`DELETE FROM players WHERE id = ?1 AND username IS NULL`)
    .bind(from.id)
    .run()
  return true
}

/**
 * Sign this device out of an ACCOUNT (anonymous tokens are left alone). The
 * account check is one read by id, not a list of every account.
 */
export async function logoutToken(db, token) {
  await db
    .prepare(
      `DELETE FROM tokens WHERE token_hash = ?1 AND EXISTS (
         SELECT 1 FROM players p WHERE p.id = tokens.player_id AND p.username IS NOT NULL)`,
    )
    .bind(await sha256Hex(token))
    .run()
}

// ---- Scores + streaks ---------------------------------------------------------

/**
 * D1 bills rows READ (docs/OPERATIONS.md §D1 read budget), and counting a
 * day's scores reads one row per player. So a board's size and a result's
 * rank come from `score_tally` (migration 0006): how many results a board
 * has at each score that day — at most 21 rows, kept exact by triggers on
 * `scores`. The size is their sum; a rank is one more than the sum of those
 * above the score.
 */
const TALLY_OF_BOARD = `FROM score_tally WHERE date = ?2 AND board = ?1`
const OWN_SCORE = `SELECT score FROM scores WHERE board = ?1 AND date = ?2 AND player_id = ?3`
export const STANDING_SQL = `SELECT
  (${OWN_SCORE}) AS score,
  (SELECT COALESCE(SUM(n), 0) ${TALLY_OF_BOARD} AND score > (${OWN_SCORE})) AS better,
  (SELECT COALESCE(SUM(n), 0) ${TALLY_OF_BOARD}) AS total`
export const BOARD_TOTAL_SQL = `SELECT COALESCE(SUM(n), 0) AS total ${TALLY_OF_BOARD}`
/** One day's boards of one game: `<game>` itself and whatever starts `<game>~`. */
export const BOARDS_SQL = `SELECT board, SUM(n) AS total FROM score_tally
  WHERE date = ?4 AND board >= ?1 AND board < ?3 AND (board = ?1 OR board >= ?2)
  GROUP BY board ORDER BY total DESC, board ASC LIMIT ?5`

/**
 * The same three answers counted from `scores`, as they were before the
 * tally: one row read per player on the board (per result of the day, for
 * the boards). Only for a database that has not had migration 0006 —
 * `withTally` falls back to them, so a worker deployed first still answers.
 */
const STANDING_SQL_COUNTED = `SELECT
  (${OWN_SCORE}) AS score,
  (SELECT COUNT(*) FROM scores WHERE board = ?1 AND date = ?2 AND score > (${OWN_SCORE})) AS better,
  (SELECT COUNT(*) FROM scores WHERE board = ?1 AND date = ?2) AS total`
const BOARD_TOTAL_SQL_COUNTED = `SELECT COUNT(*) AS total FROM scores WHERE board = ?1 AND date = ?2`
const BOARDS_SQL_COUNTED = `SELECT board, COUNT(*) AS total FROM scores
  WHERE date = ?4 AND (board = ?1 OR (board >= ?2 AND board < ?3))
  GROUP BY board ORDER BY total DESC, board ASC LIMIT ?5`

const tallyMissing = (e) => /no such table: score_tally/.test(String(e))

/**
 * Run `query(true)` — the statements that read the tally — and, on a
 * database without that table, `query(false)`: the counted ones. Any other
 * failure is the caller's.
 */
async function withTally(query) {
  try {
    return await query(true)
  } catch (e) {
    if (!tallyMissing(e)) throw e
    console.warn('score_tally missing: run migration 0006', {
      error: String(e),
    })
    return query(false)
  }
}

/**
 * Store the player's result for (board, date) — the FIRST one stands — and
 * return the standing of whatever is stored. Ties share a rank.
 *
 * `guesses` (JSON from validateGuesses, or null) are kept beside the result
 * they belong to: written once, on a row that has none and whose marks are
 * the ones sent. So a result from before guesses were kept gains them when
 * its device sends it again, and nothing ever replaces a row's guesses.
 *
 * The standing reads the player's own row by key and the board's tally
 * (STANDING_SQL) — never the day's scores, however many played.
 */
export async function submitAndRank(
  db,
  { board, date, score, marks, guesses = null },
  playerId,
  now,
) {
  const results = await withTally((tally) => {
    const insert = db
      .prepare(
        `INSERT OR IGNORE INTO scores (board, date, player_id, score, marks, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      )
      .bind(board, date, playerId, score, marks, now)
    const standing = db
      .prepare(tally ? STANDING_SQL : STANDING_SQL_COUNTED)
      .bind(board, date, playerId)
    const keep = db
      .prepare(
        `UPDATE scores SET guesses = ?4 WHERE board = ?1 AND date = ?2
           AND player_id = ?3 AND guesses IS NULL AND marks = ?5`,
      )
      .bind(board, date, playerId, guesses, marks)
    return db.batch(
      guesses === null ? [insert, standing] : [insert, keep, standing],
    )
  })
  const row = results.at(-1).results[0]
  return {
    score: Number(row.score),
    rank: Number(row.better) + 1,
    total: Number(row.total),
  }
}

/** Same-day replay keeps the count, the next day adds one, a gap restarts. */
export function advanceStreak(prev, dateKey) {
  if (prev && dateKey < prev.last_played_date)
    return {
      current: prev.current,
      best: prev.best,
      last_played_date: prev.last_played_date,
    }
  let current
  if (!prev) current = 1
  else if (prev.last_played_date === dateKey) current = prev.current
  else if (prev.last_played_date === previousDateKey(dateKey))
    current = prev.current + 1
  else current = 1
  return {
    current,
    best: Math.max(prev?.best ?? 0, current),
    last_played_date: dateKey,
  }
}

export async function updateStreak(db, { board, date }, playerId, now) {
  const prev = await db
    .prepare(
      `SELECT current, best, last_played_date FROM streaks WHERE board = ?1 AND player_id = ?2`,
    )
    .bind(board, playerId)
    .first()
  const next = advanceStreak(prev, date)
  await db
    .prepare(
      `INSERT INTO streaks (board, player_id, current, best, last_played_date, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(board, player_id) DO UPDATE SET
         current = excluded.current, best = excluded.best,
         last_played_date = excluded.last_played_date, updated_at = excluded.updated_at`,
    )
    .bind(board, playerId, next.current, next.best, next.last_played_date, now)
    .run()
  return { current: next.current, best: next.best }
}

/**
 * The day's board: top TOP_LIMIT by score (earlier finisher first on ties)
 * with display names and each player's current streak (shown only on the
 * latest day they played — an older day's board shows 0, since streak history
 * is not kept), plus the caller's own row when they are outside the top. Never exposes
 * usernames or tokens. A row's `id` is its player's row number, which is
 * what that player's stats are asked for with (`readPlayer`).
 *
 * A row also carries its player's `guesses` (see validateGuesses) where it
 * has them — but they name the day's answers, so only for a caller with a
 * result of their own on this board that day, or once that day is over
 * everywhere (`dayIsOver`). Otherwise no row has any and the board says
 * `locked: true`.
 */
export async function readBoard(
  db,
  board,
  date,
  playerId = null,
  now = new Date(),
) {
  const cols = `p.name AS name, s.score AS score, s.marks AS marks, s.player_id AS pid,
    s.guesses AS guesses,
    CASE WHEN st.last_played_date = s.date THEN st.current ELSE 0 END AS streak`
  const from = `FROM scores s JOIN players p ON p.id = s.player_id
    LEFT JOIN streaks st ON st.board = s.board AND st.player_id = s.player_id`
  const [topRes, countRes, mineRes] = await withTally((tally) => {
    // Walks the (board, date, score, created_at) index from the top and
    // stops after TOP_LIMIT rows: the same cost on a board of any size.
    const top = db
      .prepare(
        `SELECT ${cols} ${from} WHERE s.board = ?1 AND s.date = ?2
         ORDER BY s.score DESC, s.created_at ASC, s.player_id ASC LIMIT ?3`,
      )
      .bind(board, date, TOP_LIMIT)
    const count = db
      .prepare(tally ? BOARD_TOTAL_SQL : BOARD_TOTAL_SQL_COUNTED)
      .bind(board, date)
    const mine = db
      .prepare(
        `SELECT ${cols} ${from} WHERE s.board = ?1 AND s.date = ?2 AND s.player_id = ?3`,
      )
      .bind(board, date, playerId ?? -1)
    return db.batch([top, count, mine])
  })
  const own = mineRes.results[0]
  const open = !!own || dayIsOver(date, now)
  const shape = (r) => {
    const guesses = open ? storedGuesses(r) : null
    return {
      id: r.pid,
      name: r.name || 'Anonymous',
      score: Number(r.score),
      marks: r.marks,
      streak: Number(r.streak) || 0,
      ...(guesses ? { guesses } : {}),
      ...(playerId != null && r.pid === playerId ? { you: true } : {}),
    }
  }
  const entries = topRes.results.map(shape)
  if (own && !entries.some((e) => e.you)) entries.push(shape(own))
  return {
    total: Number(countRes.results[0].total) || 0,
    entries,
    ...(open ? {} : { locked: true }),
  }
}

/**
 * Is puzzle day `date` over for every player? It is each player's LOCAL day,
 * and the last place on Earth (UTC−12) leaves it at noon UTC the day after:
 * so, from the UTC day after that one.
 */
export function dayIsOver(date, now) {
  return date < previousDateKey(utcDateKey(now))
}

/** A score row's guesses, re-checked against its marks; null for none. */
function storedGuesses(row) {
  if (typeof row.guesses !== 'string') return null
  try {
    const raw = JSON.parse(row.guesses)
    return validateGuesses(raw, row.marks) === null ? null : raw
  } catch {
    return null
  }
}

/**
 * Every board of one game with at least one result that day, and how many
 * players each has: the game's own (`clip`), one per music filter
 * (`clip~d1980~grock`) and its Deep Cuts boards (`clip~deep`,
 * `clip~deep~d1980~grock`). Most players first, ties by id, at most
 * BOARDS_LIMIT.
 *
 * Reads the tally of that game's boards that day (`score_tally`, migration
 * 0006): the game's own board, and the ids from `clip~` up to (not
 * including) `clip\x7f`, i.e. everything that starts `clip~` — at most 21
 * rows a board, so the cost follows how many boards were played, not how
 * many players played them or how many days are kept. (On a database without
 * that table the answer is the same, counted from that day's scores through
 * the (date, board) index of migration 0003.) Ids that are not
 * boards (`isBoard`) are dropped rather than echoed. Counts only: no names,
 * ids or tokens.
 */
export async function listBoards(db, mode, date) {
  const res = await withTally((tally) =>
    db
      .prepare(tally ? BOARDS_SQL : BOARDS_SQL_COUNTED)
      .bind(mode, mode + '~', mode + '\x7f', date, BOARDS_LIMIT)
      .all(),
  )
  return (res.results ?? [])
    .filter((r) => isBoard(r.board))
    .map((r) => ({ board: r.board, total: Number(r.total) || 0 }))
}

/**
 * A player's stats, for anyone looking at a board they are on: the display
 * name, every streak, and the results still kept (board, day and marks —
 * never guesses, so nothing here names an answer), newest first and at most
 * `limit`. The client counts them (`serverStats` in src/lib/stats.ts).
 *
 * Asked for by a row of a board — `id` is that row's — and null unless that
 * player has a result on that board that day: what is served is about
 * someone already listed there, and the ids of players who are on no board
 * open nothing. Never a username or a token.
 *
 * Reads the player's rows through the (player_id, date) index of migration
 * 0005; without it the answer is the same, read by walking the table.
 */
export async function readPlayer(
  db,
  board,
  date,
  id,
  limit = PLAYER_SCORES_LIMIT,
) {
  const listed = await db
    .prepare(
      `SELECT p.name AS name FROM scores s JOIN players p ON p.id = s.player_id
       WHERE s.board = ?1 AND s.date = ?2 AND s.player_id = ?3`,
    )
    .bind(board, date, id)
    .first()
  if (!listed) return null
  const streaks = db
    .prepare(
      `SELECT board, current, best, last_played_date AS last FROM streaks
       WHERE player_id = ?1 ORDER BY board`,
    )
    .bind(id)
  const scores = db
    .prepare(
      `SELECT board, date, marks FROM scores WHERE player_id = ?1
       ORDER BY date DESC, board ASC LIMIT ?2`,
    )
    .bind(id, limit)
  const [st, sc] = await db.batch([streaks, scores])
  return {
    name: listed.name || 'Anonymous',
    streaks: st.results.map((r) => ({
      board: r.board,
      current: Number(r.current),
      best: Number(r.best),
      last: r.last,
    })),
    scores: sc.results.map((r) => ({
      board: r.board,
      date: r.date,
      marks: r.marks,
    })),
  }
}

/**
 * What another device needs to pick up where this player left off: every
 * streak, and the results still inside the submission window (so "today",
 * whatever the device's time zone). Only ever the caller's own rows.
 */
export async function readProgress(db, playerId, now) {
  if (playerId == null) return { streaks: [], scores: [] }
  const since = [...validDateKeys(now)].sort()[0]
  const streaks = db
    .prepare(
      `SELECT board, current, best, last_played_date AS last FROM streaks
       WHERE player_id = ?1 ORDER BY board`,
    )
    .bind(playerId)
  const scores = db
    .prepare(
      `SELECT board, date, score, marks FROM scores
       WHERE player_id = ?1 AND date >= ?2 ORDER BY date, board`,
    )
    .bind(playerId, since)
  const [st, sc] = await db.batch([streaks, scores])
  return {
    streaks: st.results.map((r) => ({
      board: r.board,
      current: Number(r.current),
      best: Number(r.best),
      last: r.last,
    })),
    scores: sc.results.map((r) => ({
      board: r.board,
      date: r.date,
      score: Number(r.score),
      marks: r.marks,
    })),
  }
}

/**
 * Delete every result from before `cutoff`. Their tally goes first, so the
 * trigger that follows each deleted score finds nothing left to adjust.
 */
export async function pruneOldScores(db, cutoff) {
  try {
    await db
      .prepare(`DELETE FROM score_tally WHERE date < ?1`)
      .bind(cutoff)
      .run()
  } catch (e) {
    if (!tallyMissing(e)) throw e
  }
  const res = await db
    .prepare(`DELETE FROM scores WHERE date < ?1`)
    .bind(cutoff)
    .run()
  return res?.meta?.changes ?? 0
}

/** How long an anonymous player who never finished a daily is kept. */
export const ORPHAN_DAYS = 30

/**
 * Delete anonymous players (and their tokens) created before `cutoffMs` that
 * have no score and no streak — every first /score or /name from a new token
 * creates a row, so without this the table only grows. Accounts are never
 * touched. A pruned device simply gets a new row on its next write.
 */
export async function pruneOrphanPlayers(db, cutoffMs) {
  const orphans = `SELECT id FROM players WHERE username IS NULL AND created_at < ?1
    AND id NOT IN (SELECT player_id FROM scores)
    AND id NOT IN (SELECT player_id FROM streaks)`
  await db
    .prepare(`DELETE FROM tokens WHERE player_id IN (${orphans})`)
    .bind(cutoffMs)
    .run()
  const res = await db
    .prepare(
      `DELETE FROM players WHERE username IS NULL AND created_at < ?1
        AND id NOT IN (SELECT player_id FROM scores)
        AND id NOT IN (SELECT player_id FROM streaks)`,
    )
    .bind(cutoffMs)
    .run()
  return res?.meta?.changes ?? 0
}

/** Run the retention prune at most once per UTC day (meta.last_prune). */
export async function pruneIfDue(db, now) {
  const today = utcDateKey(now)
  const row = await db
    .prepare(`SELECT value FROM meta WHERE key = 'last_prune'`)
    .first()
  if (row?.value === today) return null
  const removed = await pruneOldScores(db, cutoffDateKey(now))
  await pruneOrphanPlayers(db, now.getTime() - ORPHAN_DAYS * 86_400_000)
  await db
    .prepare(
      `INSERT INTO meta (key, value, updated_at) VALUES ('last_prune', ?1, ?2)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(today, now.getTime())
    .run()
  return removed
}
