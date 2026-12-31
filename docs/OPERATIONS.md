# Operations

## What runs where, and what it costs

| Piece                      | Where                                    | Cost    |
| -------------------------- | ---------------------------------------- | ------- |
| Site                       | GitHub Pages (public repo)               | $0      |
| CI / deploy                | GitHub Actions (public repo)             | $0      |
| API + database             | Cloudflare Workers Free + D1 Free        | $0      |
| Album data, artwork, clips | iTunes Search API + Apple's CDN (no key) | $0      |
| Lyrics                     | LRCLIB public API (no key)               | $0      |
| Domain (optional)          | none yet — see §Custom domain            | ~$10/yr |

Free-tier headroom: Workers Free allows 100,000 requests/day and D1 Free 5 GB
and 5 million row reads/day — shared by every game on the account (§D1 read
budget); a finished daily is two or three requests. The
music APIs are called by each player's own browser, so there is no shared
quota for the site to exhaust.

## Live site

**https://spicymusictrivia.com/** — `.github/workflows/deploy.yml` builds and
publishes on every push to `main`. The first-day address,
https://wardcrazy01894.github.io/SpicyMusicTrivia/, redirects there.
Pages was enabled once with:

```bash
gh api -X POST repos/wardcrazy01894/SpicyMusicTrivia/pages -f build_type=workflow
```

Repo **Variables** (Settings → Secrets and variables → Actions → Variables),
baked into the bundle at build time:

- `VITE_API_ENDPOINT` — the worker URL. Unset → no leaderboard or accounts.
- `VITE_CF_BEACON_TOKEN` — optional Cloudflare Web Analytics.

After changing a Variable, re-run the deploy workflow (Actions → deploy → Run
workflow).

Open tabs pick up a new deploy by themselves within about five minutes, or
the next time the tab is focused (docs/PLAN.md §Auto-update). To confirm what
is live: `curl https://spicymusictrivia.com/version.json`
should print the short hash of `main`.

**Which catalogue is live on which day.** The deploy also publishes
`catalog-days.json` (docs/PLAN.md §A day's catalogue): a catalogue refresh
is first played on the UTC day after next from its merge (but for the
dated exceptions in `EARLY`, `scripts/lib/catalog-days.mjs`: 2026-12-24's
refreshes, merged before 11PM US Eastern, were played on the 25th), and the
catalogues still in use sit beside it in `catalogs/`. To see what is
scheduled: `curl https://spicymusictrivia.com/catalog-days.json`. The step
needs the repository's full history (`fetch-depth: 0` in the workflow) and
fails the deploy if it cannot work the list out. A deploy re-run on a later
day gives the same dates: they come from when each refresh merged, not from
when the deploy ran. There is no switch to make a refresh live sooner: that
is the point. (The morning of 2026-12-04 was the one time refreshes were
let through at once, by moving `LOCK_START` and pinning what had been
played: PLAN §A day's catalogue.)

**A deploy must not fail where the pull request passed, and neither may
`main`.** The three required checks are the gate (`scripts/protect-main.sh`:
required, the branch up to date, admins included). A tree that passed them
must give the same answer every time it runs again: on `main`, and in the
deploy's own test gate. On 2026-12-04 it twice did not, both times over
how long a test took:

- Two deploys failed at their test gate after PR CI was green. A dataset
  guard that builds every question of the catalogue had grown with it to
  just over its one-minute limit, on a runner that happened to be slower.
  The guard was made cheap again (27 seconds to 4, by looking only at the
  nearest albums for wrong answers) and its limit raised.
- Then a "time budget" was added to catch slow tests on pull requests: a
  test over a tenth of its limit failed. Runners vary by several times
  from one run to the next, so the same tree passed its pull request and
  failed on `main`, three merges in a row. It was removed the same day.

What is left, and the rule behind it:

- **No test passes or fails on how long it took.** A slow test is slow,
  not wrong. A time limit is there only to stop a test that has hung, and
  is set far above any real run: two minutes by default
  (`vite.config.ts`), fifteen for the dataset guards
  (`src/lib/dataset.test.ts`), whose slowest takes about twenty-three
  seconds on a GitHub runner. The jobs' own `timeout-minutes` bound a
  hang (ten in CI, twenty for the deploy's build).
- **CI rehearses the deploy.** After its build, the `build / typecheck /
lint` job runs the steps `deploy.yml` runs after its own
  (`scripts/catalog-days.mjs`, the build-id check) on the PR's merged
  tree. A step added to the deploy belongs in that rehearsal too.
- **After a merge that changes the catalogue, look.** `gh run list
--workflow deploy --limit 1`, then `curl
https://spicymusictrivia.com/version.json` should show `main`'s hash.

## API worker

Deployed **by hand** with wrangler; it never deploys from CI. Live at
**https://smt-api.wardcrazy01894.workers.dev** since 2026-12-03 (the D1
database `smt-api`; its id is in `worker/wrangler.toml`; the repo Variable
`VITE_API_ENDPOINT` points the site at it). How it was brought up:

```bash
npx wrangler d1 create smt-api          # id → worker/wrangler.toml
npm run worker:migrate                  # create the tables (remote)
npm run worker:deploy                   # prints the workers.dev URL
gh variable set VITE_API_ENDPOINT -b "https://smt-api.wardcrazy01894.workers.dev"
```

Afterwards: `npm run worker:deploy` for code changes; `npm run worker:migrate`
**before** deploying code that needs a new migration.

- **Migrations so far:** `0001_init.sql` (the tables) and `0002_prefs.sql`
  (`players.prefs`, the music preferences saved on an account). For 0002 the
  order is: `npm run worker:migrate`, **then** `npm run worker:deploy` — the
  new `/prefs` route writes that column. Until both are done the site works
  as before: the music stays on each device and nothing is shown about it
  (the client treats a worker without `prefs` as "no account preferences";
  `/me` also keeps answering if the worker is deployed first by mistake, but
  `/prefs` then fails with a 503 until the migration is run).
- `ALLOWED_ORIGIN` in `worker/wrangler.toml` must list every origin the site
  is served from. It already lists the github.io origin and
  spicymusictrivia.com.
- A new game's board is a worker code change (`BOARDS`): until the worker is
  redeployed that daily plays normally but shows "The leaderboard is
  unavailable right now." No migration is involved (`board` is free text).
  The same goes for a change to which boards exist — filtered dailies
  (`mix~d1980~grock`, `isBoard`) need a worker deployed since they were
  added, a new genre needs its slug in `GENRE_SLUGS` (as Gospel & Worship,
  `gospel`, did on 2026-12-03), and the **Deep Cuts**
  boards (`clip~deep`, playable from 2026-12-10) need a worker deployed
  since _they_ were added: redeploy it (`npm run worker:deploy`, no
  migration) before that date, or every Deep Cuts result is refused as an
  unknown board. Filtered Deep Cuts boards (`clip~deep~d1980~grock`,
  2026-12-11) need a worker deployed since that day, the same way. Deploy the worker
  **before** (or right after) merging such a change: a result the worker
  refuses is only re-sent while its day is still inside the −2…+1 window.
- Browsing every board of a game (`/boards`, the chips on the leaderboard
  screen) needs a worker deployed since that route was added: run
  `npm run worker:deploy`. Order does not matter — until then the route
  answers 404 and the screen shows only Everyone and the player's own music,
  without player counts. Migration `0003_scores_by_day.sql` adds the index
  that keeps the route cheap (`npm run worker:migrate`); the route works
  without it, reading more rows than it needs to.
- A player's stats (the 📊 on a leaderboard row, `/player`) need a worker
  deployed since that route was added: `npm run worker:deploy`, before or
  after the site change — an older worker's rows carry no `id`, so the site
  shows no 📊. Migration `0005_scores_by_player.sql` adds the index that
  keeps the route cheap (`npm run worker:migrate`, best run first); the route works without
  it, walking the whole `scores` table for each answer.
- Guesses on the leaderboard (a name opens that player's guesses) need
  migration `0004_guesses.sql` (`scores.guesses`) **and** a worker deployed
  since: `npm run worker:migrate`, **then** `npm run worker:deploy`, both
  before the site change merges. The order matters — the new worker reads
  and writes that column on every `/score` and `/board`, so deployed first
  it answers 503 until the migration is run. An older worker with the new
  site is harmless but pointless: it ignores the guesses (and refuses a
  score whose guesses push it past its 2 KB cap; the site sends it again on
  a later visit).
- The read budget (§D1 read budget below) needs migration
  `0006_read_budget.sql` (the `score_tally` table, its triggers, and the
  `streaks_player` index): `npm run worker:migrate`, **then**
  `npm run worker:deploy`. Run the migration first: from that moment the
  triggers keep the tally, and the worker deployed before it is unaffected.
  A worker deployed first by mistake still answers — it counts the scores
  the old way and logs `score_tally missing: run migration 0006` — it just
  does not save any reads until the migration is run.
  **After migrating, and before deploying, check it took** — a table that
  exists without its backfill or triggers does not trip the fallback, it
  just reports wrong totals. This must return `3, 1, 0, 0`:

  ```bash
  npx wrangler d1 execute smt-api --remote -c worker/wrangler.toml --command \
    "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' AND name LIKE 'scores_tally_%') AS triggers, (SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='streaks_player') AS idx, (SELECT COUNT(*) FROM (SELECT date,board,score,COUNT(*) AS n FROM scores GROUP BY date,board,score EXCEPT SELECT date,board,score,n FROM score_tally)) AS missing, (SELECT COUNT(*) FROM (SELECT date,board,score,n FROM score_tally EXCEPT SELECT date,board,score,COUNT(*) FROM scores GROUP BY date,board,score)) AS extra"
  ```

  If `worker:migrate` fails on a trigger with `incomplete input` (D1's
  remote migration path splits statements itself and has mishandled trigger
  bodies), look at what was created before doing anything else. Nothing
  created: the old worker is unaffected. Partly created: apply the file with
  `npx wrangler d1 execute smt-api --remote -c worker/wrangler.toml --file
worker/migrations/0006_read_budget.sql`, record it with `INSERT INTO
d1_migrations (name) VALUES ('0006_read_budget.sql')`, and run the check
  again. **To undo it, drop the three triggers BEFORE the table** — with the
  triggers left behind, every new result fails on the missing table.

- The `[[ratelimits]]` bindings need no account resource. The worker refuses
  to run without `RATE_LIMITER`.
- There is no cron trigger (the account's free slots are used by other
  projects); old scores are pruned lazily from `/score`.
- Logs: `npx wrangler tail -c worker/wrangler.toml`.
- Local: `npm run worker:migrate:local && npm run worker:dev`, with
  `VITE_API_ENDPOINT=http://localhost:8787` in `.env.local`.

### D1 read budget

D1 bills **rows read**, and the Workers Free plan allows **5,000,000 a day
(resets 00:00 UTC) across the whole Cloudflare account** — every game's
database shares it. Past the cap, D1 queries fail until the reset: here the
leaderboards, streak sync and sign-in answer 503 (the games themselves still
play), and the other games' backends fail with it. On 2026-12-30 a sibling
game (CampusPinShowdown, ~800 players that day) read ~6M rows in 24 h because
each board read and each submit re-read the whole day's scores — a cost that
grows with the **square** of a day's players. This worker had the same
shape; since migration 0006 it does not:

| Request                    | Rows read before (N = players on that board that day) | Now                                      |
| -------------------------- | ----------------------------------------------------- | ---------------------------------------- |
| `/score` (standing)        | up to 2 × N                                           | at most ~45 (two keyed rows + the tally) |
| `/board`                   | N + ~150                                              | ~150 (the top 50) + at most 21           |
| `/boards`                  | every result of the day, all games                    | at most 21 × that game's boards that day |
| `/me`, `/player` streaks   | every streak in the table                             | that player's streaks                    |
| sign-in on a played device | every anonymous player × 3 + every streak × 3         | that device's own rows                   |
| sign-out                   | every account                                         | two rows                                 |

How: a board's size and a result's rank come from **`score_tally`** — how
many results a board has at each score that day (a score is one of 21
values), kept exact by three triggers on `scores`, in the same transaction
as the change. Nothing is cached and nothing goes stale. The other rows of
the table are a missing index (`streaks_player`) and two "is this player
anonymous?" checks that listed every player. Tests pin the query plans
(`worker/api.test.mjs`, "D1 read budget").

What still grows:

- the **retention prune** (once per UTC day, from the first `/score`) looks
  at every anonymous player to find the ones with nothing to their name:
  about three rows read per anonymous player, a day. Two results landing at
  the same instant can each run it;
- `/player` reads one player's kept results (at most 1,500).

To see what is spending the budget:

```bash
npx wrangler d1 insights smt-api --timePeriod 1d --sort-type sum \
  --sort-by reads --limit 12 --json -c worker/wrangler.toml
```

Look at `totalRowsRead` and `avgRowsRead` per query. A query whose average
grows with the day's player count is the one to fix.

If the tally is ever suspected of drifting (it cannot through the worker; a
by-hand `INSERT OR REPLACE INTO scores` would do it), rebuild it:

```bash
npx wrangler d1 execute smt-api --remote -c worker/wrangler.toml --command \
  "DELETE FROM score_tally; INSERT INTO score_tally (date, board, score, n) SELECT date, board, score, COUNT(*) FROM scores GROUP BY date, board, score"
```

### Bug reports (the `GH_TOKEN` secret)

In-app bug reports — and album requests from the home screen's "Is it in
the game?" box — become GitHub issues through the worker's `/bug` route. It
needs one secret; until it is set the route answers 503 and the site
offers a prefilled issue link instead.

1. GitHub → Settings → Developer settings → Fine-grained tokens → Generate:
   resource owner `wardcrazy01894`, **only** the `SpicyMusicTrivia`
   repository, repository permission **Issues: Read and write** (nothing
   else).
2. `npx wrangler secret put GH_TOKEN -c worker/wrangler.toml` and paste it.
   No redeploy needed.
3. Send a test report from the site; it should appear under Issues with the
   labels `bug` and `from-app`. A request from the search box appears with
   `music-request` and `from-app`.

By-hand admin (there is no admin UI):

```bash
# Rename an offensive display name
npx wrangler d1 execute smt-api --remote -c worker/wrangler.toml \
  --command "UPDATE players SET name = '' WHERE name = 'the bad name'"
# Forgotten password: free the username (their scores stay on the old player)
npx wrangler d1 execute smt-api --remote -c worker/wrangler.toml \
  --command "UPDATE players SET username = NULL, pass_salt = NULL, pass_hash = NULL WHERE username = 'someone'"
```

## Install icons

"Add to Home Screen" works on both phones: `public/manifest.webmanifest`
lists a 192 and a 512 px icon and a maskable 512 (Android crops that one to
its own shape, so its artwork sits in the middle 72%), and `index.html`
names `public/apple-touch-icon.png` (180 px, square — iOS rounds it and does
not read the manifest's). There is no service worker on purpose: the game
needs the network anyway, and the auto-update (PLAN §Auto-update) relies on
the page always being fetched fresh.

The PNGs are drawn from the vector sources in `scripts/icons/` (`any.svg`,
`maskable.svg`, `apple.svg` — plain shapes, no emoji glyph, so no font
vendor's artwork is baked into them). To redraw one, open the SVG at the
size wanted in headless Chrome and screenshot it:

```bash
chrome --headless=new --default-background-color=00000000 \
  --window-size=512,512 --screenshot=icon-512.png page-with-the-svg.html
```

`src/lib/manifest.test.ts` checks every icon exists and is the size the
manifest claims.

## Share image (link-preview card)

`public/og-image.png` (1200×630) is the picture X, iMessage, Slack and Discord
show when someone posts a link to the site. **X shows no card at all for a
page without one** — a reply linking here went out bare on 2026-12-23 because
the page had the text tags only. `src/lib/socialCard.test.ts` now fails if the
image, its tags or `summary_large_image` go missing.

Its source is `scripts/og-image/index.html`; after a branding change run
`npm run og-image` (a headless Chrome screenshot, `scripts/og-image.mjs`;
`CHROME=` overrides the binary) and commit the PNG. The card carries the
game's own name, mark and colours only: no album covers, artist names or
lyrics. The `og:image`/`twitter:image` URLs in `index.html` are absolute and
must be on the domain in `public/CNAME` (the test checks) — change them with
the domain.

X keeps a link's card for about a week, so a link posted before a change
keeps its old look for a while; a new post of the same link, or one with
`?v=2` on the end, picks up the new card.

## Custom domain

**spicymusictrivia.com**, cut over on 2026-12-03 (the site's first day).

- **Registrar + DNS:** Cloudflare (the same account as the worker). Records,
  all **DNS only** (grey cloud — GitHub must terminate TLS to issue its
  certificate): four apex `A` records to GitHub Pages
  (`185.199.108.153`, `.109.153`, `.110.153`, `.111.153`) and
  `CNAME www → wardcrazy01894.github.io`.
- **GitHub Pages:** custom domain set on the repo
  (`gh api -X PUT repos/wardcrazy01894/SpicyMusicTrivia/pages -f cname=spicymusictrivia.com`),
  HTTPS enforced once the certificate is issued
  (`… -F https_enforced=true`). `public/CNAME` carries the domain in every
  build. `www` redirects to the apex.
- **Site:** `vite.config.ts` `base` is `'/'`; the canonical and `og:url` tags
  in `index.html` name the domain.
- **Worker:** `ALLOWED_ORIGIN` lists `https://spicymusictrivia.com` and
  `https://www.spicymusictrivia.com` (plus the old github.io origin, for tabs
  still open there). It was deployed with them before the site moved.

Side effect of any domain move: browser storage is per address, so streaks,
the saved name and the sign-in on the old address do not carry over. People
with an account just sign in again; anonymous streaks restart.

## Repo settings

`bash scripts/protect-main.sh` applies branch protection: PR-only, three
required checks (strict), admins included, conversation resolution, no
force-push or deletion, squash merge only, delete branch on merge. Also
enabled: Dependabot alerts, secret scanning with push protection.

## Dependency updates

`.github/dependabot.yml`: weekly, npm and GitHub Actions; minor and patch
updates arrive as one grouped PR per ecosystem, majors individually.
TypeScript majors are ignored until typescript-eslint supports them. Actions
are pinned by commit SHA. Dependency PRs get the same review as any other.

## Refreshing the data

See docs/DATA.md §The build. Do it in a PR; the dataset guard tests run in CI.
