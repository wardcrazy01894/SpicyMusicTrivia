/**
 * The time budget a pull request's CI holds every test to. Pure; the hooks
 * are in budget.setup.ts.
 *
 * A test has a time limit (its own, its file's, or the suite's). A test
 * that only just fits its limit when a pull request is checked can time
 * out after the merge, on a slower run (2026-12-04: two deploys failed
 * that way). So on a pull request, where TEST_BUDGET_SHARE is set
 * (.github/workflows/ci.yml), a test must finish within that share of its
 * limit, a tenth, or fail there, with a message that says why. Unset — a
 * push to main, the deploy's own gate, a laptop — only the limit applies:
 * a budget is a gate before the merge, and must never fail a tree that
 * has already passed it. docs/OPERATIONS.md §Live site.
 */

/** The share from the environment: a number in (0, 1], else 0 (off). */
export function budgetShare(env: Record<string, string | undefined>): number {
  const share = Number(env.TEST_BUDGET_SHARE)
  return share > 0 && share <= 1 ? share : 0
}

/**
 * A test's budget in ms: its limit times the share; 0 when there is none
 * (a budget under half a millisecond rounds to none). The time measured
 * against it includes the file's own beforeEach and afterEach hooks, as a
 * test's limit does.
 */
export function budgetMs(timeout: number | undefined, share: number): number {
  if (!timeout || !(timeout > 0) || !(share > 0 && share <= 1)) return 0
  return Math.round(timeout * share)
}
