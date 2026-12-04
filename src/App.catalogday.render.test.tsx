// @vitest-environment jsdom
/**
 * The app plays each calendar day on the catalogue that was in effect at
 * its midnight (src/lib/catalogDay.ts): a refresh published for a later day
 * is not loaded until the player's own date reaches it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { App } from './App'
import { makeCatalog } from './test/fixture'

const TODAY = '2026-12-09'
const older = makeCatalog(40, 30)
const newer = makeCatalog(44, 30)
let days: unknown

/** The catalogue files asked for, in order (never the list itself). */
const asked: string[] = []
/** What asking for the newest catalogue does: answer, wait to be let go, or fail. */
let newest: 'answer' | 'wait' | 'fail' = 'answer'
let letGo: () => void = () => {}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T17:00:00Z`))
  localStorage.clear()
  asked.length = 0
  newest = 'answer'
  days = {
    versions: [
      { from: '2026-12-10', file: 'catalog.json' },
      { from: '2026-12-01', file: 'catalogs/2026-12-01.json' },
    ],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = String(url)
      if (u.includes('catalog-days.json'))
        return days === null
          ? { ok: false, status: 404, json: async () => ({}) }
          : { ok: true, json: async () => days }
      if (u.includes('catalogs/2026-12-01.json')) {
        asked.push('catalogs/2026-12-01.json')
        return { ok: true, json: async () => older }
      }
      if (u.includes('catalog.json')) {
        asked.push('catalog.json')
        if (newest === 'fail')
          return { ok: false, status: 404, json: async () => ({}) }
        if (newest === 'wait') await new Promise<void>((r) => (letGo = r))
        return { ok: true, json: async () => newer }
      }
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

describe('the catalogue of the day', () => {
  it('is the one in effect today, not a refresh waiting for tomorrow', async () => {
    render(<App />)
    await home()
    expect(asked).toEqual(['catalogs/2026-12-01.json'])
  })

  it('becomes the refresh when the player’s own day reaches it, back on the home screen', async () => {
    render(<App />)
    await home()
    vi.setSystemTime(new Date('2026-12-10T17:00:00Z'))
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await vi.waitFor(() =>
      expect(asked).toEqual(['catalogs/2026-12-01.json', 'catalog.json']),
    )
    await home()
  })

  const nextDay = async () => {
    vi.setSystemTime(new Date('2026-12-10T17:00:00Z'))
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
  }
  const dailies = () => screen.queryByRole('heading', { name: /Daily Mixtape/ })

  it('offers no game of the new day until the new day’s catalogue has arrived', async () => {
    render(<App />)
    await home()
    newest = 'wait'
    await nextDay()
    await vi.waitFor(() => expect(asked).toContain('catalog.json'))
    // Yesterday's catalogue is still in memory: nothing may be drawn from it.
    expect(dailies()).toBeNull()
    await act(async () => letGo())
    await home()
  })

  it('does not fetch a catalogue it already has, however often the tab is shown', async () => {
    render(<App />)
    await home()
    for (let i = 0; i < 3; i++)
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
    await home()
    expect(asked).toEqual(['catalogs/2026-12-01.json'])
  })

  it('says so when the new day’s catalogue cannot be had, and tries again the next time the tab is shown', async () => {
    render(<App />)
    await home()
    newest = 'fail'
    await nextDay()
    expect(await screen.findByText(/Couldn’t load the music/)).toBeTruthy()
    expect(dailies()).toBeNull()
    newest = 'answer'
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await home()
    expect(screen.queryByText(/Couldn’t load the music/)).toBeNull()
  })

  it('is plain catalog.json where no list is published (local dev)', async () => {
    days = null
    render(<App />)
    await home()
    expect(asked).toEqual(['catalog.json'])
  })
})
