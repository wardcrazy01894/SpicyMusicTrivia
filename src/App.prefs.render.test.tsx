// @vitest-environment jsdom
// Music preferences saved on the account: the home screen with the API on.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { makeCatalog } from './test/fixture'

vi.stubEnv('VITE_API_ENDPOINT', 'https://api.test')
const { App } = await import('./App')

const catalog = makeCatalog(40, 30)
// Enough easy Rock (35 artists, 70 albums) for a Rock Track List daily: a
// filtered daily is only offered when nothing repeats within a week.
const roomy = makeCatalog(110, 105)
/** The catalogue the app is given. Back to the small one before each test. */
let served = catalog
const TOKEN = 'a'.repeat(48)
const ROCK = { decades: [], genres: ['Rock'] }
const POP = { decades: [], genres: ['Pop'] }

/** What the fake worker answers, and what it was sent. */
let me: Record<string, unknown>
let prefsReply: { status: number; body: Record<string, unknown> }
let sent: { path: string; body: Record<string, unknown> }[]
let registerReply: Record<string, unknown> | null
/** When set, /me waits for it (a slow network). */
let meGate: Promise<void> | null

const reply = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  json: async () => body,
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-10T17:00:00Z'))
  localStorage.clear()
  me = { ok: true, name: '', username: null, prefs: null }
  prefsReply = { status: 200, body: { ok: true } }
  sent = []
  meGate = null
  registerReply = null
  served = catalog
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url)
      if (u.includes('catalog.json')) return reply(200, served)
      if (!u.startsWith('https://api.test/')) return reply(404, {})
      const path = u.slice('https://api.test'.length)
      sent.push({ path, body: JSON.parse(String(init?.body ?? '{}')) })
      if (path === '/me') {
        if (meGate) await meGate
        return reply(200, me)
      }
      if (path === '/prefs') return reply(prefsReply.status, prefsReply.body)
      if (path === '/logout') return reply(200, { ok: true })
      if (path === '/register' && registerReply)
        return reply(200, registerReply)
      return reply(404, { error: 'not found' })
    }),
  )
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.unstubAllGlobals()
})

const signIn = (username = 'spicyal') => {
  localStorage.setItem(
    'smt:v1:identity',
    JSON.stringify({ token: TOKEN, name: 'Spicy Al', username }),
  )
  me = { ...me, name: 'Spicy Al', username }
}
const device = (f: unknown) =>
  localStorage.setItem('smt:v1:prefs', JSON.stringify(f))
const stored = () => JSON.parse(localStorage.getItem('smt:v1:prefs') ?? 'null')
const home = () => screen.findByRole('heading', { name: /Daily Mixtape/ })
const panel = () => document.querySelector('.home .filters') as HTMLElement
const summary = () => panel().querySelector('summary')!.textContent
const posts = (path: string) => sent.filter((s) => s.path === path)
const synced = () => waitFor(() => expect(posts('/me')).toHaveLength(1))
/** Let everything already under way (fetches, their callbacks) finish. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}
/** A tick is saved about a second after the last one (PUSH_DELAY_MS). */
const SLOW = { timeout: 4000 }
const TODAY = '2026-12-10'
/** Back to the home screen from a game: the server is asked again. */
const resync = async () => {
  const before = posts('/me').length
  fireEvent.click(screen.getAllByRole('button', { name: 'Free play' })[2])
  fireEvent.click(screen.getByRole('button', { name: '← All games' }))
  await waitFor(() => expect(posts('/me')).toHaveLength(before + 1))
  await settle()
}
const PLUG = /Want to keep your music preferences everywhere\?/

describe('the plug in "Your music"', () => {
  it('a signed-out player is offered an account, and it opens the account dialog', async () => {
    render(<App />)
    await home()
    expect(within(panel()).getByText(PLUG)).toBeTruthy()
    fireEvent.click(
      within(panel()).getByRole('button', { name: 'Create an account.' }),
    )
    expect(screen.getByRole('dialog', { name: 'Your profile' })).toBeTruthy()
  })

  it('is not shown to someone signed in, nor in free play', async () => {
    signIn()
    const view = render(<App />)
    await home()
    expect(screen.queryByText(PLUG)).toBeNull()
    view.unmount()

    localStorage.clear()
    render(<App />)
    await home()
    fireEvent.click(screen.getAllByRole('button', { name: 'Free play' })[2])
    expect(document.querySelector('.filters')).toBeTruthy()
    expect(screen.queryByText(PLUG)).toBeNull()
  })

  it('a signed-out device keeps its music to itself', async () => {
    render(<App />)
    await home()
    await synced()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rock' }))
    await settle()
    expect(stored()).toEqual(ROCK)
    expect(posts('/prefs')).toEqual([])
  })
})

describe('"Saved to your account" in "Your music"', () => {
  const SAVED = /Saved to your account/
  afterEach(() =>
    window.history.replaceState(null, '', window.location.pathname),
  )

  it('says so to someone signed in, naming the account', async () => {
    signIn()
    render(<App />)
    await home()
    expect(within(panel()).getByText(SAVED).textContent).toContain('spicyal')
  })

  it('is not said signed out, nor while playing a shared link’s music', async () => {
    render(<App />)
    await home()
    expect(screen.queryByText(SAVED)).toBeNull()
    cleanup()
    signIn()
    window.history.replaceState(null, '', '?music=grock')
    render(<App />)
    await home()
    expect(screen.queryByText(SAVED)).toBeNull()
  })
})

describe('which music wins when signed in', () => {
  it('the account’s preferences replace the device’s', async () => {
    signIn()
    device(POP)
    me.prefs = ROCK
    render(<App />)
    await home()
    await waitFor(() => expect(summary()).toContain('Rock'))
    expect(summary()).not.toContain('Pop')
    expect(stored()).toEqual(ROCK)
    await settle()
    expect(posts('/prefs')).toEqual([])
  })

  it('an account with none takes the device’s', async () => {
    signIn()
    device({ decades: [1990, 1980], genres: ['Pop'] })
    render(<App />)
    await home()
    await waitFor(() => expect(posts('/prefs')).toHaveLength(1))
    expect(posts('/prefs')[0].body).toEqual({
      token: TOKEN,
      prefs: { decades: [1980, 1990], genres: ['Pop'] },
    })
    expect(summary()).toContain('80s, 90s · Pop')
  })

  it('creating an account from the plug hands the device’s music over at once', async () => {
    device(POP)
    render(<App />)
    await home()
    await synced()
    fireEvent.click(screen.getByRole('button', { name: 'Create an account.' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    fireEvent.change(screen.getByPlaceholderText('anything you like'), {
      target: { value: 'spicyal' },
    })
    fireEvent.change(document.querySelector('input[type=password]')!, {
      target: { value: 'correct horse' },
    })
    // From here on the server knows this token as the account.
    me = { ok: true, name: 'spicyal', username: 'spicyal', prefs: null }
    registerReply = { ok: true, name: 'spicyal', username: 'spicyal' }
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await waitFor(() => expect(posts('/prefs')).toHaveLength(1), {
      timeout: 5000,
    })
    expect(posts('/prefs')[0].body.prefs).toEqual(POP)
    expect(screen.queryByText(PLUG)).toBeNull()
  })

  it('nothing is sent when neither side has any', async () => {
    signIn()
    render(<App />)
    await home()
    await synced()
    await settle()
    expect(posts('/prefs')).toEqual([])
    expect(summary()).toContain('Everything')
  })

  it('changes made while signed in are saved to the account — one save for a burst of ticks', async () => {
    signIn()
    render(<App />)
    await home()
    await synced()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rock' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '80s' }))
    // Nothing yet: it waits for the ticking to stop.
    await settle()
    expect(posts('/prefs')).toEqual([])
    expect(localStorage.getItem('smt:v1:prefs:unsent')).toBe('"spicyal"')
    await waitFor(() => expect(posts('/prefs')).toHaveLength(1), SLOW)
    expect(posts('/prefs')[0].body).toEqual({
      token: TOKEN,
      prefs: { decades: [1980], genres: ['Rock'] },
    })
    // Free play ticks the same preference.
    fireEvent.click(screen.getAllByRole('button', { name: 'Free play' })[2])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rock' }))
    await waitFor(() => expect(posts('/prefs')).toHaveLength(2), SLOW)
    expect(posts('/prefs')[1].body.prefs).toEqual({
      decades: [1980],
      genres: [],
    })
    await settle()
    expect(localStorage.getItem('smt:v1:prefs:unsent')).toBeNull()
  })

  it('a change still waiting is sent when the page is left', async () => {
    signIn()
    render(<App />)
    await home()
    await synced()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rock' }))
    window.dispatchEvent(new Event('pagehide'))
    await settle()
    expect(posts('/prefs').map((p) => p.body)).toEqual([
      { token: TOKEN, prefs: ROCK },
    ])
    // …and not a second time when the wait runs out.
    await new Promise((r) => setTimeout(r, 1300))
    expect(posts('/prefs')).toHaveLength(1)
  })

  it('a change that did not reach the account is sent on the next sync, not overwritten by the account’s older choice', async () => {
    signIn()
    me.prefs = ROCK
    device(ROCK)
    prefsReply = { status: 503, body: { error: 'api unavailable' } }
    render(<App />)
    await home()
    await synced()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pop' }))
    await waitFor(() => expect(posts('/prefs')).toHaveLength(1), SLOW)
    await settle()
    // Nothing is shown about it; the device simply carries on.
    expect(document.querySelector('.error')).toBeNull()

    prefsReply = { status: 200, body: { ok: true } }
    fireEvent.click(screen.getAllByRole('button', { name: 'Free play' })[2])
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    await waitFor(() => expect(posts('/prefs')).toHaveLength(2))
    expect(posts('/prefs')[1].body.prefs).toEqual({
      decades: [],
      genres: ['Pop', 'Rock'],
    })
    expect(summary()).toContain('Pop, Rock')
    await settle()
    expect(localStorage.getItem('smt:v1:prefs:unsent')).toBeNull()
  })

  it('never changes the music under a daily on screen', async () => {
    signIn()
    me.prefs = ROCK
    let open = () => {}
    meGate = new Promise((r) => (open = r))
    render(<App />)
    await home()
    fireEvent.click(screen.getAllByRole('button', { name: 'Play daily' })[0])
    expect(screen.getByText('Track List · 1 of 5')).toBeTruthy()
    open()
    await settle()
    expect(screen.getByText('Track List · 1 of 5')).toBeTruthy()
    expect(stored()).toBeNull()
    // Back on the home screen it is asked again, and applied.
    meGate = null
    fireEvent.click(screen.getByRole('button', { name: '← All games' }))
    await waitFor(() => expect(summary()).toContain('Rock'))
  })
})

describe('the music follows the account, not the browser', () => {
  const EVERYTHING = { decades: [], genres: [] }

  it('signing out sends what was still waiting (as that account), then clears the account’s music from the device', async () => {
    signIn()
    me.prefs = POP
    render(<App />)
    await home()
    await waitFor(() => expect(summary()).toContain('Pop'))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rock' }))
    fireEvent.click(screen.getByRole('button', { name: /Spicy Al/ }))
    // From here on the server knows nobody by the new token.
    me = { ok: true, name: '', username: null, prefs: null }
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(posts('/logout')).toHaveLength(1))
    await waitFor(() => expect(summary()).toContain('Everything'))
    const order = sent
      .filter((x) => x.path === '/prefs' || x.path === '/logout')
      .map((x) => x.path)
    expect(order).toEqual(['/prefs', '/logout'])
    expect(posts('/prefs')[0].body).toEqual({
      token: TOKEN,
      prefs: { decades: [], genres: ['Pop', 'Rock'] },
    })
    expect(stored()).toEqual(EVERYTHING)
    expect(localStorage.getItem('smt:v1:prefs:unsent')).toBeNull()
    expect(localStorage.getItem('smt:v1:prefs:owner')).toBeNull()
    // Nothing more is sent for anyone.
    await new Promise((r) => setTimeout(r, 1300))
    expect(posts('/prefs')).toHaveLength(1)
  })

  it('signing out in the middle of that music’s daily goes back to the home screen', async () => {
    served = roomy
    signIn()
    me.prefs = ROCK
    render(<App />)
    await home()
    await waitFor(() => expect(summary()).toContain('Rock'))
    fireEvent.click(screen.getAllByRole('button', { name: 'Play daily' })[0])
    expect(screen.getByText('Track List · Rock · 1 of 5')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Spicy Al/ }))
    me = { ok: true, name: '', username: null, prefs: null }
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await home()
    expect(summary()).toContain('Everything')
    expect(stored()).toEqual(EVERYTHING)
  })

  it('signing out with nothing ticked leaves a daily on screen alone', async () => {
    signIn()
    render(<App />)
    await home()
    await synced()
    await settle()
    // Nothing ticked, and the account agrees: the (empty) music is its own.
    expect(localStorage.getItem('smt:v1:prefs:owner')).toBe('"spicyal"')
    fireEvent.click(screen.getAllByRole('button', { name: 'Play daily' })[0])
    expect(screen.getByText('Track List · 1 of 5')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Spicy Al/ }))
    me = { ok: true, name: '', username: null, prefs: null }
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(posts('/logout')).toHaveLength(1))
    await settle()
    // The board has not changed, so neither has the screen.
    expect(screen.getByText('Track List · 1 of 5')).toBeTruthy()
    expect(localStorage.getItem('smt:v1:prefs:owner')).toBeNull()
  })

  it('an answer asked for before a tick does not undo the tick', async () => {
    signIn()
    me.prefs = ROCK
    render(<App />)
    await home()
    await waitFor(() => expect(summary()).toContain('Rock'))
    // The server is asked again, and is slow to answer…
    let open = () => {}
    meGate = new Promise((r) => (open = r))
    await resync()
    // …meanwhile Pop is ticked, saved and confirmed.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pop' }))
    await waitFor(() => expect(posts('/prefs')).toHaveLength(1), SLOW)
    await settle()
    expect(localStorage.getItem('smt:v1:prefs:unsent')).toBeNull()
    // The slow answer still says Rock: it is from before the tick.
    open()
    await settle()
    expect(summary()).toContain('Pop, Rock')
    expect([...stored().genres].sort()).toEqual(['Pop', 'Rock'])
  })

  it('a session ended from elsewhere: the account’s music leaves, and its unsent marker with it', async () => {
    signIn()
    me.prefs = ROCK
    render(<App />)
    await home()
    await waitFor(() => expect(summary()).toContain('Rock'))
    expect(localStorage.getItem('smt:v1:prefs:owner')).toBe('"spicyal"')
    // A change that never reached the account…
    localStorage.setItem('smt:v1:prefs:unsent', '"spicyal"')
    // …and then the server no longer knows this token as anyone.
    me = { ok: true, name: 'Spicy Al', username: null, prefs: null }
    await resync()
    expect(summary()).toContain('Everything')
    expect(stored()).toEqual(EVERYTHING)
    expect(localStorage.getItem('smt:v1:prefs:unsent')).toBeNull()
    expect(localStorage.getItem('smt:v1:prefs:owner')).toBeNull()
    expect(posts('/prefs')).toEqual([])
  })

  it('a stale unsent marker is cleared even when the music is the device’s own', async () => {
    device(ROCK)
    localStorage.setItem('smt:v1:prefs:unsent', '"spicyal"')
    render(<App />)
    await home()
    await synced()
    await settle()
    expect(localStorage.getItem('smt:v1:prefs:unsent')).toBeNull()
    // Ticked while never signed in: it stays.
    expect(stored()).toEqual(ROCK)
    expect(summary()).toContain('Rock')
  })

  it('an unsent marker left by another account does not make this one upload', async () => {
    signIn('someone')
    device(ROCK)
    localStorage.setItem('smt:v1:prefs:unsent', '"spicyal"')
    localStorage.setItem('smt:v1:prefs:owner', '"spicyal"')
    render(<App />)
    await home()
    await synced()
    await settle()
    // spicyal’s Rock is not someone’s: nothing uploaded, and it is cleared.
    expect(posts('/prefs')).toEqual([])
    expect(stored()).toEqual(EVERYTHING)
    expect(localStorage.getItem('smt:v1:prefs:unsent')).toBeNull()
  })
})

describe('a daily under way is never left behind by a sync', () => {
  const lineup = ['album:1', 'album:2', 'album:3', 'album:4', 'album:5']
  const save = (answered: number) =>
    localStorage.setItem(
      `smt:v1:daily:tracks~gpop:${TODAY}`,
      JSON.stringify({
        mode: 'tracks',
        board: 'tracks~gpop',
        dateKey: TODAY,
        lineup,
        questions: lineup.map((_, i) => ({
          stage: 0,
          wrong: [],
          done: i < answered,
          correct: false,
          gaveUp: i < answered,
          points: 0,
        })),
      }),
    )

  it('the account’s music waits until the started daily is finished', async () => {
    signIn()
    device(POP)
    me.prefs = ROCK
    save(1)
    render(<App />)
    await home()
    await synced()
    await settle()
    expect(summary()).toContain('Pop')
    expect(stored()).toEqual(POP)
    expect(posts('/prefs')).toEqual([])

    // Finished: the next sync adopts the account’s.
    save(5)
    await resync()
    expect(summary()).toContain('Rock')
    expect(stored()).toEqual(ROCK)
    expect(posts('/prefs')).toEqual([])
  })
})

describe('against a worker that predates preferences', () => {
  it('no `prefs` in /me and a 404 from /prefs: the device’s music stands and no error is shown', async () => {
    signIn()
    device(POP)
    me = { ok: true, name: 'Spicy Al', username: 'spicyal' }
    prefsReply = { status: 404, body: { error: 'not found' } }
    render(<App />)
    await home()
    await synced()
    await settle()
    expect(posts('/prefs')).toEqual([])
    expect(summary()).toContain('Pop')

    fireEvent.click(screen.getByRole('checkbox', { name: 'Rock' }))
    await waitFor(() => expect(posts('/prefs')).toHaveLength(1), SLOW)
    await settle()
    expect(stored()).toEqual({ decades: [], genres: ['Pop', 'Rock'] })
    expect(summary()).toContain('Pop, Rock')
    expect(document.querySelector('.error')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('the stats page follows the account', () => {
  const finished = (dateKey: string, owner?: string) =>
    localStorage.setItem(
      `smt:v1:daily:clip:${dateKey}`,
      JSON.stringify({
        mode: 'clip',
        dateKey,
        lineup: ['clip:s1', 'clip:s2', 'clip:s3', 'clip:s4', 'clip:s5'],
        // (Written out: importing the app's own helper here would load the
        // API module before the endpoint above is stubbed.)
        questions: Array.from({ length: 5 }, () => ({
          stage: 0,
          wrong: [],
          done: true,
          correct: true,
          gaveUp: false,
          points: 100,
        })),
        ...(owner ? { owner } : {}),
      }),
    )
  const daysPlayed = () =>
    within(
      screen.getByRole('heading', { name: 'All games' }).closest('section')!,
    ).getByText('Days played', { selector: 'dt' }).nextElementSibling
      ?.textContent

  it('signing out while it is open shows the device’s view, not the account’s', async () => {
    signIn()
    finished('2026-12-08', 'someone')
    finished('2026-12-09')
    render(<App />)
    await home()
    await synced()
    fireEvent.click(screen.getByRole('button', { name: '📊 Your stats' }))
    // Signed in: the other account's day is left out.
    expect(daysPlayed()).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: /Spicy Al/ }))
    me = { ok: true, name: '', username: null, prefs: null }
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(posts('/logout')).toHaveLength(1))
    // Signed out there is no telling whose is whose: both days, at once.
    await waitFor(() => expect(daysPlayed()).toBe('2'))
  })
})

describe('a share link’s music against the account', () => {
  afterEach(() =>
    window.history.replaceState(null, '', window.location.pathname),
  )

  it('is for the visit: nothing is sent, and the account’s music stays the player’s', async () => {
    signIn()
    me = { ...me, prefs: POP }
    device(POP)
    window.history.replaceState(null, '', '?music=grock')
    render(<App />)
    await home()
    await synced()
    fireEvent.click(within(panel()).getByRole('checkbox', { name: '80s' }))
    await settle()
    // A save would be marked unsent at the first tick: none is queued.
    expect(localStorage.getItem('smt:v1:prefs:unsent')).toBeNull()
    expect(posts('/prefs')).toEqual([])
    expect(stored()).toEqual(POP)
    expect(summary()).toContain('80s · Rock')
  })

  it('signed out on a device still holding an account’s music: the visit survives the sync', async () => {
    device(POP)
    localStorage.setItem('smt:v1:prefs:owner', '"spicyal"')
    window.history.replaceState(null, '', '?music=grock')
    render(<App />)
    await home()
    // The sync lets the old account's music go, as it always has.
    await waitFor(() => expect(stored()).toEqual({ decades: [], genres: [] }))
    expect(summary()).toContain('Rock')
    expect(screen.getByRole('status', { name: /shared link/ })).toBeTruthy()
  })
})
