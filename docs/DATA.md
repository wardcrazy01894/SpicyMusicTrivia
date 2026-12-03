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
calls, `--offline` and `--refresh` are as in the build. The file is written
anew each run and holds the years asked for, so widen the range rather than
run decade after decade: what was fetched before comes from the cache.

**Sources — free, no key, no account.**

- **Wikipedia**, through the MediaWiki API: the article
  "Billboard Year-End Hot 100 singles of _year_", one call a year. Only the
  table is read, and only its facts are kept — rank, title, artist. No
  article text is stored in the repository (the raw response stays in
  `data/raw/`, gitignored).
- **The iTunes Search API**: which album a charting song is on.

Looked into on 2026-12-03, so nobody has to again: Wikimedia sets no rate
for reading but asks for one request at a time, `maxlag` on unattended runs
and a descriptive `User-Agent` — preferably with a contact address, which
this script leaves out by default (set `SEED_USER_AGENT` to send your own
on a long run). ListenBrainz does publish listen counts without a token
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
3. Names do not give every compilation away, so the best three are checked
   on their own iTunes record (the album lookup the build uses, same cache
   file): released after the song charted — a reissue; fewer than three
   quarters of its tracks from within a year of each other
   (`STUDIO_SHARE`) — a compilation. The first that passes is the album,
   and its release year the row's.
4. Songs are grouped into albums (two editions are one album); the album's
   hits are its charting songs, best rank first. Albums the seed already
   has are dropped.

**The tier rule.** `E` when one of the album's songs finished a year in the
year-end top 10 (`EASY_TOP_RANK`) or at least two of its songs made a
year-end chart (`EASY_MIN_HITS`); otherwise `M`. Never `H`. It is a first
guess: "easy" means a household name, and a chart cannot see that an act is
forgotten, or that a famous album had one modest single.

**The file.** Seed rows with one more field, which the seed parser ignores:

```
E|Some Artist|Some Album|1984|Big Hit; Other Hit|# 1984 #3, 2 charting songs; itunes 123456789
```

— the best year-end rank and its year, how many songs charted, and the
iTunes collection the row was matched to.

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
every 4.2 seconds. The sample in the repository (the top 25 of 1984 and of 2014) took 54 calls: 23 of the 50 songs were in the seed already, the
other 27 cost a search and, on average, one lookup each. All of 1960–2025
is 6,600 songs: some 10,000 calls, about twelve hours, in as many sittings
as you like — everything fetched is cached, and a stopped run carries on
where it was.

**What to look at in review.** The album's year is the one iTunes gives
that edition, and can be a year off. A song first released on an expanded
reissue is credited to it (the sample's _Global Warming: Meltdown_). A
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
