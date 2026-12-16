import { describe, expect, test } from 'bun:test'

import {
  buildFallbackPageHead,
  buildPageHead,
  ogCardPath,
  stripBrandSuffix,
  type PageHeadResult,
} from '#/lib/page-head'
import { SITE_URL } from '#/lib/seo'

function metaRecord(result: PageHeadResult): Record<string, string> {
  const record: Record<string, string> = {}
  for (const entry of result.meta) {
    if ('property' in entry) record[entry.property] = entry.content
    else if ('name' in entry) record[entry.name] = entry.content
  }
  return record
}

function titleOf(result: PageHeadResult): string {
  const entry = result.meta.find((item) => 'title' in item)
  return entry && 'title' in entry ? entry.title : ''
}

const COMPLETE_OG_KEYS = [
  'og:title',
  'og:description',
  'og:type',
  'og:url',
  'og:site_name',
  'og:locale',
  'og:locale:alternate',
  'og:image',
  'og:image:secure_url',
  'og:image:type',
  'og:image:width',
  'og:image:height',
  'og:image:alt',
] as const

const COMPLETE_TWITTER_KEYS = [
  'twitter:card',
  'twitter:title',
  'twitter:description',
  'twitter:image',
  'twitter:image:alt',
] as const

function expectCompleteMeta(result: PageHeadResult): Record<string, string> {
  const meta = metaRecord(result)
  expect(titleOf(result).length).toBeGreaterThan(0)
  expect(meta.description?.length).toBeGreaterThan(0)
  expect(meta.robots).toBeDefined()
  for (const key of [...COMPLETE_OG_KEYS, ...COMPLETE_TWITTER_KEYS]) {
    expect(meta[key]?.length ?? 0).toBeGreaterThan(0)
  }
  expect(meta['og:image']).toMatch(/^https?:\/\//)
  expect(meta['og:image:secure_url']).toBe(meta['og:image'])
  expect(meta['og:image:type']).toBe('image/png')
  expect(meta['og:image:width']).toBe('1200')
  expect(meta['og:image:height']).toBe('630')
  expect(meta['twitter:card']).toBe('summary_large_image')
  expect(meta['twitter:image']).toBe(meta['og:image'])
  expect(meta['twitter:title']).toBe(meta['og:title'])
  expect(meta['twitter:description']).toBe(meta['og:description'])
  expect(meta['twitter:image:alt']).toBe(meta['og:image:alt'])
  expect(meta['og:site_name']).toBe('reklama55')
  expect(meta['twitter:site']).toBeUndefined()
  expect(meta['twitter:creator']).toBeUndefined()
  return meta
}

describe('OG card paths', () => {
  test('maps every route kind and hub/ad card to the image path contract', () => {
    for (const kind of [
      'home',
      'search',
      'agent',
      'playground',
      'saved',
      'compare',
      'account',
      'post',
      'edit',
      'default',
    ] as const) {
      expect(ogCardPath('mk', { kind })).toBe(`/og/mk/${kind}.png`)
      expect(ogCardPath('en', { kind })).toBe(`/og/en/${kind}.png`)
    }
    expect(ogCardPath('en', { kind: 'category', slug: 'vozila' })).toBe('/og/en/c/vozila.png')
    expect(ogCardPath('mk', { kind: 'brand', slug: 'bmw' })).toBe('/og/mk/b/bmw.png')
    expect(ogCardPath('mk', { kind: 'ad', id: 42 })).toBe('/og/mk/ad/42.png')
  })

  test('includes normalized search state and bounded compare ids in card URLs', () => {
    expect(
      ogCardPath('en', {
        kind: 'search',
        state: { q: 'bmw 320', cat: 24, city: 1, priceFrom: 5000, f31: '84', view: 'grid' },
      }),
    ).toBe('/og/en/search.png?q=bmw+320&cat=24&city=1&priceFrom=5000&f31=84')
    expect(
      ogCardPath('mk', { kind: 'search', state: { cat: 24, sort: 'price_asc', f4: '1' } }),
    ).toBe('/og/mk/search.png?cat=24&sort=price_asc&f4=1')
    expect(ogCardPath('mk', { kind: 'compare', ids: [42, 43, 42] })).toBe(
      '/og/mk/compare.png?ids=42,43',
    )
    expect(ogCardPath('mk', { kind: 'compare', ids: [] })).toBe('/og/mk/compare.png')
  })
})

describe('buildPageHead', () => {
  test('emits complete localized OG/Twitter metadata, canonical and hreflang for indexable pages', () => {
    const inputTitle = 'BMW listings — Vehicles | reklama55'
    const head = buildPageHead({
      locale: 'en',
      title: inputTitle,
      description: '<p>Browse <b>BMW</b> listings across North Macedonia.</p>',
      path: '/b/bmw',
      card: { kind: 'brand', slug: 'bmw' },
      imageAlt: 'BMW listings',
    })

    expect(inputTitle).toBe('BMW listings — Vehicles | reklama55')
    expect(titleOf(head)).toBe('BMW listings — Vehicles | reklama55')
    const meta = expectCompleteMeta(head)
    expect(meta.description).toBe('Browse BMW listings across North Macedonia.')
    expect(meta.robots).toBe('index, follow, max-image-preview:large, max-snippet:-1')
    expect(meta['og:title']).toBe('BMW listings — Vehicles')
    expect(meta['og:description']).toBe('Browse BMW listings across North Macedonia.')
    expect(meta['og:type']).toBe('website')
    expect(meta['og:url']).toBe(`${SITE_URL}/en/b/bmw`)
    expect(meta['og:locale']).toBe('en_GB')
    expect(meta['og:locale:alternate']).toBe('mk_MK')
    expect(meta['og:image']).toBe(`${SITE_URL}/og/en/b/bmw.png`)
    expect(meta['og:image:alt']).toBe('BMW listings')
    expect(head.links).toEqual([
      { rel: 'canonical', href: `${SITE_URL}/en/b/bmw` },
      { rel: 'alternate', hrefLang: 'mk', href: `${SITE_URL}/mk/b/bmw` },
      { rel: 'alternate', hrefLang: 'en', href: `${SITE_URL}/en/b/bmw` },
      { rel: 'alternate', hrefLang: 'x-default', href: `${SITE_URL}/mk/b/bmw` },
    ])
  })

  test('supports explicit canonical/alternate URLs and share titles without mutating title', () => {
    const head = buildPageHead({
      locale: 'mk',
      title: 'Огласи за „bmw“ — 12 резултати | reklama55',
      shareTitle: 'BMW огласи',
      description: 'Опис',
      canonicalUrl: `${SITE_URL}/mk/search?cat=24`,
      alternates: {
        mk: `${SITE_URL}/mk/search?cat=24`,
        en: `${SITE_URL}/en/search?cat=24`,
      },
      card: { kind: 'search' },
      robots: 'noindex-follow',
    })
    const meta = expectCompleteMeta(head)
    expect(meta['og:title']).toBe('BMW огласи')
    expect(meta['og:url']).toBe(`${SITE_URL}/mk/search?cat=24`)
    expect(meta.robots).toBe('noindex, follow')
    expect(meta['og:image']).toBe(`${SITE_URL}/og/mk/search.png`)
    expect(meta['og:image:alt']).toBe('BMW огласи')
    // Noindex pages keep only a self canonical and no hreflang alternates.
    expect(head.links).toEqual([{ rel: 'canonical', href: `${SITE_URL}/mk/search?cat=24` }])
  })

  test('emits stateful search and compare OG image URLs with queries intact', () => {
    const search = buildPageHead({
      locale: 'en',
      title: 'Listings for “bmw” — 24 results | reklama55',
      description: '24 results · Keyword: “bmw”.',
      canonicalUrl: `${SITE_URL}/en/search?q=bmw&cat=24`,
      card: { kind: 'search', state: { q: 'bmw', cat: 24 } },
    })
    expect(metaRecord(search)['og:image']).toBe(`${SITE_URL}/og/en/search.png?q=bmw&cat=24`)
    const compare = buildPageHead({
      locale: 'mk',
      title: 'Спореди: BMW 320d · Audi A4 | reklama55',
      description: 'Споредба: BMW 320d · Audi A4.',
      path: '/compare',
      card: { kind: 'compare', ids: [42, 43] },
      robots: 'noindex-follow',
    })
    expect(metaRecord(compare)['og:image']).toBe(`${SITE_URL}/og/mk/compare.png?ids=42,43`)
  })

  test('noindex-nofollow routes omit hreflang and use the noindex directive', () => {
    const head = buildPageHead({
      locale: 'en',
      title: 'Account and profile — reklama55',
      description: 'Sign in to manage your account.',
      path: '/account',
      card: { kind: 'account' },
      robots: 'noindex-nofollow',
    })
    const meta = expectCompleteMeta(head)
    expect(meta.robots).toBe('noindex, nofollow')
    expect(meta['og:title']).toBe('Account and profile')
    expect(head.links).toEqual([{ rel: 'canonical', href: `${SITE_URL}/en/account` }])
    expect(head.links.some((link) => link.hrefLang !== undefined)).toBe(false)
  })

  test('adds product price tags only for fixed known currencies', () => {
    const head = buildPageHead({
      locale: 'en',
      title: 'BMW 320d — €4,500 · Skopje | reklama55',
      shareTitle: 'BMW 320d — €4,500',
      description: 'Clean diesel car',
      path: '/ad/42',
      card: { kind: 'ad', id: 42 },
      ogType: 'product',
      product: { amount: 4500, currency: 'EUR' },
    })
    const meta = expectCompleteMeta(head)
    expect(meta['og:type']).toBe('product')
    expect(meta['product:price:amount']).toBe('4500')
    expect(meta['product:price:currency']).toBe('EUR')
    expect(meta['product:availability']).toBe('in stock')
    expect(meta['og:image']).toBe(`${SITE_URL}/og/en/ad/42.png`)

    const decimal = metaRecord(
      buildPageHead({
        locale: 'mk',
        title: 'Оглас | reklama55',
        description: 'Опис',
        path: '/ad/7',
        card: { kind: 'ad', id: 7 },
        ogType: 'product',
        product: { amount: 1234.5, currency: 'MKD' },
      }),
    )
    expect(decimal['product:price:amount']).toBe('1234.5')
    expect(decimal['product:price:currency']).toBe('MKD')

    const negotiable = metaRecord(
      buildPageHead({
        locale: 'mk',
        title: 'Оглас | reklama55',
        description: 'Опис',
        path: '/ad/8',
        card: { kind: 'ad', id: 8 },
        ogType: 'product',
      }),
    )
    expect(negotiable['og:type']).toBe('product')
    expect(negotiable['product:price:amount']).toBeUndefined()
    expect(negotiable['product:price:currency']).toBeUndefined()
    expect(negotiable['product:availability']).toBeUndefined()

    const unknownCurrency = metaRecord(
      buildPageHead({
        locale: 'en',
        title: 'Ad | reklama55',
        description: 'Description',
        path: '/ad/9',
        card: { kind: 'ad', id: 9 },
        ogType: 'product',
        product: { amount: 100, currency: 'UNKNOWN' },
      }),
    )
    expect(unknownCurrency['product:price:amount']).toBeUndefined()
    expect(unknownCurrency['product:price:currency']).toBeUndefined()
  })

  test('strips trailing brand suffixes for share titles only', () => {
    expect(stripBrandSuffix('BMW 320d | reklama55')).toBe('BMW 320d')
    expect(stripBrandSuffix('Спореди огласи — reklama55')).toBe('Спореди огласи')
    expect(stripBrandSuffix('reklama55 — огласи низ Македонија')).toBe(
      'reklama55 — огласи низ Македонија',
    )
    expect(stripBrandSuffix('reklama55')).toBe('reklama55')

    const head = buildPageHead({
      locale: 'mk',
      title: 'Спореди огласи — reklama55',
      description: 'Опис',
      path: '/compare',
      card: { kind: 'compare' },
      robots: 'noindex-follow',
    })
    expect(titleOf(head)).toBe('Спореди огласи — reklama55')
    expect(metaRecord(head)['og:title']).toBe('Спореди огласи')
  })

  test('clamps long sanitized text without breaking words', () => {
    const head = buildPageHead({
      locale: 'en',
      title: `${'Long title '.repeat(30)}| reklama55`,
      description: `<p>${'Long description '.repeat(40)}</p>`,
      path: '/agent',
      card: { kind: 'agent' },
    })
    const meta = expectCompleteMeta(head)
    const description = meta.description ?? ''
    expect(description).not.toContain('<')
    expect(description.length).toBeLessThanOrEqual(301)
    expect(description.endsWith('…')).toBe(true)
    expect((meta['og:title'] ?? '').length).toBeLessThanOrEqual(160)
    expect(titleOf(head).length).toBeLessThanOrEqual(160)
  })
})

describe('buildFallbackPageHead', () => {
  test('builds complete noindex metadata with default card and no canonical/hreflang', () => {
    const head = buildFallbackPageHead({ locale: 'mk' })
    const meta = expectCompleteMeta(head)
    expect(meta.robots).toBe('noindex, follow')
    expect(meta['og:image']).toBe(`${SITE_URL}/og/mk/default.png`)
    expect(meta['og:url']).toBe(`${SITE_URL}/mk`)
    expect(meta['og:locale']).toBe('mk_MK')
    expect(meta['og:locale:alternate']).toBe('en_GB')
    expect(head.links).toEqual([])
    expect(titleOf(head)).toContain('reklama55')
    expect(meta['og:title']).not.toContain('reklama55')

    const en = buildFallbackPageHead({
      locale: 'en',
      title: 'Listing not found | reklama55',
      description: 'It may be sold.',
      urlPath: '/en/ad/999',
      robots: 'noindex-nofollow',
    })
    const enMeta = expectCompleteMeta(en)
    expect(titleOf(en)).toBe('Listing not found | reklama55')
    expect(enMeta['og:title']).toBe('Listing not found')
    expect(enMeta.description).toBe('It may be sold.')
    expect(enMeta.robots).toBe('noindex, nofollow')
    expect(enMeta['og:url']).toBe(`${SITE_URL}/en/ad/999`)
    expect(enMeta['og:image']).toBe(`${SITE_URL}/og/en/default.png`)
    expect(en.links).toEqual([])
  })
})
