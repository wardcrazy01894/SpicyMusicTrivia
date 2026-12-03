# Data

## What is in the repository — and what is not

| In the repo                                  | Not in the repo (fetched by the player's browser)      |
| -------------------------------------------- | ------------------------------------------------------ |
| `data/albums.psv` — the hand-kept album list | audio: 30-second previews stream from Apple            |
| `data/pins.json` — which iTunes / LRCLIB ids | artwork: served by Apple at the size asked for         |
| `public/catalog.json` — the built catalogue  | lyrics: fetched from LRCLIB when a question needs them |

**No audio, artwork or lyric text is downloaded into, stored in or served
from this repository or its site.** The catalogue holds titles, years,
genres, track names and ids — facts — plus URLs that point at Apple's own
preview and artwork files, and the numeric id of each song's LRCLIB record.

## Sources (both free, no key, no account)

- **iTunes Search API** (`itunes.apple.com/search`, `/lookup`): the album
  record, its track list, artwork URL, genre and each track's 30-second
  preview URL. Apple offers previews and artwork for promoting the music;
  every reveal links to the album or song on Apple Music.
- **LRCLIB** (`lrclib.net`): a free, open lyrics database with a public,
  CORS-enabled API. The build only records which record belongs to a song.

## The seed: `data/albums.psv`

One album per line: `tier | artist | album | year | hits (;-separated)`.

- **tier** — `E` easy (a household name; dailies draw only from these), `M`
  medium, `H` hard (free play, and the Deep Cuts dailies, which draw only
  from these two). Never shown to players.
- **hits** — the songs asked in Needle Drop, Finish the Lyric and Who Sang
  It?, and the tracks blacked out at the first stage of Track List.

To add an album, add a line and run the build. Check the genre iTunes files
it under: one that `GENRE_OF` (`src/lib/filter.ts`) does not know lands in
"Other", and can be given a group in the same PR — but only if no album
already in the live catalogue carries that label (PLAN §Free-play filters). To request one without
touching the repo, use the 🐛 button on the site.

## Candidates from the charts: `npm run seed-from-charts`

Writing seed rows by hand is what limits the catalogue, not the music.
`scripts/seed-from-charts.mjs` (pure helpers, tested, in
`scripts/lib/charts.mjs`) reads public year-end chart lists and proposes
rows. It writes **`data/candidates.psv`, never the seed**: nothing in that
file is in the game until a person moves a row across.

```bash
npm run seed-from-charts -- --from 1980 --to 1989 --report
npm run seed-from-charts -- --years 1984,2014 --top 25   # a sample
```

`--top N` reads only the top N of each year, `--soundtracks` also takes a
soundtrack credited to the artist, `--max-calls N` stops after N iTunes
calls, `--offline` and `--refresh` are as in the build, `--raw DIR` and
`--out FILE` move the cache and the output.

**The file is merged into, not overwritten.** A run keeps the rows of
years (and ranks) it did not read, redoes its own — a song it looked at
again gets this run's answer, row or no row — and joins an album found in
both (every hit, the better rank). So a narrow run cannot wipe out a wide
one. `--replace` writes the file anew, which is what a full run wants: a
merge never forgets a hit an earlier run gave an album. A file with a row
the script did not write (edited by hand) is refused, untouched, unless
`--replace` is given.

**Leaving it running.** The full run is half a day, so the script is built
to be left alone (`scripts/lib/fetcher.mjs`, `lookups.mjs`):

- Every answer is cached as it arrives, written to a temporary file and
  renamed, so a kill never leaves half a file — and a cache file that will
  not parse is fetched again rather than choked on.
- A request has a 30-second timeout. A refusal (403, 429, any other
  status), a timeout, a dropped connection, and a 200 whose body is empty,
  HTML or cut short are all one thing: a failed attempt. `Retry-After` is
  honoured (up to an hour); otherwise the wait doubles from 30 seconds to a
  cap of 30 minutes, and carries over from one song to the next.
- A song refused 4 times is left **pending** and the run goes on. Twelve
  failures in a row — about three hours of waiting — and iTunes is taken
  for blocked: nothing more is asked of it, the rest is answered from the
  cache or left pending. (Wikipedia: 4 tries a year, 9 in a row.)
- An empty iTunes answer is never cached: iTunes answers "no results" when
  it throttles, so those songs are asked again next run.
- **However it ends** — finished, blocked, crashed, Ctrl-C, `kill` — the
  output file holds what was found by then, and its first lines say what
  is missing: `INCOMPLETE`, `STOPPED ASKING`, `CHART NOT READ`,
  `CHART LOOKS WRONG`, `PENDING`. It is also rewritten after every year, so
  even `kill -9` or a power cut costs one year's rows at most.
- **Exit code 0 means complete**: every chart read whole, every song looked
  up. Anything else is 1 (130 for Ctrl-C). Run the same command again and
  only what is pending is asked.

```bash
SEED_USER_AGENT='seed-from-charts/1.0 (you@example.org)' \
  caffeinate -i npm run seed-from-charts -- --from 1960 --to 2025 --replace \
  2>&1 | tee seed-run.log
```

(`caffeinate -i` keeps a Mac awake; the log is not for committing.)

**Sources — free, no key, no account.**

- **Wikipedia**, through the MediaWiki API: the article
  "Billboard Year-End Hot 100 singles of _year_", one call a year. Only the
  table is read, and only its facts are kept — rank, title, artist. No
  article text is stored in the repository (the raw response stays in
  `data/raw/`, gitignored).
- **The iTunes Search API**: which album a charting song is on.

**Reading the chart.** The table's cells are read through the display
templates Wikipedia uses in such tables (`{{sort|Beatles, The|The
Beatles}}`, `{{sortname}}`, `{{ill}}`, `{{nowrap}}`, lists…); a template
the parser does not know leaves nothing, and a row left without an artist
or a title is dropped. So every year is checked (`readChart`): a table with
no rank column, fewer than 100 ranks, a dropped row, or a rank that is
there twice without being a tie (a real tie skips the next rank; a double
A-side is one row) is reported as `CHART LOOKS WRONG` in the summary and at
the head of the file, and the run does not exit 0. On 2026-12-03 all 66
pages for 1960–2025 read whole: 100 ranks each, 6,632 songs (double
A-sides make 1971 105, 1995 107, 1996 108 and six other years 101–105).

**`SEED_USER_AGENT` — set it for a full run.** Wikimedia asks every client
for a descriptive `User-Agent` with a way to reach its operator, and
throttles one without. The script's default is a client name only
(`seed-from-charts/1.0`), because no address belongs in the repository;
with it, Wikipedia answered 429 after about ten calls, at one a second and
at one every three (2026-12-03; `Retry-After` 16–29 s). The script
therefore asks under ten times a minute and waits out a 429, and all 66
pages were had that way — but the polite and dependable thing is to say who
is asking: `SEED_USER_AGENT='seed-from-charts/1.0 (you@example.org)'` in
the environment, never in a file here. The summary tells a page that does
not exist ("Wikipedia has no such page", e.g. a year not written up yet)
from a request that was refused ("the request was refused (HTTP 429)").

Also looked into on 2026-12-03, so nobody has to again: Wikimedia sets no
rate for reading in writing, and asks for one request at a time and
`maxlag` on unattended runs. ListenBrainz does publish listen counts without a token
(`/1/popularity/…`, answered that day with a limit of 30 requests per
window), but they are keyed by MusicBrainz ids, and matching songs to those
means the MusicBrainz API: one request a second, a contact address in the
`User-Agent` expected, and a plain client name was turned away as "busy"
that day. A year-end rank is already a popularity measure, so the script
does without. Last.fm needs a paid plan and Spotify an account: ruled out.

**How a song becomes a row.**

1. A song that is already a hit of that artist in the seed is skipped,
   without a call.
2. One iTunes song search lists the records the song is on. Compilations,
   various-artists sets, live sets, tributes, karaoke, re-recordings,
   remixes, singles and EPs are dropped by name; soundtracks too, unless
   asked for. What is left is ranked: the plain edition before a deluxe one,
   the original before a bleeped copy or a later release, then the shorter
   record.
   The album must be the lead act's: "A featuring B" is on A's album (or
   either act's of "A and B"), never on B's own.
3. Names do not give every compilation away, so the best three are checked
   on their own iTunes record (the album lookup the build uses, same cache
   file): released after the song charted — a reissue; fewer than three
   quarters of its tracks from within a year of each other
   (`STUDIO_SHARE`) — a compilation. The first that passes is the album,
   and its release year the row's. The three are asked for in **one**
   call (`lookup?id=A,B,C`; iTunes answers each album's rows together and
   applies `limit` per album — measured), and each is cached on its own as
   the build would; one the answer lacks or cuts off is asked for alone.
   Albums already in the cache are not asked for, and if the likeliest is
   there and passes, nothing is.
4. The artist's album list (the build's `itunes/artist-<id>.json`) then
   settles the edition (`originalsOf`, `settleEdition`):
   - an album whose title this one extends (_Global Warming_ for _Global
     Warming: Meltdown_), most of whose tracks are on this record too: if
     the hit is on the original, **the original is the row**; if not, the
     row stays — the hit is on no other album — with the note
     `reissue of <title>`;
   - at least half the tracks older than the album itself and no original
     on iTunes (_Talk Dirty_, the US edition of an album not sold there):
     the note `repackage? most tracks date from <year>`;
   - an earlier edition under the same title, at most two years back
     (_Break Out (1983 Version)_): the row takes **its** year, with the
     note `year from an earlier edition (itunes <id>)`.
5. Songs are grouped into albums (two editions are one album); the album's
   hits are its charting songs, best rank first. Albums the seed already
   has are dropped.

**The tier rule.** `E` when one of the album's songs finished a year in the
year-end top 10 (`EASY_TOP_RANK`) or at least two of its songs made a
year-end chart (`EASY_MIN_HITS`); otherwise `M`. Never `H`. A row noted
`reissue of …` or `repackage? …` is `M` at most, whatever its hit: it is
not a new studio album until a person says so. It is a first
guess: "easy" means a household name, and a chart cannot see that an act is
forgotten, or that a famous album had one modest single.

**The file.** Seed rows with one more field, which the seed parser ignores:

```
E|Some Artist|Some Album|1984|Big Hit; Other Hit|# 1984 #3, 2 charting songs; itunes 123456789; genre Pop
M|Some Artist|Some Album: Encore|1984|Late Hit|# 1985 #2; itunes 123456790; genre Pop; reissue of Some Album
```

— the best year-end rank and its year, how many songs charted, the iTunes
collection the row was matched to, its iTunes genre, and any notes. Above
the rows, comment lines say which charts were read and whether the run was
complete.

**From candidate to seed row** — by hand, in a reviewed PR:

1. Read the row. Is it the album you would name for that song? Is the tier
   right? The run's summary lists every song that gave no candidate and
   why: a soundtrack hit or a song that first came out on a greatest-hits
   record is worth a hand-written row.
2. Move the row into `data/albums.psv` (the last field may stay or go).
3. To hold the build to the same edition, put the `itunes` number in
   `data/pins.json` under the row's key (§Pins) — otherwise the build
   searches by name, and usually lands on the same record.
4. `npm run build-catalog`, and read its list of things to look at.

`--report` prints, for every decade-and-genre mix (and each whole decade
and genre) that gets a candidate, the easy albums it has in the live
catalogue, what the candidates would add, and whether that newly reaches
the depth a filtered daily needs (`MIN_FILTERED_WINDOW`,
`MIN_FILTERED_ARTISTS`: 67 easy albums by 10 artists, or 14 for the mixed
games). It counts albums only — the build's own numbers decide.

**Cost.** iTunes allows about 20 calls a minute; the script makes one
every 4.2 seconds, one at a time. A song already in the seed costs nothing.
Any other costs one search, at most one album lookup (the batched one; none
when the albums are cached or the search names no album), and one album
list per artist not seen before. Measured on 2026-12-03 from a cold cache:
5 songs of 1975 took 12 calls — 5 searches, 4 lookups, 3 artist lists, 2.4
a song — where the three albums of a song used to be up to three lookups.
The sample in the repository (the top 25 of 1984 and of 2014) has 23 of
its 50 songs in the seed already; the other 27 took a search each and 20
artist lists between them. Over a full run artists and albums repeat, so the estimate for
1960–2025 is about two calls a song: 6,632 chart entries, some 5,000 of
them not in the seed, **about 10,000 calls and twelve hours** (between 9
and 14) — what it was before the edition check, which the batching pays
for. What is kept in `data/raw/` is trimmed to the fields the scripts read
(a song search 13 kB instead of 75, an album 9 instead of 20 — still every
field the build reads from the same file): about 200 MB for the full run.

**What to look at in review.** Rows with a note first. The album's year is
the one iTunes gives that edition, and can be a year off where iTunes has
no earlier edition to correct it by. A song first released on an expanded
reissue is credited to it and noted (the sample's _Global Warming:
Meltdown_); `repackage?` is a guess from track dates, and iTunes' track
dates are sometimes wrong on a perfectly ordinary album (the sample's _Self
Control_). An artist's album list stops at 200 records, so a very prolific
act's original can go unseen. A bonus track of a later edition can put a
single on an album it was never on (_Philadelphia Freedom_). A
compilation whose tracks all carry one date and whose name gives nothing
away would pass. An artist is matched by whole words, so a tribute act
whose name contains the artist's could slip through if its record is not
called a tribute. Double A-sides give two songs with one rank.

## The build: `npm run build-catalog`

`scripts/build-catalog.mjs` (pure helpers, tested, in
`scripts/lib/catalog.mjs`):

1. **Find the album on iTunes.** An album search first; unless that is a
   confident match (exact title, original year, not an edition), the
   artist's whole discography is consulted too. Remix EPs, instrumentals,
   tributes, live sets and singles are never candidates; a bleeped
   ("cleaned") edition loses to the original. Of the best four candidates
   the one that actually contains the seed's hits wins.
2. **Read its tracks** in order; names are cleaned of edition noise
   ("- Remastered 2011", "(feat. …)") and capped at 40.
3. **Match each hit** to a track (exact title, then prefix, then contained).
   A hit that is not on the album is reported and skipped.
4. **Find each hit's lyrics on LRCLIB** (title + artist, closest duration
   within 8 seconds, not an instrumental) and run the browser's own
   line-picking code over them (`src/lib/lyrics.ts`) to learn whether the
   song can be asked in "Finish the Lyric" (`f`) and "Who Sang It?" (`o`).
   Only the record id and those flags are written.
5. **Write** `public/catalog.json` and `data/pins.json`.

Raw API responses are cached in `data/raw/` (gitignored — it holds the
fetched lyrics, which must never be committed). `--refresh` ignores the
cache; `--offline` builds from the cache alone, without the network — handy
while iterating, but whatever was not downloaded yet is silently left out and
nothing is pinned, so never commit an offline build of a cold cache. iTunes allows about 20 calls a minute, so a cold build takes the
better part of an hour; a warm one takes seconds.

**Pins.** `data/pins.json` records the iTunes collection chosen for each
seed row and the LRCLIB record chosen for each track. A pinned id is used as
is, so a rebuild cannot silently swap an album for another edition. To
re-pick one, delete its pin (or set it by hand to the id you want).

The search prefers the original edition but cannot always tell: when it
lands on a deluxe or anniversary one, Track List shows bonus tracks the album
never had. Find the original's collection id (an iTunes song search for one
of the hits lists every edition that has it), set the pin to it by hand and
rebuild — the lyric pins of the old edition's tracks can go, the build pins
the new ones. A pin set by hand skips the title and artist checks, so it is
also the way in for an album the search cannot match ("ABBA: The Album",
"Seal II", _American Fool_ by "John Cougar"). Where the store has no
original edition, the album stays as it is and BACKLOG.md says so.

**Re-pinning changes ids.** An album's id is its collection id and a song's
its track id, so a re-pinned album is, to every save, a different album: a
daily someone has started but not finished that asks about it starts afresh
on the new lineup (a finished one keeps its result; its recap leaves that
question out), and because past lineups are replayed to work out what is
resting, upcoming lineups can shift as well. Say which ids change in the PR.

The build ends with a list of things to look at: albums not found, hits not
on their album, tracks without a preview.

## `public/catalog.json`

One compact row per line. Types in `src/types.ts`.

```jsonc
{
  "artists": [{ "id": "michael-jackson", "n": "Michael Jackson" }],
  "albums": [
    {
      "id": "al269572838", // "al" + iTunes collection id
      "n": "Thriller",
      "a": "michael-jackson",
      "y": 1982,
      "g": "Pop",
      "t": "easy",
      "art": "is1-ssl.mzstatic.com/image/thumb/…/x.jpg", // + "/<n>x<n>bb.jpg"
      "tr": ["Wanna Be Startin' Somethin'", "…"],
      "h": [3, 4, 5], // indexes of the hits in tr
    },
  ],
  "songs": [
    {
      "id": "s269573364", // "s" + iTunes track id
      "n": "Billie Jean",
      "al": "al269572838",
      "p": "AudioPreview…/…p.m4a", // after PREVIEW_PREFIX
      "ly": 7050941,
      "lm": "fo", // LRCLIB record id; usable lyric modes
    },
  ],
}
```

## Lyrics at play time

`src/lib/lyricsApi.ts` fetches `https://lrclib.net/api/get/<id>` when a
lyric question is shown and keeps the result in memory for the session.
Because the lines are picked by deterministic code, everyone who gets the
same lyrics gets the same question. If LRCLIB edits a record so that it no
longer yields a usable line, the card says the lyrics won't load (and offers
to swap the question for a spare — PLAN §Game rules); the next catalogue
rebuild drops or re-pins the song.

## Why the clip is not the intro

Needle Drop plays the first seconds of Apple's 30-second preview, and that
preview usually starts mid-song. Playing the song's actual intro instead was
looked into on 2026-12-03 (the pages below were read that day) and cannot be
done with the sources this site can use today: free, keyless, called from
the browser, streamed from the provider. What was checked, so nobody has to
check again:

- **The preview is one fixed file.** A lookup returns a single `previewUrl`
  per track ("the 30-second preview file"). The Search API documents no
  parameter for the offset and no second asset, and the response says
  nothing about where in the song the snippet sits. Seeking only moves
  around inside those 30 seconds.
- **Where it starts is chosen when the music is delivered to Apple**, not by
  whoever plays it. Apple's music delivery specification has a per-track
  `preview_start_index`: "If not specified, the default is 45 seconds for
  content over 75 seconds in length and 0 seconds for shorter content."
  So only tracks of 75 seconds or less are previewed from 0:00 by default,
  and a label may have set any other start. The catalogue cannot tell which
  is which.
- **Deezer**, the other free, keyless source, is no way round it. Its terms
  allow sound recordings to be played only through Deezer's own widget, and
  say they may not be used "to create games or other applications that
  constitute or support a separate business". As observed that day (not
  documented by Deezer, so it may change): its API returns one 30-second
  extract per track with no offset parameter, answered a browser without an
  `Access-Control-Allow-Origin` header, and signed its preview URLs to
  expire within minutes, so they could not be kept in `catalog.json`.
- **The rest were not pursued.** Spotify and Apple's MusicKit need developer
  credentials, which the site does not use (not looked into further).
  YouTube's API terms are built around its own visible player; hiding one
  to use only its sound is not something they provide for, and was not
  explored. Hosting or cutting our own clips is ruled out by "no audio in
  the repo".

Sources: Apple's
[Search API](https://performance-partners.apple.com/search-api) and
[music specification](https://help.apple.com/itc/musicspec/en.lproj/static.html),
Deezer's [guidelines](https://developers.deezer.com/guidelines) and
[terms](https://developers.deezer.com/termsofuse).

## Guards

`src/lib/dataset.test.ts` runs against the real `catalog.json` in CI: schema
and id formats, every reference resolves, every game has a deep enough easy
pool, every question builds with four distinct choices, and a simulated year
of dailies never repeats a question inside its cooldown. The same for a year
of Deep Cuts dailies from their start date: every game gets five medium or
hard questions by five artists, and rests each for at least a week.
Filtered dailies are guarded too: one is on offer exactly when its pool can
rest a question for a week by ten artists (`MIN_FILTERED_WINDOW`,
`MIN_FILTERED_ARTISTS`), every one on offer plays 120 days without asking
anything from the week before, and the filters that have a daily today
(PLAN §Filtered dailies) must keep it — a rebuild that takes music away
from one of them fails CI.

## Rebuilding safely

Do it in a PR. Adding albums only adds candidates; removing or re-tiering an
album can change upcoming lineups (never a game in progress — a started
daily keeps its own lineup, as long as everything in it is still in the
catalogue: removing or re-pinning an album resets a game in progress that
was asking about it). Avoid merging a rebuild in the middle of a US
evening.
