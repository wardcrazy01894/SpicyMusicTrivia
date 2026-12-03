# Backlog

Not built yet, roughly in order of how much fun they would add.

## Next up

- **Still more music, where it is thin.** There is a tool for it now:
  `npm run seed-from-charts` reads year-end chart lists and writes candidate
  rows to `data/candidates.psv`, with a report of what they would do to
  each decade-and-genre mix (docs/DATA.md §Candidates from the charts). What
  is left is the run and the review: all of 1960–2025 is about twelve hours
  of polite iTunes calls (resumable), then rows are moved into the seed by
  hand and the catalogue rebuilt. The file holds only a sample today (the
  top 25 of 1984 and 2014: 20 albums). Soundtrack hits and songs that first
  came out on a greatest-hits record are skipped and listed, for a
  hand-written row. The seed went from 332 to 924
  albums on 2026-12-03 (432 of them easy). Since the same day a filtered
  daily is only offered when nothing repeats within a week
  (`MIN_FILTERED_WINDOW`), which asks for much more: **67 easy albums** by
  10 artists for Track List or Cover Story (67 questions for any single
  game — some 23 albums for the song games), 14 of each kind for the
  Mixtape and the decade games. Under that rule the 90s, the 2000s, the
  2010s, Pop and Rock have a daily for all eight games — the 2010s only
  just (72 albums, 69 covers). What the rest are short of, in easy albums
  (cover questions in brackets, where fewer): the 80s have 70 (62) and lack
  only Cover Story; Hip-Hop 60 (56), Country 56 (51), R&B 52 (41),
  Alternative 50 (47) and the 70s 49 (43) lack Track List and Cover Story;
  the 60s (27) and the 2020s (23) have only the Mixtape and the two decade
  games, a couple of albums short of the song games too (56 to 64 songs).
  No decade-and-genre mix has more than those three games (twelve do: 70s,
  80s, 90s and 2000s Rock; 80s, 2000s and 2010s Pop; 90s, 2000s and 2010s
  Hip-Hop; 2000s and 2010s Alternative — 15 to 24 albums each, so Track
  List there is a long way off); the other mixes have none — closest are
  90s Pop (17 albums, 11 covers) and 90s and 2000s Country (14 albums, 12
  and 13 covers), which want 14 cover questions for the mixed games. Easy means a
  household name: two dozen albums from the second batch were moved to medium for
  that reason rather than left to pad a daily. Eleven albums were left out
  and may need the pin set by hand (docs/DATA.md §Pins) — not found on
  iTunes: ABBA's _The Album_, John Mellencamp's _American Fool_,
  Salt-N-Pepa's _Hot, Cool & Vicious_ and _Very Necessary_, LL Cool J's
  _Mama Said Knock You Out_, JAY-Z's _Vol. 2... Hard Knock Life_, Ray
  Charles' _Modern Sounds in Country and Western Music_, Waylon Jennings'
  _Ol' Waylon_, Roxette's _Look Sharp!_; matched to the wrong record:
  Rosé's _rosie_ (none of its hits) and The Four Seasons' _Sherry & 11
  Others_ (another album's track list).
- **Expanded editions in the track lists.** iTunes matched a few albums to an
  anniversary or deluxe edition, so Track List shows bonus tracks the
  original never had: Bryan Adams' _Reckless_ (25 tracks, 10 on the
  original), _Layla and Other Assorted Love Songs_ (23/14), _Exile on Main
  St._ (26/18), _The Fame Monster_ (23/8), _J.Lo_ (23), _The Better Life_
  (19), Hoobastank's _The Reason_ (17), Olivia Newton-John's _Physical_ (21
  tracks, 10 on the original), Lil Baby's _My Turn_ (27/20), Blackstreet's
  _Another Level_ (21), Brad Paisley's _Time Well Wasted_ (21), and with a
  few bonus tracks Seal's _Seal_, _From Elvis in Memphis_, _Surrealistic
  Pillow_ and The Byrds' _Mr. Tambourine Man_. Re-pin each to the original edition
  (delete its pin, or set the collection id by hand) and rebuild.

## Later

- **Phone app in the stores** — the site is already installable from the
  browser ("Add to Home Screen": full screen, its own icon). A real App Store
  / Play Store app is a packaging job (Capacitor, the same route as
  WhereHePlay's docs/APP.md) but not a free one: $99 a year for Apple, $25
  once for Google, and the owner's developer accounts.
