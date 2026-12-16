import { initWasm as initResvgWasm, Resvg } from '@resvg/resvg-wasm'
import type { ReactNode } from 'react'
import satori, { init as initSatori, type Font } from 'satori/standalone'

import { OG_HEIGHT, OG_WIDTH } from './templates'

export interface OgRendererFont {
  name: string
  weight: 400 | 500 | 700 | 800
  data: ArrayBuffer
}

export interface OgRendererInit {
  fonts: OgRendererFont[]
  satoriWasm: WebAssembly.Module
  resvgWasm: WebAssembly.Module
}

let satoriReady: Promise<void> | null = null
let resvgReady: Promise<void> | null = null
let rendererFonts: Font[] | null = null

function ensureSatori(wasm: WebAssembly.Module): Promise<void> {
  if (!satoriReady) {
    satoriReady = initSatori(wasm).catch((error: unknown) => {
      satoriReady = null
      throw error
    })
  }
  return satoriReady
}

function ensureResvg(wasm: WebAssembly.Module): Promise<void> {
  if (!resvgReady) {
    resvgReady = initResvgWasm(wasm).catch((error: unknown) => {
      resvgReady = null
      throw error
    })
  }
  return resvgReady
}

/**
 * Initializes Satori's layout WASM and resvg's renderer WASM once per isolate.
 * Font bytes are immutable and module-scoped after initialization.
 */
export function initOgRenderer(input: OgRendererInit): Promise<void> {
  if (!rendererFonts) {
    rendererFonts = input.fonts.map((font) => ({
      name: font.name,
      weight: font.weight,
      style: 'normal',
      data: font.data,
    }))
  }
  return Promise.all([ensureSatori(input.satoriWasm), ensureResvg(input.resvgWasm)]).then(
    () => undefined,
  )
}

export async function renderOgPng(element: ReactNode): Promise<Uint8Array> {
  if (!satoriReady || !resvgReady || !rendererFonts) {
    throw new Error('OG renderer is not initialized')
  }
  await Promise.all([satoriReady, resvgReady])
  const svg = await satori(element, {
    width: OG_WIDTH,
    height: OG_HEIGHT,
    fonts: rendererFonts,
    embedFont: true,
  })
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'original' },
    font: { loadSystemFonts: false },
  })
  try {
    const image = resvg.render()
    try {
      return image.asPng()
    } finally {
      image.free()
    }
  } finally {
    resvg.free()
  }
}
