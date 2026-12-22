import { execSync } from 'child_process'
import { defineConfig, configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Served at the root of the custom domain (https://spicymusictrivia.com/), so
// the base is '/'. (It was '/SpicyMusicTrivia/' for the site's first day, as a
// GitHub Pages project page; public/CNAME carries the domain.) VITE_BASE
// overrides it.

// The build id open tabs compare against version.json (src/lib/version.ts).
// In CI it is "<commit>.<run number>": the run number makes a re-deploy of
// the SAME commit (e.g. after changing a repo Variable, which changes the
// bundle) a new build too. 'dev' disables auto-update — the deploy workflow
// fails if a production build ever ends up with it.
function getBuildHash(): string {
  try {
    const commit = execSync('git rev-parse --short HEAD').toString().trim()
    const run = process.env.GITHUB_RUN_NUMBER
    return run ? `${commit}.${run}` : commit
  } catch {
    return 'dev'
  }
}

const BUILD_HASH = getBuildHash()

export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [
    react(),
    {
      // Emit version.json so the client can detect a new deploy on tab focus.
      name: 'version-json',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({ hash: BUILD_HASH }),
        })
      },
    },
  ],
  define: {
    // Replaced at build time; lets the client compare against version.json.
    'import.meta.env.VITE_BUILD_HASH': JSON.stringify(BUILD_HASH),
  },
  test: {
    // Don't collect tests from isolated subagent/reviewer worktrees.
    exclude: [...configDefaults.exclude, '**/.claude/worktrees/**'],
    // Two minutes a test, not the default five seconds. A limit is here to
    // stop a test that has hung, never to judge one that is slow: the same
    // tree runs up to seven times slower on one runner than on another, and
    // a test that passed its pull request must pass again on main and in
    // the deploy's gate (docs/OPERATIONS.md §Live site).
    testTimeout: 120_000,
    // One more go for a test that hit the limit, and only for that: a real
    // failure is never retried, so retrying cannot hide a wrong answer.
    retry: { count: 1, condition: /timed out in \d+ms/ },
  },
})
