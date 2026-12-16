import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')

describe('font loading', () => {
  const css = readFileSync(join(root, 'src/styles.css'), 'utf8')
  const rootRoute = readFileSync(join(root, 'src/routes/__root.tsx'), 'utf8')

  test('declares only the cyrillic and latin variable subsets for both families', () => {
    const faces = css.match(/@font-face\s*\{[^}]*\}/g) ?? []
    expect(faces).toHaveLength(4)
    const files = [
      'node_modules/@fontsource-variable/onest/files/onest-cyrillic-wght-normal.woff2',
      'node_modules/@fontsource-variable/onest/files/onest-latin-wght-normal.woff2',
      'node_modules/@fontsource-variable/unbounded/files/unbounded-cyrillic-wght-normal.woff2',
      'node_modules/@fontsource-variable/unbounded/files/unbounded-latin-wght-normal.woff2',
    ]
    for (const file of files) {
      expect(css).toContain(file)
      expect(existsSync(join(root, file))).toBe(true)
    }
    for (const unused of ['cyrillic-ext', 'latin-ext', 'vietnamese', 'math', 'symbols']) {
      expect(css).not.toContain(unused)
    }
    expect(css).not.toContain('@fontsource-variable/onest/index.css')
    expect(css).not.toContain('@fontsource-variable/unbounded/index.css')
    expect(css).toContain("font-family: 'Onest Variable'")
    expect(css).toContain("font-family: 'Unbounded Variable'")
    expect(css).toContain('font-display: swap')
  })

  test('preloads the primary body-font subsets from Vite asset URLs', () => {
    expect(rootRoute).toContain(
      '@fontsource-variable/onest/files/onest-cyrillic-wght-normal.woff2?url',
    )
    expect(rootRoute).toContain(
      '@fontsource-variable/onest/files/onest-latin-wght-normal.woff2?url',
    )
    expect(rootRoute).toMatch(/rel:\s*'preload'[\s\S]*as:\s*'font'[\s\S]*type:\s*'font\/woff2'/)
    expect(rootRoute).toContain("crossOrigin: 'anonymous'")
  })
})
