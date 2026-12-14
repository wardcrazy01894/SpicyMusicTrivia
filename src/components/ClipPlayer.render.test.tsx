// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Song } from '../types'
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

  it('applies the seek once the preview has loaded, if it was not ready', () => {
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
})
