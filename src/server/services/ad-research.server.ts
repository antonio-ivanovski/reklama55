import { z } from 'zod'

import { redactAgentContactDetails } from '#/lib/agent/chat'
import { productReference } from '#/lib/agent/shopping'
import { brandLogoSlug } from '#/lib/brand-logos'
import { stripHtml } from '#/lib/text'
import { readBoundedText } from '#/server/request-body.server'

const sources = z.object({
  results: z
    .array(
      z.object({
        url: z.string().url(),
        highlights: z.array(z.string()).optional(),
      }),
    )
    .max(5),
})

const publicBrands =
  /^(?:Bosch|Makita|DeWalt|Milwaukee|Hilti|Stihl|Canon|Nikon|Fujifilm|Panasonic|Olympus|GoPro|DJI|Whirlpool|Gorenje|Beko|Electrolux|Miele|Siemens|Philips|Dyson|Dell|Lenovo|HP|Asus|Acer|MSI|Logitech|Garmin|Nintendo|Yamaha|Kawasaki|KTM|Ducati|Caterpillar|John Deere)$/i

// Never use a free-form model-generated query, document text, photo or user note.
// Prefer catalogue labels. Otherwise allow known product families and short
// commercial part codes, not arbitrary names, long serials, plates or VINs.
export function productIdentity(
  family: string,
  brand: string,
  models: string[],
  catalogueBrand: boolean,
  catalogueModels: string[],
) {
  if (!/^[\p{L}\d &-]{2,32}$/u.test(brand) || !/\p{L}/u.test(brand) || /\d{4}/.test(brand))
    return null
  if (!catalogueBrand && !brandLogoSlug(brand) && !publicBrands.test(brand)) return null
  const names = models
    .filter((name) => {
      if (
        !/^[\p{L}\d +.-]{1,42}$/u.test(name) ||
        /\d{6}|(?:^|[ -])[a-z]{2}[ -]?\d{3,4}[ -]?[a-z]{1,2}(?:$|[ -])/i.test(name)
      )
        return false
      if (catalogueModels.includes(name)) return true
      if (family === 'vehicle' || family === 'motorcycle') return false
      return /^(?:iphone|ipad|macbook|galaxy|thinkpad|ideapad|latitude|inspiron|pixel|redmi|poco|xperia|eos|lumix|playstation|xbox|surface|vivobook|zenbook|aspire|pavilion|elitebook|[a-z]{1,5}\d{1,5}[a-z]{0,3})(?:[ -](?:pro|max|air|mini|plus|ultra|gen|fe|note|[a-z]{0,3}\d{1,4}[a-z]{0,2})){0,4}$/i.test(
        name,
      )
    })
    .slice(0, 3)
  if (!names.length && !catalogueBrand) return null
  return `${brand} ${names.join(' vs ')} ${family}`
}

export function productQuery(...args: Parameters<typeof productIdentity>) {
  const identity = productIdentity(...args)
  return identity
    ? `${identity} official model identification distinguishing features manufacturer specifications`
    : null
}

export async function researchProduct(
  query: string,
  apiKey: string,
  signal: AbortSignal,
  origin: string,
) {
  const references = await lookupReferences(
    query,
    apiKey,
    signal,
    origin,
    'identification',
    () => true,
  )
  return references.map(({ url, excerpt }) => `${new URL(url).hostname}: ${excerpt}`).join('\n')
}

export async function lookupReferences(
  query: string,
  apiKey: string,
  signal: AbortSignal,
  origin: string,
  purpose: 'identification' | 'shopping',
  takeSearch: () => boolean,
): Promise<z.infer<typeof productReference>[]> {
  try {
    const cache =
      typeof caches === 'undefined'
        ? undefined
        : await caches.open('public-product-references').catch(() => undefined)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(query))
    const key = new Request(
      new URL(
        `/__product-reference/v2/${purpose}/${Array.from(new Uint8Array(digest)).join('-')}`,
        origin,
      ),
    )
    const cached = await cache?.match(key).catch(() => undefined)
    if (cached)
      return z
        .array(productReference)
        .max(4)
        .parse(await cached.json())
    const search = async (type: 'lite' | 'auto') => {
      if (signal.aborted || !takeSearch()) return []
      const response = await fetch('https://api.exa.ai/search', {
        method: 'POST',
        // Workers support manual redirects; reject every non-2xx below.
        redirect: 'manual',
        signal: AbortSignal.any([signal, AbortSignal.timeout(2400)]),
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey },
        body: JSON.stringify({
          query,
          type,
          numResults: 4,
          objective:
            purpose === 'shopping'
              ? 'Prioritize manufacturer support, manuals and independent specialist buying guides for the exact model and generation. Exclude marketplaces, forums, sellers and prices.'
              : 'Prefer manufacturer manuals, official model pages and specialist reference guides. Exclude classifieds, forums and sellers. Identify distinguishing features only.',
          contents: { highlights: { maxCharacters: 550 } },
        }),
      })
      if (!response.ok || !response.body) throw new Error('Search unavailable')
      const text = await readBoundedText(response, 96 * 1024)
      if (!text) return []
      return sources.parse(JSON.parse(text)).results.flatMap((result) => {
        const url = new URL(result.url)
        url.hash = ''
        if ([...url.searchParams.keys()].some((param) => !param.startsWith('utm_'))) return []
        url.search = ''
        const excerpt = redactAgentContactDetails(
          stripHtml(result.highlights?.join(' ') ?? ''),
        ).slice(0, 550)
        const parsed = productReference.safeParse({ url: url.href, excerpt })
        return parsed.success ? [parsed.data] : []
      })
    }
    let result = await search('lite')
    if (!result.length && (purpose === 'shopping' || query.includes(' vs ')) && !signal.aborted)
      result = await search('auto')
    if (result.length)
      await cache
        ?.put(key, Response.json(result, { headers: { 'Cache-Control': 'public, max-age=86400' } }))
        .catch(() => {})
    return result
  } catch {
    return []
  }
}
