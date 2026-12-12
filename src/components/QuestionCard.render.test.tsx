// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { buildIndex } from '../lib/catalog'
import { type QuestionState, newQuestion } from '../lib/game'
import { buildQuestion } from '../lib/question'
import { clearLyricsCache } from '../lib/lyricsApi'
import { FAKE_LYRICS, makeCatalog } from '../test/fixture'
import { CHOICE_ARM_MS, QuestionCard } from './QuestionCard'
import { CLIP_STALL_MS } from '../lib/clip'

const ix = buildIndex(makeCatalog(30, 20))

/** The card with its state held the way a game holds it. */
function Harness({
  k,
  onState,
  onSwap,
  spare,
}: {
  k: string
  onState?: (s: QuestionState) => void
  onSwap?: () => void
  spare?: boolean
}) {
  const [state, setState] = useState(newQuestion)
  return (
    <QuestionCard
      ix={ix}
      question={buildQuestion(ix, k)!}
      state={state}
      onChange={(s) => {
        setState(s)
        onState?.(s)
      }}
      onSwap={onSwap}
      spare={spare}
    />
  )
}

let lyricsResponse: () => Promise<unknown>
beforeEach(() => {
  clearLyricsCache()
  lyricsResponse = async () => ({
    ok: true,
    json: async () => ({ plainLyrics: FAKE_LYRICS }),
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(() => lyricsResponse()),
  )
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const last = <T,>(xs: T[]): T => xs[xs.length - 1]
const hint = (name: RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }))

describe('Whose Album? (issue #71)', () => {
  it('hides the hits first, shows them at hint 1, and names the album at hint 2 — never the artist', () => {
    render(<Harness k="whose:al1000" />)
    expect(screen.getByText(/Whose album is this\?/)).toBeTruthy()
    expect(screen.getAllByLabelText('Hidden: a hit')).toHaveLength(3)
    expect(screen.getByText('Amber Song 0-1')).toBeTruthy()
    expect(screen.queryByText(/The Ambers/)).toBeNull()
    expect(screen.queryByText(/Amber Nights Vol 1/)).toBeNull()

    hint(/Show the hits \(75 pts\)/)
    expect(screen.queryAllByLabelText('Hidden: a hit')).toHaveLength(0)
    expect(screen.queryByText(/The Ambers/)).toBeNull()

    hint(/Show the album \(50 pts\)/)
    expect(screen.getByText(/Amber Nights Vol 1 · /)).toBeTruthy()
    expect(screen.queryByText(/The Ambers/)).toBeNull()
  })

  it('keeps a track that names the artist blacked out until the reveal', () => {
    const c = makeCatalog(30, 20)
    c.albums[0].tr[1] = 'Ballad of the Ambers'
    const x = buildIndex(c)
    const Card = () => {
      const [state, setState] = useState(newQuestion)
      return (
        <QuestionCard
          ix={x}
          question={buildQuestion(x, 'whose:al1000')!}
          state={state}
          onChange={setState}
        />
      )
    }
    render(<Card />)
    hint(/Show the hits/)
    expect(screen.getByLabelText('Hidden: names the artist')).toBeTruthy()
    expect(screen.queryByText('Ballad of the Ambers')).toBeNull()
    hint(/I don’t know/)
    expect(screen.queryByLabelText('Hidden: names the artist')).toBeNull()
  })
})

describe('What Year?', () => {
  const q = buildQuestion(ix, 'year:s5000')!
  const year = Number(q.answer)
  const [ten, five, three] = q.windows!.map(([lo, hi]) => `${lo} – ${hi}`)

  it('names the song and the artist, then narrows: ten years, five, three to tap', () => {
    vi.useFakeTimers()
    render(<Harness k="year:s5000" />)
    expect(screen.getByText(/What year did it come out\?/)).toBeTruthy()
    expect(screen.getByText('“Amber Song 0-0”')).toBeTruthy()
    expect(screen.getByText('The Ambers')).toBeTruthy()
    expect(screen.queryByText(String(year))).toBeNull()

    hint(/Narrow it to 10 years \(75 pts\)/)
    expect(screen.getByText(ten)).toBeTruthy()
    hint(/Narrow it to 5 years \(50 pts\)/)
    expect(screen.getByText(five)).toBeTruthy()
    expect(screen.queryByText(ten)).toBeNull()
    hint(/Narrow it to 3 years \(25 pts\)/)
    expect(screen.getByText(three)).toBeTruthy()
    const taps = screen
      .getAllByRole('button')
      .filter((b) => b.className === 'choice')
    expect(taps.map((b) => b.textContent)).toEqual(q.choices)
    act(() => {
      vi.advanceTimersByTime(CHOICE_ARM_MS)
    })
    fireEvent.click(screen.getByRole('button', { name: String(year) }))
    expect(screen.getByText('+25')).toBeTruthy()
    vi.useRealTimers()
  })

  it('plays the song’s clip, all thirty seconds from the start — or none for a song without one', () => {
    render(<Harness k="year:s5000" />)
    expect(screen.getByRole('button', { name: 'Play 30 seconds' })).toBeTruthy()
    expect(screen.getByText(/courtesy of iTunes/)).toBeTruthy()
    hint(/Narrow it to 10 years/)
    expect(screen.getByRole('button', { name: 'Play 30 seconds' })).toBeTruthy()
    cleanup()

    const c = makeCatalog(30, 20)
    delete c.songs[0].p
    const x = buildIndex(c)
    const Card = () => {
      const [state, setState] = useState(newQuestion)
      return (
        <QuestionCard
          ix={x}
          question={buildQuestion(x, 'year:s5000')!}
          state={state}
          onChange={setState}
        />
      )
    }
    render(<Card />)
    expect(screen.getByText('“Amber Song 0-0”')).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: /^Play \d+ seconds/ }),
    ).toBeNull()
  })

  it('takes a typed year — four digits, nothing else — and a wrong one costs the stage', () => {
    const states: QuestionState[] = []
    render(<Harness k="year:s5000" onState={(s) => states.push(s)} />)
    const box = screen.getByLabelText(/What year did it come out\?/)
    const go = screen.getByRole('button', { name: 'Guess' })
    fireEvent.change(box, { target: { value: '198' } })
    expect((go as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(box, { target: { value: String(year + 1) } })
    fireEvent.click(go)
    expect(last(states).stage).toBe(1)
    expect(last(states).wrong).toEqual([String(year + 1)])
    fireEvent.change(box, { target: { value: String(year) } })
    fireEvent.click(go)
    expect(last(states)).toMatchObject({ correct: true, points: 75 })
    expect(screen.getByText('+75')).toBeTruthy()
  })
})

describe('Track List', () => {
  it('hides the hits first, shows them at hint 1, and names the artist at hint 2', () => {
    render(<Harness k="tracks:al1000" />)
    expect(screen.getAllByLabelText('Hidden: a hit')).toHaveLength(3)
    expect(screen.getByText('Amber Song 0-1')).toBeTruthy()
    expect(screen.queryByText('Amber Song 0-0')).toBeNull()
    expect(screen.queryByText(/The Ambers/)).toBeNull()

    hint(/Show the hits \(75 pts\)/)
    expect(screen.queryAllByLabelText('Hidden: a hit')).toHaveLength(0)
    expect(screen.getByText(/Amber Song 0-0/)).toBeTruthy()

    hint(/Show the artist \(50 pts\)/)
    expect(screen.getByText(/The Ambers · /)).toBeTruthy()
  })

  it('keeps a title track blacked out until the reveal', () => {
    const c = makeCatalog(30, 20)
    c.albums[0].n = 'Zanzibar'
    c.albums[0].tr[1] = 'Zanzibar'
    const x = buildIndex(c)
    const Card = () => {
      const [state, setState] = useState(newQuestion)
      return (
        <QuestionCard
          ix={x}
          question={buildQuestion(x, 'tracks:al1000')!}
          state={state}
          onChange={setState}
        />
      )
    }
    render(<Card />)
    hint(/Show the hits/)
    expect(screen.getByLabelText('Hidden: the title track')).toBeTruthy()
    hint(/I don’t know/)
    expect(screen.queryByLabelText('Hidden: the title track')).toBeNull()
  })

  it('multiple choice ignores taps for a beat, then scores 25 or 0', () => {
    vi.useFakeTimers()
    try {
      const states: QuestionState[] = []
      render(<Harness k="tracks:al1000" onState={(s) => states.push(s)} />)
      hint(/Show the hits/)
      hint(/Show the artist/)
      hint(/Show 4 choices \(25 pts\)/)
      const right = screen.getByRole('button', { name: 'Amber Nights Vol 1' })
      fireEvent.click(right)
      expect(last(states).done).toBe(false)
      act(() => {
        vi.advanceTimersByTime(CHOICE_ARM_MS + 10)
      })
      fireEvent.click(right)
      expect(last(states)).toMatchObject({
        done: true,
        correct: true,
        points: 25,
      })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Cover Story', () => {
  it('shows only a tiny cover that sharpens with each hint — never the album name', () => {
    render(<Harness k="cover:al1000" />)
    const main = () => document.querySelector('.question')!.textContent!
    expect(main()).not.toContain('Amber Nights Vol 1')
    const src = () =>
      (document.querySelector('img.cover') as HTMLImageElement).src
    expect(src()).toContain('/16x16bb.jpg')
    hint(/Sharpen it \+ year/)
    expect(src()).toContain('/32x32bb.jpg')
    hint(/Sharpen it \+ songs/)
    expect(src()).toContain('/72x72bb.jpg')
    expect(screen.getByText(/Amber Song 0-0 · Amber Song 0-3/)).toBeTruthy()
    // Still no album name, even with every hint taken.
    expect(main()).not.toContain('Amber Nights Vol 1')
    hint(/I don’t know/)
    expect(src()).toContain('/600x600bb.jpg')
    expect(document.querySelector('img.cover')!.className).not.toContain(
      'pixelated',
    )
    expect(main()).toContain('Amber Nights Vol 1')
  })
})

describe('Needle Drop', () => {
  it('lets you hear more with each hint and names the artist at hint 2', () => {
    render(<Harness k="clip:s5000" />)
    expect(screen.getByRole('button', { name: 'Play 2 seconds' })).toBeTruthy()
    // Apple asks for this wherever one of its song previews is played.
    expect(
      screen.getByText('Song previews provided courtesy of iTunes.'),
    ).toBeTruthy()
    const audio = document.querySelector('audio')!
    expect(audio.getAttribute('src')).toBe(
      'https://audio-ssl.itunes.apple.com/itunes-assets/preview/al1000-0.m4a',
    )
    hint(/Play 6 seconds/)
    expect(screen.getByRole('button', { name: 'Play 6 seconds' })).toBeTruthy()
    expect(screen.queryByText('The Ambers')).toBeNull()
    hint(/Play 15/)
    expect(screen.getByRole('button', { name: 'Play 15 seconds' })).toBeTruthy()
    expect(screen.getByText('The Ambers')).toBeTruthy()
  })

  it('has a volume slider where the page can set the volume, and none where it cannot (iOS)', () => {
    render(<Harness k="clip:s5000" />)
    expect(screen.getByLabelText('Volume')).toBeTruthy()
    cleanup()
    // Safari on iPhone: the volume reads 1 whatever is set.
    vi.spyOn(HTMLMediaElement.prototype, 'volume', 'get').mockReturnValue(1)
    render(<Harness k="clip:s5000" />)
    expect(screen.getByRole('button', { name: 'Play 2 seconds' })).toBeTruthy()
    expect(screen.queryByLabelText('Volume')).toBeNull()
  })
})

describe('Needle Drop when Apple does not answer', () => {
  it('stops the record after a stall and says it is not the player’s fault', () => {
    vi.useFakeTimers()
    try {
      // jsdom never fires `playing`: just like a preview server that hangs.
      render(<Harness k="clip:s5000" />)
      fireEvent.click(screen.getByRole('button', { name: 'Play 2 seconds' }))
      expect(screen.getByText('Now playing…')).toBeTruthy()
      act(() => {
        vi.advanceTimersByTime(CLIP_STALL_MS + 10)
      })
      expect(
        screen.getByText(/aren’t responding.*not something you did/),
      ).toBeTruthy()
      // Not given up for good: the record can be tapped again.
      const again = screen.getByRole('button', { name: 'Play 2 seconds' })
      expect((again as HTMLButtonElement).disabled).toBe(false)
      fireEvent.click(again)
      expect(screen.getByText('Now playing…')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps loading after a stall, and plays if the sound arrives late', () => {
    vi.useFakeTimers()
    try {
      render(<Harness k="clip:s5000" />)
      fireEvent.click(screen.getByRole('button', { name: 'Play 2 seconds' }))
      act(() => {
        vi.advanceTimersByTime(CLIP_STALL_MS + 10)
      })
      expect(screen.getByText(/aren’t responding/)).toBeTruthy()
      fireEvent.playing(document.querySelector('audio')!)
      expect(screen.queryByText(/aren’t responding/)).toBeNull()
      expect(screen.getByText('Now playing…')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not blame Apple for a pause before the sound (a call, Siri)', () => {
    vi.useFakeTimers()
    try {
      render(<Harness k="clip:s5000" />)
      fireEvent.click(screen.getByRole('button', { name: 'Play 2 seconds' }))
      fireEvent.pause(document.querySelector('audio')!)
      act(() => {
        vi.advanceTimersByTime(CLIP_STALL_MS + 10)
      })
      expect(screen.queryByText(/aren’t responding/)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('tells an offline player to reconnect', () => {
    vi.useFakeTimers()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      render(<Harness k="clip:s5000" />)
      fireEvent.click(screen.getByRole('button', { name: 'Play 2 seconds' }))
      act(() => {
        vi.advanceTimersByTime(CLIP_STALL_MS + 10)
      })
      expect(screen.getByText(/You’re offline/)).toBeTruthy()
      expect(screen.queryByText(/aren’t responding/)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not call it a stall once the clip is playing', () => {
    vi.useFakeTimers()
    try {
      render(<Harness k="clip:s5000" />)
      fireEvent.click(screen.getByRole('button', { name: 'Play 2 seconds' }))
      fireEvent.playing(document.querySelector('audio')!)
      act(() => {
        vi.advanceTimersByTime(CLIP_STALL_MS + 10)
      })
      expect(screen.queryByText(/aren’t responding/)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Finish the Lyric', () => {
  it('fetches the lyrics, blanks the ending and takes a typed answer', async () => {
    const states: QuestionState[] = []
    render(<Harness k="finish:s5000" onState={(s) => states.push(s)} />)
    expect(screen.getByText('Cueing up the lyrics…')).toBeTruthy()
    expect(
      await screen.findByText(/Meet me where the copper mountains/),
    ).toBeTruthy()
    expect(screen.getByLabelText('blank')).toBeTruthy()
    expect(document.querySelector('.lyric')!.textContent).not.toContain('glow')

    const box = screen.getByRole('textbox')
    fireEvent.change(box, { target: { value: 'shine' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guess' }))
    expect(last(states)).toMatchObject({ stage: 1, wrong: ['shine'] })
    expect(screen.getByText('The Ambers')).toBeTruthy()

    fireEvent.change(box, { target: { value: 'Glow' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(last(states)).toMatchObject({
      done: true,
      correct: true,
      points: 75,
    })
    expect(document.querySelector('.lyric mark')!.textContent).toBe('glow')
  })

  it('offers "Try again" when the lyrics will not load, and recovers', async () => {
    lyricsResponse = async () => ({
      ok: false,
      status: 503,
      json: async () => ({}),
    })
    render(<Harness k="finish:s5000" />)
    const again = await screen.findByRole('button', { name: 'Try again' })
    expect((screen.getByRole('textbox') as HTMLInputElement).disabled).toBe(
      true,
    )
    // "I don't know" still works, so a day can always be finished.
    expect(screen.getByRole('button', { name: 'I don’t know' })).toBeTruthy()
    lyricsResponse = async () => ({
      ok: true,
      json: async () => ({ plainLyrics: FAKE_LYRICS }),
    })
    fireEvent.click(again)
    expect(
      await screen.findByText(/Meet me where the copper mountains/),
    ).toBeTruthy()
  })
})

describe('a lyric question whose lyrics will not load', () => {
  const down = async () => ({ ok: false, status: 503, json: async () => ({}) })
  const swapButton = () =>
    screen.queryByRole('button', { name: 'Swap this question' })

  it('offers "Swap this question" next to "Try again" once the fetch has failed', async () => {
    lyricsResponse = down
    const onSwap = vi.fn()
    render(<Harness k="lyric:s5000" onSwap={onSwap} />)
    // Not while the lyrics are still on their way.
    expect(screen.getByText('Cueing up the lyrics…')).toBeTruthy()
    expect(swapButton()).toBeNull()
    await screen.findByRole('button', { name: 'Try again' })
    fireEvent.click(swapButton()!)
    expect(onSwap).toHaveBeenCalledTimes(1)
  })

  it('offers no swap when the game has no spare to give', async () => {
    lyricsResponse = down
    render(<Harness k="finish:s5000" />)
    await screen.findByRole('button', { name: 'Try again' })
    expect(swapButton()).toBeNull()
  })

  it('offers no swap once a hint has been taken', async () => {
    lyricsResponse = down
    render(<Harness k="finish:s5000" onSwap={() => {}} />)
    await screen.findByRole('button', { name: 'Try again' })
    expect(swapButton()).toBeTruthy()
    hint(/Show the artist/)
    expect(swapButton()).toBeNull()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('never offers a swap for lyrics that loaded, or for any other kind of question', async () => {
    render(<Harness k="finish:s5000" onSwap={() => {}} />)
    await screen.findByText(/Meet me where the copper mountains/)
    expect(swapButton()).toBeNull()
    cleanup()
    for (const k of ['tracks:al1000', 'cover:al1000', 'clip:s5000']) {
      render(<Harness k={k} onSwap={() => {}} />)
      expect(swapButton()).toBeNull()
      cleanup()
    }
  })

  it('says so when the spare will not load either, and leaves "I don’t know"', async () => {
    lyricsResponse = down
    render(<Harness k="finish:s5000" spare />)
    await screen.findByRole('button', { name: 'Try again' })
    expect(screen.getByText(/the spare.*won’t load either/i)).toBeTruthy()
    expect(swapButton()).toBeNull()
    expect(screen.getByRole('button', { name: 'I don’t know' })).toBeTruthy()
  })
})

describe('Who Sang It?', () => {
  it('shows two opening lines, then four, then the song', async () => {
    render(<Harness k="lyric:s5000" />)
    await screen.findByText('Walking down to the river in the morning light')
    expect(document.querySelectorAll('.lyric-line')).toHaveLength(2)
    hint(/Show two more lines/)
    expect(document.querySelectorAll('.lyric-line')).toHaveLength(4)
    hint(/Show the song/)
    expect(screen.getByText(/Amber Song 0-0 \(/)).toBeTruthy()
  })
})

describe('the reveal', () => {
  it('names the song, the artist and the album, with an Apple Music link', () => {
    render(<Harness k="clip:s5000" />)
    hint(/I don’t know/)
    const reveal = screen.getByRole('status')
    expect(reveal.textContent).toContain('“Amber Song 0-0” by The Ambers')
    expect(reveal.textContent).toContain('From Amber Nights Vol 1')
    expect(
      (
        screen.getByRole('link', {
          name: 'Listen on Apple Music',
        }) as HTMLAnchorElement
      ).href,
    ).toBe('https://music.apple.com/us/album/1000?i=5000')
  })
})
