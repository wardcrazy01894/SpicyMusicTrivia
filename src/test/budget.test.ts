import { describe, expect, it } from 'vitest'
import { budgetMs, budgetShare } from './budget'

describe('the time budget PR CI holds every test to', () => {
  it('is a share of the test’s own time limit', () => {
    expect(budgetMs(20_000, 0.1)).toBe(2_000)
    expect(budgetMs(300_000, 0.1)).toBe(30_000)
  })

  it('is off (0) with no share, no limit, or a share that is no share', () => {
    expect(budgetMs(20_000, 0)).toBe(0)
    expect(budgetMs(undefined, 0.1)).toBe(0)
    expect(budgetMs(0, 0.1)).toBe(0)
    expect(budgetMs(20_000, 1.5)).toBe(0)
    expect(budgetMs(20_000, -1)).toBe(0)
    expect(budgetMs(20_000, Number.NaN)).toBe(0)
  })

  it('reads the share from TEST_BUDGET_SHARE, off when unset or junk', () => {
    expect(budgetShare({ TEST_BUDGET_SHARE: '0.1' })).toBe(0.1)
    expect(budgetShare({})).toBe(0)
    expect(budgetShare({ TEST_BUDGET_SHARE: 'yes' })).toBe(0)
  })
})
