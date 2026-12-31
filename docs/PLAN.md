# SpicyMusicTrivia — plan and architecture

## The games

Seven kinds of question, and three games that mix five of them. Internally a
kind is a `Kind` and a game is a `Mode` (`src/types.ts`); the mode id (`mix`,
`tracks`, `cover`, `clip`, `finish`, `lyric`, `eras`, `spin`, `whose`,
`year`) keys every save, streak and leaderboard — never rename one. `KINDS`
is the five the decade games draw one of each from (and the Mixtape did,
until 2026-12-15). Whose Album? (`whose`, added for issue #71) and What
Year? (`year`) were each appended at the end of `MODES` and are in
`ALL_KINDS`, so adding them re-rolled none of the others. `MIX_KINDS` is the
seven the Mixtape picks its five from since 2026-12-15 (§Daily selection):
a list of its own, so a kind added later does not join the Mixtape by
accident.

| Game                | Id       | You see                                  | You answer                       |
| ------------------- | -------- | ---------------------------------------- | -------------------------------- |
| 📼 Daily Mixtape    | `mix`    | five of the kinds below, a clip always   | —                                |
| 💿 Track List       | `tracks` | the album's track list, hits blacked out | the album (autocomplete)         |
| 🖼️ Cover Story      | `cover`  | a pixelated album cover, nothing else    | the artist (autocomplete)        |
| 🎧 Needle Drop      | `clip`   | two seconds of a song                    | the song title (autocomplete)    |
| 🎤 Finish the Lyric | `finish` | a line with its ending missing           | the missing words (typed freely) |
| ✍️ Who Sang It?     | `lyric`  | the first two lines of a song            | the artist (autocomplete)        |
| 📀 Whose Album?     | `whose`  | the album's track list, hits blacked out | the artist (autocomplete)        |
| 📅 What Year?       | `year`   | a song's title, its artist and its clip  | the year it came out (typed)     |

The home screen leads with **Needle Drop** (the headliner), then the Daily
Mixtape, then the other six games (Whose Album? beside its sibling, Track
List; What Year? last). That is presentation only: the order a
day's games are drawn in (`MODES`) is unchanged.

Every game also has a **Deep Cuts** daily from 2026-12-10 — a second daily
on a board of its own (`<game>~deep`; `<game>~deep~d…~g…` under the
player's music), with medium and hard questions every day. It adds no `Mode`: see §Deep Cuts below, and Daily selection.

### The decade games

Time is cut into five **eras** (`ERAS`): 60s & 70s, the 80s, the 90s, the
2000s, 2010s & 20s. (The 60s and the 2020s share a bucket with their
neighbour so every era has enough household-name albums for a daily.)

| Game               | Id     | How it picks                                                             |
| ------------------ | ------ | ------------------------------------------------------------------------ |
| ⏳ Time Machine    | `eras` | five questions, one per era, oldest first; one of each kind              |
| 🎰 Decade Roulette | `spin` | a wheel spins before each question and stops on an era; one of each kind |
| 📦 Decade Crates   | —      | free play only: pick a real decade (70s, 80s, …) and play just that      |

The wheel is suspense, not chance: where it stops is `eraPlan`, a hash of the
day and the slot, so everyone gets the same five spins (an era can come up
twice). In free play the Time Machine keeps cycling the eras and the wheel
really is random. With reduced motion the wheel shows its result at once. A
strip above the question shows which era it is from. Crates have no daily
or leaderboard (see Free-play filters).

Every game has a **daily** (five questions, one shot, the same for everyone)
and **free play** (endless, the whole catalogue, a running streak).

### Free-play filters

The player has one set of **music preferences** (`src/lib/filter.ts`): any
decades and any genres, ticked in the "Your music" panel on the home screen
or in any game's free play (`FilterPanel.tsx` — the same panel, the same
preference). Inside a list it is "any of" (80s or 90s); across the two it is
"and" (80s or 90s, and Rock). Nothing ticked means everything. Genres are
eight groups (`GENRES`) folded from the ~30 iTunes uses (`GENRE_OF`);
anything unlisted is "Other". `GENRES` is the order they are stored in — a
board id lists its genres in it, so a new group goes at the end, as Gospel
& Worship did (2026-12) — and `GENRE_CHOICES` the order they are shown in,
"Other" last. A label is only added to `GENRE_OF` while no
album in the live catalogue carries it: regrouping an album that is already
there would change that group's dailies. A single album the store files under the wrong genre is moved in `data/genres.json` instead (DATA §The build, Genres): that is a catalogue change, so it reaches players with the catalogue's lead days, where an edit to `GENRE_OF` would re-roll the day in progress. The preference is remembered (`prefs` in storage — not the
`filter` key free play used before dailies could be filtered, so nobody was
moved onto a filtered daily by a filter they once ticked for free play).
Signed in, it is saved on the account as well and follows the player to
their other devices (see API, Music preferences); signed out, the home
screen's panel says so: "Want to keep your music preferences everywhere?
Create an account." (only when the API is configured). Signed in, it says
"✓ Saved to your account (<username>)" instead — except while a shared link's
music is being played, which is never saved (see Storage, Share card). The
line says where ticks go, not that the last one has arrived: a save that
fails is retried by the next sync, and is never reported as an error.

In free play only matching questions are dealt; a filtered run keeps its own
best (`free:<mode>:filtered`) so it cannot pad the game's real one, and
changing the filter restarts the run and swaps a question nobody has touched
yet. If a combination matches nothing the panel says so and deals from
everything. A Decade Crate is just free play opened with one decade ticked;
what is ticked inside a crate is a visit, not a preference — it is not
remembered and does not touch the dailies. In the decade games the slot's
era and the filter both apply; where they cannot, the filter wins.

### Filtered dailies

With nothing ticked a daily is the one everybody plays. With something
ticked, each game's daily is **that filter's own board** (`src/lib/board.ts`):
still the same five questions for everyone who ticked the same thing, with
its own save, streak and leaderboard. The board id is the game id plus the
filter in its one canonical spelling — `mix~d1980.1990~gpop.rock`: decades
ascending, genres in `GENRES` order by `GENRE_SLUG`, and all seven genres
written as none. An unfiltered daily keeps the plain game id, so nothing
played before filters existed moved. Switching the music back and forth
loses nothing: each board keeps its own day.

A filtered daily is only offered when the filter leaves enough to make a
daily worth having (`dailyAvailable`): enough easy questions that **nothing
asked in the last week comes back** (a cooldown of at least seven days,
`MIN_FILTERED_WINDOW` — with `cooldownFor` that is 67 questions for a
single-kind game, which takes five a day from one pool, and 14 of each kind
for a mixed one, which takes one a day from each) by at least ten different
artists (`MIN_FILTERED_ARTISTS`). For the Mixtape "each kind" is all seven
`MIX_KINDS` from 2026-12-15 and the five `KINDS` before it, so
`dailyAvailable` takes the day; the later rule asks for everything the
earlier one did, so a board with a daily on a day had one on every day
before it. Better "not enough music yet" than a daily
that repeats within days (the owner's rule, 2026-12-03; it was "never
yesterday's" before). Otherwise that game's daily button is disabled ("Not
enough music") and the panel says why; free play still works.

**Easy within its decade.** Some albums are easy only for their decade: a
hit of its time that is no household name now (seed tier `D`; `de` in the
catalogue, where the album's tier is medium). A daily for decades the
player picked counts them as easy (`easyUnder`) — whoever asks for the 60s
gets the 60s' own hits. Where no decade is picked — the official daily, a
genre on its own — they are medium: those dailies are drawn from what is
known today, and so lean newer (52 easy albums from the 60s against 90
from the 2020s), and Deep Cuts plans for the rest. The older the decade, the
stricter "easy everywhere" is.

**Easy within its genre** is the same idea for a genre with a following of
its own (seed tier `G`, `ge` in the catalogue): a worship song everyone in
church knows is easy for a player who picked Gospel & Worship, and a medium
album for everyone else.

**Both at once** (seed tier `B`: `de` and `ge`) is the usual case for music
known to its own audience and not to everyone — 90s country, 2000s rock
radio, a rapper's album cuts: easy for whoever picks its decade or its
genre, medium in the official daily. On 2026-12-04 the albums that had been
easy since before the charts were read were gone through, and 135 of them
became `B`; the chart songs of 2020–2026 came in the same day rated by
chart place (a top-40 song of its year, or an album with two charting
songs, is easy everywhere; the rest `B`). The plain-medium albums were
gone through the same day: 416 of 639 became `B` (from 1970 on, a listed
hit on a year-end chart; or a staple of its genre or decade), so they are
easy questions where a player has picked their decade or genre.

On the catalogue of 2026-12-04 as the 2020s chart songs left it (the 2010s
the 2000s and the 1990s came in later that night and the 1980s and 1970s the next morning, and can only have added to this: the
dataset guard holds each of these as a floor; the catalogue is now 5,132 albums and
songs-only records, 7,606 songs) that is: all nine games under the 60s, the 90s, the 2000s, the
2010s, the 2020s, Pop, Rock, Hip-Hop, Country, Gospel & Worship, 2020s Pop
or 2020s Country; all but Cover Story under the 80s, Alternative, R&B and
60s Rock (Whose Album? excepted under 60s Rock: its self-titled debuts
leave too few albums); the three song games and the three mixed games (Mixtape, Time
Machine, Decade Roulette) under the 70s, 2010s Pop, 2010s Gospel & Worship
and 2020s Hip-Hop; the three mixed games only under "Other" and eighteen
decade-and-genre pairs (2000s Gospel & Worship; 60s Pop and R&B; 70s, 80s,
90s and 2000s Rock; 80s and 2000s Pop; 90s, 2000s and 2010s Hip-Hop; 2000s,
2010s and 2020s Alternative; 2010s Country; 2020s R&B); nothing under any
other pair. The
dataset guard pins each of those as a floor, and that a daily is on offer
exactly when its pool passes the rule.
A filtered daily already started or finished stays open whatever a later
catalogue does to its filter: it keeps the lineup it was started on. The
home screen's button and the game itself decide that by one rule
(`src/lib/resume.ts`): the save must hold five questions and five answers,
and be finished or ask only questions that still exist — so a malformed save
never opens a daily that has no lineup.
How a filtered lineup is drawn is under Daily selection.

### Deep Cuts

Every game has a **second daily** that digs past the household names: "the
same games, dug deeper: tougher questions every day". Each day **one
question is planned to be hard and two medium**; the other two can be
anything, easy included (the owner's call, 2026-12-11). It is a board of
its own — `<game>~deep` (`clip~deep`), labelled "Needle Drop · Deep Cuts" —
with its own lineup, save, streak and leaderboard, and it is played on the
normal daily screen. It starts on **2026-12-10** (`DEEP_START_DATE_KEY`): before
that day no deep daily is offered and none can be opened (the home shelf
says "Starts December 10." instead).

Deep Cuts **follows the player's music**, like the dailies (issue #83; it
ignored the filter on its first day, 2026-12-10, which nobody had played).
With something ticked the shelf plays that filter's own Deep Cuts board —
`<game>~deep` then the filter, `clip~deep~d1980~grock`, labelled "Needle
Drop · Deep Cuts · 80s · Rock" — with a lineup, save, streak and
leaderboard of its own, and says so ("Playing 80s · Rock."). `~deep` comes
straight after the game: `mix~d1980~deep` and `mix~deep~deep` are not
boards — the client (`parseBoard`) and the worker (`isBoard`) both refuse
them.

On the home screen it is one shelf after "Through the decades": a line of
blurb and one compact button per game showing its state (play / continue /
done · points; "Not enough music" where the music ticked has too little
medium and hard music for that game — `dailyAvailable(…, deep)`: like a
filtered board's test, but counting the **medium and hard questions only**
(the easy ones are in the draw, and a Deep Cuts daily must not lean on
them): ten artists and a cooldown of at least a week
(`MIN_FILTERED_WINDOW`: 67 questions for a single-kind game, 14 of each kind
for the Mixtape — of all seven it draws from since 2026-12-15; with nothing ticked, 14 of each kind in every era for a
decade game), the cooldown being the one that daily is really drawn with;
with nothing ticked every game's is the full 30 days today). On the 🏆 screen a game's Deep Cuts board is one
of the chips ("Deep Cuts"; a filtered one is "Deep Cuts · 80s · Rock"),
there once somebody has finished it that day —
see the leaderboard screen under API. How a deep lineup is drawn is under
Daily selection.

### Bonus track: DJ OAF — "Do They Mash?"

A satirical extra (`src/lib/mash.ts`, `src/components/Mash.tsx`): two songs
at random by two different artists, one question — could DJ OAF mash these
two together? **The answer is always yes.** "No" is wrong and gets a scolding.
A button plays both 30-second previews at once. It keeps a best run
(`free:mash`) and nothing else: no daily, no score, no leaderboard. Four
times in ten one of the two songs is a house favourite.

### Easter eggs

`src/lib/eggs.ts` holds the owner's own rotation (`HOUSE_FAVOURITES` — the
same songs are in the seed under "House favourites") and a few hidden nods:
the loading line, the name field's placeholder, a reply when certain phrases
are typed into an answer box, and a secret after seven taps on the logo.
None of it touches a score or a lineup. Add to it freely; keep it subtle.

## Game rules

One ladder for every kind (`src/lib/game.ts`): the earlier you answer, the
more it is worth.

| Stage | Points | Track List        | Cover Story             | Needle Drop       | Finish the Lyric | Who Sang It?    | Whose Album?     | What Year?         |
| ----- | ------ | ----------------- | ----------------------- | ----------------- | ---------------- | --------------- | ---------------- | ------------------ |
| 0     | 100    | deep cuts only    | 16-pixel cover          | 2 seconds         | the line         | two lines       | deep cuts only   | song, artist, clip |
| 1     | 75     | + the hits        | 32 pixels + year, genre | 6 s + year, genre | + the artist     | four lines      | + the hits       | a 10-year window   |
| 2     | 50     | + artist and year | 72 pixels + three songs | 15 s + the artist | + the song       | + song and year | + album and year | a 5-year window    |
| 3     | 25     | four albums       | four artists            | 30 s, four songs  | four endings     | four artists    | four artists     | three years: tap   |

- **Typed answers** use autocomplete (`src/lib/search.ts`) over every album,
  artist or track title in the catalogue. Song suggestions leave out tracks
  that are not songs (`isFiller`: skits, interludes, intros and outros,
  double-bracketed snippets, titles with no letter or digit) unless one is
  itself an answer; an album's track list still shows them all. Picking a suggestion only fills the
  box; the Guess button (or Enter) submits, so a stray tap can't cost a
  stage. "Finish the Lyric" has no list: what is typed is the guess.
- A **wrong typed guess** advances one stage (and leaves the suggestions). A
  **wrong multiple-choice pick** ends the question with 0.
- **"I don't know"** is available at every stage: 0 points, answer revealed.
- The player can also take the next hint without guessing.
- **The results recap** is one row per question, each directly under the
  last. A row with something to show carries a **See guesses** toggle inside
  its block; pressing it drops down, under that row only, the answer and the
  wrong guesses made and the hints taken, in the order they happened, as
  chips: `✗ <guess>` and `💡 Hint taken` (`recapSteps`, `RecapRow.tsx`).
  Nothing shows under a row until then. A question with no guess or hint has
  nothing to open, its row already naming the answer — except in "Finish the
  Lyric", where the toggle reads **See answer**. A game records the stage of
  each wrong guess (`wrongAt`) and the right answer as typed (`right`), and
  `ladder` rebuilds the order from them. A save from before that
  (2026-12-08) shows its hints only when it can have gone one way; otherwise
  its wrong guesses alone. A day synced in from another device shows the
  answers only — the guesses made there are not brought over. A "Finish the Lyric"
  answer is read from the lyrics again (they are never saved).
- **The four choices** are computed, not stored (`src/lib/question.ts`): the
  right answer plus three from albums of the same genre and era, in an order
  fixed per question. The Track List never offers another album by the same
  artist. The buttons ignore taps for 400 ms after appearing, because they
  replace the hint button under the player's finger.
- **Track List:** tracks that are hits (the seed's list) are blacked out at
  stage 0, as bars as wide as the title. A track carrying the album's own
  title stays blacked out until the reveal. An album needs at least four
  tracks left on show to be asked.
- **What Year?:** the song's title and artist are the question, with its
  clip to play — all 30 seconds from the start, since the song is named
  already (a song with no preview is asked without one); the
  answer is the release year the catalogue holds for it — its album's, or
  for a songs-only record the song's own (DATA §The seed). It is typed:
  digits only, and exactly four make a guess; only the exact year is right.
  Each hint narrows a window that holds the year: ten years, then five
  inside those, then three inside those — and the last stage's choices are
  those three years, in order (three taps, not four). Where the windows
  fall says nothing about where the year is in them (`yearWindows`,
  `src/lib/question.ts`): the year is at any of the ten's places, as the
  question's key decides — the same for everyone; the five is the half of
  the ten that holds the year, so the year is as likely at any of the
  five; the three is the first or the last three of the five (three cannot
  be cut evenly out of five: the year both hold is half as likely as the
  other two). No window reaches past the newest year in the catalogue (it
  slides back and keeps its width — so a refresh that brings a newer year
  can move the windows of the newest songs). Only
  the narrowest window so far is on show. Every song in the catalogue can
  be asked, clip and lyrics or not, at the song's own tier. The windows are
  part of the puzzle, like the four choices: never change them casually.
- **Whose Album?:** the same sleeve, but the artist is the answer. The hits
  are blacked out at stage 0; a track that names the artist (`namesArtist`:
  the whole name less a leading "The", or a distinctive word of four letters
  or more) stays blacked out until the reveal, and the title track — no clue
  to the artist — stays on show. Self-titled albums are never asked (the
  album, hint 2, would be the answer), and at least four tracks must be left
  on show (`whoseHidden`). Wrong choices are other artists, as in Cover
  Story.
- **Cover Story:** the artwork is the whole question — the album's name is
  never shown before the reveal, and the songs named at hint 2 never include
  a title track. The cover is requested from Apple at 16, 32
  and 72 pixels a side and blown up with `image-rendering: pixelated` — the detail is
  genuinely not in the page, not hidden by CSS. Self-titled albums are never
  asked.
- **Needle Drop:** the 30-second preview is played from its start and
  stopped at the stage's limit (`CLIP_SECONDS`). The progress bar is the
  needle: drag or tap it (arrow keys too) to move within what the stage
  allows, never past it (`scrubTime`), and the next tap on the record
  plays from there; a needle left alone, or left at the end, plays from
  the start (`startAt`). Dragging while the record spins seeks at once. If a preview URL has gone
  stale the player asks iTunes for the track's current one, once. If a
  tapped record stays silent for `CLIP_STALL_MS` (3 s; any longer
  and it looks broken), Apple's preview server is taken to be hanging (it
  sends no error when it does: #64–#66). The card says the previews aren't
  responding and that it isn't the player's doing, or that they're offline
  if `navigator.onLine` says so (`clipTrouble` in `src/lib/clip.ts`). The
  load is not cut off: on a slow connection the sound may still come, and
  then the message clears and the clip plays. A pause before any sound (a
  call, Siri) is not counted as a stall. The record can be tapped again,
  and the stall is logged (`preview stalled`) so a bug report shows it. A
  clip that fails even after the fresh-URL retry says it won't load from
  Apple and isn't the player's doing. Wherever
  a preview plays (here and in "Do They Mash?") the card carries the line
  Apple's terms ask for: "Song previews provided courtesy of iTunes."
  The volume
  slider is only shown where the page can set the volume: Safari on iPhone
  and iPad ignores `audio.volume` (the hardware buttons are the volume
  there). `canSetVolume` in `src/lib/audio.ts` hides it on iPhone, iPad
  and iPod, going by `navigator.platform` (an iPad asking for the desktop
  site shows up as a Mac with a touch screen), because newer iOS keeps a
  volume it is given and still ignores it (#29). Everywhere else it sets a
  volume on a throwaway element and reads it back. It never reads the user
  agent string.
- **Lyrics** are fetched from LRCLIB when the question comes up and the
  lines are picked in the browser by deterministic rules
  (`src/lib/lyrics.ts`): "Who Sang It?" shows the first four good lines;
  "Finish the Lyric" takes the most repeated good line (usually the hook) and
  blanks its last word — two words if the last one is under four letters.
  Endings that the song's title would give away are never used, nor is a
  line with a slur in it. Profanity is not filtered anywhere — titles,
  lyrics, answers or covers: the site is for adults (a swear word can be the
  ending a player is asked to type). A typed ending matches after normalising; one typo is
  forgiven in an answer of five letters or more, and typing more of the line
  than was asked is fine. If the lyrics cannot be fetched the card offers
  "Try again"; "I don't know" still works, so a day can always be finished.
- **Swap this question.** A lyric question whose lyrics will not load (the
  fetch failed, or the record no longer holds a usable line) can also be
  swapped for a spare, so an LRCLIB hiccup does not cost a player 100 points.
  It is offered next to "Try again", only after the fetch has failed, and
  only on a question nobody has touched (no guess, no hint) — never while
  its lyrics are on screen, and never for the other kinds. (Someone who has
  read the line and then reloads with LRCLIB unreachable is offered the swap
  too; like the rest of the game, this is not built to stop a cheat.) In **free play** another
  question is simply dealt (nothing is counted as played, the run goes on).
  In a **daily** the spare is the day's own (`spareFor`, see Daily
  selection): one per question, of the same kind, and the same for everyone
  who swaps that question on the same lineup — a player who has already
  swapped an earlier question, or who started the day on an older catalogue,
  can be dealt a different one. If the spare's lyrics will not load either the card
  says so and offers no second swap — "Try again" and "I don't know" remain.
  The spare is asked for the same points on the same ladder; the score is
  still five marks, so nothing changes on the leaderboard or in the worker.
- A question's difficulty tier is internal: it shapes the lineup but is never
  shown (pinned by `src/App.render.test.tsx`).
- The reveal always names the song or album and the artist, with a link to
  it on Apple Music.

## Daily selection

`src/lib/daily.ts`. Each item (an album or a song, per kind) gets a per-day
rank `hash("<game>:<date>|<kind>:<id>")`; a slot takes the best-ranked item
it may use. Ranks are per item, so adding albums does not reshuffle the rest.

- **Easy tier only.** Dailies ask about household names; medium and hard
  albums are for free play and for the Deep Cuts dailies (below), which are
  drawn apart and plan three slots a day for them.
- **A song's tier is its album's, unless it has one of its own.** A hit
  marked in the seed (`+` or `-`: DATA §The seed) is asked at its own
  rating in the three song games, for the official daily, the filtered
  ones and Deep Cuts alike; the album's Track List and Cover Story
  questions keep the album's tier. So a lesser single on a famous album is
  no longer an official-daily question, and is still an easy one for
  whoever picks its decade or genre.
- **A day's games are drawn together**, in `MODES` order, sharing a
  set of the artists already used: a game prefers an artist nobody else has
  asked about that day, so playing them all does not spoil one with another.
  A game appended to `MODES` comes last, so it never changes the others.
  It is a preference (step 1 of the fallbacks), not a guarantee.
- **Cooldown:** an item that appeared in that game's recent lineups is
  skipped — 30 days, or fewer while the pool is small: the window never
  locks away more than 60% of the game's easy pool (`cooldownFor`).
- **Fallbacks**, in order: an easy item by an unused artist → any easy item →
  any tier → a recent item. A full lineup always comes back.
- **The Mixtape is five different kinds a day, a Needle Drop always**
  (`kindPlan`). From 2026-12-15 (`MIX_SHUFFLE_START_DATE_KEY` — never move
  it back; the days before it stay as drawn) the day picks four of the
  other six `MIX_KINDS` to go with the clip, and the order of the five: so
  some days have a What Year?, some a Whose Album?, some both lyric games
  and some neither. Until then it was one of each of the five `KINDS`, in
  an order set by the day. The rule goes by the date in the seed, so every
  Mixtape follows it — official, filtered and Deep Cuts. Its cooldown is
  what the thinnest of the kinds it draws from can sustain at one a day
  (`cooldownWindow`, `kindsOf`): all seven since that day, though a kind is
  asked four days in six. Because the Mixtape is drawn first and the day's
  games keep off each other's artists, **every game's lineup from
  2026-12-15 on is different from what it would have been** — not just the
  Mixtape's. No day before it changed.
- **The decade games** have one slot per kind of the five `KINDS`, in an
  order set by the day, and each slot is also tied to an era (`eraPlan`);
  if an era has nothing left the slot falls back to any era. They are drawn
  after the single games (new games are appended to `MODES`, so adding one
  never changes the others' lineups) and their cooldown is what the thinnest
  kind-and-era cell can sustain (`cooldownWindow`).
- Lineups are computed by walking forward from puzzle #1 (`EPOCH_DATE_KEY`,
  2026-12-03, the day the site opened — it was the 1st until that night,
  when the owner asked that opening day be #1; every time zone had reached
  the 3rd by then), so the result needs no storage and is identical everywhere. A
  dataset guard test simulates a year on the real catalogue.

**Filtered boards** (`lineupFor`) are drawn by the same `selectBoard`, with
these differences: the pools are the **easy** questions the filter lets
through (there is no harder tier to fall back on — a board that could run
out is not offered at all); the seed is `<board id>:<date>`; each board
walks its own history from puzzle #1, lazily, the first time it is asked
for; its cooldown is what its thinnest pool sustains, eras not counted; and
nothing is shared with the day's other boards — only the lineup's own five
artists are kept apart. In a filtered decade game an artist not yet asked
about that day matters more than the slot's era (`spreadArtists`), since the
filter often shuts an era out; the strip shows the era the question is
really from. The official draw is untouched by any of this: no official
lineup depends on a filtered one.

**Deep Cuts boards** (`lineupFor(…, deep)`) are drawn by the same
`selectBoard` too. The pools are **every question the filter leaves, of any
tier** (all of the catalogue with nothing ticked); the seed is
`<board id>:<date>` (`clip~deep:2026-12-10`, `clip~deep~grock:2026-12-12`).

- **The tier plan** (`tierPlan(seed)`): the day ranks its five slots
  (`hash("<seed>|tier|<slot>")`); the first is planned **hard**, the next
  two **medium** (`DEEP_HARD_SLOTS`, `DEEP_MEDIUM_SLOTS`), the other two are
  open. A planned slot tries its own tier, then the other deep one
  (`DEEP_TIERS`: medium, hard), each with the usual preferences (the era, an
  artist not yet asked about); an open slot takes the best-ranked question
  of any tier. This goes through `selectBoard`'s `wants` parameter; its
  `preferred` parameter still defaults to the easy tier, which is every
  other daily.
- **Freshness beats the plan.** Hard music is scarce (the 2020s hold four
  hard songs): a hard slot with no hard question outside the cooldown takes
  a medium one rather than bring one back early, so a narrow filter asks
  its few hard questions about once a cooldown. With nothing ticked there
  is a hard one every day (a dataset guard).
- **A planned slot is never easy.** The board's cooldown is what its
  **medium and hard** questions alone could sustain if every slot took one:
  with nothing ticked the official rule (`cooldownWindow`'s), eras counted,
  because there a decade game keeps each slot in its era; under a filter a
  filtered board's rule (`filteredWindow`; and `spreadArtists`, so a
  different artist matters more than the slot's era). That same window
  decides whether the daily is offered at all (at least a week,
  `MIN_FILTERED_WINDOW`, and ten medium-or-hard artists in each pool it
  draws from), so a board too thin to rest a question for a week is "Not
  enough music" rather than a daily that repeats within days.
- **Never the dailies' questions.** A Deep Cuts day keeps off what the
  dailies ask that day (`ownDailies`), so playing both never meets a
  question twice: with nothing ticked, everything the day's official
  dailies ask (every game's); under a filter, what the same game's daily
  under that filter asks.
- **Its own history.** Each board walks its history lazily from
  **`DEEP_START_DATE_KEY` (2026-12-10)**, not from puzzle #1 — a day before
  it has no lineup (`null`) and is never drawn. Only the lineup's own five
  artists are kept apart.

No official or filtered lineup depends on a deep one, in either order of
asking (pinned by a test over 30 days of every official and several
filtered boards), and the dataset guard simulates a year of everyone's deep
dailies and 45 days of every one-tick filter's on the real catalogue. The
start date, `DEEP_TIERS`, `tierPlan`, the slot counts and the `~deep` id
decide those days' puzzles exactly as the hash and the epoch decide the
official ones: never move the start date back or re-draw a day already
played. (The plan and the filtered boards arrived on 2026-12-11, Deep Cuts'
second day, re-drawing that day and the first: the owner's call, nobody
having played one.)

**Spares** (`spareFor`) are worked out _from_ a day's lineup, after the
fact, and feed nothing back: no draw, rank or cooldown knows who swapped
what, so every lineup is exactly what it would have been (pinned by a test).
(A Deep Cuts spare keeps to its slot's plan, by that board's own ranks and
cooldown: medium or hard for a planned slot, anything for an open one, and
never a question the dailies ask that day.)
The spare for a slot is the best-ranked question, by the day's own ranks
(the same seed), of the slot's kind that the draw could have used and did
not: easy, outside the game's cooldown window, and in neither the day's
lineup nor the player's own (which may already hold another question's
spare). In order of preference: the slot's era and an artist no game has
asked about that day (a filtered board: no question of this lineup) → the
era and an artist this game has not asked about → the era → such an artist
→ anything left. A spare is never a harder or a recent question: when
nothing is left there is no swap. Because a spare is not part of any
lineup's history, it is not rested afterwards — it can come up as a real
question on a later day.

`?date=YYYY-MM-DD` plays another day as practice: nothing is saved or sent.
Only puzzle #1 through a week ahead is accepted (`src/lib/day.ts`).

### A day's catalogue

**A day's dailies are fixed at the player's own midnight.** A catalogue
refresh does not change the lineups of a day that has begun anywhere: it is
first played two days later (the owner's rule, in force from 1:30PM US
Eastern on 2026-12-04; the two dated exceptions are below).

- **At deploy** (`scripts/catalog-days.mjs`, run by the deploy workflow;
  the rule is `planDays` in `scripts/lib/catalog-days.mjs`): every commit
  that changed `public/catalog.json` is a version, first played on the UTC
  day after next from its merge (`LEAD_DAYS`). The furthest-ahead time zone
  is never more than one calendar day ahead of UTC, so that day has begun
  nowhere when the refresh merges. The build publishes
  `catalog-days.json` — `{ versions: [{ from, file }] }`, newest first —
  with the newest version as `catalog.json` and each older one still in
  use as `catalogs/<from>.json`, read back from git. Kept: every version
  still waiting for its day somewhere, and the newest one in effect
  everywhere (UTC−12 included). Two refreshes merged the same UTC day share
  a first day: only the later is ever played. Nothing is committed — the
  list is a function of the history and the clock — and the deploy fails
  rather than publish a list it cannot work out. Commit dates out of order
  never fail it: a commit is taken to have merged no earlier than anything
  older, so a refresh can only wait longer. What merged before the
  lock began (`LOCK_START`) is in effect at once.
- **A second exception: 2026-12-24** (`EARLY` in
  `scripts/lib/catalog-days.mjs`). The owner's call that day, while the
  rock and alternative number ones were being added: a refresh merged
  before 11PM US Eastern (04:00 UTC on the 25th) is first played on the
  25th, a day early. Every player was in the Americas, where the 25th had
  begun nowhere by then; for a player east of there it was under way, and
  that day's lineups could change under them — the price, and why it is a
  dated exception and not the rule. No pins: no day that had begun for a
  player was touched. From 11PM on, the two days as ever.
- **The first exception: 2026-12-04, and its pins** (`src/lib/pins.ts`). The
  lock was first set for 8AM that day. The owner then made the whole day an
  exception — the catalogue was growing by a third and almost nobody was
  playing — so its refreshes took effect as they deployed. `LOCK_START`
  was moved to the midnight after it, and then back to 1:30PM that day,
  when the catalogue was finished and the owner ended the exception. The
  condition: a board somebody had already
  finished that day (the API's `scores` table says which) keeps the exact
  questions they were asked. `PINNED_LINEUPS` holds those lineups, as
  `<date>:<board id>` → five question keys, worked out on the catalogue the
  game was played on; `lineupFor` plays a pinned board on its pin and draws
  everything else as always, and a swap (`spareFor`) on a pinned board
  keeps apart from the pin. A pin the catalogue cannot play whole is
  ignored (a dataset guard fails first), as is one for a board with no
  daily. The days after rest what the draw would have asked, not the pin,
  so a pinned question can return within the week. Players whose calendar
  was already on 2026-12-05 while that day's refreshes were still merging
  are covered the same way: before each merge the `scores` table is read
  for every date from 2026-12-04 on, and each board with a result is
  pinned first. A game finished in the minutes between that check and the
  deploy is the gap that remains. Pins are for that day only: never
  add one to change a puzzle, and never edit one whose day has been played.
- **In the browser** (`src/lib/catalogDay.ts`, `App.tsx`): the app reads
  the list and plays the player's own date (`getDateKey`) on the newest
  version whose day has come (`pickCatalog`). The date is taken when the
  home screen is shown — never under a game in progress — so at the
  player's midnight the next visit to the home screen moves on to the
  catalogue of the new day. Until that catalogue has arrived the home
  screen shows its loading line and offers no game: nothing is ever drawn
  from another day's catalogue. If it cannot be had the screen says so, and
  asks again the next time the tab is shown. A practice day (`?date=`) is
  played on today's catalogue, not the one of its own date. No list (local
  dev, a failed fetch) is plain `catalog.json`.
- **What it does not hold back: code.** A change to how days are drawn
  (`daily.ts`, `filter.ts`, …) is in effect as soon as it deploys, for the
  day in progress too. Merge such a change overnight, or give it a start
  date (CLAUDE.md).

So new music merged on a Friday is first in Sunday's dailies, everywhere.

## Storage

Everything client-side is in `localStorage` under `smt:v1:`
(`src/lib/storage.ts`): `daily:<board>:<date>` (the game, including the lineup
it was started on, so a catalogue update can't change a game in progress —
a question swapped for a spare is replaced in that lineup, and its slot is
listed in `swapped`; each question keeps its guesses and the stage each was
made at, for the results recap; a day synced in from another device shows
the day's own lineup and no guesses, since a sync brings over the marks only),
`stats:<board>` (streak, best, played, points), `free:<mode>`, `identity` (API
token, display name, username), `volume`, `prefs` (the music preferences),
`prefs:unsent` (the account a change to them was made under, until the
server has confirmed it) and `prefs:owner` (the account the device's music
belongs to; absent for music ticked while never signed in) — see API, Music
preferences.
`<board>` is the game id for the game's own daily and the full board id for
a filtered one (`daily:clip~grock:<date>`) or a Deep Cuts one
(`daily:clip~deep:<date>`, `stats:clip~deep`); such a save also carries its
`board`.

**Streaks** count consecutive days that daily was finished, per board. The
shown streak is the larger of the device's and the server's.

**Share card:** `SpicyMusicTrivia #N · 📼 Daily Mixtape` (a filtered daily
adds its music: `· 🎧 Needle Drop · 80s · Rock`; a Deep Cuts one says so:
`· 🎧 Needle Drop · Deep Cuts`, with the day's usual puzzle number), five squares
(🟩 no hints, 🟨 one, 🟧 two, 🟥 multiple choice, ⬛ missed), the score and
the link. No answers. (The five progress dots above a daily's question take
the same colours as each one is answered.) The link names the board that was played —
`…/?play=clip~d1980~grock`, `?play=mix`, `?play=clip~deep`,
`?play=clip~deep~d1980~grock` (`shareUrl`,
`src/lib/share.ts`) — and opening it goes **straight into that daily**, once
the catalogue has loaded (a daily that isn't offered — too little of that
music, or Deep Cuts before it opens — leaves the player on the home screen).
The link's music is played **for that visit only**: the player's own music —
on the device and on the account — is never changed or sent (an unfiltered
link plays everyone's board even for a player with music ticked). Back on the
home screen a note says so, with "Back to your music"; ticks made meanwhile
change the visit's music, not theirs. The parameter is read once and taken
out of the address, so a reload ends the visit. A link that isn't exactly
what `shareUrl` writes changes nothing. Links shared before the game was
named (`?music=d1980~grock`, the music alone) still work: the home screen,
with that music.

## Stats

"📊 Your stats" — a 📊 button in the header on every screen, a button in the
profile dialog and one on the home screen (all there with or without the
API) — is the player's own scores and streaks, per game. It adds no storage key and makes
no request: `allDailies` (`src/lib/storage.ts`) lists every `daily:` save on
the device and `buildStats` (`src/lib/stats.ts`, pure) counts the whole,
finished ones — an unfinished daily is not a day played, and a practice day
(`?date=`) was never saved. So the history is per device, while a streak
follows the account; the page says so in one line.

- **All games:** days with at least one daily finished, dailies finished,
  total points, perfect games (500).
- **Per game** (its own daily; Needle Drop first, then the rest in `MODES`
  order — `STATS_ORDER`, the page's order only): days played,
  average and best score, the streak (`liveStreak` of the stored
  `stats:<board>`, and never less than the run of days saved here) and best
  streak, how often each mark came up (the share card's squares, with the
  words) and the last 30 days as a strip of bars — a dash for a day not
  played; pointing at a day shows its date and score (`data-tip`, drawn by
  CSS). A day's points are worked out from its marks, as the worker does.
- **Other boards** of a game played here — its Deep Cuts first, then filtered
  dailies, most played first — are a table under that game, by `boardLabel`.
  A row opens that daily's own charts right under it (marks, the 30-day
  strip, best streak, perfect games) and closes them again; each opens on
  its own. They count in the all-games numbers, not in the game's own row.

Games with nothing known are named in one closing line; with nothing played
at all the page is an empty state.

**Another player's stats.** Every row of a leaderboard ends in a 📊 that
opens that player's stats in a dialog over the board (`PlayerStats.tsx`):
the same cards as the page above (`StatsBody`), worded "they". These are
not counted from a device — the viewer has none of that player's saves —
but from what the worker keeps of them (`/player`, §API): `serverStats`
(`src/lib/stats.ts`, pure) reads their results (board, day, marks) and
streaks, skipping anything that does not read as one, and counts them
exactly as `buildStats` counts saves. So unlike a player's own page it
covers every device they played on, and reaches back as far as results are
kept (400 days). The strips end on the viewer's own local day. A row from a
worker that predates the route has no 📊; an answer that does not come is
one line, "These stats are unavailable right now."

## Auto-update (no stale tabs)

Every build bakes a build id into the bundle (commit hash + CI run number)
and publishes it as `version.json` (`vite.config.ts`; the deploy workflow
fails if the id is ever `dev`). The running app re-reads it on load, when the
tab becomes visible and every five minutes (`src/lib/version.ts`). A
different id reloads the tab — only from the bare home screen (never under a
question or an open dialog, nor while the "Is it in the game?" box has text
in it, nor before a share link's daily has been opened — the link has
already left the address, so a reload would lose it), and once per build. `catalog.json` is requested
with `?v=<build id>`, so a new bundle never reads an older cached catalogue.

## Architecture

```
GitHub Pages (static)                 Cloudflare (free tier)
┌──────────────────────────┐          ┌────────────────────────┐
│ React + Vite SPA         │  POST    │ Worker  smt-api        │
│ public/catalog.json      │ ───────▶ │  /score /board /me     │
└──────────────────────────┘  JSON    │  /name /register /prefs│
   │ artwork + 30 s previews          │  /login /logout /bug   │
   │                                  │  /boards /player       │
   │   streamed from Apple            │ D1 (SQLite)            │
   │ lyrics fetched from LRCLIB       └────────────────────────┘
   ▼
 the player's browser
```

The game is fully playable with the API unset or down: the leaderboard and
account UI simply hide. Nothing copyrighted is stored: no audio, no artwork
and no lyrics are in the repository or on the site's host (docs/DATA.md).

## API (leaderboard, names, accounts)

Code: `worker/api.mjs` (routes), `worker/api-lib.mjs` (everything else),
`worker/migrations/`. The same worker design as WhereHePlay's. All routes are
POST with a JSON body, so a token never appears in a URL.

**Identity.** Each browser generates a random 192-bit token. The server
stores only its SHA-256 and maps it to a `players` row, created on first
write. No cookie, no email, no IP stored.

**Display names** (`/name`): 2–20 Latin letters (accents allowed), digits,
spaces and `_ . - '`, NFKC-normalised, with a short blocklist. Not unique.

**Accounts** (`/register`, `/login`, `/logout`): optional username (3–20 of
`a-z 0-9 _`, unique) + password — no email, so no password reset.
Registering upgrades the anonymous player in place (scores and streaks are
kept). Signing in on another device issues a new token for the same player
and folds what the device did anonymously into the account. Passwords use a
split KDF: PBKDF2-SHA256 150,000 iterations in the browser (salted with the
username), stretched again in the worker with a per-account salt.

**Cross-device sync** (`src/lib/sync.ts`, `/me`): on load, on each return to
the home screen and when the tab comes back, the client folds the server's
view into `localStorage` — a daily finished elsewhere is stored as finished
here (rebuilt from its marks, flagged "Played on another device"); each
streak takes the newer day's count; and, when signed in, today's dailies
finished here that the account lacks are submitted. A finished day records
its `owner` and is never handed to a different account. Filtered dailies
sync like any other board: the device lists the boards it has a save for
today (`dailyBoards`) so one finished before signing in is handed over too,
and a result for a filter this build's catalogue cannot make a daily of is
skipped. Deep Cuts boards sync the same way; a deep result dated before
`DEEP_START_DATE_KEY` is refused (there was no such daily).

**Music preferences** (`/prefs`, `prefs` in `/me`; `src/lib/prefs.ts`): an
account keeps the player's music (`players.prefs`, migration 0002) so it
follows them between devices. `/prefs` is for accounts only (anonymous or
unknown token: 403, and no player row is made) and validates strictly
(`validatePrefs`: decades 1900–2100 in tens, the seven genre names, at most
32 entries a list, anything else a 400), storing compact JSON in the one
canonical spelling — the client's `canonical(sanitize(…))`, held to it by
`worker/api.test.mjs`. `/me` returns it, or `null` when none was ever saved;
"everything", once saved, is a preference like any other. Which side wins is
`planPrefs`, run with the rest of the sync (so only from the home screen,
never under a daily on screen) and right after signing in or registering:

- the account has preferences → they replace the device's — but not while
  one of today's dailies for the device's music is started and unfinished
  (`playingToday`). Adopting changes the board, and the started game would
  look unstarted; so the sync waits, and a later one (the daily finished, or
  another day) adopts them. Nothing is lost either way: a save stays on the
  device under its own board and comes back when that music is ticked again;
- it has none and the device has something ticked → the device's are
  uploaded;
- after that every change made while signed in (home screen or free play)
  is saved to the account: one request about a second after the last tick
  (`queuePrefs`, `PUSH_DELAY_MS`), the latest value only, not one per tick.
  From the tick until the server confirms it, the device remembers the
  change as unsent (`prefs:unsent`, per account) and the next sync sends it
  again rather than taking the account's older choice. A save still waiting
  is sent early when the page is left (`pagehide`, or the tab hidden; the
  request is `keepalive`) and before signing out, while the token still
  works. It carries the token and account it was ticked under, so it is sent
  as that account or not at all;
- signed out, nothing is sent: the device keeps its own.

**The music follows the account, not the browser.** The device records
whose its music is (`prefs:owner`): the account it was last set, adopted or
confirmed under, or nobody's when it was ticked while never signed in. On
signing out — from the dialog, or when `/me` says the session is gone
(ended from another device) — music that belongs to an account is reset to
"everything" and the unsent marker is dropped (`releasePrefs`), so the next
person to sign in on a shared browser is not handed it (signing out in the
middle of that music's daily goes back to the home screen; the save stays).
Music nobody owns stays, and is what a first sign-in or registration hands
to the account — the point of the plug in the panel. An unsent marker for
any account other than the one `/me` names is stale and is cleared
(`unsentIsStale`), and music owned by a different account is never
uploaded: the new account's replaces it, or it is reset.

Two more rules keep a sync from surprising anyone. An answer from `/me`
that was asked for before a tick (`prefsEdits`) is not applied to the music:
the tick may already be saved and confirmed, and the older answer would undo
it; the next sync decides. And signing out with nothing ticked changes no
board, so it leaves the screen — a daily included — exactly as it is.

None of it can show an error. A worker that predates the feature (no `prefs`
in `/me`, `/prefs` a 404) simply reads as "no account preferences" and the
device carries on locally; `/me` itself keeps answering (with `prefs: null`)
on a database that has not had the migration.

**The leaderboard screen** (🏆 on the home screen) lets anyone browse every
board of a game that day, whether or not they have music ticked. Under the
game tabs is a row of chips (`boardChoices` in `src/lib/board.ts`):
**Everyone** — the game's own board — first; the player's own music second
when they have some ticked, even with nobody on it yet; then **Deep Cuts**
(`<game>~deep`, everyone's) when it has a result that day; then every other
board with a result that day, filtered Deep Cuts boards among them, most
players first. Each chip says the filter in words ("80s · Rock"; "Deep
Cuts · 80s · Rock") and how many players it has. The screen opens on the
player's music, or on Everyone with nothing ticked. A pick is remembered as
its music (Deep Cuts and all), so changing game keeps it when that game has
such a board that day and shows Everyone when it does not (`chooseBoard`).
Under a finished daily — a Deep Cuts one included — the board shown is always
that daily's own, with no chips.

**Listing boards** (`/boards`): `{mode, date}` → `{boards: [{board, total}]}`
— every board of that game with at least one result that day and its player
count, most players first (ties by id), at most 100 (`BOARDS_LIMIT`). `mode`
must be a game id (`BOARDS`), never a filtered board; the date only has to be
a real date, as for `/board`. It is one query over that day's tally
(`score_tally`, migration 0006; see Read budget below) — the game's own
board, and the ids that start `<game>~` — so its cost follows how many
boards were played that day, not how many players played them or how many
days are kept. It returns counts only: no names, ids or tokens. Ids that are
not boards (`isBoard`) are dropped, and the client skips any it cannot read
itself (`parseBoard` — a kind of board added by a later build). The route is
optional to the client: a worker deployed before it answers 404, and on that
or any failure the screen offers Everyone and the player's own music,
without counts, never an error. A list that has not come within four seconds
is treated the same way, so the screen never sits waiting on it.

**Boards:** one per game (`BOARDS` in `worker/api-lib.mjs` = `MODES`, nine
of them), plus one per game and music filter: a game id followed by a
canonical filter (`isBoard`, which re-checks the spelling `src/lib/board.ts`
writes — order, range, no repeats, at most 200 characters — so one filter
can never be split across two leaderboards). `worker/api.test.mjs` holds the
two implementations to each other. Any combination gets a board the first
time someone finishes it; most will be sparse, and that is accepted. And
the **Deep Cuts** boards: `<game>~deep`, optionally followed by the same
canonical filter (`clip~deep~d1980~grock`). The worker holds the same start date as the client
(`DEEP_START_DATE_KEY`, held together by the same test) and refuses a deep
score for a day before it.

**Scores** (`/score`): `{board, date, marks, score}` where `marks` is five
characters `0`–`4` and `score` must equal what the marks add up to
(`MARK_POINTS` in the worker mirrors `STAGE_POINTS` in the client). The date
must be within UTC today −2…+1. The first result stands.

**Guesses.** A name on a leaderboard opens to show how that player's day
went: each question they were asked with its square, and under it the wrong
guesses they made and the hints they took, in order — the same chips as the
results recap (`Leaderboard.tsx`). One row is open at a time. A finished
daily is sent with its guesses (`guessesOf` in `src/lib/guesses.ts`): one
`{k, s}` per question, `k` the question's key (lineups can differ between
players: a swapped lyric, a pinned day) and `s` its steps — a wrong guess as
entered, cut to 80 characters, or `null` for a hint. None are sent for a day
rebuilt from another device or an old save whose hints cannot be placed.
The worker keeps them beside the result (`scores.guesses`, migration 0004)
after checking the shape against the marks (`validateGuesses`: a question
got right at stage _n_ has exactly _n_ steps, a missed one at most four;
printable text only, 3,000 characters of JSON at most); bad guesses are dropped and the score stands. They
are written once: a result from before guesses were kept gains them when
its device sends the same marks again, and a row's guesses are never
replaced. Signing in after playing carries them to the account.

Guesses name the day's answers, so `/board` serves them **only to a caller
with a result of their own on that board that day**, or to anyone once the
day is over everywhere (from the second UTC day after it — `dayIsOver`).
Otherwise no row carries any and the answer says `locked: true`; the screen
then shows names as before and one line, "Finish this daily to see what
everyone guessed." A row without guesses (an older result, an older
worker), guesses that do not read (`readGuesses`), or a catalogue still
loading leave the name plain text. A question the viewer's catalogue lacks
is listed as "No longer in the catalogue", with its guesses. What players
type is shown to other players as plain text, unfiltered — the site is for
adults, and titles and lyrics are what gets typed.

**A player's stats** (`/player`): `{board, date, id}` → `{name, streaks,
scores}` — the display name, every streak, and the results still kept as
`{board, date, marks}`, newest first, at most 1,500 (`PLAYER_SCORES_LIMIT`).
`id` is the `id` of a row in `/board`'s answer: each entry carries its
player's row number for exactly this. The route answers only for **a player
with a result on that board that day** (anyone else, or an id that does not
exist, is a 404), so what it serves is about someone already listed on a
board the caller can read, and a player who is on no board cannot be looked
up. It needs no token: like a board, it is public. It serves scores, marks
and streaks, each under its board's id — so which filtered and Deep Cuts
dailies a player plays (their music, as a board id spells it) is visible
too, as it already is on those boards — never guesses, so nothing in it names an answer and it is not
held back the way guesses are — and never a username or a token. The id is
the one thing here that tells two players of the same display name apart,
and that ties a player's rows on different days together; that is the
point of a stats page, and accepted. One read by primary key, then the
player's own rows through the `(player_id, date)` index (migration 0005).

**Abuse controls:** fails closed without the rate-limit binding; 60
requests/min per IP; 5 login attempts/min; 5 bug reports/min; server-side
Origin allowlist; 2 KB body cap (12 KB for `/score`, which carries the
guesses). **Anti-cheat is a non-goal:** scores are
computed in the browser and the answers ship in `catalog.json`. It is a game
among friends.

**Read budget.** D1 bills rows read, and the free plan's 5 million a day are
shared by every game on the account (OPERATIONS §D1 read budget), so no
request's cost grows with the day's player count (`/boards` reads one tally
row per distinct board and score that day — at worst one per result, never
players squared). A board's size and a result's
rank are never counted from the day's scores: `score_tally` (migration 0006)
holds how many results a board has at each score that day — at most 21 rows,
a score being 0–500 in 25s — and three triggers on `scores` keep it exact in
the same transaction as every insert, delete and by-hand update. The size
is the sum; a rank is one more than the sum of those above the score (ties
share a rank, as before). The top 50 are read off the
`(board, date, score, created_at)` index and stop there. A player's streaks
are read through `streaks_player` (`(player_id, board)`). On a database
without migration 0006 the worker counts the old way, so the answers are the
same either side of it.

**Retention:** daily scores older than 400 days are pruned lazily from
`/score` (no cron); so are anonymous players older than 30 days that never
finished a daily.

## Bug reports and requests

**Report a bug** is always one tap away: a 🐛 button in the header on every
screen, plus a link in the footer (`src/components/BugReport.tsx`,
`src/lib/report.ts`). The worker's `/bug` route turns the report into a
GitHub issue in this repo with a token only the worker holds
(`worker/bug-lib.mjs`), labelled `bug` + `from-app`. If that can't happen —
token not configured, a limit hit, offline, API unset — the dialog keeps
what was typed and offers a prefilled GitHub "new issue" link. Issues are
public and the text is untrusted, so mentions, links, HTML and issue
references are defanged and lengths capped. 100 reports per UTC day across
everyone, 5 per minute per IP.

**Is it in the game?** — a search box near the bottom of the home screen
(`src/components/AlbumSearch.tsx`, `src/lib/lookup.ts`). It searches the
catalogue's albums and artists as you type and lists what matches as
"Album — Artist (year)", eight at a time: a title match first (ranked as the
answer box ranks it), then every album by a matching artist, then anything
where each word typed starts a word of the title or the artist ("album
artist" typed together). It says only that an album is in the catalogue —
never its tier, nor which game or day it is asked on.

When nothing matches (or the player says the one they meant isn't listed)
there is one button, **Request it**. It posts what was typed to the same
`/bug` route as `Please add "…" to the game.` with `kind: 'request'`, which
the worker files as a `[request]` issue labelled `music-request` +
`from-app` — no session log, and the same defanging, caps and limits as a
bug report (requests and bug reports share the daily and per-minute
allowance). The box takes 100 characters and needs at least two to send. A
request is sent once: the button is locked while it is in flight, and the
same text is not offered again in that browser session (remembered in
`sessionStorage`, so not after a game or a reload either; what is read back
is not trusted — only a github.com link is ever shown). On failure the text stays and the
prefilled GitHub issue link is offered, exactly as for a bug report.

## Not built yet

See BACKLOG.md.
