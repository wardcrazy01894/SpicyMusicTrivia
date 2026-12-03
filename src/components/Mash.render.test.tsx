// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { buildIndex } from '../lib/catalog'
import { makeCatalog } from '../test/fixture'
import { Mash } from './Mash'

const ix = buildIndex(makeCatalog(10, 5))
beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('DJ OAF: Do They Mash?', () => {
  it('shows two songs and says yes is right, every time', () => {
    render(<Mash ix={ix} />)
    expect(document.querySelectorAll('.mash-deck')).toHaveLength(2)
    for (let i = 1; i <= 3; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
      expect(screen.getByRole('status').textContent).toContain(
        'Correct. DJ OAF can mash anything.',
      )
      expect(screen.getByText(new RegExp(`${i} in a row`))).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Next mashup' }))
    }
  })
  it('says no is wrong, resets the run and keeps the best', () => {
    render(<Mash ix={ix} />)
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next mashup' }))
    fireEvent.click(screen.getByRole('button', { name: 'No' }))
    expect(screen.getByRole('status').textContent).toContain('❌')
    expect(screen.getByText(/0 in a row/)).toBeTruthy()
    expect(screen.getByText('(best 1)')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'No' })).toBeNull()
  })
  it('credits the previews it plays', () => {
    render(<Mash ix={ix} />)
    expect(
      screen.getByText('Song previews provided courtesy of iTunes.'),
    ).toBeTruthy()
  })
  it('offers to drop both clips at once, and admits it is satire', () => {
    render(<Mash ix={ix} />)
    expect(document.querySelectorAll('audio')).toHaveLength(2)
    fireEvent.click(
      screen.getByRole('button', { name: /Drop them both at once/ }),
    )
    expect(screen.getByText(/The answer is always yes/)).toBeTruthy()
  })
})
