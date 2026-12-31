# smt-api — SpicyMusicTrivia's API worker

Leaderboard, display names and optional accounts. Design and trust model:
[docs/PLAN.md §API](../docs/PLAN.md). Deploy and admin:
[docs/OPERATIONS.md §API worker](../docs/OPERATIONS.md).

| File            | What                                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------- |
| `api.mjs`       | Entry: routing, rate limits, origin check. Exports only `default`.                                              |
| `api-lib.mjs`   | Validation, crypto, all SQL. Unit-tested.                                                                       |
| `bug-lib.mjs`   | Bug report or album request → GitHub issue: defanging, caps, the GitHub call.                                   |
| `api.test.mjs`  | Tests against real SQLite (`node:sqlite`) with the real migrations.                                             |
| `bug.test.mjs`  | Tests for `/bug` (GitHub is stubbed).                                                                           |
| `migrations/`   | D1 schema. Numbered; never edit one that has been applied remotely.                                             |
| `wrangler.toml` | Bindings: `DB`, `RATE_LIMITER`, `LOGIN_LIMITER`, `BUG_LIMITER`, `ALLOWED_ORIGIN`, `GH_REPO`; secret `GH_TOKEN`. |

Local:

```bash
npm run worker:migrate:local
npm run worker:dev        # http://localhost:8787
```

All routes are `POST` with JSON:

| Route       | Body                                         | Returns                                      |
| ----------- | -------------------------------------------- | -------------------------------------------- |
| `/score`    | `token, board, date, score, marks, guesses?` | `rank, total, score, streak`                 |
| `/board`    | `board, date, token?`                        | `total, entries[], locked?`                  |
| `/boards`   | `mode, date`                                 | `boards[]` of `board, total`                 |
| `/player`   | `board, date, id`                            | `name, streaks[], scores[]`                  |
| `/me`       | `token`                                      | `name, username, prefs, streaks[], scores[]` |
| `/prefs`    | `token, prefs`                               | `prefs` (as stored)                          |
| `/name`     | `token, name`                                | `name, username`                             |
| `/register` | `token, username, pass`                      | `name, username`                             |
| `/login`    | `username, pass, token?`                     | `token, name, username`                      |
| `/logout`   | `token`                                      | —                                            |
| `/bug`      | `message, context, logs`                     | `url` of the GitHub issue                    |

`board` is one of `mix`, `tracks`, `cover`, `clip`, `finish`, `lyric`, `eras`,
`spin`, `whose`, `year`
(`BOARDS` in `api-lib.mjs`, the same ids as `MODES` in `src/types.ts`),
optionally followed by a music filter — `~d` and decades, `~g` and genres,
e.g. `mix~d1980.1990~gpop.rock` — which makes it that filtered daily's own
board. The filter must be in its one canonical spelling (decades ascending,
genres in `GENRE_SLUGS` order, never all eight; `isBoard` in `api-lib.mjs`,
mirroring `src/lib/board.ts`). Or it is a game's **Deep Cuts** board,
`<game>~deep` (`clip~deep`), optionally followed by the same canonical
filter (`clip~deep~d1980~grock`; `~deep` comes first — `mix~d1980~deep` is
not a board). `/score` refuses a Deep Cuts result dated before
`DEEP_START_DATE_KEY` (2026-12-10, the same constant as in
`src/lib/daily.ts`) with `date out of range`. Anything else is a 400.

`guesses` is what the player guessed on the way to the result: five
`{ k, s }`, one per question — `k` its key (`clip:123`), `s` the steps
before it ended, each a wrong guess as entered (at most 80 characters, no
control characters) or `null` for a hint taken. They must fit the marks
(`validateGuesses`); guesses that do not are dropped and the score is taken
without them. They are stored once, beside the result whose marks they were
sent with (`scores.guesses`, migration 0004). `/board` puts them on each
entry **only for a caller whose token has a result on that board that
day**, or for anyone once the day is over everywhere (the second UTC day
after it); otherwise entries carry none and the answer has `locked: true`.

`/boards` takes a `mode` — a bare game id, never a filtered board — and lists
every board of that game with at least one result that day (its Deep Cuts
boards, `<game>~deep` and `<game>~deep~d…~g…`, among them) and how many
players it has: most players first, ties by id, at most 100. Counts only.

`/player` is the stats of one player on a board: `id` is the `id` of an
entry in `/board`'s answer for that `board` and `date` (every entry carries
one). It returns the display name, every streak (`board, current, best,
last`) and the results still kept (`board, date, marks`), newest first, at
most 1,500 — for a player **with a result on that board that day**, and a
404 for anyone else. No token, no guesses, never a username. Migration
`0005_scores_by_player.sql` adds the `(player_id, date)` index it reads
through; it answers the same without it.

`prefs` is the player's music preferences, `{ decades: number[], genres:
string[] }` — decades 1900–2100 in tens, genres from `GENRE_NAMES` (the
client's `GENRES`). `/prefs` saves them for an **account** only (a token that
is anonymous or unknown gets a 403), stored canonically (decades ascending,
genres in `GENRE_NAMES` order, no repeats, all eight written as none) in
`players.prefs` (migration `0002_prefs.sql`). Anything that is not exactly
such a filter is a 400. `/me` returns them, or `null` when the account has
never saved any (always `null` for an anonymous player).

`pass` is the client-derived key (64 hex chars), never the password.

`/login`'s optional `token` is the device's current token: if it belongs to an
anonymous player, that player's results and streaks are folded into the
account and the anonymous player is deleted.

## Rows read

D1 bills rows read, and the free plan's daily 5 million are shared by every
game on the account (docs/OPERATIONS.md §D1 read budget). Every statement on
a request path reads by key: a board's size and a result's rank come from
`score_tally` (migration `0006_read_budget.sql`: results per board, day and
score, kept exact by triggers on `scores`), never from counting the day's
scores; a player's streaks from the `streaks_player` index. Never write
`INSERT OR REPLACE INTO scores` (the tally would not see the replaced row).
The "D1 read budget" tests in `api.test.mjs` run every request-path
statement through `EXPLAIN QUERY PLAN` and fail on a table scan — a new
query has to pass them. Without migration 0006 the worker counts the old
way (same answers, more rows read).
