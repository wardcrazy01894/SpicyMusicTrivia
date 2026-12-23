// The link-preview card (X, iMessage, Slack, Discord). X draws no card at all
// for a page without an image, which is how a shared link to this site went
// out bare on 2026-12-23. These checks read the files that get deployed.
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

const root = new URL('../../', import.meta.url)
// Tags inside an HTML comment are not tags: drop comments before looking.
const html = readFileSync(new URL('index.html', root), 'utf8').replace(
  /<!--[\s\S]*?-->/g,
  '',
)
const domain = readFileSync(new URL('public/CNAME', root), 'utf8').trim()

/**
 * The content of the one <meta> for `key`. Open Graph keys must be spelled
 * `property="og:…"` and X's `name="twitter:…"`: some readers take only that
 * spelling, so the other one does not count.
 */
function meta(key: string): string {
  const attr = key.startsWith('og:') ? 'property' : 'name'
  const tags = [...html.matchAll(/<meta\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((t) => t.includes(` ${attr}="${key}"`))
  expect(tags, `<meta ${attr}="${key}"> appears exactly once`).toHaveLength(1)
  const content = /\scontent="([^"]*)"/.exec(tags[0])
  expect(content, `<meta ${key}> has content`).not.toBeNull()
  return content![1]
}

describe('social card', () => {
  it('asks for the large image card', () => {
    expect(meta('twitter:card')).toBe('summary_large_image')
  })

  it('names an image by absolute https URL on the live domain', () => {
    const want = `https://${domain}/og-image.png`
    expect(meta('og:image')).toBe(want)
    expect(meta('twitter:image')).toBe(want)
  })

  it('has a title, a description and alt text', () => {
    for (const key of [
      'og:title',
      'og:description',
      'og:image:alt',
      'twitter:title',
      'twitter:description',
    ]) {
      expect(meta(key).length, key).toBeGreaterThan(10)
    }
  })

  it('ships the image as a 1200×630 PNG under 1 MB', () => {
    const file = new URL('public/og-image.png', root)
    expect(existsSync(file)).toBe(true)
    const png = readFileSync(file)
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG')
    // IHDR: width and height are the two big-endian words after the tag.
    expect(png.readUInt32BE(16)).toBe(1200)
    expect(png.readUInt32BE(20)).toBe(630)
    expect(meta('og:image:width')).toBe('1200')
    expect(meta('og:image:height')).toBe('630')
    expect(png.length).toBeLessThan(1_000_000)
  })

  it('lets crawlers fetch the page and the image', () => {
    const robots = readFileSync(new URL('public/robots.txt', root), 'utf8')
    // No Disallow, for any crawler, may cover the page or the image.
    const blocked = [...robots.matchAll(/^\s*Disallow:\s*(\S+)/gim)]
      .map((m) => m[1])
      .filter((path) => path === '/' || '/og-image.png'.startsWith(path))
    expect(blocked).toEqual([])
  })
})
