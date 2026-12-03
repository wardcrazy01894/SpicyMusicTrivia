/**
 * The install icons: what "Add to Home Screen" shows on a phone. The
 * manifest and index.html name files; this checks they exist and are the
 * size they claim, so a phone never falls back to a blank or blurry icon.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const pub = (file: string) => new URL(`../../public/${file}`, import.meta.url)
/** Width and height from a PNG's header. */
function pngSize(file: string): [number, number] {
  const b = readFileSync(pub(file))
  expect(b.subarray(1, 4).toString('latin1'), `${file} is a PNG`).toBe('PNG')
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}

const manifest = JSON.parse(
  readFileSync(pub('manifest.webmanifest'), 'utf8'),
) as { icons: { src: string; sizes: string; type: string; purpose: string }[] }
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')

describe('install icons', () => {
  it('every icon in the manifest exists and is the size it says', () => {
    for (const icon of manifest.icons) {
      expect(existsSync(pub(icon.src)), icon.src).toBe(true)
      if (icon.type !== 'image/png') continue
      const [w, h] = icon.sizes.split('x').map(Number)
      expect(pngSize(icon.src), icon.src).toEqual([w, h])
    }
  })

  it('offers what phones ask for: 192 and 512 px, and a maskable 512', () => {
    const png = manifest.icons.filter((i) => i.type === 'image/png')
    const has = (sizes: string, purpose: string) =>
      png.some((i) => i.sizes === sizes && i.purpose === purpose)
    expect(has('192x192', 'any')).toBe(true)
    expect(has('512x512', 'any')).toBe(true)
    expect(has('512x512', 'maskable')).toBe(true)
    // Paths stay relative, so the site works from any base.
    for (const i of manifest.icons) expect(i.src.startsWith('/')).toBe(false)
  })

  it('gives iOS its own 180 px icon, which it does not read from the manifest', () => {
    expect(html).toContain(
      '<link rel="apple-touch-icon" href="%BASE_URL%apple-touch-icon.png" />',
    )
    expect(pngSize('apple-touch-icon.png')).toEqual([180, 180])
  })
})
