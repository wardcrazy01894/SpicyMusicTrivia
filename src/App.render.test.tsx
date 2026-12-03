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
import { dailyLineup } from './lib/daily'
import { buildQuestion } from './lib/question'
import { FAKE_LYRICS, makeCatalog } from './test/fixture'
import { clearLyricsCache } from './lib/lyricsApi'

const catalog = makeCatalog(40, 30)
const ix = buildIndex(catalog)
const TODAY = '2026-12-10'

beforeEach(() => {
  // Only Date is faked: timers run.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T17:00:00Z`))
  localStorage.clear()
  clearLyricsCache()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = String(url)
      if (u.includes('catalog.json'))
        return { ok: true, json: async () => catalog }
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
  it('home offers the Mixtape and a daily + free play for each of the five games', async () => {
    render(<App />)
    await home()
    for (const name of [
      'Track List',
      'Cover Story',
      'Needle Drop',
      'Finish the Lyric',
      'Who Sang It?',
    ])
      expect(screen.getByRole('heading', { name })).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Play today’s Mixtape' }),
    ).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Play daily' })).toHaveLength(
      5,
    )
    expect(screen.getAllByRole('button', { name: 'Free play' })).toHaveLength(6)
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
