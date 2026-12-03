# Backlog

Not built yet, roughly in order of how much fun they would add.

## Next up (asked for by the owner on 2026-12-03, not started)

- **Filtered dailies.** Let the decade/genre filter apply to the dailies too,
  not only free play ("people only want 5 questions a day; free play can be
  bonus"). He accepts that every combination gets its own, sparser,
  leaderboard. A design that fits the code as it stands:
  - one global "music preferences" filter, set on the home screen, used by
    every daily and by free play (today it lives in the free-play panel:
    `src/lib/filter.ts`, `loadFilter`/`saveFilter`);
  - a filtered daily is its own board: id `<mode>~d1980.1990~grock.pop`
    (canonical: decades ascending, genres in `GENRES` order), keying its own
    save, streak and leaderboard — the unfiltered ids stay exactly as they
    are, so nothing already played moves;
  - its lineup: `selectBoard` over the pools narrowed by `matches(filter)`,
    seeded by the board id and the date, with its own lazily computed walk
    for the cooldown (`cooldownFor` on the narrowed easy pool). If a kind
    has too few questions for the filter, that daily is unavailable and the
    card says so;
  - storage and sync are typed by `Mode` today (`daily:<mode>:<date>`,
    `stats:<mode>`, `gameFromScore`) and need to take a board id instead;
  - the worker's `BOARDS.has(board)` check becomes "a known mode, optionally
    followed by a canonical filter" (re-serialise and compare; cap the
    length), then **redeploy the worker**.
- **Preferences saved on the account**, with a plug where the filter is set:
  "Want to keep your music preferences everywhere? Create an account."
  Needs a migration (`ALTER TABLE players ADD COLUMN prefs TEXT`), a `/prefs`
  route for signed-in players, `prefs` in `/me`, and a rule for which side
  wins on sign-in (suggested: the account's, if it has any; otherwise the
  device's are uploaded).

## Later

- **Request an album from the site** — a search box ("Is it in the game?")
  with a one-tap request, like WhereHePlay's player search. The worker
  already accepts `kind: 'request'` and labels it `music-request`.
- **Deep Cuts daily** — a second daily per game drawn from the medium and
  hard tiers (WhereHePlay's "Sicko Mode"). Needs its own board ids and a
  start date in the future.
- **A void for unlucky lyrics** — when LRCLIB is down a lyric question can
  only be given up on for 0. Swap in a spare question instead.
- **Hide the volume slider on iOS** — Safari on iPhone ignores
  `audio.volume` (the hardware buttons are the only volume), so the slider
  does nothing there.
- **More albums.** The seed is ~320; the dailies' cooldowns grow with it.
- **Era-appropriate previews** — iTunes previews usually start mid-song at
  the hook; the intro would be a harder, more Needle-Drop-like clue.
- **PWA / phone app** — same route as WhereHePlay's docs/APP.md.
