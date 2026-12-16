// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Song } from '../types'
import { CLIP_STALL_MS } from '../lib/clip'
import { ClipPlayer } from './ClipPlayer'

const SONG: Song = {
  id: 's1',
  n: 'Invented Song',
  al: 'a1',
  p: 'preview/s1.m4a',
}

/** jsdom lays nothing out: give the bar a 300px width starting at x=0. */
function bar(): HTMLElement {
  const el = screen.getByRole('slider', { name: 'Clip position' })
  el.getBoundingClientRect = () =>
    ({
      left: 0,
      width: 300,
      top: 0,
      height: 30,
      right: 300,
      bottom: 30,
    }) as DOMRect
  return el
}

function audio(): HTMLAudioElement {
  const el = document.querySelector('audio')
  if (!el) throw new Error('no audio element')
  return el
}

describe('ClipPlayer scrubbing', () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('plays from the start when the needle was left alone', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    audio().currentTime = 9
    fireEvent.click(screen.getByRole('button', { name: 'Play 15 seconds' }))
    expect(audio().currentTime).toBe(0)
  })

  it('plays from where the bar was tapped', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    // 100px of 300 is a third of the 30 seconds.
    fireEvent.pointerDown(bar(), { clientX: 100 })
    fireEvent.pointerUp(bar(), { clientX: 100 })
    expect(bar().getAttribute('aria-valuenow')).toBe('10')
    fireEvent.click(screen.getByRole('button', { name: 'Play 15 seconds' }))
    expect(audio().currentTime).toBe(10)
  })

  it('follows a drag, and stops it at what the stage allows', () => {
    render(<ClipPlayer song={SONG} seconds={6} />)
    fireEvent.pointerDown(bar(), { clientX: 30 })
    fireEvent.pointerMove(bar(), { clientX: 40 })
    expect(bar().getAttribute('aria-valuenow')).toBe('4')
    fireEvent.pointerMove(bar(), { clientX: 290 })
    expect(bar().getAttribute('aria-valuenow')).toBe('6')
    expect(bar().getAttribute('aria-valuemax')).toBe('6')
  })

  it('ignores a pointer that moves over the bar without pressing', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    fireEvent.pointerMove(bar(), { clientX: 100 })
    expect(bar().getAttribute('aria-valuenow')).toBe('0')
  })

  it('seeks the playing clip at once', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    fireEvent.click(screen.getByRole('button', { name: 'Play 15 seconds' }))
    fireEvent.pointerDown(bar(), { clientX: 50 })
    expect(audio().currentTime).toBe(5)
    expect(screen.getByRole('button', { name: 'Stop the clip' })).toBeTruthy()
  })

  it('makes the seek again when the sound comes, if a phone dropped it', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    fireEvent.pointerDown(bar(), { clientX: 100 })
    fireEvent.pointerUp(bar(), { clientX: 100 })
    fireEvent.click(screen.getByRole('button', { name: 'Play 15 seconds' }))
    // A phone that dropped the early seek starts the sound at 0.
    audio().currentTime = 0
    fireEvent.playing(audio())
    expect(audio().currentTime).toBe(10)
  })

  it('moves a second at a time from the keyboard', () => {
    render(<ClipPlayer song={SONG} seconds={6} />)
    fireEvent.keyDown(bar(), { key: 'ArrowRight' })
    fireEvent.keyDown(bar(), { key: 'ArrowRight' })
    expect(bar().getAttribute('aria-valuenow')).toBe('2')
    fireEvent.keyDown(bar(), { key: 'ArrowLeft' })
    expect(bar().getAttribute('aria-valuenow')).toBe('1')
    fireEvent.keyDown(bar(), { key: 'End' })
    expect(bar().getAttribute('aria-valuenow')).toBe('6')
    fireEvent.keyDown(bar(), { key: 'Home' })
    expect(bar().getAttribute('aria-valuenow')).toBe('0')
  })

  it('lifts the needle on time after a seek: the rest of the clip, no more', () => {
    vi.useFakeTimers()
    try {
      render(<ClipPlayer song={SONG} seconds={15} />)
      fireEvent.click(screen.getByRole('button', { name: 'Play 15 seconds' }))
      fireEvent.playing(audio())
      fireEvent.pointerDown(bar(), { clientX: 50 })
      act(() => void vi.advanceTimersByTime(9_900))
      expect(screen.getByRole('button', { name: 'Stop the clip' })).toBeTruthy()
      act(() => void vi.advanceTimersByTime(200))
      expect(
        screen.getByRole('button', { name: 'Play 15 seconds' }),
      ).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops the record when the needle is dragged to the end mid-play', () => {
    render(<ClipPlayer song={SONG} seconds={6} />)
    fireEvent.click(screen.getByRole('button', { name: 'Play 6 seconds' }))
    fireEvent.playing(audio())
    fireEvent.pointerDown(bar(), { clientX: 200 })
    expect(screen.getByRole('button', { name: 'Play 6 seconds' })).toBeTruthy()
  })

  it('honours a drag made while a stalled clip is still loading', () => {
    vi.useFakeTimers()
    try {
      render(<ClipPlayer song={SONG} seconds={15} />)
      fireEvent.click(screen.getByRole('button', { name: 'Play 15 seconds' }))
      act(() => void vi.advanceTimersByTime(CLIP_STALL_MS))
      fireEvent.pointerDown(bar(), { clientX: 100 })
      // The sound comes after all, from the top.
      audio().currentTime = 0
      fireEvent.playing(audio())
      expect(audio().currentTime).toBe(10)
    } finally {
      vi.useRealTimers()
    }
  })

  it('still repeats a dropped seek on a play that follows a system pause', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    fireEvent.click(screen.getByRole('button', { name: 'Play 15 seconds' }))
    fireEvent.playing(audio())
    // A call comes in: the system pauses the sound, not the player.
    fireEvent.pause(audio())
    fireEvent.click(screen.getByRole('button', { name: 'Play 15 seconds' }))
    fireEvent.pointerDown(bar(), { clientX: 100 })
    audio().currentTime = 0
    fireEvent.playing(audio())
    expect(audio().currentTime).toBe(10)
  })

  it('does not replay an old seek after the player stopped the record', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    fireEvent.pointerDown(bar(), { clientX: 100 })
    fireEvent.pointerUp(bar(), { clientX: 100 })
    fireEvent.click(screen.getByRole('button', { name: 'Play 15 seconds' }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop the clip' }))
    audio().currentTime = 0
    fireEvent.loadedMetadata(audio())
    expect(audio().currentTime).toBe(0)
  })

  it('ends the drag at the bar’s edge when the pointer could not be captured', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    // Capture fails (the pointer is no longer active): the up that ends the
    // drag may then land off the bar, where the bar never hears it.
    bar().setPointerCapture = () => {
      throw new DOMException('No active pointer', 'NotFoundError')
    }
    fireEvent.pointerDown(bar(), { clientX: 100 })
    expect(bar().getAttribute('aria-valuenow')).toBe('10')
    fireEvent.pointerLeave(bar())
    // Back over the bar with nothing pressed: a hover, not a drag.
    fireEvent.pointerMove(bar(), { clientX: 200 })
    expect(bar().getAttribute('aria-valuenow')).toBe('10')
  })

  it('ends the drag when the capture is lost', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    fireEvent.pointerDown(bar(), { clientX: 100 })
    fireEvent.lostPointerCapture(bar())
    fireEvent.pointerMove(bar(), { clientX: 200 })
    expect(bar().getAttribute('aria-valuenow')).toBe('10')
  })

  it('keeps a captured drag when the press landed on the bar’s inside', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    const inside = bar().querySelector('.clip-bar')!
    let captured = false
    bar().setPointerCapture = () => void (captured = true)
    bar().hasPointerCapture = () => captured
    // A real press lands on what is drawn inside the slider. Capturing the
    // pointer moves it, as the browser sees it, from there to the slider:
    // a `pointerout` with no related target, which React reads as the
    // pointer leaving every ancestor — the slider too.
    fireEvent.pointerDown(inside, { clientX: 100 })
    fireEvent.pointerOut(inside, { relatedTarget: null })
    fireEvent.pointerMove(bar(), { clientX: 200 })
    expect(bar().getAttribute('aria-valuenow')).toBe('15')
  })

  it('keeps the drag when something inside the bar loses a capture', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    // A finger's press is captured by what it touched; the slider taking the
    // capture over makes that element lose it, and the event bubbles.
    fireEvent.pointerDown(bar(), { clientX: 100 })
    fireEvent.lostPointerCapture(bar().querySelector('.clip-bar')!)
    fireEvent.pointerMove(bar(), { clientX: 120 })
    expect(bar().getAttribute('aria-valuenow')).toBe('12')
  })

  it('leaves the needle alone on a right click', () => {
    render(<ClipPlayer song={SONG} seconds={15} />)
    fireEvent.pointerDown(bar(), { clientX: 100, button: 2 })
    fireEvent.pointerMove(bar(), { clientX: 120 })
    expect(bar().getAttribute('aria-valuenow')).toBe('0')
  })
})
