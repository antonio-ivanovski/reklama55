import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm?module'
import layoutWasm from 'satori/layout.wasm?module'

import type { BrandHubSeed } from '#/lib/brand-hubs'
import type { CuratedCategory } from '#/lib/category-hubs'
import type { Locale } from '#/lib/domain'
import {
  checkRateLimit,
  getClientIp,
  rateLimitKey,
  type RateLimitEnv,
} from '#/server/security.server'
import { getAdById } from '#/server/services/ads.server'

import fallbackEnUrl from './fallbacks/fallback-en.png?inline'
import fallbackMkUrl from './fallbacks/fallback-mk.png?inline'
import onest400Url from './fonts/onest-400.woff2?inline'
import onest500Url from './fonts/onest-500.woff2?inline'
import onest700Url from './fonts/onest-700.woff2?inline'
import unbounded700Url from './fonts/unbounded-700.woff2?inline'
import unbounded800Url from './fonts/unbounded-800.woff2?inline'
import { createOgRequestHandler } from './handler.server'
import { initOgRenderer, renderOgPng, type OgRendererFont } from './renderer.server'
import {
  loadBrandCardModel,
  loadCategoryCardModel,
  loadHomeCardModel,
  loadSearchCardModel,
  loadSellerCardModel,
} from './summary.server'

function decodeInlineAsset(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) throw new Error('Invalid inline asset')
  const metadata = dataUrl.slice(0, comma)
  const payload = dataUrl.slice(comma + 1)
  if (!metadata.includes(';base64')) {
    return new TextEncoder().encode(decodeURIComponent(payload))
  }
  const binary = atob(payload)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

function exactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

interface InlineFontSource {
  name: string
  weight: OgRendererFont['weight']
  dataUrl: string
}

const INLINE_FONTS: readonly InlineFontSource[] = [
  { name: 'Unbounded', weight: 700, dataUrl: unbounded700Url },
  { name: 'Unbounded', weight: 800, dataUrl: unbounded800Url },
  { name: 'Onest', weight: 400, dataUrl: onest400Url },
  { name: 'Onest', weight: 500, dataUrl: onest500Url },
  { name: 'Onest', weight: 700, dataUrl: onest700Url },
]

let runtimeReady: Promise<void> | null = null

function ensureOgRuntime(): Promise<void> {
  if (!runtimeReady) {
    const fonts: OgRendererFont[] = INLINE_FONTS.map((font) => ({
      name: font.name,
      weight: font.weight,
      data: exactArrayBuffer(decodeInlineAsset(font.dataUrl)),
    }))
    runtimeReady = initOgRenderer({
      fonts,
      satoriWasm: layoutWasm,
      resvgWasm,
    }).catch((error: unknown) => {
      runtimeReady = null
      throw error
    })
  }
  return runtimeReady
}

async function renderCard(element: Parameters<typeof renderOgPng>[0]): Promise<Uint8Array> {
  await ensureOgRuntime()
  return renderOgPng(element)
}

function fallbackPng(locale: Locale): Uint8Array {
  return decodeInlineAsset(locale === 'mk' ? fallbackMkUrl : fallbackEnUrl)
}

const handler = createOgRequestHandler({
  getAdById,
  loadSearchCard: (state, locale) => loadSearchCardModel(state, locale),
  loadHomeCard: (locale) => loadHomeCardModel(locale),
  loadCategoryCard: (category: CuratedCategory, locale) => loadCategoryCardModel(category, locale),
  loadBrandCard: (brand: BrandHubSeed, locale) => loadBrandCardModel(brand, locale),
  checkRateLimit: (env, request) => checkRateLimit(env, rateLimitKey('og', getClientIp(request))),
  loadSellerCard: (sellerId: number, locale: Locale) => loadSellerCardModel(sellerId, locale),
  renderCard,
  fallbackPng,
})

export function handleOgRequest(request: Request, url: URL, env?: RateLimitEnv): Promise<Response> {
  return handler(request, url, env)
}
