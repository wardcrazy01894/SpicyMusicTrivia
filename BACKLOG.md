# Backlog

Not built yet, roughly in order of how much fun they would add.

## Next up

- **Still more music, where it is thin.** The seed went from 332 to 925
  albums on 2026-12-03 (460 of them easy). Every single decade and every
  genre but "Other" now has a filtered daily for all eight games, and so do
  eight decade-and-genre mixes (70s, 80s and 90s Rock; 80s, 2000s and 2010s
  Pop; 2000s Alternative and Hip-Hop). Most other mixes from the 90s on have
  a daily for six or seven games (`dailyAvailable` wants 17 easy albums by 10
  artists for Track List or Cover Story, which is what the rest are short
  of); the 60s and 70s outside Rock, 80s R&B, Hip-Hop and Country, and the
  2020s outside Pop have none. Ten albums the build could not find on iTunes
  were left out and may need the pin set by hand (docs/DATA.md §Pins):
  ABBA's _The Album_, John Mellencamp's _American Fool_, Salt-N-Pepa's _Hot,
  Cool & Vicious_ and _Very Necessary_, LL Cool J's _Mama Said Knock You
  Out_, JAY-Z's _Vol. 2... Hard Knock Life_, Ray Charles' _Modern Sounds in
  Country and Western Music_, Waylon Jennings' _Ol' Waylon_, Roxette's _Look
  Sharp!_ and Rosé's _rosie_ (found, but without its hits).
- **Expanded editions in the track lists.** iTunes matched a few albums to an
  anniversary or deluxe edition, so Track List shows bonus tracks the
  original never had: Bryan Adams' _Reckless_ (25 tracks, 10 on the
  original), _Layla and Other Assorted Love Songs_ (23/14), _Exile on Main
  St._ (26/18), _The Fame Monster_ (23/8), _J.Lo_ (23), _The Better Life_
  (19), Hoobastank's _The Reason_ (17). Re-pin each to the original edition
  (delete its pin, or set the collection id by hand) and rebuild.

## Later

- **Phone app in the stores** — the site is already installable from the
  browser ("Add to Home Screen": full screen, its own icon). A real App Store
  / Play Store app is a packaging job (Capacitor, the same route as
  WhereHePlay's docs/APP.md) but not a free one: $99 a year for Apple, $25
  once for Google, and the owner's developer accounts.
