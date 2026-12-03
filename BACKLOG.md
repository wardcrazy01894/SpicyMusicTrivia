# Backlog

Not built yet, roughly in order of how much fun they would add.

## Next up (asked for by the owner on 2026-12-03, not started)

- **Way more music** (asked for again on 2026-12-03: "more albums, more
  songs, all those things"). The seed is ~330 albums, only ~150 of them easy —
  and filtered dailies need depth: today a single decade or a big genre has a
  daily for every game, but most decade-and-genre mixes (80s Rock, 90s
  Hip-Hop) are too thin for Track List and Cover Story, and Country, the 60s
  and the 2020s have no filtered daily at all (`dailyAvailable`: 17 easy
  albums by 10 artists for a single-kind game).
- **Preferences saved on the account**, with a plug where the music is set
  (the "Your music" panel on the home screen, `prefs` in storage):
  "Want to keep your music preferences everywhere? Create an account."
  Needs a migration (`ALTER TABLE players ADD COLUMN prefs TEXT`), a `/prefs`
  route for signed-in players, `prefs` in `/me`, and a rule for which side
  wins on sign-in (suggested: the account's, if it has any; otherwise the
  device's are uploaded).

## Later

- **A way to see the main leaderboard while filtered.** The 🏆 screen shows
  the boards for the music that is ticked; to see everybody's you clear it.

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
- **Era-appropriate previews** — iTunes previews usually start mid-song at
  the hook; the intro would be a harder, more Needle-Drop-like clue.
- **PWA / phone app** — same route as WhereHePlay's docs/APP.md.
