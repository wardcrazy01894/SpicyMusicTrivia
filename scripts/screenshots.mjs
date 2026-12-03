/**
 * Take the README screenshots (docs/screenshots/*.png) from a running copy of
 * the site, by driving headless Chrome over its DevTools protocol — no
 * dependencies.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node scripts/screenshots.mjs [baseUrl] [outDir]   # default http://localhost:4173/
 *
 * CHROME=/path/to/chrome overrides the browser (default: macOS Chrome).
 *
 * leaderboard.png needs an API, so it is only taken when the site was built
 * with one (VITE_API_ENDPOINT) — never against production. A local worker
 * with a throwaway database does it (the worker has to allow the preview's
 * origin):
 *
 *   wrangler d1 migrations apply smt-api --local -c worker/wrangler.toml --persist-to <dir>
 *   wrangler dev -c worker/wrangler.toml --persist-to <dir>      # :8787
 *   VITE_API_ENDPOINT=http://localhost:8787 npm run build
 *
 * The board it shows is whatever that database holds for today's Needle Drop
 * (results POSTed to the local worker's /name and /score); with none it is
 * the empty board. `ONLY=leaderboard` takes that one shot and leaves the
 * rest, which are taken without an API, alone.
 */
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.argv[2] ?? 'http://localhost:4173/'
const OUT = path.resolve(process.argv[3] ?? path.join(root, 'docs/screenshots'))
const CHROME =
  process.env.CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PORT = 9333
/** leaderboard: take only that shot (see above). */
const ONLY = process.env.ONLY ?? ''
/** What is typed into "Is it in the game?". */
const SEARCH = 'fleetwood mac'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const profile = await mkdtemp(path.join(tmpdir(), 'smt-shots-'))
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--hide-scrollbars',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ],
  { stdio: 'ignore' },
)

async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
      const page = pages.find((p) => p.type === 'page')
      if (page) return new WebSocket(page.webSocketDebuggerUrl)
    } catch {
      // Chrome is still starting.
    }
    await sleep(200)
  }
  throw new Error('Chrome did not start')
}

const ws = await connect()
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let nextId = 0
const waiting = new Map()
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data)
  if (msg.id && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg)
    waiting.delete(msg.id)
  }
})
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++nextId
    waiting.set(id, (msg) =>
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result),
    )
    ws.send(JSON.stringify({ id, method, params }))
  })
const evaluate = async (expression) =>
  (
    await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
  ).result.value

const size = (width, height, scale = 2) =>
  send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: scale,
    mobile: width < 600,
  })
const open = async (query = '') => {
  await send('Page.navigate', { url: BASE + query })
  await waitFor(`!!document.querySelector('.home')`)
  await sleep(600)
}
async function waitFor(expression, ms = 15000) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (await evaluate(expression)) return
    await sleep(150)
  }
  throw new Error(`timed out waiting for ${expression}`)
}
/** Click the first button whose text contains `text` (within `scope`). */
const click = async (text, scope = 'document') => {
  const ok = await evaluate(`(() => {
    const b = [...${scope}.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(text)}))
    if (b) b.click()
    return !!b
  })()`)
  if (!ok) throw new Error(`no button "${text}"`)
  await sleep(450)
}
const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  await writeFile(path.join(OUT, name), Buffer.from(data, 'base64'))
  console.log('wrote', name)
}
const play = async (mode) => {
  await open()
  // Needle Drop is the headliner; the others are cards.
  if (mode === 'clip')
    await click('Needle Drop', `document.querySelector('.headliner')`)
  else await click('Play daily', `document.querySelector('.mode-${mode}')`)
}

try {
  await mkdir(OUT, { recursive: true })
  await send('Page.enable')
  await send('Runtime.enable')

  /** Tick 80s, 90s and Rock in the home screen's "Your music" panel. */
  const tickMusic = () =>
    evaluate(`(() => {
      const panel = document.querySelector('.home .filters')
      panel.open = true
      for (const name of ['80s', '90s', 'Rock'])
        [...panel.querySelectorAll('.tick')]
          .find((l) => l.textContent === name)
          .querySelector('input')
          .click()
    })()`)
  const clearMusic = () => evaluate(`localStorage.removeItem('smt:v1:prefs')`)

  if (ONLY !== 'leaderboard') {
    await size(1180, 860)
    await open()
    await shot('home.png')

    await size(430, 820)

    await play('tracks')
    await shot('tracks.png')

    await play('cover')
    await click('Sharpen it + year')
    await shot('cover.png')

    await play('clip')
    await click('Play 6 seconds')
    await shot('clip.png')

    await open()
    await click('Play daily', `document.querySelector('.mode-spin')`)
    await shot('roulette.png')

    await open()
    await click('Ask DJ OAF')
    await sleep(1200)
    await shot('mash.png')

    // "Your music": the home screen's panel with something ticked.
    await open()
    await tickMusic()
    await sleep(500)
    await shot('music.png')
    await clearMusic()

    // "Is it in the game?": what the catalogue has by one artist.
    await open()
    await evaluate(`(() => {
    const box = document.querySelector('.lookup input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
      .set.call(box, ${JSON.stringify(SEARCH)})
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
    await waitFor(`!!document.querySelector('.lookup-hits li')`)
    await evaluate(
      `document.querySelector('.lookup').scrollIntoView({ block: 'center' })`,
    )
    await sleep(400)
    await shot('search.png')
  }

  // The leaderboard screen: today's Needle Drop boards as chips. Only with
  // an API (see the header); nothing here is drawn by this script.
  await size(430, 820)
  await open()
  if (await evaluate(`document.body.textContent.includes('🏆 Leaderboards')`)) {
    await tickMusic()
    await sleep(300)
    await click('🏆 Leaderboards')
    await click('Needle Drop', `document.querySelector('.tabs')`)
    await waitFor(
      `!!document.querySelector('.board-rows, .board > p.muted') &&
        document.querySelectorAll('.tabs.scope .tab').length > 0`,
    )
    // The list of boards has four seconds to arrive (Leaderboard.tsx).
    await waitFor(`!!document.querySelector('.tabs.scope .count')`, 5000).catch(
      () => {},
    )
    await sleep(400)
    await shot('leaderboard.png')
    await clearMusic()
  } else console.log('no API in this build: skipped leaderboard.png')
  if (ONLY !== 'leaderboard') {
    // No screenshots of the two lyric games: an image of a lyric question is
    // lyric text, and none of that is kept in this repository (docs/DATA.md).

    // A finished day. Play the Mixtape through, then give the saved game a
    // believable spread of results and show it again.
    await open()
    await click('Mixtape')
    for (let i = 0; i < 5; i++) {
      await click('I don’t know')
      await click(i === 4 ? 'See results' : 'Next question')
    }
    await evaluate(`(() => {
    const key = Object.keys(localStorage).find((k) => k.includes('daily:mix:'))
    const game = JSON.parse(localStorage.getItem(key))
    const stage = [0, 1, 0, 2, 3]
    game.questions = stage.map((s) => ({
      stage: s, wrong: [], done: true, correct: true, gaveUp: false,
      points: [100, 75, 50, 25][s],
    }))
    localStorage.setItem(key, JSON.stringify(game))
    const stats = JSON.parse(localStorage.getItem('smt:v1:stats:mix'))
    localStorage.setItem('smt:v1:stats:mix', JSON.stringify({ ...stats, current: 12, best: 12 }))
  })()`)
    await open()
    await click('Done ·')
    await shot('results.png')
  }
} finally {
  ws.close()
  chrome.kill()
  await sleep(300)
  await rm(profile, { recursive: true, force: true })
}
