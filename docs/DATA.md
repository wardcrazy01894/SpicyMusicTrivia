# Data

## What is in the repository — and what is not

| In the repo                                  | Not in the repo (fetched by the player's browser)      |
| -------------------------------------------- | ------------------------------------------------------ |
| `data/albums.psv` — the hand-kept album list | audio: 30-second previews stream from Apple            |
| `data/pins.json` — which iTunes / LRCLIB ids | artwork: served by Apple at the size asked for         |
| `data/genres.json` — genre corrections       |                                                        |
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
  medium, `H` hard (free play, and the Deep Cuts dailies, which plan one
  hard and two medium questions a day). `D` is easy within its decade: a hit of its time that is
  no household name now. It is built as a medium album marked `de`, and a
  daily for decades the player picked counts it as easy (PLAN §Filtered
  dailies). `G` is the same for a genre: easy within its genre (`ge`), for
  music with a following of its own — worship songs. `B` is both at
  once, and the usual choice for music its own audience knows and others do
  not (90s country, 2000s rock radio): easy for whoever picks its decade or
  its genre. A **starred** tier
  (`E*`, `M*`, `H*`) is a **songs-only row**: a hit that has no album to be
  matched to — it came out as a single, on a soundtrack, a compilation or a
  later edition. The row names whatever iTunes record carries the song and
  is pinned to it; its hits are asked in the three song games, and the
  record is never asked as an album, suggested as one or offered as a wrong
  answer (`so` in the catalogue). Its year is the SONG's. It must be
  pinned (the build refuses it otherwise: no search would settle on a
  single), may have a single track, and a song belongs to one row: a hit
  named on a songs-only row and on an album row is kept on whichever comes
  first in the file ("two hits name one track"), and one act's songs on one
  record go on ONE row. The rule (the
  owner's, 2026-12-03): every charting song iTunes carries is playable,
  with or without its album. Be stricter with `E` the older the album: the official daily
  should lean to what people know today. Never shown to players.
- **hits** — the songs asked in Needle Drop, Finish the Lyric and Who Sang
  It?, and the tracks blacked out at the first stage of Track List.
  A hit can carry **a rating of its own**, for the song games only, with a
  mark before its title: `+Title` is easy everywhere whatever its row is (a
  famous song on a record nobody knows); `-Title` is one notch below its
  row (a lesser single on a famous album: on an `E` row it is asked like a
  `B` song, easy only for whoever picks its decade or genre; on a `B`, `D`
  or `G` row plain medium; on an `M` row hard). A title can therefore not
  begin with `+` or `-`: a leading one is always read as a mark. The album's own questions
  (Track List, Cover Story) keep the row's tier. The catalogue carries it
  as `t` (and `de`, `ge`) on the song (`songRating`, `Song.t`). First used
  on 2026-12-04, for 140 songs: the lesser hits on albums rated easy for
  one named song in the 70s, 80s and 90s chart passes, and the chart songs
  ranked 41-100 that were added to easy albums that day. Marked by what is
  known about each song, not by a rule: a year-end chart place alone says
  little about what is known today ("September" was number 78).

To add an album, add a line and run the build. Check the genre iTunes files
it under: one that `GENRE_OF` (`src/lib/filter.ts`) does not know lands in
"Other", and can be given a group in the same PR — but only if no album
already in the live catalogue carries that label (PLAN §Free-play filters). To request one without
touching the repo, use the 🐛 button on the site.

An album iTunes files under the wrong genre is moved in `data/genres.json`
(§The build, Genres), never by changing `GENRE_OF`.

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
`--out FILE` move the cache and the output, `--seed FILE` reads another
seed than `data/albums.psv` (read only: the script's tests use it).

**What it does beyond candidate rows** — three things that were done by
hand for about a thousand songs on 2026-12-04, so that next year's chart
needs no hand work:

- **A charting song for a row already in the seed.** When a song's album
  is a seed row but the song is not among that row's hits, the song games
  never ask it. The script names it under
  `hits to add to rows already in the seed` (step 8 below) — a section,
  never a row, and never an edit to the seed.
- **Acts and titles are matched forgivingly** (`scripts/lib/match.mjs`,
  "Matching" below), wherever the script decides "is this chart entry this
  store result, this seed row".
- **A song no record was found for is searched for by its title**, and
  proposed on whatever copy by the act the store has (step 6); one with
  none is named under `no copy by the act in the store`.

**The file is merged into, not overwritten.** Every row records the chart
place behind each of its hits (`at 1984#3 1985#40`, below), and a merge
removes from the old file exactly the places this run settled again — for
those, this run's answer stands, row or no row — and nothing else. A hit
goes when every place it is known by was settled again and this run did
not put it there; a row goes when no hit is left. So a narrow run cannot
wipe out a wide one: an album with a 1984 hit and a 1985 hit keeps its
row, and its 1985 hit, when only 1984 is read again and its song lands
elsewhere. A place still pending, or one iTunes gave an empty answer for,
is not settled and removes nothing. Where both the file and the run have
an album, the row is this run's (year, collection, notes) with the hits of
both that still stand, best place first. A row written before places were
recorded still reads: its first hit is at the best place — all that was
written — and the places of its other hits are unknown; those hits (and
the old rank, if nothing known is left) stay until a `--replace` run.
`--replace` writes the file anew, which is what a full run wants — but only
when the run has been through every year it was asked for. Until then, and
for good if the run is interrupted, crashes, is blocked or stops itself, the
file it replaces (which may hold a whole earlier run) stays as it is, and
this run's rows are in `data/candidates.psv.partial` beside it (gitignored;
the script says so as it exits). Run the same command again to finish —
what is cached is not asked twice — or move the `.partial` over the file to
take it as it is. Songs left pending do not hold the replacement back: the
file's head says what is missing. A file with a row
the script did not write (edited by hand) is refused, untouched, unless
`--replace` is given.

**Leaving it running.** The full run is half a day, so the script is built
to be left alone (`scripts/lib/fetcher.mjs`, `lookups.mjs`, `run.mjs`):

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
- **An empty iTunes answer is not guessed at: it is believed only between
  two good answers.** iTunes answers 200 and "no results" when it has
  nothing — a song it does not sell, an album that has left the store — and
  also when it throttles. So when a song search, an album lookup or an
  artist's album list comes back empty, the script asks iTunes for something
  known to be there — the canary — **and then asks the question again**.
  The canary is of the question's own kind, since nothing says iTunes limits
  searches and lookups alike: a song search is checked against a search for
  a song every store has (`CANARY_SEARCH_URL` in `scripts/lib/run.mjs`), an
  album or an artist list against the record of one album (`CANARY_URL`).
  Both are asked once before anything else: if either does not answer, the
  run stops there (`STOPPED ASKING: the … canary did not answer…`) rather
  than find out hours in — it means iTunes is refusing the connection, or
  the canary itself has left the store.
  - **The canary answers at once, and the question comes back empty again:
    the empty answer is genuine.** No back-off, no failure counted. (Asking
    again is what catches a short spell of throttling that was over by the
    time the canary was asked.) Each such answer costs two more calls: a few
    hundred over a whole run.
    - A song search: the song is searched for once more, by its title
      alone (step 6 below; that one search has no canary of its own, since
      nothing rests on its being empty). A copy by the act found that way
      is a songs-only row like any other. Otherwise **"iTunes had
      nothing"** for the song. It is listed
      apart — not among the songs looked up and found on no album — its
      chart place is not settled, so a merge removes nothing for it, and it
      is asked again on every run (an empty answer is never cached). The
      summary and the head of the file say how many
      (`ITUNES HAD NOTHING: 212 songs…`); the 1960s have hundreds, and the
      run is complete all the same.
    - An album lookup: the album is **"gone from the store"** — the search
      index still names it, the store has no record. The next album the
      search named is tried; if there is none the song is listed under
      `gone from the store`. The id is not asked for again that run, and
      nothing is written to the cache the build shares. The summary lists
      the albums, the file's head counts them (`GONE FROM THE STORE: …`).
      An album whose record comes back **without its tracks** (the
      collection row says twelve, and none follow) is the same thing: an
      empty answer, never an album of no tracks, and never cached.
    - An artist's album list: the row is written without its reissue
      check, with the note
      `no album list on iTunes: not checked for a reissue`.
  - **The canary comes back empty too, or fails: iTunes is throttling.**
    The fetcher backs off as for a refusal (`Retry-After`, then 30 s
    doubling) and asks the canary again; when it answers, the original
    question is asked again, and if that is empty it is checked the same
    way — up to three times (`CANARY_ROUNDS`), then the song is **pending**
    (`still empty while iTunes was throttling`). A canary that stays
    unanswered through its 4 tries leaves the song pending too; twelve
    failures in a row and iTunes is called blocked. Those failures are the
    canary's own — a song iTunes does not have never counts toward
    "blocked", however many there are.
  - The canary obeys `--max-calls` and `--offline` like any other call:
    when it cannot be asked the song is pending, never "nothing".
  - An empty answer an older run left in the cache is not believed: asked
    again.
- **One song cannot stop the run.** An error thrown anywhere in a song's
  turn — the seed check, the lookups, the filing — or while a chart is
  read (an answer of a shape nobody foresaw) leaves that song pending, or
  that year `CHART NOT READ`, with the error's message, and the run goes
  on. (An answer whose `results` is not a list of records is read as an
  empty one.) The same song will fail the same way on a rerun: the message
  is there to fix the script by. **The same error from five songs in a row**
  (`SAME_ERROR_STOP`) is the script's fault rather than one odd answer's:
  the run stops there, saying so (`STOPPED ASKING: the same error…`),
  instead of making calls for hours.
- **However it ends** — finished, blocked, crashed, Ctrl-C, `kill` — the
  output file holds what was found by then, and its first lines say what
  is missing: `INCOMPLETE`, `STOPPED ASKING`, `CHART NOT READ`,
  `CHART LOOKS WRONG`, `PENDING` — and, without making the run incomplete,
  `ITUNES HAD NOTHING` and `GONE FROM THE STORE`. It is also rewritten
  after every year (with `--replace`, its `.partial` is), so even `kill -9`
  or a power cut costs one year's rows at most. (Ctrl-C and `kill` are tested on the script itself:
  it exits 130 or 143, and the file it leaves parses.)
- **Exit code 0 means complete**: every chart read whole, every song looked
  up — the songs iTunes has nothing for and the albums gone from the store
  are answers, listed, not gaps. Anything else is 1 (130
  for Ctrl-C, 143 for `kill`). Run the same command again and only what is
  pending is asked.

```bash
SEED_USER_AGENT='seed-from-charts/1.0 (you@example.org)' \
  caffeinate -i npm run seed-from-charts -- --from 1960 --to 2025 --replace \
  2>&1 | tee seed-run.log
```

(`caffeinate -i` keeps a Mac awake; the log is not for committing.)

**Genre charts: `--chart alternative`, `--chart rock`.** The Hot 100 is
where the catalogue began, and rock and alternative radio hits mostly never
crossed over to it — in 2026-12 the 2010s had two rock albums. Wikipedia
has no year-end lists for those charts, but it lists every song that
reached **number one** on Billboard's Alternative Airplay (once Modern Rock
Tracks, then Alternative Songs) and Mainstream Rock charts, a page a decade
from the 1990s on (`CHARTS`, `readNumberOnes` in
`scripts/lib/number-ones.mjs`; about 465 and 530 songs for 1990–2026).

```bash
npm run seed-from-charts -- --chart alternative --from 2000 --to 2009
npm run seed-from-charts -- --chart rock --from 2000 --to 2009
```

- A song belongs to the year it FIRST reached number one. Its place in that
  year (`2004 #2`) is its turn among the year's number ones, the most
  weeks at the top first. So `--top 3` is a year's three longest runs. (The
  pages also mark Billboard's number one of each year; it moves no rank —
  it is often the mark of the year after the one the song is filed under —
  and is kept on the entry as `top`.) The song still at number one as a
  decade began is on two pages, and belongs to the earlier.
- A genre chart writes to a file of its own, `data/candidates-<chart>.psv`
  (the places of one chart mean nothing in another's file), merged into the
  same way.
- The tier it proposes is `E` only for a year's longest run, else `M` —
  and an `M` there is a hit of its genre, usually a `B` in the seed. Which
  few belong in the official daily is a person's call, as ever. `--report`
  counts by the same rule.
- A year the chart has no list for is `CHART NOT READ`, and a page whose
  table gave no number one for a year, or a row without a song, an artist
  or a year, is `CHART LOOKS WRONG`.

**Sources — free, no key, no account.**

- **Wikipedia**, through the MediaWiki API: the article
  "Billboard Year-End Hot 100 singles of _year_", one call a year (a genre
  chart: its list of number ones, one call a decade). Only the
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
the environment, never in a file here. (`SEED_WIKI_API` is a hook for the
script's own tests: it moves the chart requests to a server on this
machine, and the script refuses any host but `127.0.0.1` or `localhost`.) The summary tells a page that does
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
   without a call. (A seed hit is compared by its plain name: a `+` or
   `-` mark is not part of it.)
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
   call (`lookup?id=A,B,C`), and each is cached on its own as the build
   would cache it — it is the build's own cache file, so it must be the
   album whole. Measured on 2026-12-03 with `limit=200` over albums of 203,
   165, 79 and 10 tracks: 457 rows came back, each album's together — 200,
   165, 78 and 10 tracks — and the two long ones were row for row what a
   lookup of each alone gave. So the cap of 200 is **per album**, and a
   batch cuts an album only where a single lookup does. The script does
   not lean on that staying true: a batched album is kept only if its
   tracks number what its own record says (`trackCount`) and fewer than
   180 (`LOOKUP_LIMIT` − `BATCH_MARGIN`); any other, and one the answer
   lacks, is asked for alone, by the build's own URL. (About one album in
   ten has a video or a track not sold in the US and is a track short of
   its count either way — 4 of 39 in the sample's cache — which costs that
   one extra call.) A test holds the build's `albumTracks` to the same
   result from this cache file as from its own lookup. Albums already in
   the cache are not asked for, and if the likeliest is there and passes,
   nothing is.
4. The artist's album list (the build's `itunes/artist-<id>.json`) then
   settles the edition (`originalsOf`, `settleEdition`):
   - an album whose title this one extends (_Global Warming_ for _Global
     Warming: Meltdown_), most of whose tracks are on this record too: if
     the hit is on the original, **the original is the row**; if not, the
     row stays — the hit is on no other album — with the note
     `reissue of <title>`;
   - at least half the tracks older than the album itself, **the hit
     among them**, and no original on iTunes (_Talk Dirty_, the US edition
     of an album not sold there): the note
     `repackage? most tracks date from <year>`. A hit that dates from the
     album's own year is new on it, so the album is an ordinary one whose
     other tracks iTunes dates early — singles that came first, or dates
     that are simply wrong (_Self Control_, 1984, has six of its ten tracks
     dated 1983) — and gets no note;
   - an earlier edition under the same title, at most two years back
     (_Break Out (1983 Version)_): the row takes **its** year, with the
     note `year from an earlier edition (itunes <id>)`.
5. **No studio album? The song is proposed all the same, as a songs-only
   row.** Every charting song iTunes carries should end up playable. So
   when step 2 leaves no album, or every album fails step 3, the song goes
   to the record that carries **the hit itself** (`carrier`, in
   `rankAlbums`) — chosen from the search already made, so it costs no
   call. Every record the search named with that title by that act counts,
   the ones turned down above included; in this order: an album that
   passed the name checks (so a song whose album failed step 3 as a
   reissue, a compilation or a single stays on **that record**), the act's
   own single or EP, a soundtrack (whoever it is credited to), the act's
   own compilation, another act's album, a various-artists set; within one
   kind the earliest release, then the lowest id. Never another take —
   live, remix, karaoke, instrumental, acoustic, demo, re-recorded, a
   tribute — and never a bleeped copy when an original is there. A record
   the run has learned does not carry the song (gone from the store, or
   its own track list lacks it) is passed over for the next. The row's
   artist is the **hit's** act as iTunes writes it on the track, never the
   compilation's or the other act's; its album is the record's name as it
   stands (`Some Hit - Single`: a single is not the album of that name);
   its year is the **song's** — the track's own date, at most the chart
   year — not the compilation's.
6. **No such record either? The store is searched by the title alone**
   (`byTitle` in `run.mjs`, `pickCopy` in `charts.mjs`): one more song
   search, `entity=song&attribute=songTerm`, 200 results, cached as
   `itunes/title-search-<title>.json`. This is what finds a song the first
   search missed because the store files the act under another spelling,
   or has only another take of it. Kept: results with that title by that
   act ("Matching" below) — among them what the first search named, less
   the records the run has learned do not carry the song. Dropped:
   karaoke, a tribute, "originally performed by", "made famous by", a
   lullaby or instrumental version — by the track's, the record's or
   either artist's name (a word of the song's own title apart: "Lullaby"
   is a song). Then **a plain studio copy first** (a remaster, a single or
   album version, a mono mix: all plain); **a remix, an edit, a
   re-recording or another take (acoustic, demo) when that is all there
   is; a live take only last.** Within one kind: the act alone before a
   credit it shares with somebody, an original before a bleeped copy, the
   act's own record before another act's or a various-artists set, the
   earliest release, the lowest id. The song
   becomes a **songs-only row pinned to that collection**, and its note
   says how it was found — `songs only: found by title`, and for anything
   but the plain copy `…, a remix (no plain copy in the store)`,
   `an edit`, `a re-recording`, `another take`, or
   `…, a live take (no studio copy in the store)`. The hit keeps its plain
   name ("(Live)" and "(Club Remix)" are edition noise to the build).
   A song with no copy by the act is settled as
   **`no copy by the act in the store`** and named, one a line, in the
   summary and at the head of the file (the old reasons — `not found`,
   `live or tribute`, `gone from the store` — are in the run's log, where
   it says why it went searching by title). The search answers with at
   most 200 songs, so for a very common title the act's own copy can fall
   outside it: "no copy" means none among those — and not only for
   common titles: of the 84 number ones the genre-chart runs of 2026-12-24
   settled this way or left unmatched, 82 were in the store after all
   (the store's song search had not named them), most on a plain studio
   album. So read the list as "look by hand": the act's own songs
   (`lookup?id=<artistId>&entity=song`) find what the search does not. If the title search comes back
   empty it is put to the canary like any other empty answer — except
   after a first search already proved empty: then the song is "iTunes had
   nothing" either way, and is asked again next run.
7. Songs are grouped into rows: albums by act and title (two editions are
   one album), songs-only rows by collection and act (two acts on one
   compilation are two rows, each under its own name). The hits are the
   charting songs, best rank first. A collection is never both: if it is
   some song's vetted album, a songs-only pick for it is just one more hit
   on that album row. Albums the seed already has are dropped; a songs-only
   row is not — its hit is not in the seed — and when the seed has that
   very record it says so: `in the seed as an album: add the hit there`
   (or `… as a songs-only row: …`).
8. **Hits to add to rows already in the seed** (`hitsToAdd`). An album the
   seed has is dropped as a candidate — but each of its charting songs
   that is not among the seed row's hits is named, under the seed row's
   own artist and album, with its chart places:

   ```
   # hits to add to rows already in the seed: 2
   #   Some Artist | Some Album: Late Hit (1985 #12, 1984 #40)
   #   Other Artist | One Hit - Single: Other Side (1984 #61)
   ```

   The same lines (without the `#`) are in the run's summary. A songs-only
   row noted `in the seed as …` is named here too. Rows the file already
   held are looked at as well, so a candidate moved into the seed without
   one of its hits shows up. Adding the hit is by hand: the script never
   edits `data/albums.psv`. Once the hit is on its row the line is gone.

**Matching** (`scripts/lib/match.mjs`, a table of spellings in its test).
Forgiving on spelling, never on identity.

- **Acts** (`sameAct`). Case, accents and punctuation apart; a leading
  "The" is optional; initials close up (`T.I.` = `TI` = `T. I.`, `R.E.M.`,
  `B.o.B`, `M.I.A.`); `JAY-Z` = `Jay-Z` = `JAŸ-Z`; and a short table of
  other names (`ACT_ALIASES`: P!nk = Pink, Lady A = Lady Antebellum,
  HUNTR/X = Huntrix, Ricky Nelson = Rick Nelson — add to it when the store
  renames somebody; a key is ONE act's name as it is compared, never a
  whole credit, since a credit is split into its acts first). Two real
  cases the rules below do not pair, and that no entry in the table mends
  cleanly: "Hall & Oates" and the store's "Daryl Hall & John Oates",
  "Dawn" and "Tony Orlando & Dawn". Their songs come out under "no copy
  by the act" or "hits to add", for a look by hand. A joint credit — "A featuring B", "A & B", "A and
  B", "A with B" — leads with A: it matches A alone, a duet the store
  credits to either one (the second act only by a name of two words or
  more: one word after an "&" is as likely the rest of a band's name, and
  "Earth, Wind & Fire" is not "Fire"), A with others joined on ("A & The
  Band"), and another joint credit that leads with A. Whole names only,
  never a name that merely contains the act's: "Pink" is not "Pink
  Floyd", "Ray Charles" is not "The Ray Charles Singers", "Johnny
  Rivers" is not "Johnny Reid", nor an act called "Johnny"; the "Simon"
  of "Simon & Garfunkel" is not "Paul Simon". An act is compared with the
  store's artist, never with a track name (the act Truth Hurts is not the
  Lizzo song).
- **Titles** (`sameTitle`). Edition noise apart, as before. A
  parenthetical is optional on either side, read out or left out, and a
  title with one also matches a run of at least three of its words that
  is at least half of it ("(I Can't Help) Falling in Love With You" =
  "Can't Help Falling in Love") — but not a run that lies wholly inside
  the parenthetical, which is the aside's words and another song's title
  as likely as not ("Let It Be (Let It Be Me Now)" is not "Let It Be
  Me"). "Part II" = "Pt. 2" = "Pt. II"; number
  words are digits ("1, 2 Step" = "One, Two Step"); a starred letter is
  any one letter (`F**k You` = `Fuck You`); spaces and hyphens do not
  count ("Everytime" = "Every Time", "Loco-Motion" = "Locomotion"); and
  "A/B" is A, is B, and is "Medley: A / B".

**The tier rule.** `E` when one of the album's songs finished a year in the
year-end top 10 (`EASY_TOP_RANK`) or at least two of its songs made a
year-end chart (`EASY_MIN_HITS`); otherwise `M`. Never `H`. A row noted
`reissue of …` or `repackage? …` is `M` at most, whatever its hit: it is
not a new studio album until a person says so. It is a first
guess: "easy" means a household name, and a chart cannot see that an act is
forgotten, or that a famous album had one modest single. A songs-only row
is tiered by the same rule, on its own songs.

**The file.** Seed rows with one more field, which the seed parser ignores:

```
E|Some Artist|Some Album|1984|Big Hit; Other Hit|# 1984 #3, 2 charting songs; itunes 123456789; genre Pop; at 1984#3+1985#88 1984#40
M|Some Artist|Some Album: Encore|1984|Late Hit|# 1985 #2; itunes 123456790; genre Pop; at 1985#2; reissue of Some Album
M*|Other Artist|One Hit - Single|1984|One Hit|# 1984 #61; itunes 123456791; genre Pop; at 1984#61; songs only: single
```

A **star after the tier** (`E*`, `M*`) marks a songs-only row: the build
pins it to that iTunes collection and makes its hits playable in the three
song games; the record itself is never asked as an album. Its last note
says why there is no album — `songs only: single`, `compilation`,
`soundtrack`, `reissue`, `another act's album`… The seed parser reads the
star (`songsOnly`), and the file reads back, merges and is rewritten with
it like any other row.

— the best year-end rank and its year, how many songs charted, the iTunes
collection the row was matched to, its iTunes genre, `at` — the chart
place of each hit as `year#rank`, one word a hit in the hits' order, `+`
between the places of a song that charted in two years, `?` for a place an
older file did not record: what a merge goes by — and any notes. Above
the rows, comment lines say which charts were read, how many albums and —
apart — how many songs-only rows there are
(`212 albums (150 E, 62 M) and 148 songs-only rows`), how many songs iTunes
had nothing for, and whether the run was complete — and, last, the two
sections that are work for a person and no rows:
`hits to add to rows already in the seed` and
`no copy by the act in the store`, a song a line. The run's summary
counts them apart the same way, the songs-only picks by reason, and
prints the same two sections.

**From candidate to seed row** — by hand, in a reviewed PR:

1. Read the row. Is it the album you would name for that song? Is the tier
   right? A starred row is worth a second look: is there a studio album
   after all (write that row instead), and if it is noted
   `in the seed as …`, add the hit to the seed's row rather than a second
   one. A row `found by title` is on whatever copy the store had: when
   its note names a remix, an edit, a re-recording or a live take, that
   is the recording players will hear. The run's summary names every
   song with `no copy by the act in the store`; one of those, or one
   iTunes had nothing for, may be worth a hand-written row.
2. Move the row into `data/albums.psv` (the last field may stay or go).
3. To hold the build to the same edition, put the `itunes` number in
   `data/pins.json` under the row's key (§Pins) — otherwise the build
   searches by name, and usually lands on the same record.
4. Add each song under `hits to add to rows already in the seed` to its
   row's hits in `data/albums.psv` (a `+` or `-` mark is yours to give).
5. `npm run build-catalog`, and read its list of things to look at.

`--report` prints, for every decade-and-genre mix (and each whole decade
and genre) that gets a candidate, the easy albums it has in the live
catalogue, what the candidates would add, and whether that newly reaches
the depth a filtered daily needs (`MIN_FILTERED_WINDOW`,
`MIN_FILTERED_ARTISTS`: 67 easy albums by 10 artists, or 14 for the mixed
games). It counts albums only — a songs-only row adds to no album count —
and the build's own numbers decide.

**Cost.** iTunes allows about 20 calls a minute; the script makes one
every 4.2 seconds, one at a time. A song already in the seed costs nothing.
Any other costs one search, at most one album lookup (the batched one; none
when the albums are cached or the search names no album), and one album
list per artist not seen before; a song no record was found for costs one
more search, by its title (two and a canary when that comes back empty
and has to be proved) — and now and then a canary: at most one a
minute while songs iTunes does not have come in a row, one for each album
gone from the store. Measured on 2026-12-03 from a cold cache:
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
dates are sometimes wrong — the note is only given when the hit's own date
is early too, so a repackage whose hit iTunes dates to the new record goes
unflagged. An artist's album list stops at 200 records, so a very prolific
act's original can go unseen. A bonus track of a later edition can put a
single on an album it was never on (_Philadelphia Freedom_). A
compilation whose tracks all carry one date and whose name gives nothing
away would pass. An artist is matched by whole name, so a tribute act
that takes the artist's name exactly could slip through if its record is
not called a tribute; one named "The X Experience" cannot. Double A-sides give two songs with one rank. The looser
match has its own price: a title with a parenthetical matches a shorter
title that is a run of its words, "A/B" matches a song called just A, and
two joint credits that lead with the same act are one act — so look twice
at a row `found by title`, and at a hit to add whose title is not quite
the chart's.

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

**Genres.** An album's genre is the label iTunes files its record under,
and the store is sometimes wrong: Switchfoot's _The Beautiful Letdown_ is
"Pop" there, so a Pop daily asked "Meant to Live" (issue #108).
`data/genres.json` corrects one album at a time:

```json
{ "switchfoot|the beautiful letdown": "Rock" }
```

The key is the album's key in `data/pins.json` (`seedKey`: artist and album,
lower case, punctuation dropped). The value is one of the app's genre groups
— Pop, Rock, Alternative, Hip-Hop, R&B, Country, Gospel & Worship — and not
an iTunes label; "Other" is not accepted. The build writes the album's `g`
as a label that `genreOf` reads back as that group (`GROUP_LABEL` in
`scripts/lib/catalog.mjs`; a test holds the two together) and stops on a
group it does not know or a key that is no row of the seed, so an override
cannot go stale when a row is renamed. An album with no entry keeps what
iTunes says. Moving an album changes the filtered dailies of the group it
leaves and the one it joins, from the first day of the refreshed catalogue
(PLAN §A day's catalogue) — as adding an album does. Rebuild after editing the
file: a guard on the real catalogue (`scripts/lib/catalog.test.mjs`) fails while
`public/catalog.json` does not carry an override.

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
      // "de": 1 on a medium album that is easy within its decade (seed tier D)
      // "ge": 1 on one that is easy within its genre (seed tier G)
      // "so": 1 on a songs-only record (a starred tier): id "al<collection>-<artist>",
      //   "tr" holds its hits only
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
      // Only on a song marked in the seed: its own rating in the song games,
      // in place of its album's ("t" alone = no "de"/"ge").
      "t": "medium",
      "de": 1,
      "ge": 1,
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
of Deep Cuts dailies from their start date: every game gets five questions
by five artists, the three planned slots never easy and a hard one every
day, and rests each for at least a week. Every one-tick filter's Deep Cuts
boards are played for 45 days the same way.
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
was asking about it). A rebuild can merge at any hour: the deploy
publishes it for the UTC day after next (the dated exceptions aside:
2026-12-24's), and nobody's day in progress changes (PLAN §A day's
catalogue).

## What is in, and what is left out (final as of 2026-12-04)

The catalogue was closed on 2026-12-04 against the owner's aim: **every
song of every year-end Hot 100, 1960–2026, is in the game wherever the
store has any copy by the act** — the original, or a remix, an edit or a
re-recording when that is all there is, and a live take when it was the
hit or the only copy. Albums come in with their songs; there is no album
list of its own to complete.

(An earlier version of this section, the same day, called songs ranked
41–100 "consciously left out" under "the owner's rule". That cutoff was
Claude's reading of "high in the charts", not the owner's; the owner
corrected it and the remaining songs were added.)

Where that leaves each decade (7,611 songs; 6,732 chart entries, a song
that charted in two years counted twice):

| Decade | Chart entries in | Not in |
| ------ | ---------------- | ------ |
| 1960s  | 997 of 1,001     | 4      |
| 1970s  | 1,003 of 1,006   | 3      |
| 1980s  | 992 of 1,000     | 8      |
| 1990s  | 1,004 of 1,024   | 20     |
| 2000s  | 996 of 1,000     | 4      |
| 2010s  | 997 of 1,000     | 3      |
| 2020s  | 701 of 701       | 0      |

### The songs left out: the owner's decision, 2026-12-04

These 41 songs (42 chart entries) have no usable copy by the act in the
store: a title search, a search by act and title, and a search with other
spellings of the title each gave nothing, only covers, karaoke versions or
other songs of the same name. The owner looked the list over and accepted
it. They are left out on purpose; if the store gains one, add a songs-only
row and pin it.

| Year      | Rank   | Song                                                             |
| --------- | ------ | ---------------------------------------------------------------- |
| 1963      | 65     | Johnny Mathis, "What Will Mary Say"                              |
| 1963      | 91     | The Dartells, "Hot Pastrami"                                     |
| 1966      | 18     | Johnny Rivers, "Poor Side of Town"                               |
| 1967      | 92     | Bill Cosby, "Little Ole Man (Uptight, Everything's Alright)"     |
| 1971      | 68     | Freddie Hart, "Easy Loving"                                      |
| 1971      | 87     | The Buoys, "Timothy"                                             |
| 1977      | 49     | Johnny Rivers, "Swayin' to the Music (Slow Dancing)"             |
| 1980      | 99     | Joe Walsh, "All Night Long"                                      |
| 1981      | 50     | Franke and the Knockouts, "Sweetheart"                           |
| 1981      | 93     | The Beach Boys, "The Beach Boys Medley"                          |
| 1981      | 96     | Gary Wright, "Really Wanna Know You"                             |
| 1982      | 97     | Greg Guidry, "Goin' Down"                                        |
| 1985      | 34     | The Honeydrippers, "Sea of Love"                                 |
| 1986      | 92     | Paul McCartney, "Spies Like Us"                                  |
| 1989      | 98     | Ann Wilson and Robin Zander, "Surrender to Me"                   |
| 1990      | 69     | Tyler Collins, "Girls Nite Out"                                  |
| 1990      | 95     | A'me Lorain, "Whole Wide World"                                  |
| 1990      | 97     | Jive Bunny and the Mastermixers, "Swing the Mood"                |
| 1991      | 40     | Rythm Syndicate, "P.A.S.S.I.O.N."                                |
| 1991      | 61     | The KLF, "3 a.m. Eternal"                                        |
| 1991      | 98     | Salt-N-Pepa, "Do You Want Me"                                    |
| 1992      | 86     | The KLF, "Justified and Ancient"                                 |
| 1993      | 24     | Paperboy, "Ditty"                                                |
| 1994      | 55     | Domino, "Getto Jam"                                              |
| 1995      | 53     | Dr. Dre, "Keep Their Heads Ringin'"                              |
| 1995      | 76     | 20 Fingers featuring Gillette, "Short Dick Man"                  |
| 1995      | 84     | AZ, "Sugar Hill" (an instrumental only)                          |
| 1995      | 96     | N II U, "I Miss You"                                             |
| 1996      | 57     | Busta Rhymes, "Everything Remains Raw"                           |
| 1996      | 66     | Adam Clayton and Larry Mullen, "Theme from Mission: Impossible"  |
| 1997      | 58     | Magoo and Timbaland, "Up Jumps da Boogie"                        |
| 1997      | 72     | Various Artists, "ESPN Presents The Jock Jam"                    |
| 1997      | 92     | Mr. President, "Coco Jamboo"                                     |
| 1998–1999 | 61, 31 | Divine, "Lately"                                                 |
| 2002      | 40     | Truth Hurts featuring Rakim, "Addictive"                         |
| 2002      | 44     | Ja Rule featuring Ashanti, Charli Baltimore and Vita, "Down 4 U" |
| 2005      | 49     | Trillville featuring Cutty, "Some Cut"                           |
| 2008      | 76     | David Archuleta, "Crush"                                         |
| 2010      | 53     | Jay Sean featuring Sean Paul and Lil Jon, "Do You Remember"      |
| 2012      | 92     | Cash Out, "Cashin' Out"                                          |
| 2016      | 97     | Future, "Wicked"                                                 |

In the game on a copy that is not the plain original, because it was the
only one by the act: live takes of Mitch Ryder's "Devil with a Blue Dress
On", New Colony Six's "Things I'd Like to Say", Pearl Jam's "Long Road",
Daddy Yankee's "Rompe", Tesla's "Signs" (a later live take than the hit's)
and Johnny Rivers' "Memphis" and "The Seventh Son" (his hits were live
recordings); re-recordings such as The Reflections' "(Just Like) Romeo and
Juliet" (2024) and Ray Charles' "Here We Go Again" (the 2004 duet with
Norah Jones); and some forty remixes and edits across the decades. Tracie
Spencer's "This House" is in as the store titles it, "In This House". "Oh
Woman, Oh Why" is in as the other side of Paul McCartney's "Another Day".
Four of the songs added last have no preview clip, so they are asked in
the lyric games only: Jimmy Charles' "A Million to One", The Echoes'
"Baby Blue", James Darren's "Her Royal Majesty", Sandy Posey's "I Take It
Back".

The counts come from matching chart titles to catalogue titles; thirteen
entries the matcher could not pair are in under another spelling or
credit ("Hey Mickey"; UB40's "(I Can't Help) Falling in Love With You";
"Tracy's Theme" under Spencer Ross; "Jambalaya" under John Fogerty; "Ooh
Baby Baby"; "I'm Henry the VIII, I Am"; "Big Things Poppin'"; "Sensual
Seduction"; "The Party Continues" under Jermaine Dupri; "Stutter"; "Sexy
Can I"; "Slide"; "Free") and are counted as in.

**After this, the catalogue changes only for new music:** a new year's
chart, and whatever the owner asks for by name.
