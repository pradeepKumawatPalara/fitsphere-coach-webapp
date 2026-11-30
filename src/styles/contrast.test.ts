/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The browser-based accessibility check cannot measure colour contrast, so the theme's colour pairs
// are checked here from the tokens themselves, in light and dark (WCAG 2.2 AA: 4.5:1 for text).

const css = readFileSync(join(import.meta.dirname, 'index.css'), 'utf8')

function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`)
  const block = css.slice(start, css.indexOf('}', start))
  return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1] ?? '', (m[2] ?? '').toLowerCase()]))
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function ratio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05)
}

// [text colour, what it sits on]
// Note: the design's orange link text (accent-text) on its pale-orange tint (accent) is 4.45:1, just under
// 4.5:1, so selected rows use accent-foreground on accent instead (checked below).
const PAIRS: Array<[string, string]> = [
  ['foreground', 'background'],
  ['card-foreground', 'card'],
  ['popover-foreground', 'popover'],
  ['primary-foreground', 'primary'],
  ['secondary-foreground', 'secondary'],
  ['accent-foreground', 'accent'],
  ['muted-foreground', 'background'],
  ['muted-foreground', 'card'],
  ['muted-foreground', 'muted'],
  ['destructive', 'background'],
  ['destructive', 'card'],
  ['success', 'success-soft'],
  ['sidebar-foreground', 'sidebar'],
  ['sidebar-accent-foreground', 'sidebar-accent'],
  ['sidebar-muted', 'sidebar'],
  ['sidebar-subtle', 'sidebar'],
  ['foreground', 'tile-purple'],
  ['foreground', 'tile-blue'],
  ['foreground', 'tile-green'],
  ['muted-foreground', 'tile-purple'],
  ['muted-foreground', 'tile-blue'],
  ['muted-foreground', 'tile-green'],
  ['action-foreground', 'action'],
  ['danger-text', 'danger-soft'],
  ['muted-foreground', 'track'],
  ['av-blue-ink', 'av-blue'],
  ['av-cyan-ink', 'av-cyan'],
  ['av-pink-ink', 'av-pink'],
  ['av-green-ink', 'av-green'],
  ['av-purple-ink', 'av-purple'],
  ['av-orange-ink', 'av-orange'],
]

describe.each([
  ['light', ':root'],
  ['dark', '.dark'],
])('%s theme contrast', (_name, selector) => {
  const light = tokens(':root')
  const own = tokens(selector)
  // The dark theme only overrides some tokens; the rest come from :root.
  const t = { ...light, ...own }

  it.each(PAIRS)('%s on %s is at least 4.5:1', (text, surface) => {
    const textColour = t[text]
    const surfaceColour = t[surface]
    expect(textColour, `missing token --${text}`).toBeDefined()
    expect(surfaceColour, `missing token --${surface}`).toBeDefined()
    expect(ratio(textColour ?? '#000000', surfaceColour ?? '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })
})
