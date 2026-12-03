// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { buildIndex } from '../lib/catalog'
import { makeCatalog } from '../test/fixture'

vi.stubEnv('VITE_API_ENDPOINT', 'https://api.test')
const { AlbumSearch } = await import('./AlbumSearch')

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

const ix = buildIndex(makeCatalog(12, 12))
const ctx = { screen: 'home', date: '2026-12-10' }
const type = (text: string) =>
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Is it in the game?' }),
    {
      target: { value: text },
    },
  )
const filed = () =>
  vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      url: 'https://github.com/wardcrazy01894/SpicyMusicTrivia/issues/9',
    }),
  }))
const bodyOf = (f: ReturnType<typeof filed>, call = 0) =>
  JSON.parse(
    String((f.mock.calls[call] as unknown as [string, RequestInit])[1].body),
  )
const requestButton = () =>
  screen.queryByRole('button', { name: 'Request it' }) as HTMLButtonElement

describe('AlbumSearch', () => {
  it('shows nothing but the box until something is typed', () => {
    render(<AlbumSearch ix={ix} context={ctx} />)
    expect(screen.queryByRole('list')).toBeNull()
    expect(requestButton()).toBeNull()
  })

  it('lists matching albums as "Album — Artist (year)" as you type', () => {
    render(<AlbumSearch ix={ix} context={ctx} />)
    type('bison')
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(
      [
        'Bison Nights Vol 1 — The Bisons (1973)',
        'Bison Nights Vol 2 — The Bisons (1980)',
      ],
    )
  })

  it('caps a long list and says how many more there are', () => {
    render(<AlbumSearch ix={ix} context={ctx} />)
    type('nights')
    expect(screen.getAllByRole('listitem')).toHaveLength(8)
    expect(screen.getByText(/and 16 more/)).toBeTruthy()
  })

  it('never says which game, day or difficulty an album is used for', () => {
    const { container } = render(<AlbumSearch ix={ix} context={ctx} />)
    type('nights')
    expect(container.textContent).not.toMatch(
      /easy|medium|hard|daily|today|tomorrow/i,
    )
  })

  it('offers a one-tap request when nothing matches, and thanks you', async () => {
    const f = filed()
    vi.stubGlobal('fetch', f)
    render(<AlbumSearch ix={ix} context={ctx} />)
    type('Kurt Warner')
    expect(screen.getByText(/Not in the game yet/)).toBeTruthy()
    fireEvent.click(requestButton())
    expect(await screen.findByText(/Thanks — we’ll look at/)).toBeTruthy()
    expect(
      screen
        .getByRole('link', { name: 'View it on GitHub' })
        .getAttribute('href'),
    ).toBe('https://github.com/wardcrazy01894/SpicyMusicTrivia/issues/9')
    expect(f.mock.calls[0][0 as never]).toBe('https://api.test/bug')
    expect(bodyOf(f)).toMatchObject({
      kind: 'request',
      message: 'Please add "Kurt Warner" to the game.',
      context: { screen: 'home', date: '2026-12-10' },
      logs: '',
    })
  })

  it('lets the player request something even when there are results', async () => {
    const f = filed()
    vi.stubGlobal('fetch', f)
    render(<AlbumSearch ix={ix} context={ctx} />)
    type('Bison Nights Vol 3')
    type('bison')
    expect(screen.getByText(/Not the one you meant/)).toBeTruthy()
    fireEvent.click(requestButton())
    await screen.findByText(/Thanks/)
    expect(bodyOf(f).message).toBe('Please add "bison" to the game.')
  })

  it('will not send text that is empty or too short', () => {
    render(<AlbumSearch ix={ix} context={ctx} />)
    type('   ')
    expect(requestButton()).toBeNull()
    type('q')
    expect(requestButton().disabled).toBe(true)
    expect(screen.getByText(/Type a little more/)).toBeTruthy()
  })

  it('sends once however many times the button is tapped', async () => {
    let release = () => {}
    const f = vi.fn(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              ok: true,
              status: 200,
              json: async () => ({ ok: true, url: '' }),
            })
        }),
    )
    vi.stubGlobal('fetch', f)
    render(<AlbumSearch ix={ix} context={ctx} />)
    type('Kurt Warner')
    const button = requestButton()
    fireEvent.click(button)
    fireEvent.click(button)
    fireEvent.click(button)
    expect(f).toHaveBeenCalledTimes(1)
    release()
    await screen.findByText(/Thanks/)
    expect(requestButton()).toBeNull()
  })

  it('does not send the same request twice in a visit', async () => {
    const f = filed()
    vi.stubGlobal('fetch', f)
    render(<AlbumSearch ix={ix} context={ctx} />)
    type('Kurt Warner')
    fireEvent.click(requestButton())
    await screen.findByText(/Thanks/)
    type('Kurt Warne')
    expect(requestButton()).toBeTruthy()
    type('  kurt  WARNER ')
    expect(requestButton()).toBeNull()
    expect(screen.getByText(/Thanks/)).toBeTruthy()
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('when sending fails, keeps the text and offers the prefilled issue link', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 429, json: async () => ({}) })),
    )
    render(<AlbumSearch ix={ix} context={ctx} />)
    type('Kurt Warner')
    fireEvent.click(requestButton())
    const link = await screen.findByRole('link', {
      name: /prefilled GitHub issue/,
    })
    expect(link.getAttribute('href')).toContain(
      '/issues/new?title=%5Brequest%5D%20Please%20add%20%22Kurt%20Warner%22',
    )
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe(
      'Kurt Warner',
    )
    // Editing the text drops the stale link.
    type('Kurt Warner!')
    expect(screen.queryByRole('link', { name: /prefilled/ })).toBeNull()
  })

  it('offline: the fallback link, never an exception', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline')
      }),
    )
    render(<AlbumSearch ix={ix} context={ctx} />)
    type('Kurt Warner')
    fireEvent.click(requestButton())
    expect(
      await screen.findByRole('link', { name: /prefilled GitHub issue/ }),
    ).toBeTruthy()
  })

  it('remembers what was requested when the home screen is left and come back to', async () => {
    const f = filed()
    vi.stubGlobal('fetch', f)
    const view = render(<AlbumSearch ix={ix} context={ctx} />)
    type('Kurt Warner')
    fireEvent.click(requestButton())
    await screen.findByText(/Thanks — we’ll look at/)
    view.unmount()
    render(<AlbumSearch ix={ix} context={ctx} />)
    // Typed a little differently: it is still the same request.
    type('  kurt warner ')
    expect(screen.getByText(/Thanks — we’ll look at/)).toBeTruthy()
    expect(requestButton()).toBeNull()
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('does not trust what it finds in storage: junk is ignored, and only a GitHub link is ever shown', () => {
    sessionStorage.setItem(
      'smt:v1:requested',
      JSON.stringify({
        'kurt warner': 'javascript:alert(1)',
        'tom brady': 7,
        'dan marino':
          'https://github.com/wardcrazy01894/SpicyMusicTrivia/issues/3',
      }),
    )
    const view = render(<AlbumSearch ix={ix} context={ctx} />)
    type('Kurt Warner')
    expect(requestButton()).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'View it on GitHub' })).toBeNull()
    type('Dan Marino')
    expect(requestButton()).toBeNull()
    expect(
      screen
        .getByRole('link', { name: 'View it on GitHub' })
        .getAttribute('href'),
    ).toBe('https://github.com/wardcrazy01894/SpicyMusicTrivia/issues/3')
    view.unmount()
    sessionStorage.setItem('smt:v1:requested', '{broken')
    render(<AlbumSearch ix={ix} context={ctx} />)
    type('Dan Marino')
    expect(requestButton()).toBeTruthy()
  })

  it('announces the outcome in a status region that is there from the start', async () => {
    vi.stubGlobal('fetch', filed())
    render(<AlbumSearch ix={ix} context={ctx} />)
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('')
    type('Kurt Warner')
    // The button's name is what it shows, also while sending.
    expect(requestButton().getAttribute('aria-label')).toBeNull()
    fireEvent.click(requestButton())
    await screen.findByText(/Thanks — we’ll look at/)
    expect(screen.getByRole('status')).toBe(status)
    expect(status.textContent).toContain('Thanks')
  })

  it('stops holding the page once the request has been sent', async () => {
    vi.stubGlobal('fetch', filed())
    const busy = vi.fn()
    render(<AlbumSearch ix={ix} context={ctx} onBusy={busy} />)
    type('Kurt Warner')
    await waitFor(() => expect(busy).toHaveBeenLastCalledWith(true))
    fireEvent.click(requestButton())
    await screen.findByText(/Thanks — we’ll look at/)
    await waitFor(() => expect(busy).toHaveBeenLastCalledWith(false))
  })

  it('tells the page while it holds typed text or a send in flight', async () => {
    const busy = vi.fn()
    const view = render(<AlbumSearch ix={ix} context={ctx} onBusy={busy} />)
    type('Kurt')
    await waitFor(() => expect(busy).toHaveBeenLastCalledWith(true))
    type('')
    await waitFor(() => expect(busy).toHaveBeenLastCalledWith(false))
    type('Kurt')
    await waitFor(() => expect(busy).toHaveBeenLastCalledWith(true))
    view.unmount()
    expect(busy).toHaveBeenLastCalledWith(false)
  })
})
