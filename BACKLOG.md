# Backlog

Not built yet, roughly in order of how much fun they would add.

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
- **Genre crates** in free play (hip-hop only, country only…), next to the
  decade crates.
- **More albums.** The seed is ~320; the dailies' cooldowns grow with it.
- **Era-appropriate previews** — iTunes previews usually start mid-song at
  the hook; the intro would be a harder, more Needle-Drop-like clue.
- **PWA / phone app** — same route as WhereHePlay's docs/APP.md.
- **A custom domain** — docs/OPERATIONS.md §Custom domain has the steps.
