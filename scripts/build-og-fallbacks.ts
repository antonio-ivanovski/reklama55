#!/usr/bin/env bun
/**
 * Renders the locale-aware 1200x630 fallback OG cards once and writes them to
 * `public/og/fallback-{locale}.png` and `src/server/og/fallbacks/` (embedded
 * into the Worker for renderer-failure fallbacks). Rerun with:
 *   bun scripts/build-og-fallbacks.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { Locale } from '#/lib/domain'
import { initOgRenderer, renderOgPng, type OgRendererFont } from '#/server/og/renderer.server'
import { buildStaticCardElement } from '#/server/og/templates'

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..')

function exactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function font(name: string, weight: OgRendererFont['weight'], file: string): OgRendererFont {
  return {
    name,
    weight,
    data: exactArrayBuffer(readFileSync(join(rootDir, 'src/server/og/fonts', file))),
  }
}

const fonts: OgRendererFont[] = [
  font('Unbounded', 700, 'unbounded-700.woff2'),
  font('Unbounded', 800, 'unbounded-800.woff2'),
  font('Onest', 400, 'onest-400.woff2'),
  font('Onest', 500, 'onest-500.woff2'),
  font('Onest', 700, 'onest-700.woff2'),
]

await initOgRenderer({
  fonts,
  satoriWasm: new WebAssembly.Module(
    readFileSync(join(rootDir, 'node_modules/satori/layout.wasm')),
  ),
  resvgWasm: new WebAssembly.Module(
    readFileSync(join(rootDir, 'node_modules/@resvg/resvg-wasm/index_bg.wasm')),
  ),
})

const publicDir = join(rootDir, 'public/og')
const embeddedDir = join(rootDir, 'src/server/og/fallbacks')
mkdirSync(publicDir, { recursive: true })
mkdirSync(embeddedDir, { recursive: true })

for (const locale of ['mk', 'en'] as const satisfies readonly Locale[]) {
  const bytes = await renderOgPng(buildStaticCardElement('default', locale))
  const fileName = `fallback-${locale}.png`
  writeFileSync(join(publicDir, fileName), bytes)
  writeFileSync(join(embeddedDir, fileName), bytes)
  console.log(`${fileName}: ${bytes.byteLength} bytes`)
}
