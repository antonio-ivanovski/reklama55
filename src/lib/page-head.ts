import type { Locale } from './domain'
import {
  absoluteUrl,
  canonicalLinks,
  localizedAlternateUrls,
  ogLocale,
  type AlternateUrls,
  type SeoLink,
} from './seo'
import { toExcerpt, toPlainLine } from './text'

const SITE_NAME = 'reklama55'
const TITLE_MAX = 160
const DESCRIPTION_MAX = 300
const IMAGE_ALT_MAX = 200

export type PageRobots = 'index' | 'noindex-follow' | 'noindex-nofollow'

export type OgCardKind =
  | 'home'
  | 'search'
  | 'agent'
  | 'playground'
  | 'saved'
  | 'compare'
  | 'account'
  | 'post'
  | 'edit'
  | 'default'

export type OgCard =
  | { kind: OgCardKind }
  | { kind: 'category'; slug: string }
  | { kind: 'brand'; slug: string }
  | { kind: 'ad'; id: number }

export interface PageImage {
  /** Site-relative path or absolute URL. */
  path: string
  alt?: string
}

export interface PageProductMeta {
  amount: number
  currency: string
}

export interface PageHeadInput {
  locale: Locale
  /** Document `<title>`; may include the trailing brand suffix. */
  title: string
  description: string
  /** Optional shorter title for og:title/twitter:title; defaults to title without brand suffix. */
  shareTitle?: string
  ogDescription?: string
  /** Locale-relative canonical path suffix, e.g. '' or '/agent'. */
  path?: string
  /** Explicit canonical URL (wins over `path`). */
  canonicalUrl?: string
  /** Explicit hreflang alternate URLs override. */
  alternates?: AlternateUrls
  card?: OgCard
  /** Explicit image override; defaults to the route's OG card path. */
  image?: PageImage
  imageAlt?: string
  robots?: PageRobots
  ogType?: 'website' | 'product'
  /** Structured product price fields (only emitted for fixed, known prices). */
  product?: PageProductMeta
}

export interface FallbackPageHeadInput {
  locale: Locale
  title?: string
  description?: string
  /** Request path used for og:url only; fallback heads omit canonical/hreflang links. */
  urlPath?: string
  robots?: 'noindex-follow' | 'noindex-nofollow'
  imageAlt?: string
}

export type PageHeadMeta =
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string }

export interface PageHeadResult {
  meta: PageHeadMeta[]
  links: SeoLink[]
}

const ROBOTS_CONTENT: Record<PageRobots, string> = {
  index: 'index, follow, max-image-preview:large, max-snippet:-1',
  'noindex-follow': 'noindex, follow',
  'noindex-nofollow': 'noindex, nofollow',
}

const DEFAULT_COPY: Record<Locale, { title: string; description: string; imageAlt: string }> = {
  mk: {
    title: 'Страницата не е достапна — reklama55',
    description:
      'Страницата што ја бараш не постои или е отстранета. Истражи активни огласи низ Македонија на reklama55.',
    imageAlt: 'reklama55 — огласи низ Македонија',
  },
  en: {
    title: 'Page not available — reklama55',
    description:
      'The page you requested does not exist or was removed. Browse active listings across North Macedonia on reklama55.',
    imageAlt: 'reklama55 — classifieds across North Macedonia',
  },
}

const BRAND_SUFFIX_PATTERN = /\s*(?:\||—)\s*reklama55\s*$/iu

/** Removes a trailing ` | reklama55` / ` — reklama55` brand suffix for share titles. */
export function stripBrandSuffix(title: string): string {
  const stripped = title.replace(BRAND_SUFFIX_PATTERN, '').trim()
  return stripped || title.trim()
}

export function ogCardPath(locale: Locale, card: OgCard): string {
  switch (card.kind) {
    case 'category':
      return `/og/${locale}/c/${encodeURIComponent(card.slug)}.png`
    case 'brand':
      return `/og/${locale}/b/${encodeURIComponent(card.slug)}.png`
    case 'ad':
      return `/og/${locale}/ad/${card.id}.png`
    default:
      return `/og/${locale}/${card.kind}.png`
  }
}

function normalizeSuffix(path: string): string {
  if (!path || path === '/') return ''
  const normalized = path.startsWith('/') ? path : `/${path}`
  return normalized.replace(/\/+$/, '')
}

function cleanText(value: string | null | undefined, maxLength: number): string {
  const plain = toPlainLine(value)
  if (!plain) return ''
  return toExcerpt(plain, maxLength) ?? plain.slice(0, maxLength)
}

function knownProductMeta(product: PageProductMeta | undefined): {
  amount: number
  currency: string
} | null {
  if (!product) return null
  if (!Number.isFinite(product.amount) || product.amount < 0) return null
  const currency = product.currency.trim().toUpperCase()
  if (currency !== 'EUR' && currency !== 'MKD' && currency !== 'USD') return null
  return { amount: product.amount, currency }
}

function cardOrImageUrl(
  locale: Locale,
  input: {
    card?: OgCard
    image?: PageImage
  },
): string {
  if (input.image?.path) return absoluteUrl(input.image.path)
  return absoluteUrl(ogCardPath(locale, input.card ?? { kind: 'default' }))
}

interface RenderMetaInput {
  locale: Locale
  title: string
  description: string
  shareTitle?: string
  ogDescription?: string
  pageUrl: string
  card?: OgCard
  image?: PageImage
  imageAlt?: string
  robots: PageRobots
  ogType: 'website' | 'product'
  product?: PageProductMeta
}

function renderPageMeta(input: RenderMetaInput): PageHeadMeta[] {
  const locale = input.locale
  const plainTitle = toPlainLine(input.title)
  const docTitle = cleanText(plainTitle, TITLE_MAX) || SITE_NAME
  const defaultShareTitle = cleanText(stripBrandSuffix(plainTitle), TITLE_MAX) || docTitle
  const shareTitle = input.shareTitle
    ? cleanText(stripBrandSuffix(toPlainLine(input.shareTitle)), TITLE_MAX) || defaultShareTitle
    : defaultShareTitle
  const description =
    cleanText(input.description, DESCRIPTION_MAX) || DEFAULT_COPY[locale].description
  const ogDescription = input.ogDescription
    ? cleanText(input.ogDescription, DESCRIPTION_MAX)
    : description
  const imageUrl = cardOrImageUrl(locale, { card: input.card, image: input.image })
  const imageAlt =
    cleanText(input.image?.alt ?? input.imageAlt, IMAGE_ALT_MAX) ||
    cleanText(shareTitle, IMAGE_ALT_MAX) ||
    DEFAULT_COPY[locale].imageAlt
  const alternateLocale: Locale = locale === 'mk' ? 'en' : 'mk'
  const product = knownProductMeta(input.product)

  const meta: PageHeadMeta[] = [
    { title: docTitle },
    { name: 'description', content: description },
    { name: 'robots', content: ROBOTS_CONTENT[input.robots] },
    { property: 'og:title', content: shareTitle },
    { property: 'og:description', content: ogDescription },
    { property: 'og:type', content: input.ogType },
    { property: 'og:url', content: input.pageUrl },
    { property: 'og:site_name', content: SITE_NAME },
    { property: 'og:locale', content: ogLocale(locale) },
    { property: 'og:locale:alternate', content: ogLocale(alternateLocale) },
    { property: 'og:image', content: imageUrl },
    { property: 'og:image:secure_url', content: imageUrl },
    { property: 'og:image:type', content: 'image/png' },
    { property: 'og:image:width', content: '1200' },
    { property: 'og:image:height', content: '630' },
    { property: 'og:image:alt', content: imageAlt },
  ]

  if (product) {
    meta.push(
      { property: 'product:price:amount', content: String(product.amount) },
      { property: 'product:price:currency', content: product.currency },
      { property: 'product:availability', content: 'in stock' },
    )
  }

  meta.push(
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: shareTitle },
    { name: 'twitter:description', content: ogDescription },
    { name: 'twitter:image', content: imageUrl },
    { name: 'twitter:image:alt', content: imageAlt },
  )
  return meta
}

/**
 * Builds localized document metadata, robots directives, Open Graph and
 * Twitter Card tags for a route. Never mutates the passed title/description.
 */
export function buildPageHead(input: PageHeadInput): PageHeadResult {
  const locale = input.locale
  const robots = input.robots ?? 'index'
  const suffix = input.path !== undefined ? normalizeSuffix(input.path) : undefined
  const canonical =
    input.canonicalUrl ?? (suffix !== undefined ? absoluteUrl(`/${locale}${suffix}`) : undefined)
  const pageUrl = canonical ?? absoluteUrl(`/${locale}`)
  const links: SeoLink[] = []

  if (robots === 'index') {
    if (canonical) {
      const alternates =
        input.alternates ?? (suffix !== undefined ? localizedAlternateUrls(suffix) : undefined)
      if (alternates) links.push(...canonicalLinks(canonical, alternates))
      else links.push({ rel: 'canonical', href: canonical })
    }
  } else if (canonical) {
    links.push({ rel: 'canonical', href: canonical })
  }

  const meta = renderPageMeta({
    locale,
    title: input.title,
    description: input.description,
    shareTitle: input.shareTitle,
    ogDescription: input.ogDescription,
    pageUrl,
    card: input.card,
    image: input.image,
    imageAlt: input.imageAlt,
    robots,
    ogType: input.ogType ?? 'website',
    product: input.product,
  })
  return { meta, links }
}

/**
 * Safe metadata for 404/missing-data/unknown routes: complete OG/Twitter tags
 * with the locale default card, `noindex` and no canonical/hreflang links.
 */
export function buildFallbackPageHead(input: FallbackPageHeadInput): PageHeadResult {
  const locale = input.locale
  const copy = DEFAULT_COPY[locale]
  const urlPath = input.urlPath && input.urlPath.startsWith('/') ? input.urlPath : `/${locale}`
  const meta = renderPageMeta({
    locale,
    title: input.title ?? copy.title,
    description: input.description ?? copy.description,
    pageUrl: absoluteUrl(urlPath),
    card: { kind: 'default' },
    imageAlt: input.imageAlt ?? copy.imageAlt,
    robots: input.robots ?? 'noindex-follow',
    ogType: 'website',
  })
  return { meta, links: [] }
}
