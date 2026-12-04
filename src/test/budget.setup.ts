/**
 * Runs before every test file (vite.config.ts `setupFiles`): fails a test
 * that took more than its time budget (budget.ts). Off unless
 * TEST_BUDGET_SHARE is set, which only PR CI does.
 */
import { afterEach, beforeEach, expect } from 'vitest'
import { budgetMs, budgetShare } from './budget'

const share = budgetShare(process.env)
let startedAt = 0

beforeEach(() => {
  startedAt = performance.now()
})

afterEach(({ task }) => {
  const budget = budgetMs(task.timeout, share)
  if (!budget) return
  const took = Math.round(performance.now() - startedAt)
  expect(
    took,
    `"${task.name}" took ${took}ms: over its ${budget}ms budget, a ${share * 100}% share of its ${task.timeout}ms limit. A deploy's runner is slower than this one, so make the test cheaper or give it a deliberate, longer limit (docs/OPERATIONS.md §Live site)`,
  ).toBeLessThanOrEqual(budget)
})
