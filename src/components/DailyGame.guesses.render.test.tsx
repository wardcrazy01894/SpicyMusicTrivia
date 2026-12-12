// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { buildIndex } from '../lib/catalog'
import { dailyLineup } from '../lib/daily'
import { NO_FILTER } from '../lib/filter'
import { giveUp, guess, newQuestion, takeHint } from '../lib/game'
import { questionFromMark } from '../lib/sync'
import { type DailyGame as Saved, saveDaily } from '../lib/storage'
import { makeCatalog } from '../test/fixture'

// Before anything that loads src/lib/api.ts (the imports above are hoisted).
vi.hoisted(() => vi.stubEnv('VITE_API_ENDPOINT', 'https://api.test'))
const { DailyGame } = await import('./DailyGame')

const ix = buildIndex(makeCatalog(40, 30))
const TODAY = '2026-12-10'
const lineup = dailyLineup(ix, 'tracks', TODAY).map((it) => it.key)
const FINISHED: Saved = {
  mode: 'tracks',
  dateKey: TODAY,
  lineup,
  questions: [
    guess(newQuestion(), true, 'Right'),
    guess(guess(newQuestion(), false, 'Amber Mistake'), true, 'Right'),
    guess(takeHint(newQuestion()), true, 'Right'),
    giveUp(newQuestion()),
    guess(newQuestion(), true, 'Right'),
  ],
}

let sent: Record<string, unknown>[]
beforeEach(() => {
  localStorage.clear()
  sent = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      if (url.endsWith('/score')) sent.push(body)
      return {
        ok: true,
        status: 200,
        json: async () =>
          url.endsWith('/score')
            ? { ok: true, rank: 1, total: 1 }
            : { ok: true, total: 0, entries: [] },
      }
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = () =>
  render(
    <DailyGame
      ix={ix}
      mode="tracks"
      filter={NO_FILTER}
      dateKey={TODAY}
      official
      identity={{ token: 'a'.repeat(48), name: '' }}
      onNeedName={() => {}}
    />,
  )

describe('a finished daily goes to the leaderboard with its guesses', () => {
  it('sends each question asked and what was guessed on the way', async () => {
    saveDaily(FINISHED)
    show()
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({
      board: 'tracks',
      marks: '43304',
      guesses: [
        { k: lineup[0], s: [] },
        { k: lineup[1], s: ['Amber Mistake'] },
        { k: lineup[2], s: [null] },
        { k: lineup[3], s: [] },
        { k: lineup[4], s: [] },
      ],
    })
    expect(await screen.findByText(/#1 of 1/)).toBeTruthy()
  })
  it('sends none for a day played on another device: they are not known here', async () => {
    saveDaily({
      ...FINISHED,
      questions: [...'43304'].map(questionFromMark),
      synced: true,
    })
    show()
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ marks: '43304' })
    expect(sent[0]).not.toHaveProperty('guesses')
  })
})
