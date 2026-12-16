import { describe, expect, test } from 'bun:test'

import {
  compareListingsInputSchema,
  getAdsInputSchema,
  projectListingEvidence,
} from '#/lib/agent/listing-evidence'
import type { AdDetail, AdSpec } from '#/lib/domain'
import { compareListings, getAds } from '#/server/agent/capabilities/listings.server'

const baseSpecs: AdSpec[] = [
  { propertyId: 31, label: 'Brand', value: 'Volkswagen' },
  { propertyId: 33, label: 'Year', value: '2016' },
  { propertyId: 2, label: 'Mileage', value: '145,000 km' },
  { propertyId: null, label: 'Color', value: 'Blue' },
]

function makeDetail(id: number, overrides: Partial<AdDetail> = {}): AdDetail {
  const fixture = {
    id,
    title: `Listing ${id}`,
    price: { kind: 'fixed', amount: 5000, currency: 'EUR', previousAmount: null },
    categoryName: 'Автомобили',
    locationText: 'Скопје › Аеродром',
    publishedAt: '2026-12-10T09:30:00Z',
    specs: baseSpecs,
    description: 'Private description seller@example.com',
    seller: { name: 'Seller Name', phone: '+389 70 123 456', email: 'seller@example.com' },
    ...overrides,
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- fixture populates only projection-read fields
  return fixture as AdDetail
}

const loadById = async (id: number) => {
  if (id === 3)
    return makeDetail(3, {
      price: { kind: 'fixed', amount: 5000, currency: 'USD', previousAmount: null },
    })
  if (id === 5) return makeDetail(5)
  if (id === 6) return null
  if (id === 7) throw new Error('upstream down')
  if (id === 8) return makeDetail(999, { title: 'Wrong listing' })
  return makeDetail(id)
}

describe('listing evidence inputs and projection', () => {
  test('bounds ids for get_ads (1-4) and compare_listings (2-4 distinct)', () => {
    expect(getAdsInputSchema.safeParse({ ids: [1, 1] }).success).toBe(true)
    expect(getAdsInputSchema.safeParse({ ids: [] }).success).toBe(false)
    expect(getAdsInputSchema.safeParse({ ids: [1, 2, 3, 4, 5] }).success).toBe(false)
    expect(compareListingsInputSchema.safeParse({ ids: [1, 2] }).success).toBe(true)
    expect(compareListingsInputSchema.safeParse({ ids: [1, 1] }).success).toBe(false)
    expect(compareListingsInputSchema.safeParse({ ids: [1, 2, 3, 4, 5] }).success).toBe(false)
  })

  test('redacts fields, caps facts at 10 and estimates EUR only for fixed MKD', () => {
    const specs: AdSpec[] = [
      { propertyId: 3, label: '<i>Fuel</i>', value: 'Diesel' },
      { propertyId: null, label: 'Contact', value: 'Call 070 123 456 / seller@example.com' },
      ...Array.from({ length: 12 }, (_, i) => ({
        propertyId: i + 10,
        label: `Fact ${i}`,
        value: 'x'.repeat(130),
      })),
    ]
    const evidence = projectListingEvidence(
      makeDetail(482193, {
        title: '<b>Passat</b> call +389 70 123 456',
        categoryName: 'Cars seller@example.com',
        price: { kind: 'fixed', amount: 615_000, currency: 'MKD', previousAmount: 676_500 },
        specs,
      }),
      'en',
    )
    expect(evidence).toMatchObject({
      id: 482193,
      url: '/en/ad/482193',
      title: 'Passat call [contact removed]',
      category: 'Cars [contact removed]',
      location: 'Скопје › Аеродром',
      price: { kind: 'fixed', amount: 615_000, currency: 'MKD', previousAmount: 676_500 },
      priceEurEstimate: 10_000,
      factsTruncated: true,
    })
    expect(evidence.facts).toHaveLength(10)
    expect(evidence.facts[1]).toEqual({
      propertyId: null,
      label: 'Contact',
      value: 'Call [contact removed] / [contact removed]',
    })
    expect(evidence.facts[2]?.value).toBe(`${'x'.repeat(99)}…`)
    expect(JSON.stringify(evidence)).not.toMatch(
      /Private|seller@example.com|\+389|070 123 456|<b>|Seller Name/,
    )
    expect(projectListingEvidence(makeDetail(1))).toMatchObject({
      facts: baseSpecs,
      factsTruncated: false,
      priceEurEstimate: null,
    })
  })
})

describe('listing capabilities', () => {
  test('getAds dedupes, preserves order and reports per-id failures/mismatches', async () => {
    const mixed = await getAds({ ids: [5, 6, 7, 8] }, { locale: 'en', getAdById: loadById })
    expect(mixed.items).toMatchObject([
      { id: 5, status: 'ok', listing: { id: 5 } },
      { id: 6, status: 'not_found', listing: null },
      { id: 7, status: 'unavailable', listing: null, reason: 'lookup_failed' },
      { id: 8, status: 'unavailable', listing: null, reason: 'id_mismatch' },
    ])
    expect(JSON.stringify(mixed)).not.toContain('Wrong listing')
    const deduped = await getAds({ ids: [9, 2, 9, 3] }, { getAdById: loadById })
    expect(deduped.locale).toBe('mk')
    expect(deduped.items.map((item) => item.id)).toEqual([9, 2, 3])
  })

  test('compareListings aligns facts, keeps missing values explicit and computes deltas', async () => {
    const second = makeDetail(2, {
      price: { kind: 'fixed', amount: 676_500, currency: 'MKD', previousAmount: null },
      specs: [
        { propertyId: 31, label: 'Марка', value: 'Volkswagen' },
        { propertyId: 33, label: 'Year', value: '2018' },
        { propertyId: null, label: 'color', value: 'Blue' },
        { propertyId: 40, label: 'Fuel', value: 'Diesel' },
      ],
    })
    const load = async (id: number) => (id === 1 ? makeDetail(1) : id === 2 ? second : null)
    const result = await compareListings({ ids: [1, 2] }, { locale: 'en', getAdById: load })
    expect(result.comparisonUrl).toBe('/en/compare?ids=1,2')
    expect(result.sharedFacts).toEqual([
      { propertyId: 31, label: 'Brand', values: ['Volkswagen', 'Volkswagen'], shared: true },
      { propertyId: null, label: 'Color', values: ['Blue', 'Blue'], shared: true },
    ])
    expect(result.differences).toEqual([
      { propertyId: 33, label: 'Year', values: ['2016', '2018'], shared: false },
      { propertyId: 2, label: 'Mileage', values: ['145,000 km', null], shared: false },
      { propertyId: 40, label: 'Fuel', values: [null, 'Diesel'], shared: false },
    ])
    expect(result.priceDeltas).toEqual([{ fromId: 1, toId: 2, deltaEur: 6000 }])

    const missing = await compareListings(
      { ids: [1, 99] },
      { locale: 'mk', getAdById: async (id) => (id === 1 ? makeDetail(1) : null) },
    )
    expect(missing).toMatchObject({
      comparisonUrl: '/mk/compare?ids=1,99',
      sharedFacts: [],
      items: [{ status: 'ok' }, { status: 'not_found' }],
      priceDeltas: [{ fromId: 1, toId: 99, deltaEur: null }],
    })
    expect(missing.differences).toHaveLength(4)
    expect(missing.differences.every((row) => row.values[1] === null)).toBe(true)
    const incomparable = await compareListings({ ids: [1, 3] }, { getAdById: loadById })
    expect(incomparable.priceDeltas).toEqual([{ fromId: 1, toId: 3, deltaEur: null }])
  })
})
