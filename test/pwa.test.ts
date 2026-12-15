import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')

interface ManifestIcon {
  src: string
  sizes: string
  type: string
  purpose?: string
}

interface ManifestShortcut {
  url: string
  description?: string
  icons?: ManifestIcon[]
}

interface Manifest {
  name: string
  short_name: string
  start_url: string
  scope: string
  display: string
  background_color: string
  theme_color: string
  lang: string
  dir: string
  icons: ManifestIcon[]
  shortcuts: ManifestShortcut[]
}

async function readPngSize(relativePath: string): Promise<{ width: number; height: number }> {
  const file = Bun.file(join(root, relativePath))
  const head = new Uint8Array(await file.slice(0, 24).arrayBuffer())
  const view = new DataView(head.buffer)
  const signature = Array.from(head.slice(0, 8))
  expect(signature).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = String.fromCharCode(...head.slice(12, 16))
  expect(ihdr).toBe('IHDR')
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

describe('PWA manifest', () => {
  test('declares installable app metadata, icons and shortcuts', async () => {
    const manifest = (await Bun.file(join(root, 'public/manifest.webmanifest')).json()) as Manifest

    expect(manifest.name).toBe('reklama55 — огласи')
    expect(manifest.short_name).toBe('reklama55')
    expect(manifest.start_url).toBe('/mk')
    expect(manifest.scope).toBe('/')
    expect(manifest.display).toBe('standalone')
    expect(manifest.background_color).toBe('#F2F4EF')
    expect(manifest.theme_color).toBe('#F2F4EF')
    expect(manifest.lang).toBe('mk')
    expect(manifest.dir).toBe('ltr')

    expect(manifest.icons.some((icon) => icon.sizes === '192x192')).toBe(true)
    expect(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'any')).toBe(
      true,
    )
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true)
    expect(manifest.icons.some((icon) => icon.sizes === '180x180')).toBe(true)

    const shortcutUrls = manifest.shortcuts.map((shortcut) => shortcut.url)
    expect(shortcutUrls).toEqual(['/mk/search', '/mk/saved', '/mk/compare'])
    expect(manifest.shortcuts.every((shortcut) => Boolean(shortcut.description))).toBe(true)
  })

  test('all declared icons and offline assets exist', () => {
    const iconPaths = [
      'public/icons/icon-192.png',
      'public/icons/icon-512.png',
      'public/icons/icon-maskable-512.png',
      'public/icons/apple-touch-icon.png',
      'public/icons/badge-72.png',
    ]
    for (const path of iconPaths) {
      expect(existsSync(join(root, path))).toBe(true)
    }
    expect(existsSync(join(root, 'public/offline.html'))).toBe(true)
    expect(existsSync(join(root, 'public/sw.template.js'))).toBe(true)
  })

  test('icon PNG headers and dimensions are valid', async () => {
    expect(await readPngSize('public/icons/icon-192.png')).toEqual({ width: 192, height: 192 })
    expect(await readPngSize('public/icons/icon-512.png')).toEqual({ width: 512, height: 512 })
    expect(await readPngSize('public/icons/icon-maskable-512.png')).toEqual({
      width: 512,
      height: 512,
    })
    expect(await readPngSize('public/icons/apple-touch-icon.png')).toEqual({
      width: 180,
      height: 180,
    })
    expect(await readPngSize('public/icons/badge-72.png')).toEqual({ width: 72, height: 72 })
  })
})
