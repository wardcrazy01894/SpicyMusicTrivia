// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { App } from './App'
import { buildIndex } from './lib/catalog'
import { dailyLineup, lineupFor } from './lib/daily'
import { buildQuestion } from './lib/question'
import { FAKE_LYRICS, makeCatalog } from './test/fixture'
import { clearLyricsCache } from './lib/lyricsApi'

const catalog = makeCatalog(40, 30)
const ix = buildIndex(catalog)
// A filtered or Deep Cuts daily is only offered when nothing repeats within
// a week, which the catalogue above is too small for. This one has 35 easy
// artists a genre (70 albums: a Track List daily under Pop or Rock) and 75
// medium/hard ones (30 albums an era: every Deep Cuts game). The tests that
// play such a daily serve it (`serve(roomy)`) and check it against `roomyIx`.
const roomy = makeCatalog(180, 105)
const roomyIx = buildIndex(roomy)
/** The catalogue the app is given. Back to the small one before each test. */
let served = catalog
const serve = (c: typeof catalog) => (served = c)
const TODAY = '2026-12-10'

beforeEach(() => {
  // Only Date is faked: timers run.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T17:00:00Z`))
  localStorage.clear()
  clearLyricsCache()
  served = catalog
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = String(url)
      if (u.includes('catalog.json'))
        return { ok: true, json: async () => served }
      if (u.includes('lrclib'))
        return { ok: true, json: async () => ({ plainLyrics: FAKE_LYRICS }) }
      return { ok: false, status: 404, json: async () => ({}) }
    }),
  )
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.unstubAllGlobals()
})

const home = () => screen.findByRole('heading', { name: /Daily Mixtape/ })

describe('App', () => {
  it('home offers the Mixtape, the six games and the two decade games, each with a daily and free play', async () => {
    render(<App />)
    await home()
    for (const name of [
      'Track List',
      'Cover Story',
      'Finish the Lyric',
      'Who Sang It?',
      'Time Machine',
      'Decade Roulette',
      'Decade Crates',
    ])
      expect(screen.getByRole('heading', { name })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Needle Drop/ })).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Play today’s Mixtape' }),
    ).toBeTruthy()
    // Needle Drop headlines the page; the Mixtape is right under it.
    const big = [...document.querySelectorAll('.home > section')].map(
      (el) => el.className,
    )
    expect(big.slice(0, 2)).toEqual(['headliner', 'mixtape'])
    expect(
      screen.getByRole('button', { name: 'Play today’s Needle Drop' }),
    ).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Play daily' })).toHaveLength(
      8,
    )
    expect(screen.getAllByRole('button', { name: 'Free play' })).toHaveLength(
      10,
    )
    // No API configured here: nothing offers an account for the music.
    expect(screen.queryByText(/keep your music preferences/)).toBeNull()
  })

  it('never shows a difficulty tier', async () => {
    const { container } = render(<App />)
    await home()
    fireEvent.click(screen.getAllByRole('button', { name: 'Play daily' })[0])
    expect(container.querySelector('.question')).toBeTruthy()
    expect(container.querySelector('main')!.textContent).not.toMatch(
      /\b(easy|medium|hard)\b/i,
    )
  })

  it('"Report a bug" is reachable from the header on every screen, and from the footer', async () => {
    render(<App />)
    await home()
    expect(
      screen.getAllByRole('button', { name: /Report a bug/ }),
    ).toHaveLength(2)
    fireEvent.click(screen.getAllByRole('button', { name: 'Free play' })[0])
    const header = document.querySelector('header')!
    fireEvent.click(
      within(header).getByRole('button', { name: 'Report a bug' }),
    )
    expect(screen.getByRole('dialog', { name: 'Report a bug' })).toBeTruthy()
  })

  it('"Is it in the game?" sits on the home screen, just before "How it works"', async () => {
    render(<App />)
    await home()
    const lookup = document.querySelector('.home .lookup')!
    expect(lookup.nextElementSibling!.className).toBe('how')
    const album = catalog.albums[0]
    fireEvent.change(
      within(lookup as HTMLElement).getByRole('textbox', {
        name: 'Is it in the game?',
      }),
      { target: { value: album.n } },
    )
    expect(
      // The exact title first (another album may share its words).
      within(lookup as HTMLElement).getAllByRole('listitem')[0].textContent,
    ).toBe(`${album.n} — ${ix.artist.get(album.a)!.n} (${album.y})`)
    // Only on the home screen.
    fireEvent.click(screen.getAllByRole('button', { name: 'Free play' })[0])
    expect(document.querySelector('.lookup')).toBeNull()
  })

  it('the footer ends with "A Spicy Al Software Solution"', async () => {
    const { container } = render(<App />)
    await home()
    const footer = container.querySelector('footer')!
    expect(footer.lastElementChild!.textContent).toBe(
      'A Spicy Al Software Solution',
    )
    // And it credits where the music data comes from.
    expect(footer.textContent).toContain('iTunes Search API')
    expect(footer.textContent).toContain('LRCLIB')
  })

  it('shows an error instead of the games when the catalogue cannot load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<App />)
    expect(await screen.findByText(/Couldn’t load the music/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Play daily' })).toBeNull()
  })

  it('plays a whole Track List daily: answers, saves, streak, results — and survives a reload', async () => {
    const view = render(<App />)
    await home()
    fireEvent.click(screen.getAllByRole('button', { name: 'Play daily' })[0])
    const lineup = dailyLineup(ix, 'tracks', TODAY).map((it) =>
      buildQuestion(ix, it.key)!,
    )
    for (const [i, q] of lineup.entries()) {
      expect(screen.getByText(`Track List · ${i + 1} of 5`)).toBeTruthy()
      const box = screen.getByRole('combobox')
      fireEvent.change(box, { target: { value: q.answer } })
      fireEvent.mouseDown(screen.getByRole('option', { name: q.answer }))
      fireEvent.click(screen.getByRole('button', { name: 'Guess' }))
      expect(screen.getByRole('status').textContent).toContain(q.answer)
      fireEvent.click(
        screen.getByRole('button', {
          name: i === 4 ? 'See results' : 'Next question',
        }),
      )
    }
    expect(screen.getByText('500')).toBeTruthy()
    expect(screen.getByLabelText('Result by question').textContent).toBe(
      '🟩🟩🟩🟩🟩',
    )
    expect(screen.getByText(/1-day streak/)).toBeTruthy()

    // Back home: the card remembers; a reload does too.
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    expect(
      screen.getByRole('button', { name: 'Daily done · 500' }),
    ).toBeTruthy()
    view.unmount()
    render(<App />)
    await home()
    expect(
      screen.getByRole('button', { name: 'Daily done · 500' }),
    ).toBeTruthy()
    expect(screen.getByText('🔥 1-day streak')).toBeTruthy()
  })

  it('a wrong guess costs a hint and is listed; "I don’t know" reveals the answer for 0', async () => {
    render(<App />)
    await home()
    fireEvent.click(screen.getAllByRole('button', { name: 'Play daily' })[0])
    const q = buildQuestion(ix, dailyLineup(ix, 'tracks', TODAY)[0].key)!
    const wrong = ix.albumTitles.find((t) => t !== q.answer)!
    fireEvent.change(screen.getByRole('combobox'), { target: { value: wrong } })
    fireEvent.mouseDown(screen.getByRole('option', { name: wrong }))
    fireEvent.click(screen.getByRole('button', { name: 'Guess' }))
    expect(screen.getByLabelText('Wrong guesses').textContent).toContain(wrong)
    expect(screen.getByText('75 pts')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
    const reveal = screen.getByRole('status')
    expect(reveal.textContent).toContain(q.answer)
    expect(reveal.textContent).toContain('+0')
  })

  it('the Mixtape asks one question of each kind', async () => {
    render(<App />)
    await home()
    fireEvent.click(
      screen.getByRole('button', { name: 'Play today’s Mixtape' }),
    )
    const kinds: string[] = []
    for (let i = 0; i < 5; i++) {
      kinds.push(document.querySelector('.kind-tag')!.textContent!.trim())
      fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
      fireEvent.click(
        screen.getByRole('button', {
          name: i === 4 ? 'See results' : 'Next question',
        }),
      )
    }
    expect(new Set(kinds).size).toBe(5)
    expect(screen.getByText(/Needle scratch/)).toBeTruthy()
  })

  it('"Your stats" is one tap away on every screen: in the header and in the profile', async () => {
    render(<App />)
    await home()
    // From inside a game, by the header.
    fireEvent.click(screen.getAllByRole('button', { name: 'Free play' })[0])
    const header = document.querySelector('header')!
    fireEvent.click(within(header).getByRole('button', { name: 'Your stats' }))
    expect(screen.getByRole('heading', { name: 'Your stats' })).toBeTruthy()
    // And from the profile dialog, which closes behind it.
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    fireEvent.click(within(header).getByRole('button', { name: /Set name/ }))
    const dialog = screen.getByRole('dialog', { name: 'Your profile' })
    fireEvent.click(
      within(dialog).getByRole('button', { name: '📊 See your stats' }),
    )
    expect(screen.queryByRole('dialog', { name: 'Your profile' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Your stats' })).toBeTruthy()
  })

  it('"Your stats" opens from the home screen, API or not, and comes back', async () => {
    // One Needle Drop finished here yesterday, one only started today.
    const day = (dateKey: string, done: boolean) => ({
      mode: 'clip',
      dateKey,
      lineup: dailyLineup(ix, 'clip', dateKey).map((it) => it.key),
      questions: Array.from({ length: 5 }, () => ({
        stage: 0,
        wrong: [],
        done,
        correct: done,
        gaveUp: false,
        points: done ? 100 : 0,
      })),
    })
    localStorage.setItem(
      'smt:v1:daily:clip:2026-12-09',
      JSON.stringify(day('2026-12-09', true)),
    )
    localStorage.setItem(
      `smt:v1:daily:clip:${TODAY}`,
      JSON.stringify(day(TODAY, false)),
    )
    render(<App />)
    await home()
    // No API configured here: no leaderboards, but the stats are the device's.
    expect(screen.queryByRole('button', { name: /Leaderboards/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '📊 Your stats' }))
    expect(screen.getByRole('heading', { name: 'Your stats' })).toBeTruthy()
    const clip = screen
      .getByRole('heading', { level: 3, name: /Needle Drop/ })
      .closest('section')!
    expect(
      within(clip).getByText('Days played').nextElementSibling?.textContent,
    ).toBe('1')
    // Yesterday's: the run is still alive today.
    expect(
      within(clip).getByText('Streak').nextElementSibling?.textContent,
    ).toBe('🔥 1')
    expect(
      within(clip).getByRole('img', {
        name: 'Last 30 days: played 1, best 500',
      }),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    expect(screen.queryByRole('heading', { name: 'Your stats' })).toBeNull()
    await home()
  })

  it('?date= plays another day as practice and records nothing', async () => {
    window.history.replaceState(null, '', '?date=2026-12-05')
    try {
      render(<App />)
      await home()
      expect(screen.getByText(/Practice day 2026-12-05/)).toBeTruthy()
      fireEvent.click(screen.getAllByRole('button', { name: 'Play daily' })[0])
      fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
      expect(
        Object.keys(localStorage).filter((k) => k.includes('daily:')),
      ).toEqual([])
    } finally {
      window.history.replaceState(null, '', window.location.pathname)
    }
  })
})

describe('a share link carries the music', () => {
  const prefs = () => JSON.parse(localStorage.getItem('smt:v1:prefs') ?? 'null')
  afterEach(() =>
    window.history.replaceState(null, '', window.location.pathname),
  )

  const dailySaves = () =>
    Object.keys(localStorage).filter((k) => k.includes('daily:'))
  const giveUp = async () =>
    fireEvent.click(await screen.findByRole('button', { name: 'I don’t know' }))

  it('goes straight into the daily it names, with its music', async () => {
    serve(roomy)
    window.history.replaceState(null, '', '?play=tracks~grock')
    render(<App />)
    await giveUp()
    expect(dailySaves()).toEqual([`smt:v1:daily:tracks~grock:${TODAY}`])
    expect(window.location.search).toBe('')
    // Back on the home screen the borrowed music is said and can be undone.
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    await home()
    // Opened once: the home screen stays.
    expect(screen.queryByRole('button', { name: 'I don’t know' })).toBeNull()
    expect(screen.getByRole('status', { name: /shared link/ })).toBeTruthy()
    expect(localStorage.getItem('smt:v1:prefs')).toBeNull()
  })

  it('an unfiltered link goes straight into that game’s daily', async () => {
    window.history.replaceState(null, '', '?play=clip')
    render(<App />)
    await giveUp()
    expect(dailySaves()).toEqual([`smt:v1:daily:clip:${TODAY}`])
    expect(screen.queryByRole('status', { name: /shared link/ })).toBeNull()
  })

  it('an unfiltered link is everyone’s board, whatever music the player has', async () => {
    localStorage.setItem(
      'smt:v1:prefs',
      JSON.stringify({ decades: [], genres: ['Rock'] }),
    )
    window.history.replaceState(null, '', '?play=clip')
    render(<App />)
    await giveUp()
    expect(dailySaves()).toEqual([`smt:v1:daily:clip:${TODAY}`])
    expect(JSON.parse(localStorage.getItem('smt:v1:prefs')!).genres).toEqual([
      'Rock',
    ])
  })

  it('a Deep Cuts link goes straight into that Deep Cuts daily', async () => {
    serve(roomy)
    window.history.replaceState(null, '', '?play=tracks~deep')
    render(<App />)
    await giveUp()
    expect(dailySaves()).toEqual([`smt:v1:daily:tracks~deep:${TODAY}`])
  })

  it('a daily too thin to offer: the home screen, with the link’s music', async () => {
    window.history.replaceState(null, '', '?play=tracks~grock')
    render(<App />)
    await home()
    expect(screen.queryByRole('button', { name: 'I don’t know' })).toBeNull()
    expect(screen.getByRole('status', { name: /shared link/ })).toBeTruthy()
    expect(document.querySelector('.filters summary')!.textContent).toContain(
      'Rock',
    )
  })

  it('plays the link’s music for this visit only, and can go back', async () => {
    const mine = { decades: [2000], genres: [] }
    localStorage.setItem('smt:v1:prefs', JSON.stringify(mine))
    window.history.replaceState(null, '', '?music=d1980~grock')
    render(<App />)
    await home()
    expect(document.querySelector('.filters summary')!.textContent).toContain(
      '80s · Rock',
    )
    // The player's own music is not touched.
    expect(prefs()).toEqual(mine)
    // Read once: a reload does not apply it again.
    expect(window.location.search).toBe('')
    const note = screen.getByRole('status', { name: /shared link/ })
    expect(note.textContent).toContain('80s · Rock')
    // A tick meanwhile changes the visit's music, still not the player's.
    fireEvent.click(screen.getByRole('checkbox', { name: '90s' }))
    expect(document.querySelector('.filters summary')!.textContent).toContain(
      '80s, 90s · Rock',
    )
    expect(prefs()).toEqual(mine)
    fireEvent.click(
      within(note).getByRole('button', {
        name: /Back to your music \(2000s\)/,
      }),
    )
    expect(document.querySelector('.filters summary')!.textContent).toContain(
      '2000s',
    )
    expect(screen.queryByRole('status', { name: /shared link/ })).toBeNull()
    // Gone on the next load.
    cleanup()
    render(<App />)
    await home()
    expect(screen.queryByRole('status', { name: /shared link/ })).toBeNull()
  })

  it('an old music-only link: its daily is that music’s board', async () => {
    serve(roomy)
    window.history.replaceState(null, '', '?music=grock')
    render(<App />)
    await home()
    const tracks = document.querySelector('.mode-tracks') as HTMLElement
    fireEvent.click(within(tracks).getByRole('button', { name: 'Play daily' }))
    fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
    expect(
      Object.keys(localStorage).filter((k) => k.includes('daily:')),
    ).toEqual([`smt:v1:daily:tracks~grock:${TODAY}`])
  })

  it('keeps ?date= and ignores a link whose music is already yours, or junk', async () => {
    localStorage.setItem(
      'smt:v1:prefs',
      JSON.stringify({ decades: [1980], genres: ['Rock'] }),
    )
    window.history.replaceState(null, '', '?date=2026-12-05&music=d1980~grock')
    render(<App />)
    await home()
    expect(window.location.search).toBe('?date=2026-12-05')
    expect(screen.queryByRole('status', { name: /shared link/ })).toBeNull()
    cleanup()
    window.history.replaceState(null, '', '?music=gnope')
    render(<App />)
    await home()
    expect(prefs()).toEqual({ decades: [1980], genres: ['Rock'] })
    expect(screen.queryByRole('status', { name: /shared link/ })).toBeNull()
  })
})

describe('a finished day survives a catalogue change', () => {
  it('keeps the result even if a question it asked no longer exists', async () => {
    const lineup = dailyLineup(ix, 'tracks', TODAY).map((it) => it.key)
    lineup[0] = 'tracks:al-gone'
    localStorage.setItem(
      `smt:v1:daily:tracks:${TODAY}`,
      JSON.stringify({
        mode: 'tracks',
        dateKey: TODAY,
        lineup,
        questions: lineup.map(() => ({
          stage: 0,
          wrong: [],
          done: true,
          correct: true,
          gaveUp: false,
          points: 100,
        })),
      }),
    )
    render(<App />)
    await home()
    fireEvent.click(screen.getByRole('button', { name: 'Daily done · 500' }))
    expect(screen.getByText('500')).toBeTruthy()
    expect(screen.getByText('No longer in the catalogue')).toBeTruthy()
  })
})

describe('the decade games', () => {
  const playThrough = () => {
    const eras: string[] = []
    for (let i = 0; i < 5; i++) {
      eras.push(document.querySelector('.era-strip li.on')!.textContent!)
      fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
      fireEvent.click(
        screen.getByRole('button', {
          name: i === 4 ? 'See results' : 'Next question',
        }),
      )
    }
    return eras
  }
  const card = (name: string) =>
    screen.getByRole('heading', { name }).closest('section')!

  it('the Time Machine asks one question per era, oldest first', async () => {
    render(<App />)
    await home()
    fireEvent.click(
      within(card('Time Machine')).getByRole('button', { name: 'Play daily' }),
    )
    expect(playThrough()).toEqual([
      '60s & 70s',
      'The 80s',
      'The 90s',
      'The 2000s',
      '2010s & 20s',
    ])
  })

  it('Decade Roulette spins before each question and asks from where it stopped', async () => {
    // Reduced motion, so the wheel shows its result at once. (jsdom >= 31.1
    // has a real matchMedia that reports no preference; say so explicitly.)
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    render(<App />)
    await home()
    fireEvent.click(
      within(card('Decade Roulette')).getByRole('button', {
        name: 'Play daily',
      }),
    )
    await screen.findByRole('button', { name: 'I don’t know' })
    const want = dailyLineup(ix, 'spin', TODAY).map((it) => it.era)
    const labels: Record<string, string> = {
      classic: '60s & 70s',
      '80s': 'The 80s',
      '90s': 'The 90s',
      '00s': 'The 2000s',
      now: '2010s & 20s',
    }
    const seen: string[] = []
    for (let i = 0; i < 5; i++) {
      await screen.findByRole('button', { name: 'I don’t know' })
      seen.push(document.querySelector('.era-strip li.on')!.textContent!)
      fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
      fireEvent.click(
        screen.getByRole('button', {
          name: i === 4 ? 'See results' : 'Next question',
        }),
      )
    }
    expect(seen).toEqual(want.map((e) => labels[e]))
  })

  it('a decade crate deals only that decade, in free play', async () => {
    render(<App />)
    await home()
    fireEvent.click(screen.getByRole('button', { name: 'Play the 80s' }))
    expect(screen.getByText('Daily Mixtape · free play')).toBeTruthy()
    expect(document.querySelector('.filters summary')!.textContent).toContain(
      '80s',
    )
    for (let i = 0; i < 6; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
      expect(screen.getByRole('status').textContent).toMatch(/198\d · /)
      fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
    }
  })
})

describe('bonus track and secrets', () => {
  it('DJ OAF is on the home screen and opens his game', async () => {
    render(<App />)
    await home()
    fireEvent.click(screen.getByRole('button', { name: 'Ask DJ OAF' }))
    expect(
      screen.getByText('Could DJ OAF mash these two together?'),
    ).toBeTruthy()
  })
  it('seven taps on the logo reveal a secret', async () => {
    render(<App />)
    await home()
    const brand = document.querySelector('.brand')!
    for (let i = 0; i < 6; i++) fireEvent.click(brand)
    expect(document.querySelector('.secret')).toBeNull()
    fireEvent.click(brand)
    expect(document.querySelector('.secret')!.textContent).toMatch(/So Sick/)
  })
  it('typing DJ OAF into an answer box gets a reply', async () => {
    render(<App />)
    await home()
    fireEvent.click(screen.getAllByRole('button', { name: 'Play daily' })[0])
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'dj oaf' },
    })
    expect(screen.getByText(/DJ OAF is in the building/)).toBeTruthy()
  })
})

describe('free-play filters', () => {
  const openFree = async () => {
    render(<App />)
    await home()
    // Track List's free play (after Needle Drop's and the Mixtape's).
    fireEvent.click(screen.getAllByRole('button', { name: 'Free play' })[2])
  }
  const reveal = () => {
    fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
    return screen.getByRole('status').textContent!
  }

  it('ticking decades and a genre narrows what is dealt, and is remembered', async () => {
    await openFree()
    expect(document.querySelector('.filters summary')!.textContent).toContain(
      'Everything',
    )
    fireEvent.click(screen.getByRole('checkbox', { name: '80s' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '90s' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rock' }))
    expect(document.querySelector('.filters summary')!.textContent).toContain(
      '80s, 90s · Rock',
    )
    for (let i = 0; i < 8; i++) {
      expect(reveal()).toMatch(/19[89]\d · Rock/)
      fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
    }
    expect(JSON.parse(localStorage.getItem('smt:v1:prefs')!)).toEqual({
      decades: [1980, 1990],
      genres: ['Rock'],
    })
    cleanup()
    await openFree()
    expect(
      (screen.getByRole('checkbox', { name: 'Rock' }) as HTMLInputElement)
        .checked,
    ).toBe(true)
  })

  it('a filtered run keeps its own best, apart from the game’s real one', async () => {
    await openFree()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pop' }))
    const q = document.querySelector('.kind-tag')
    expect(q).toBeTruthy()
    // Answer one right under the filter.
    const album = [...ix.album.values()].find((a) =>
      document.querySelector('.tracks')!.textContent!.includes(a.tr[1]),
    )!
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: album.n },
    })
    fireEvent.mouseDown(screen.getByRole('option', { name: album.n }))
    fireEvent.click(screen.getByRole('button', { name: 'Guess' }))
    expect(
      JSON.parse(localStorage.getItem('smt:v1:free:tracks:filtered')!),
    ).toEqual({
      streak: 1,
    })
    expect(localStorage.getItem('smt:v1:free:tracks')).toBeNull()
  })

  it('says so when nothing fits, and clears in one tap — back to the official daily', async () => {
    await openFree()
    // The fixture has no Country albums.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Country' }))
    expect(screen.getByText(/Nothing fits that combination/)).toBeTruthy()
    expect(document.querySelector('.question')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.queryByText(/Nothing fits/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Play daily' })[0])
    expect(document.querySelector('.filters')).toBeNull()
    const first = dailyLineup(ix, 'tracks', TODAY)[0]
    expect(reveal()).toContain(ix.album.get(first.id)!.n)
  })
})

describe('filtered dailies', () => {
  const ROCK = { decades: [], genres: ['Rock' as const] }
  const card = (name: string | RegExp) =>
    screen.getByRole('heading', { name }).closest('section')!
  const finishAll = () => {
    for (let i = 0; i < 5; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
      fireEvent.click(
        screen.getByRole('button', {
          name: i === 4 ? 'See results' : 'Next question',
        }),
      )
    }
  }

  it('the music ticked on the home screen picks a daily of its own', async () => {
    serve(roomy)
    render(<App />)
    await home()
    const panel = document.querySelector('.home .filters')!
    expect(panel.querySelector('summary')!.textContent).toContain('Everything')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rock' }))
    expect(panel.querySelector('summary')!.textContent).toContain('Rock')
    expect(JSON.parse(localStorage.getItem('smt:v1:prefs')!)).toEqual(ROCK)

    fireEvent.click(
      within(card('Track List')).getByRole('button', { name: 'Play daily' }),
    )
    expect(screen.getByText('Track List · Rock · 1 of 5')).toBeTruthy()
    const lineup = lineupFor(roomyIx, 'tracks', ROCK, TODAY)!
    expect(lineup.map((it) => it.key)).not.toEqual(
      dailyLineup(roomyIx, 'tracks', TODAY).map((it) => it.key),
    )
    fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
    expect(screen.getByRole('status').textContent).toContain(
      roomyIx.album.get(lineup[0].id)!.n,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
    for (let i = 1; i < 5; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
      fireEvent.click(
        screen.getByRole('button', {
          name: i === 4 ? 'See results' : 'Next question',
        }),
      )
    }
    expect(
      screen.getByRole('heading', { name: /Track List · Rock #8/ }),
    ).toBeTruthy()

    // Its own save and streak; the game's own daily has not been touched.
    const saved = JSON.parse(
      localStorage.getItem(`smt:v1:daily:tracks~grock:${TODAY}`)!,
    )
    expect(saved).toMatchObject({ mode: 'tracks', board: 'tracks~grock' })
    expect(saved.lineup).toEqual(lineup.map((it) => it.key))
    expect(localStorage.getItem('smt:v1:stats:tracks~grock')).not.toBeNull()
    expect(localStorage.getItem(`smt:v1:daily:tracks:${TODAY}`)).toBeNull()
    expect(localStorage.getItem('smt:v1:stats:tracks')).toBeNull()

    // Home shows that board's state; clearing the music shows the other's.
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    expect(
      within(card('Track List')).getByRole('button', {
        name: 'Daily done · 0',
      }),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(
      within(card('Track List')).getByRole('button', { name: 'Play daily' }),
    ).toBeTruthy()
  })

  it('a game with too little of that music has no daily, and says so; free play still works', async () => {
    localStorage.setItem(
      'smt:v1:prefs',
      JSON.stringify({ decades: [], genres: ['Country'] }),
    )
    render(<App />)
    await home()
    const blocked = screen.getAllByRole('button', {
      name: 'Not enough music',
    }) as HTMLButtonElement[]
    expect(blocked).toHaveLength(10)
    expect(blocked.every((b) => b.disabled)).toBe(true)
    expect(screen.getByText(/don’t have enough Country/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Free play' })).toHaveLength(
      10,
    )
  })

  it('a filtered daily already started can be finished even if the catalogue no longer has enough for one', async () => {
    // Country has no daily in the fixture; this one was started when it did.
    const lineup = dailyLineup(ix, 'tracks', TODAY).map((it) => it.key)
    localStorage.setItem(
      'smt:v1:prefs',
      JSON.stringify({ decades: [], genres: ['Country'] }),
    )
    localStorage.setItem(
      `smt:v1:daily:tracks~gcountry:${TODAY}`,
      JSON.stringify({
        mode: 'tracks',
        board: 'tracks~gcountry',
        dateKey: TODAY,
        lineup,
        questions: lineup.map((_, i) => ({
          stage: 0,
          wrong: [],
          done: i === 0,
          correct: i === 0,
          gaveUp: false,
          points: i === 0 ? 100 : 0,
        })),
      }),
    )
    render(<App />)
    await home()
    fireEvent.click(
      within(card('Track List')).getByRole('button', {
        name: 'Continue daily',
      }),
    )
    expect(screen.getByText('Track List · Country · 2 of 5')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    expect(
      screen.getAllByRole('button', { name: 'Not enough music' }),
    ).toHaveLength(9)
  })

  it('a malformed save never opens a daily that has no lineup', async () => {
    // Country has no daily in the fixture. These saves have a full lineup
    // but not five answers, so the game would not resume them — and there
    // is no lineup to start afresh on: the buttons must stay disabled.
    const lineup = dailyLineup(ix, 'tracks', TODAY).map((it) => it.key)
    localStorage.setItem(
      'smt:v1:prefs',
      JSON.stringify({ decades: [], genres: ['Country'] }),
    )
    const answered = {
      stage: 0,
      wrong: [],
      done: true,
      correct: true,
      gaveUp: false,
      points: 100,
    }
    for (const [mode, questions] of [
      ['tracks', [answered, { ...answered, done: false }]],
      ['cover', []],
    ] as const)
      localStorage.setItem(
        `smt:v1:daily:${mode}~gcountry:${TODAY}`,
        JSON.stringify({
          mode,
          board: `${mode}~gcountry`,
          dateKey: TODAY,
          lineup,
          questions,
        }),
      )
    render(<App />)
    await home()
    expect(
      screen.getAllByRole('button', { name: 'Not enough music' }),
    ).toHaveLength(10)
  })

  it('a ticked decade the panel would not offer can still be unticked', async () => {
    // The fixture has nothing from the 1950s.
    localStorage.setItem(
      'smt:v1:prefs',
      JSON.stringify({ decades: [1950], genres: [] }),
    )
    render(<App />)
    await home()
    const box = screen.getByRole('checkbox', {
      name: '50s',
    }) as HTMLInputElement
    expect(box.checked).toBe(true)
    fireEvent.click(box)
    expect(JSON.parse(localStorage.getItem('smt:v1:prefs')!)).toEqual({
      decades: [],
      genres: [],
    })
  })

  it('a daily finished without a filter is still there when the music is cleared', async () => {
    serve(roomy)
    render(<App />)
    await home()
    fireEvent.click(
      within(card('Track List')).getByRole('button', { name: 'Play daily' }),
    )
    finishAll()
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pop' }))
    expect(
      within(card('Track List')).getByRole('button', { name: 'Play daily' }),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pop' }))
    expect(
      within(card('Track List')).getByRole('button', {
        name: 'Daily done · 0',
      }),
    ).toBeTruthy()
  })

  it('free play uses the same music, and ticking there changes the dailies too', async () => {
    serve(roomy)
    localStorage.setItem('smt:v1:prefs', JSON.stringify(ROCK))
    render(<App />)
    await home()
    fireEvent.click(
      within(card('Track List')).getByRole('button', { name: 'Free play' }),
    )
    expect(
      (screen.getByRole('checkbox', { name: 'Rock' }) as HTMLInputElement)
        .checked,
    ).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pop' }))
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    expect(
      document.querySelector('.home .filters summary')!.textContent,
    ).toContain('Pop, Rock')
    fireEvent.click(
      within(card('Track List')).getByRole('button', { name: 'Play daily' }),
    )
    expect(screen.getByText('Track List · Pop, Rock · 1 of 5')).toBeTruthy()
  })

  it('a practice day can be filtered too, and still records nothing', async () => {
    window.history.replaceState(null, '', '?date=2026-12-05')
    try {
      serve(roomy)
      localStorage.setItem('smt:v1:prefs', JSON.stringify(ROCK))
      render(<App />)
      await home()
      fireEvent.click(
        within(card('Track List')).getByRole('button', { name: 'Play daily' }),
      )
      const first = lineupFor(roomyIx, 'tracks', ROCK, '2026-12-05')![0]
      fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
      expect(screen.getByRole('status').textContent).toContain(
        roomyIx.album.get(first.id)!.n,
      )
      expect(
        Object.keys(localStorage).filter((k) => k.includes('daily:')),
      ).toEqual([])
    } finally {
      window.history.replaceState(null, '', window.location.pathname)
    }
  })
})

describe('filters in the decade games and crates', () => {
  it('the era strip shows where the question is really from when the filter wins', async () => {
    localStorage.setItem(
      'smt:v1:prefs',
      JSON.stringify({ decades: [1980], genres: [] }),
    )
    render(<App />)
    await home()
    const card = screen
      .getByRole('heading', { name: 'Time Machine' })
      .closest('section')!
    fireEvent.click(within(card).getByRole('button', { name: 'Free play' }))
    // The first slot is the 60s & 70s; only the 80s pass the filter.
    expect(document.querySelector('.era-strip li.on')!.textContent).toBe(
      'The 80s',
    )
  })
  it('ticking inside a crate does not overwrite the remembered filter', async () => {
    render(<App />)
    await home()
    fireEvent.click(screen.getByRole('button', { name: 'Play the 80s' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rock' }))
    expect(localStorage.getItem('smt:v1:prefs')).toBeNull()
    // Nor does it follow the player home.
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    expect(
      document.querySelector('.home .filters summary')!.textContent,
    ).toContain('Everything')
  })
})

describe('Deep Cuts (TODAY is its first day)', () => {
  const shelf = () => document.querySelector<HTMLElement>('.deep-cuts')!
  const deepButton = (name: RegExp) =>
    within(shelf()).getByRole('button', { name })

  it('has a shelf of its own after "Through the decades": a blurb and one button per game', async () => {
    // Enough medium and hard music in every era for the decade games too
    // (the usual fixture has ten such artists: too little for any deep
    // daily, which then says "not enough music").
    serve(roomy)
    render(<App />)
    await home()
    const shelves = [...document.querySelectorAll('.shelf-title')].map(
      (el) => el.textContent,
    )
    expect(shelves).toEqual([
      'Or pick your game',
      'Through the decades',
      'Deep Cuts',
      'Bonus track',
    ])
    expect(shelf().textContent).toContain(
      'The same games, dug deeper: tougher questions every day.',
    )
    const buttons = within(shelf()).getAllByRole('button')
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Deep Cuts Daily Mixtape: play',
      'Deep Cuts Track List: play',
      'Deep Cuts Cover Story: play',
      'Deep Cuts Needle Drop: play',
      'Deep Cuts Finish the Lyric: play',
      'Deep Cuts Who Sang It?: play',
      'Deep Cuts Time Machine: play',
      'Deep Cuts Decade Roulette: play',
      'Deep Cuts Whose Album?: play',
      'Deep Cuts What Year?: play',
    ])
    // Nothing ticked: nothing to say about the music.
    expect(shelf().textContent).not.toMatch(/Playing/)
    // It does not give the tiers away either.
    expect(shelf().textContent).not.toMatch(/\b(easy|medium|hard)\b/i)
  })

  it('plays the game’s deep board on the normal daily screen: its own lineup, save and streak', async () => {
    serve(roomy)
    render(<App />)
    await home()
    fireEvent.click(deepButton(/Track List: play/))
    expect(screen.getByText('Track List · Deep Cuts · 1 of 5')).toBeTruthy()
    const lineup = lineupFor(
      roomyIx,
      'tracks',
      { decades: [], genres: [] },
      TODAY,
      true,
    )!
    expect(
      lineup.filter((it) => it.tier !== 'easy').length,
    ).toBeGreaterThanOrEqual(3)
    fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
    expect(screen.getByRole('status').textContent).toContain(
      roomyIx.album.get(lineup[0].id)!.n,
    )

    // Started, not finished: the shelf says so.
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    expect(deepButton(/Track List: continue/)).toBeTruthy()
    fireEvent.click(deepButton(/Track List: continue/))
    for (let i = 1; i < 5; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
      fireEvent.click(
        screen.getByRole('button', {
          name: i === 4 ? 'See results' : 'Next question',
        }),
      )
    }
    expect(
      screen.getByRole('heading', { name: /Track List · Deep Cuts #8/ }),
    ).toBeTruthy()

    const saved = JSON.parse(
      localStorage.getItem(`smt:v1:daily:tracks~deep:${TODAY}`)!,
    )
    expect(saved).toMatchObject({ mode: 'tracks', board: 'tracks~deep' })
    expect(saved.lineup).toEqual(lineup.map((it) => it.key))
    expect(localStorage.getItem('smt:v1:stats:tracks~deep')).not.toBeNull()
    // The game's own daily has not been touched.
    expect(localStorage.getItem(`smt:v1:daily:tracks:${TODAY}`)).toBeNull()
    expect(localStorage.getItem('smt:v1:stats:tracks')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    expect(deepButton(/Track List: done · 0 points/)).toBeTruthy()
    expect(deepButton(/Cover Story: play/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Play daily' })).toHaveLength(
      8,
    )
  })

  it('plays the music that is ticked: that filter’s own Deep Cuts board, and says so (issue #83)', async () => {
    serve(roomy)
    const rock = { decades: [], genres: ['Rock' as const] }
    localStorage.setItem('smt:v1:prefs', JSON.stringify(rock))
    render(<App />)
    await home()
    expect(shelf().textContent).toMatch(/Playing Rock\./)
    // 25 medium/hard Rock artists: 150 songs, but only 50 albums — too few
    // for a week of Track List without a repeat.
    expect(deepButton(/Track List: not enough music/)).toHaveProperty(
      'disabled',
      true,
    )
    fireEvent.click(deepButton(/Needle Drop: play/))
    expect(
      screen.getByText('Needle Drop · Deep Cuts · Rock · 1 of 5'),
    ).toBeTruthy()
    const lineup = lineupFor(roomyIx, 'clip', rock, TODAY, true)!
    expect(lineup.every((it) => it.genre === 'Rock')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }))
    expect(screen.getByRole('status').textContent).toContain(
      roomyIx.song.get(lineup[0].id)!.n,
    )
    expect(
      Object.keys(localStorage).filter((k) => k.includes('daily:')),
    ).toEqual([`smt:v1:daily:clip~deep~grock:${TODAY}`])
  })

  it('a filtered Deep Cuts link goes into that board, with its music for the visit', async () => {
    serve(roomy)
    window.history.replaceState(null, '', '?play=clip~deep~grock')
    render(<App />)
    expect(
      await screen.findByText('Needle Drop · Deep Cuts · Rock · 1 of 5'),
    ).toBeTruthy()
  })

  it('is not there before its start date: the shelf says when it starts', async () => {
    vi.setSystemTime(new Date('2026-12-09T17:00:00Z'))
    render(<App />)
    await home()
    expect(shelf().textContent).toContain('Starts December 10.')
    expect(within(shelf()).queryAllByRole('button')).toEqual([])
  })

  it('says so when the catalogue has too little medium and hard music', async () => {
    const thin = makeCatalog(33, 30)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        String(url).includes('catalog.json')
          ? { ok: true, json: async () => thin }
          : { ok: false, status: 404, json: async () => ({}) },
      ),
    )
    render(<App />)
    await home()
    const buttons = within(shelf()).getAllByRole<HTMLButtonElement>('button')
    expect(buttons).toHaveLength(10)
    expect(buttons.every((b) => b.disabled)).toBe(true)
    expect(buttons[0].getAttribute('aria-label')).toBe(
      'Deep Cuts Daily Mixtape: not enough music',
    )
  })
})
