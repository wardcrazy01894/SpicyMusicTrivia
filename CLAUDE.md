# SpicyMusicTrivia — working agreement

A daily music trivia game: name the album from its track list, the artist
from a pixelated cover, the song from a short clip, and finish the lyric.
See `docs/PLAN.md` for rules and architecture, `docs/DATA.md` for the
catalogue, `docs/OPERATIONS.md` for deploy. This file is the contract for how
changes get made.

## Branch & PR workflow

- **All changes land via a Pull Request — never push directly to `main`.**
- Every PR runs these CI checks (required, strict, enforced for admins):
  - **build / typecheck / lint** — `npm ci`, `tsc` (app + worker), `eslint`,
    `prettier --check`, `vite build`, then a **deploy rehearsal**: the steps
    `deploy.yml` runs after its build (`scripts/catalog-days.mjs`, the build
    id), on the PR's merged tree. Add a step to the deploy → add it here.
  - **test** — `vitest run` (unit, render, worker SQL, dataset guards). No
    test may pass or fail on how long it took: a time limit is there to
    stop a hang, and is set far above any real run. A test that hits the limit is
    run once more; any other failure is never retried.
  - **secret scan** — gitleaks over the branch history.
- **`main` must stay green.** The required checks are the gate: a tree
  that passed them must pass again when it runs on `main` and in the
  deploy. After every merge, look at BOTH workflows on `main` (`gh run
list --branch main --limit 4`): `ci` as well as `deploy`. A red run on
  `main` is fixed before anything else.
- Squash merge; branches delete on merge. Conversation resolution required.
  0 required approvals (solo repo — CI is the gate). Re-apply or audit with
  `bash scripts/protect-main.sh`.
- Every PR gets an adversarial review before merge (the `adversarial-reviewer`
  agent) — including dependency bumps. Green CI is necessary, not sufficient.

## How we write code — TDD is mandatory

Every behavior change starts with a failing test (`.claude/skills/tdd-cycle`).
Keep logic in pure, DOM-free functions under `src/lib/` (`*.test.ts`, Node
env); React components stay thin (`*.render.test.tsx`, jsdom). Worker logic
lives in `worker/api-lib.mjs` and is tested against real SQLite with the real
migrations. Tests use the synthetic catalogue in `src/test/fixture.ts`, never
real songs. Never mock the unit under test.

## Docs stay current in the same PR

| Change touches…                                                                         | Update / verify                                            |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `src/lib/game.ts` (ladder, points)                                                      | PLAN §Game rules, README table, worker MARK_POINTS         |
| `src/lib/question.ts`, `QuestionCard`, `AnswerInput`, `TrackList`, `ClipPlayer`         | PLAN §Game rules (the stage table)                         |
| `src/lib/lyrics.ts`, `lyricsApi.ts`                                                     | PLAN §Game rules (Lyrics) + DATA §Lyrics                   |
| `src/lib/daily.ts`                                                                      | PLAN §Daily selection (and §Deep Cuts)                     |
| `src/lib/pins.ts`                                                                       | PLAN §A day's catalogue                                    |
| `src/lib/filter.ts`, `FilterPanel.tsx`, the panel in `FreePlay`/`App`                   | PLAN §Free-play filters                                    |
| `src/lib/board.ts`, `lineupFor`/`dailyAvailable`, worker `isBoard`                      | PLAN §Filtered dailies + §Daily selection + §API           |
| `src/lib/storage.ts`, `resume.ts`, `share.ts`, `freeplay.ts`                            | PLAN §Storage                                              |
| `src/lib/stats.ts`, `Stats.tsx`, `allDailies`                                           | PLAN §Stats                                                |
| `PlayerStats.tsx`, `serverStats`, worker `readPlayer` / the `id` on a board row         | PLAN §Stats (Another player's) + §API + `worker/README.md` |
| `src/lib/version.ts`, the version-json plugin                                           | PLAN §Auto-update                                          |
| `src/lib/catalogDay.ts`, `scripts/catalog-days.mjs`, `scripts/lib/catalog-days.mjs`     | PLAN §A day's catalogue + OPERATIONS §Live site            |
| `worker/*`, `src/lib/api.ts`, `sync.ts`, `prefs.ts`, Leaderboard, AccountDialog         | PLAN §API + `worker/README.md` + OPERATIONS                |
| `src/lib/guesses.ts`, worker `validateGuesses` / `readBoard`, the rows in `Leaderboard` | PLAN §API (Guesses) + `worker/README.md`                   |
| `worker/bug-lib.mjs`, `src/lib/report.ts`, BugReport                                    | PLAN §Bug reports + OPERATIONS §Bug reports                |
| `worker/migrations/*`                                                                   | OPERATIONS §API worker (run the migration!)                |
| `scripts/*`, `data/albums.psv`, `data/pins.json`, `public/catalog.json`                 | `docs/DATA.md`; album counts in README                     |
| `src/lib/mash.ts`, `eggs.ts`, `Mash.tsx`                                                | PLAN §Bonus track / §Easter eggs                           |
| `src/types.ts` (`Mode`, `MODES`, labels)                                                | PLAN §The games; worker `BOARDS`                           |
| `.github/workflows/*`, `scripts/protect-main.sh`                                        | OPERATIONS + this file's CI list                           |
| `vite.config.ts` (`base`), `index.html`, `public/manifest.*`                            | OPERATIONS §Custom domain                                  |
| `scripts/og-image*`, `public/og-image.png`, the `og:`/`twitter:` tags in `index.html`   | OPERATIONS §Share image                                    |
| `.github/dependabot.yml`                                                                | OPERATIONS §Dependency updates                             |
| `eslint.config.js`                                                                      | A comment in the config saying why                         |
| `package.json` scripts / engines                                                        | README + this file's command list                          |

The footer's last line is **"A Spicy Al Software Solution"** — a hard
requirement, pinned by `src/App.render.test.tsx`.

## Rules that are easy to break

- **Never commit lyrics, audio or artwork.** The repo holds titles, ids and
  URLs only. `data/raw/` (the build cache, which contains fetched lyrics) is
  gitignored and must stay that way; tests use invented lyrics
  (`FAKE_LYRICS`). This is both a copyright line and what keeps the GitHub
  account in good standing — for the same reason the README carries no
  third-party badges or brand logos, and says in so many words that nothing
  is downloaded.
- **Never change `hashString`, `dateSeed`, `kindPlan`, `MIX_KINDS`, `eraPlan`, `ERAS`, `COOLDOWN_DAYS`,
  `COOLDOWN_SHARE`, the order of `MODES`/`KINDS` or `EPOCH_DATE_KEY`
  casually** — they decide every day's puzzle; changing them re-rolls
  today's game under people mid-play. Golden-value tests pin the hash and
  seed. A change to how days are drawn needs a start date in the future,
  never an edit to days already played.
- **The Mixtape's shuffle decides puzzles too.** Never move
  `MIX_SHUFFLE_START_DATE_KEY` (2026-12-15) back; from that day the Mixtape
  is five of the seven `MIX_KINDS` (a clip always), and before it one of
  each of the five `KINDS` — both rules stay in `kindPlan` for good. The
  Mixtape is drawn first and shares its artists with the day's other
  games, so a change to its plan re-rolls all of them. A new
  kind joins `ALL_KINDS`, never `MIX_KINDS`, unless it comes with a start
  date of its own. What Year?'s windows (`yearWindows`, `YEAR_SPANS`) are
  part of its questions the way the four choices are.
- **The Deep Cuts draw decides puzzles too.** Never move
  `DEEP_START_DATE_KEY` (2026-12-10; the worker holds a copy) back, and from
  that day on treat it, `DEEP_TIERS`, `tierPlan` (one hard slot, two
  medium: `DEEP_HARD_SLOTS`, `DEEP_MEDIUM_SLOTS`), the `~deep` board id and
  the deep cooldown rule like the list above. `selectBoard`'s `preferred` parameter
  must keep defaulting to the easy tier — that default is every official
  and filtered daily.
- **Never rename a mode id** (`mix`, `tracks`, `cover`, `clip`, `finish`,
  `lyric`, `eras`, `spin`, `whose`, `year`): it keys every save, streak and leaderboard row.
  A new game goes at the END of `MODES` (a day's games are drawn in that
  order) and needs the worker redeployed for its board. Board ids are just
  as fixed: `<mode>`, `<mode>~d…~g…` (filtered), `<mode>~deep` (Deep
  Cuts) and `<mode>~deep~d…~g…` (Deep Cuts under a filter: `~deep` first).
- **Filtered dailies are puzzles too, with saves of their own.** A board id
  (`src/lib/board.ts`: `mix~d1980~grock`) keys a filtered daily's save,
  streak and leaderboard, so never change its spelling, a `GENRE_SLUG`, or
  the order of `GENRES`; and `GENRE_OF`, `matches`, `easyUnder` (and an
  album's `D` or `G` tier in the seed, and a song's own `+`/`-` mark), `MIN_FILTERED_ARTISTS`,
  `MIN_FILTERED_WINDOW` and the `spreadArtists` pick order decide those
  boards' lineups the way `kindPlan` decides the official ones.
  `MIN_FILTERED_WINDOW` (a week: nothing repeats within seven days) also
  decides whether a filtered or Deep Cuts daily is offered at all — lower it
  and dailies appear that repeat within days; raise it and players lose the
  daily they were on ("Not enough music"). The worker's `isBoard` /
  `GENRE_SLUGS` must accept exactly what the client writes (a test in
  `worker/api.test.mjs` compares them) — redeploy the worker with any change.
- **The lyric-picking rules are part of the puzzle too.** `pickFinish` /
  `pickOpening` run in every browser; changing them changes which line
  everyone is asked, and may make songs unaskable — rebuild the catalogue in
  the same PR so the `lm` flags match.
- **A day's dailies are fixed at the player's midnight.** A catalogue
  refresh (any change to `public/catalog.json`) can merge at any hour: the
  deploy publishes it for the UTC day after next, and each browser moves to
  it at its own midnight (PLAN §A day's catalogue; `planDays`,
  `pickCatalog`, `LEAD_DAYS`, `LOCK_START` — never shorten the lead or move
  the lock casually; `EARLY` holds the owner's dated exceptions, 2026-12-24's
  so far, and is never added to for a day that has begun where somebody
  plays). From its first day it changes upcoming lineups, as a
  rebuild always has; a game someone has started keeps its own lineup.
  The lock begins at 1:30PM US Eastern on 2026-12-04: that one morning's
  refreshes were let through at once, with the boards already played that
  day held to their questions in `PINNED_LINEUPS` (`src/lib/pins.ts`) —
  which decides puzzles like the list above: never edit a pin whose day has
  been played.
- **Code is not held back.** A change to how days are drawn (`daily.ts`,
  `filter.ts`, `catalog.ts`, …) takes effect the moment it deploys, for the
  day in progress too: merge it overnight US time, or give it a start date.
- **Points live in two places**: `STAGE_POINTS` (client) and `MARK_POINTS`
  (worker). The worker rejects a score that doesn't match its marks.
- Never ship a regex lookbehind — Safari before 16.4 cannot parse the bundle.
- Never set a lint rule to `off` to make an upgrade land; a downgrade needs a
  comment and a follow-up.

## Local commands

```bash
npm install
npm run dev            # http://localhost:5173/
npm run typecheck      # tsc --noEmit (app) + tsconfig.worker.json (worker)
npm run lint
npm test
npm run format         # prettier --write (format:check in CI)
npm run build
npm run build-catalog                      # data pipeline (docs/DATA.md)
npm run seed-from-charts -- --from Y --to Y  # candidate albums from chart lists
                                           # → data/candidates.psv, never the seed
                                           # (--chart alternative|rock: number ones)
npm run og-image                           # re-render public/og-image.png (OPERATIONS §Share image)
npm run worker:dev / worker:migrate:local  # API worker on :8787, local D1
npm run worker:migrate / worker:deploy     # production — by hand, never CI
```

Run `npm run typecheck && npm run lint && npm run format:check && npm test &&
npm run build` before opening a PR, and judge each by its exit code. The
PostToolUse hook formats/lints TS files on edit, but not Markdown, JSON or
`.mjs` — run `npm run format` after editing those.

## Secrets

None in the repo. `VITE_API_ENDPOINT` and `VITE_CF_BEACON_TOKEN` are public by
design (repo Variables in CI, `.env.local` locally). The worker's one secret,
`GH_TOKEN` (fine-grained PAT, Issues read/write, this repo only), lives in
Cloudflare via `wrangler secret put` — never here, nor in `worker/.dev.vars`
(gitignored). The music APIs need no key.

## Git identity

Everything Claude does here is attributed to the `wardcrazy01894` account via
the local Claude Code config (env vars, the `github-wardcrazy` SSH alias, and
`GH_CONFIG_DIR`). Don't run `git config --global user.*` or `gh auth switch`.
