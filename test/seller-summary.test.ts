import { describe, expect, test } from 'bun:test'

import type { SellerAdPreview } from '#/lib/domain'
import { ogCardPath } from '#/lib/og-card'
import { buildPageHead } from '#/lib/page-head'
import { buildSellerProfileSummary } from '#/lib/page-summary'

function makeAd(id: number, title: string): SellerAdPreview {
  return {
    id,
    title,
    price: { kind: 'fixed', amount: 60, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    cityName: 'Велес',
    categoryName: 'Гуми',
    dateLabel: 'Вчера',
    isCompany: false,
  }
}

describe('seller profile summary', () => {
  test('builds public metadata and an OG card without contact fields', () => {
    const summary = buildSellerProfileSummary('mk', {
      name: 'Auto Shop',
      city: 'Велес',
      isVerified: true,
      isPremium: true,
      isCompany: true,
      totalAds: 154,
      ads: [makeAd(101, 'Gumi 195/50/15'), makeAd(102, 'Gumi 205/55/16')],
    })
    expect(summary.title).toContain('Auto Shop')
    expect(summary.title).toContain('154')
    expect(summary.shareTitle).toBe('Auto Shop · Велес')
    expect(summary.card.kind).toBe('seller')
    expect(summary.card.tone).toBe('sky')
    expect(summary.card.chips).toEqual(['Велес', 'Верифициран', 'Компанија'])
    expect(summary.card.count).toEqual({ value: '154', label: 'огласи' })
    expect(summary.card.listings.map((listing) => listing.id)).toEqual([101, 102])
    expect(summary.card.listings[0]?.priceText).toBe('60 €')
    expect(ogCardPath('mk', { kind: 'seller', id: 890384 })).toBe('/og/mk/seller/890384.png')

    const head = buildPageHead({
      locale: 'mk',
      title: summary.title,
      shareTitle: summary.shareTitle,
      description: summary.description,
      imageAlt: summary.imageAlt,
      path: '/seller/890384',
      card: { kind: 'seller', id: 890384 },
      robots: 'noindex-follow',
    })
    const meta = Object.fromEntries(
      head.meta.flatMap((entry) =>
        'name' in entry
          ? [[entry.name, entry.content]]
          : 'property' in entry
            ? [[entry.property, entry.content]]
            : [],
      ),
    )
    expect(meta.robots).toBe('noindex, follow')
    expect(meta['og:image']).toContain('/og/mk/seller/890384.png')
    expect(meta['og:title']).toBe('Auto Shop · Велес')
    expect(meta['og:description']).not.toContain('@')
    expect(head.links.some((link) => link.rel === 'canonical')).toBe(true)
    expect(head.links.some((link) => link.rel === 'alternate')).toBe(false)
  })

  test('uses English copy for a single listing', () => {
    const summary = buildSellerProfileSummary('en', {
      name: 'Auto Shop',
      city: null,
      isVerified: false,
      isPremium: true,
      isCompany: false,
      totalAds: 1,
      ads: [makeAd(101, 'Gumi 195/50/15')],
    })
    expect(summary.title).toBe('Auto Shop — 1 active listing | reklama55')
    expect(summary.shareTitle).toBe('Auto Shop')
    expect(summary.card.count).toEqual({ value: '1', label: 'listing' })
    expect(summary.card.chips).toEqual([])
  })
})
