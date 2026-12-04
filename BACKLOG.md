# Backlog

Not built yet, roughly in order of how much fun they would add.

## Next up

- **Still more music, where it is thin.** There is a tool for it now:
  `npm run seed-from-charts` reads year-end chart lists and writes candidate
  rows to `data/candidates.psv`, with a report of what they would do to
  each decade-and-genre mix (docs/DATA.md §Candidates from the charts). What
  is left is the run and the review: all of 1960–2025 is about twelve hours
  of polite iTunes calls, and the script is made to be left to it (it waits
  out refusals, leaves what it cannot get pending, writes what it has
  however it ends, and a rerun asks only for what is missing — DATA.md
  §Leaving it running); then rows are moved into the seed by hand and the
  catalogue rebuilt. The file holds only a sample today (the top 25 of 1984
  and 2014: 20 albums). Soundtrack hits and songs that first
  came out on a greatest-hits record are skipped and listed, for a
  hand-written row. The seed went from 332 to 986
  albums on 2026-12-03 (502 of them easy), and to 1,449 the same night
  when the 1960s came in from the charts — the first decade of the run,
  463 albums, 26 of them easy everywhere and 103 easy within the decade
  only (tier `D`; picked by hand: the script's own tier made easy albums
  of acts nobody remembers); 16 candidates were dropped as
  compilations or wrong records, and "Sugar, Sugar" and "Build Me Up
  Buttercup" are still wanted on a proper album. Some of the 1960s
  rows are expanded editions, the only ones the store has: track lists of
  30 or more (Johnny Preston's _Rock_, _Rock with Sedaka_, The Marcels'
  _Blue Moon_, The Searchers' _Needles & Pins_) and bonus tracks that
  repeat a song from the act's other album (Neil Diamond's _Just For You_,
  The Dave Clark Five's _American Tour_) — see "Expanded editions" below.
  The run goes on a decade
  at a time, newest first, each decade its own PR. A filtered
  daily is only offered when nothing repeats within a week
  (`MIN_FILTERED_WINDOW`), which asks for much: **67 easy albums** by
  10 artists for Track List or Cover Story (67 questions for any single
  game — some 23 albums for the song games), 14 of each kind for the
  Mixtape and the decade games. Under that rule the 60s, the 90s, the
  2000s, the 2010s, the 2020s, Pop, Rock and Hip-Hop have a
  daily for all eight games. Still short: the 80s and Country (Cover
  Story), the 70s, Alternative and R&B (Track List and Cover Story — a
  genre on its own counts only what is easy everywhere, not the 60s' own
  hits), and every decade-and-genre
  mix — 60s Rock lacks only Cover Story, 2020s Pop has the song games,
  sixteen more have the three mixed games only (docs/PLAN.md §Filtered
  dailies lists them). Four recent
  albums the build could not find on iTunes under the names tried were left
  out of the 2020s batch: Imagine Dragons' _Mercury – Act 1_, Machine Gun
  Kelly's _Tickets to My Downfall_, Djo's _DECIDE_ and boygenius' _the
  record_. The Weeknd's _Hurry Up Tomorrow_ was found only as a
  nine-track record (collection 1793657055; the album has about 22), so it
  was left out too: it needs the full album's pin set by hand. Easy means a
  household name: two dozen albums from the second batch were moved to medium for
  that reason rather than left to pad a daily. Seven albums were looked for by
  hand (album search, song search and the artist's discography) and left
  out, because the US iTunes store does not carry them as they were
  released — not there at all: Salt-N-Pepa's _Hot, Cool & Vicious_ and
  _Very Necessary_, LL Cool J's _Mama Said Knock You Out_, Waylon Jennings'
  _Ol' Waylon_; listed, but with no tracks to read (collection 1792434804;
  the only other edition is the 52-track 30th Anniversary one): Roxette's
  _Look Sharp!_; only as a two-album set (_Vols 1 & 2_, 24 tracks): Ray
  Charles' _Modern Sounds in Country and Western Music_; and The Four
  Seasons' _Sherry & 11 Others_, whose only record (870436116) is not the
  LP's track list — it opens with Big Girls Don't Cry and ends with Sherry.
  Worth another look when Apple's catalogue changes.
- **More Gospel & Worship.** The group came in on 2026-12-03 with 114
  albums (100 easy within the genre) and a daily for all eight games.
  Thirteen of them are live worship albums — the album as it was released
  — which the build's search will not take: they are pinned by hand
  (Elevation Worship, Bethel Music, Maverick City Music, Tasha Cobbs
  Leonard, Tye Tribbett, Jesus Culture, Kirk Franklin's _Rebirth_; and
  TobyMac's _Portable Sounds_ and David Crowder Band's _A Collision_, which
  the store has only under a longer name). Both hits of _Graves into
  Gardens_ have no preview on the record pinned (1502315705); its deluxe
  edition (1509359406) may. An album belongs to one
  group, the one iTunes files it under, so four gospel albums filed as Pop,
  Country or R&B are not in it (Lauren Daigle's _Lauren Daigle_, Hillary
  Scott's _Love Remains_, Mary Mary's _Thankful_, Tamela Mann's _Best
  Days_): an album in two groups would be the next step. Year-end Christian
  and Gospel chart lists could feed `seed-from-charts`.
- **Every charting song playable** (the owner's rule, 2026-12-03: from
  2000 on, each year's top 100, whatever record carries the song; songs
  matter more than albums). Songs-only rows (a starred tier) do it:
  `seed-from-charts` proposes one wherever it used to skip a song. Done for
  2020–2026 on 2026-12-04: 697 of 701 chart songs. The script found 658;
  39 more were found by hand — in the search results and album records
  already cached, read with a looser match (HUNTR/X for Huntrix, mgk for
  Machine Gun Kelly, an album called _Born Here Live Here Die Here_ taken
  for a live one), and through each artist's own album list where the
  search returns only covers or a censored copy under another name
  ("abcdefu" as "abc (nicer)", "fukumean" as "umean"). The script has
  since learned the first (2026-12-04: the looser match of acts and titles
  in `scripts/lib/match.mjs`, and a search by title for a song no record
  was found for — docs/DATA.md §Candidates from the charts); reading the
  artist's own album list for a song filed under another name is still
  to do. Not found: Bizarrap and Shakira's _Bzrp Music
  Sessions, Vol. 53_; DaBaby's "Pop Dat Thang" (only a club mix); and
  "FukUMean" and "Golden" count twice (two chart years). The 2010s
  followed the same night: 927 of 1,000 chart songs from the script (a
  top-20 song of its year, or two charting songs with one in the top 40,
  is easy everywhere; the rest `B`), and 52 more by hand the same night
  (979 of 1,000). Not found: "Bottoms Up", "Do You Remember", "F**kin'
  Perfect", "Cashin' Out", "F**kin' Problems", "Not a Bad Thing", "Wicked",
  "Love Lies", "More", "New Flame", "Ayo", "One Thing Right", "Shotta
  Flow", "Sexy Bitch" (only a remix), and the hits the first pass put on
  the wrong record or the build did not find on its album ("Post to Be",
  "Me, Myself & I", "Forever", "Today Was a Fairytale", "Tonight (I'm
  Lovin' You)", "Stay the Night", "Love Runs Out", "Swang", "Don't Wanna
  Know", "Cold"). The 2000s came next (rated a notch stricter again: easy
  everywhere is the songs still heard everywhere, picked by hand from the
  top of each year; the rest `B`). Still to find by hand there: the script's
  "not found" list in its run (Son by Four, Alice Deejay, "Addictive",
  "Frontin'", "Makes Me Wonder", "Lady Marmalade", "Slow Down", "Some Cut",
  "Crush", "Down 4 U", "Rompe" (only a live copy); sixteen others were added by hand with their
  albums the same night), "It's Five O'Clock Somewhere" and
  "Remember When", and the songs iTunes lists with no preview ("Lose
  Control", "Money Maker", "I Know You Want Me", "The Game of Love"...).
  The 1990s followed before morning, stricter again (about forty-five
  records easy everywhere, the rest `B`). Left out there: copies that were
  remixes, sped up, re-recorded or by another act ("It Must Have Been
  Love", "Blame It on the Rain", "How Do I Live", "Never Ever", "Dreams",
  "Lately", "Jamboree", "Temptation", "The Way That You Love Me", "No, No,
  No", "Romeo and Juliet"), records the store did not give ("Mentirosa",
  "More and More", "Wishing on a Star", "Set U Free", "This Is Your Night",
  "Music of My Heart", "Thank You", "I Still Believe", "Bad Boys", "Sweat",
  "Swing the Mood"), and the script's own not-found list in its run log.
  The 1980s came in on the morning of 2026-12-04 (about sixty records
  easy everywhere, the rest `B`). Left out there: songs whose only copy
  was a re-recording, a live take or another language, or had no preview
  ("Major Tom (Coming Home)", "Baby Love" by Regina, "Yes, I'm Ready",
  "Stand by Me" by Mickey Gilley, "I Remember Holding You", "St. Elmo's
  Fire (Man in Motion)", "Tonight She Comes", "Mickey" (the store's
  single plays its Spanish version first), "Chariots of Fire" (its track is called
  "Titles"), and the nineteen in the script's not-found list.
  The 1970s followed the same morning (about sixty-five records easy
  everywhere, the rest `B`). Left out there: songs whose only copy was a
  re-recording, a live take, a remix or by another act ("Little Willy",
  "Love Is Like Oxygen", "The Morning After", "Jambalaya", "Hopelessly
  Devoted to You", "Feelings", "Shannon", "So in to You", "After the
  Lovin'", "Hot Child in the City", "MacArthur Park", "Stumblin' In",
  "Gold", "I Gotcha", "Don't Pull Your Love", "The Wedding Song", "The
  Wonder of You", "I Just Can't Help Believing"), records the store did
  not give ("Instant Karma!", "Don't Knock My Love", "Funny Face", "Love
  Is the Answer"), and the script's own not-found list in its run log.
- **`seed-from-charts` proposes a charting song for its album's row**
  (done 2026-12-04; it used not to). When a chart song's album was
  already in the seed the script counted the album as "in the seed
  already" and moved on, even when the song was not among that row's
  hits, so it was never asked in the song games. On 2026-12-04, 258
  such songs from 1980-2026 ("End of the Road", "Old Town Road", "E.T.",
  "She Bop", "Human Nature"...) were added to their rows by a one-off
  pass, and twenty-three more (mostly from the 1960s and 1970s) later
  that day. The script now names them itself, under "hits to add to rows
  already in the seed" (the seed is still edited by hand), matches acts
  and titles as forgivingly as that pass did, and searches by title for a
  song no record was found for — so next year's chart should need no hand
  work (docs/DATA.md §Candidates from the charts). A second sweep the same day
  found sixty-six more missing chart songs of 1980-2026 on other records.
  (The final status of the catalogue is in docs/DATA.md §What is in, and
  what is left out.)
  **What is in (the owner's aim, 2026-12-04):** every song of every
  year-end chart is in the game wherever the store has any copy by the
  act: the original, or a remix or a re-recording when that is all there
  is. (For a few hours that day the docs said ranks 41-100 were
  "consciously left out": Claude's cutoff, not the owner's, and undone
  the same afternoon, when 324 more were added. The 41 the store does
  not have are listed in DATA, accepted by the owner.) The top 40 came
  first. For 1970-2026 the last
  thirty-five missing top-40 songs were pinned by hand the same day, nine
  of them as a remix or a re-recording ("Last Dance", "She Works Hard for
  the Money", "Makes Me Wonder", "Love Lies", "Hot Child in the City",
  "Makin' It", "Yes, I'm Ready", "Instant Karma!", "Hey Mickey"), and
  Jodeci's "Lately" as the live take that was the hit. Five top-40 songs
  the store has no copy of: The Honeydrippers' "Sea of Love", Rythm
  Syndicate's "P.A.S.S.I.O.N.", Paperboy's "Ditty", Divine's "Lately",
  Truth Hurts' "Addictive". Elton John has two recordings called "Candle
  in the Wind" in the game on purpose: 1973's and the 1997 one.
  The 1960s followed the same day by the same rule: 161 top-40 songs
  were missing ("I Want to Hold Your Hand", "Hey Jude", "Be My Baby",
  "The House of the Rising Sun", "Sugar, Sugar"...), and 160 were pinned
  by hand as songs-only rows, on the first good copy the store gave (a
  best-of or a soundtrack as often as not). Rated by chart place: easy
  everywhere for the three dozen still heard everywhere, `B` for the
  rest of each year's top 20, `M` for 21-40. Not in the store by the
  act: Johnny Rivers' "Poor Side of Town". Johnny Cash's "A Boy Named
  Sue" is the San Quentin live take, which was the hit.
  Acts that sat under two artist credits were put under one the same day
  (Prince, Paul McCartney & Wings, Ray Parker Jr. & Raydio, Tony Orlando
  & Dawn, Dr. Hook, Paul Revere & The Raiders, Murray Head, Ike & Tina
  Turner; Miami Sound Machine's one row under Gloria Estefan & Miami
  Sound Machine), and "Islands in the Stream" is credited to Kenny Rogers
  & Dolly Parton.
- **The medium tier was gone through on 2026-12-04.** Of 639 albums
  that were plain medium (never an easy question, whatever the player
  picked), 416 are now `B` (easy within decade and genre, still medium in
  the official daily): albums from 1970 on with a listed hit on a
  year-end chart, and about a hundred staples of their genre or decade
  picked by hand. 223 stay `M`: the 1960s one-hit records (a chart place
  then does not make a record known now; only the decade's big acts were
  moved), recent albums without a hit, and the gospel rows, which have
  their own rating. Worth a second look by ear, since the chart rule is
  blunt: `B` also makes an album's Track List and Cover Story questions
  easy, which a single hit does not earn.
- **Difficulty per song: what is left.** A hit can carry its own rating
  (`+`/`-` before its title in the seed; DATA §The seed). On 2026-12-04
  it was used twice: 140 lesser hits on easy albums marked down, then a
  second pass by hand over every easy album's hits that only reached
  41-100 on a year-end chart (about 180 more marked down, the famous ones
  left alone: a chart place alone would have demoted "Don't Stop
  Believin'"), 22 famous songs on lesser records marked up ("Without
  You", "The Way We Were", "Twist and Shout", "Those Were the Days"),
  five easy albums with nothing but such hits re-rated `B`, and three
  1960s singles moved from easy to `B`. Not gone through: hits on easy
  albums that never charted at all (album tracks listed by hand: most are
  classics, some are not), the 1960s singles rated easy by hand in one
  sitting, and whether any other song on a `B` row deserves `+`.
- **A scheduled harvest on a pool branch** (decided by the owner on
  2026-12-03; to do after the first full seed-from-charts run has been
  reviewed and promoted). Year-end pop charts are finite; the wider sources
  are not — genre year-end lists (country, R&B, rock, alternative),
  top-albums lists, weekly charts. A GitHub Action on its own cadence works
  through them a few hundred polite calls at a time and commits candidates
  to a pool branch, which is promoted now and then, like the pool in the
  owner's random-YouTube repo. Two differences: promotion is a review pass
  (tiers, reissues, wrong years), not a plain merge; and only the harvest
  runs in Actions — the catalogue rebuild downloads lyrics to pick askable
  lines, so it stays a local step at promotion time (lyrics never go near
  GitHub, and deploy-type steps stay out of CI). To check first: whether
  iTunes throttles GitHub's shared runner addresses harder than a home
  connection.
- **Expanded editions in the track lists.** Where iTunes has the original
  edition the album is pinned to it (docs/DATA.md §Pins). For these the US
  store carries no original, so Track List still shows tracks the first
  release never had: _J.Lo_ (23 tracks; only the 25th Anniversary Edition),
  Hoobastank's _The Reason_ (17; only the 20th Anniversary), Olivia
  Newton-John's _Physical_ (21, 10 on the original; only the Deluxe
  Edition), Blackstreet's _Another Level_ (21; the 19-track original is
  there only bleeped, collection 1440908643), and with a few bonus tracks
  _From Elvis in Memphis_ (16/12 — Suspicious Minds, one of its two hits
  here, is among the bonus tracks), _Surrealistic Pillow_ (16/11), The
  Byrds' _Mr. Tambourine Man_ (16/12) and John Mellencamp's _American Fool_
  (10/9). JAY-Z's _Vol. 2... Hard Knock Life_ is the right track list but
  the bleeped edition, the only one there. Look again now and then: when an
  original appears, set the pin by hand and rebuild.
  Not checked against a source: Brad Paisley's _Time Well Wasted_ is pinned
  to the only record iTunes has (21 tracks, 2005), taken to be the original;
  and The Kid LAROI's _F\*CK LOVE 3: OVER YOU_ (35 tracks) is itself an
  expanded mixtape.

## Later

- **Phone app in the stores** — the site is already installable from the
  browser ("Add to Home Screen": full screen, its own icon). A real App Store
  / Play Store app is a packaging job (Capacitor, the same route as
  WhereHePlay's docs/APP.md) but not a free one: $99 a year for Apple, $25
  once for Google, and the owner's developer accounts.
