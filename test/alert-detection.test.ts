import { describe, expect, test } from 'bun:test'

import {
  buildAlertDedupeKey,
  detectAdChange,
  detectBudgetCrossing,
  imageFingerprint,
  isFreshListing,
  isLikelyRepost,
  locationFingerprint,
  parseAlertAdTarget,
  parseAlertSearchTarget,
  sanitizeAlertContext,
  titleFingerprint,
  type ObservedAdState,
  type StoredObservation,
} from '#/server/notifications/detect.server'

function observation(overrides: Partial<StoredObservation> = {}): StoredObservation {
  return {
    ad_id: 10,
    price_kind: 'fixed',
    price_amount: 100,
    price_currency: 'EUR',
    title_fp: titleFingerprint('BMW 320d'),
    image_fp: imageFingerprint('https://reklama5.mk/photos/small/car.jpg'),
    location_fp: locationFingerprint({ cityId: 1, cityName: 'Skopje' }),
    published_at: '2026-12-15T10:00:00.000Z',
    first_seen_at: 1_000,
    last_seen_at: 2_000,
    ...overrides,
  }
}

function current(overrides: Partial<ObservedAdState> = {}): ObservedAdState {
  return {
    adId: 10,
    title: 'BMW 320d',
    imageUrl: 'https://reklama5.mk/photos/big/car.jpg',
    price: { kind: 'fixed', amount: 90, currency: 'EUR' },
    titleFp: titleFingerprint('BMW 320d'),
    imageFp: imageFingerprint('https://reklama5.mk/photos/big/car.jpg'),
    locationFp: locationFingerprint({ cityId: 1, cityName: 'Skopje' }),
    publishedAt: '2026-12-15T10:00:00.000Z',
    ...overrides,
  }
}

describe('alert detection helpers', () => {
  test('repost fingerprints are conservative', () => {
    const base = {
      imageFp: imageFingerprint('https://reklama5.mk/photos/small/car.jpg'),
      titleFp: titleFingerprint('BMW 320d'),
      locationFp: locationFingerprint({ cityId: 1 }),
    }
    expect(isLikelyRepost({ adId: 11, ...base }, { adId: 10, ...base })).toBe(true)
    // Different image is never treated as a repost, even with identical title/location.
    expect(
      isLikelyRepost(
        {
          adId: 11,
          ...base,
          imageFp: imageFingerprint('https://reklama5.mk/photos/big/other.jpg'),
        },
        { adId: 10, ...base },
      ),
    ).toBe(false)
    // Same image with a different title and location is not enough.
    expect(
      isLikelyRepost(
        {
          adId: 11,
          ...base,
          titleFp: titleFingerprint('Audi A4'),
          locationFp: locationFingerprint({ cityId: 2 }),
        },
        { adId: 10, ...base },
      ),
    ).toBe(false)
    // Same listing id is never a repost of itself.
    expect(isLikelyRepost({ adId: 10, ...base }, { adId: 10, ...base })).toBe(false)
    // Image-less duplicates require both title and location.
    const noImage = { imageFp: null, titleFp: base.titleFp, locationFp: base.locationFp }
    expect(isLikelyRepost({ adId: 11, ...noImage }, { adId: 10, ...noImage })).toBe(true)
    expect(
      isLikelyRepost(
        { adId: 11, ...noImage, locationFp: locationFingerprint({ cityId: 2 }) },
        { adId: 10, ...noImage },
      ),
    ).toBe(false)
    expect(isLikelyRepost({ adId: 11, ...base }, { adId: 10, ...base, imageFp: null })).toBe(false)
    // Location must match when either side has a location fingerprint.
    expect(isLikelyRepost({ adId: 11, ...base, locationFp: null }, { adId: 10, ...base })).toBe(
      false,
    )
    expect(isLikelyRepost({ adId: 11, ...base }, { adId: 10, ...base, locationFp: null })).toBe(
      false,
    )
    expect(
      isLikelyRepost(
        { adId: 11, ...base, locationFp: null },
        { adId: 10, ...base, locationFp: null },
      ),
    ).toBe(true)
    const noImageNoLocation = { imageFp: null, titleFp: base.titleFp, locationFp: null }
    expect(
      isLikelyRepost({ adId: 11, ...noImageNoLocation }, { adId: 10, ...noImageNoLocation }),
    ).toBe(false)
  })

  test('freshness rejects old, missing and far-future listings', () => {
    const now = 1_800_000_000_000
    expect(isFreshListing(new Date(now - 60 * 60 * 1000).toISOString(), now)).toBe(true)
    expect(isFreshListing(new Date(now - 25 * 60 * 60 * 1000).toISOString(), now)).toBe(false)
    expect(isFreshListing(null, now)).toBe(false)
    expect(isFreshListing('not-a-date', now)).toBe(false)
    expect(isFreshListing(new Date(now + 5 * 60 * 1000).toISOString(), now)).toBe(true)
    expect(isFreshListing(new Date(now + 60 * 60 * 1000).toISOString(), now)).toBe(false)
    expect(isFreshListing(new Date(now - 60 * 60 * 1000).toISOString(), now, now)).toBe(false)
    expect(isFreshListing(new Date(now + 5 * 60 * 1000).toISOString(), now, now)).toBe(true)
  })

  test('parses ad and canonical search targets', () => {
    expect(parseAlertAdTarget(' 123 ')).toBe(123)
    expect(parseAlertAdTarget('0')).toBeNull()
    expect(parseAlertAdTarget('../1')).toBeNull()

    const parsed = parseAlertSearchTarget('?q=bmw&cat=24&priceTo=10000&page=3&view=grid')
    expect(parsed?.canonical).toBe('q=bmw&cat=24&priceTo=10000')
    expect(parsed?.budget).toBe(10000)
    expect(parsed?.params).toMatchObject({
      q: 'bmw',
      categoryId: 24,
      priceTo: 10000,
      sort: 'newest',
      filters: {},
    })
    expect('page' in (parsed?.params ?? {})).toBe(false)
    expect(parseAlertSearchTarget('page=2&view=grid')).toBeNull()
  })

  test('ad price modes compare same currency and overwrite safely', () => {
    const prev = observation({ price_amount: 100, price_currency: 'EUR' })
    expect(
      detectAdChange({
        previous: prev,
        current: current(),
        mode: 'drop',
        threshold: null,
        currency: null,
      }),
    ).toMatchObject({
      type: 'drop',
      previousSeenAt: 2_000,
      payload: { previous: 100, amount: 90, currency: 'EUR' },
    })
    expect(
      detectAdChange({
        previous: prev,
        current: current({ price: { kind: 'fixed', amount: 110, currency: 'EUR' } }),
        mode: 'drop',
        threshold: null,
        currency: null,
      }),
    ).toBeNull()
    expect(
      detectAdChange({
        previous: prev,
        current: current({ price: { kind: 'fixed', amount: 90, currency: 'USD' } }),
        mode: 'drop',
        threshold: null,
        currency: null,
      }),
    ).toBeNull()
    expect(
      detectAdChange({
        previous: prev,
        current: current({ price: { kind: 'fixed', amount: 110, currency: 'EUR' } }),
        mode: 'change',
        threshold: null,
        currency: null,
      }),
    ).toMatchObject({ type: 'rise', payload: { previous: 100, amount: 110 } })

    const targetBase = observation({ price_amount: 1100, price_currency: 'EUR' })
    expect(
      detectAdChange({
        previous: targetBase,
        current: current({ price: { kind: 'fixed', amount: 900, currency: 'EUR' } }),
        mode: 'target',
        threshold: 1000,
        currency: 'EUR',
      }),
    ).toMatchObject({ type: 'target', payload: { previous: 1100, amount: 900 } })
    expect(
      detectAdChange({
        previous: targetBase,
        current: current({ price: { kind: 'fixed', amount: 900, currency: 'EUR' } }),
        mode: 'target',
        threshold: 1000,
        currency: 'USD',
      }),
    ).toBeNull()

    const negotiable = observation({
      price_kind: 'negotiable',
      price_amount: null,
      price_currency: 'EUR',
    })
    expect(
      detectAdChange({
        previous: negotiable,
        current: current({ price: { kind: 'fixed', amount: 7500, currency: 'EUR' } }),
        mode: 'added',
        threshold: null,
        currency: null,
      }),
    ).toMatchObject({ type: 'added', payload: { previous: null, amount: 7500 } })
  })

  test('budget crossing requires same currency and prior above-budget price', () => {
    const previous = observation({
      price_amount: 12000,
      price_currency: 'EUR',
      last_seen_at: 3_000,
    })
    expect(
      detectBudgetCrossing({
        previous,
        current: current({ price: { kind: 'fixed', amount: 9500, currency: 'EUR' } }),
        budget: 10000,
      }),
    ).toMatchObject({
      type: 'budget',
      previousSeenAt: 3_000,
      payload: { previous: 12000, amount: 9500, currency: 'EUR' },
    })
    expect(
      detectBudgetCrossing({
        previous,
        current: current({ price: { kind: 'fixed', amount: 9500, currency: 'USD' } }),
        budget: 10000,
      }),
    ).toBeNull()
    expect(
      detectBudgetCrossing({
        previous: observation({ price_amount: 9000 }),
        current: current({ price: { kind: 'fixed', amount: 8000, currency: 'EUR' } }),
        budget: 10000,
      }),
    ).toBeNull()
    const usdPrevious = observation({ price_amount: 12000, price_currency: 'USD' })
    const usdCurrent = current({ price: { kind: 'fixed', amount: 9500, currency: 'USD' } })
    // Search budgets default to EUR unless the subscription explicitly names another currency.
    expect(
      detectBudgetCrossing({ previous: usdPrevious, current: usdCurrent, budget: 10000 }),
    ).toBeNull()
    expect(
      detectBudgetCrossing({
        previous: usdPrevious,
        current: usdCurrent,
        budget: 10000,
        currency: 'USD',
      }),
    ).toMatchObject({ type: 'budget', payload: { previous: 12000, amount: 9500, currency: 'USD' } })
    expect(
      detectBudgetCrossing({
        previous: usdPrevious,
        current: usdCurrent,
        budget: 10000,
        currency: 'EUR',
      }),
    ).toBeNull()

    // Fixed MKD listings cross an EUR budget at the pegged MKD threshold, preserving originals.
    const mkdPrevious = observation({ price_amount: 620000, price_currency: 'MKD' })
    const mkdCurrent = current({ price: { kind: 'fixed', amount: 615000, currency: 'MKD' } })
    expect(
      detectBudgetCrossing({ previous: mkdPrevious, current: mkdCurrent, budget: 10000 }),
    ).toMatchObject({
      type: 'budget',
      payload: { previous: 620000, amount: 615000, currency: 'MKD' },
    })
    expect(
      detectBudgetCrossing({
        previous: mkdPrevious,
        current: mkdCurrent,
        budget: 10000,
        currency: 'EUR',
      }),
    ).toMatchObject({
      type: 'budget',
      payload: { previous: 620000, amount: 615000, currency: 'MKD' },
    })
    expect(
      detectBudgetCrossing({
        previous: observation({ price_amount: 700000, price_currency: 'MKD' }),
        current: current({ price: { kind: 'fixed', amount: 620000, currency: 'MKD' } }),
        budget: 10000,
      }),
    ).toBeNull()
    expect(
      detectBudgetCrossing({
        previous: mkdPrevious,
        current: mkdCurrent,
        budget: 10000,
        currency: 'USD',
      }),
    ).toBeNull()
    // Explicit MKD criteria support EUR listings using the same peg threshold.
    expect(
      detectBudgetCrossing({
        previous: observation({ price_amount: 10100, price_currency: 'EUR' }),
        current: current({ price: { kind: 'fixed', amount: 10000, currency: 'EUR' } }),
        budget: 615000,
        currency: 'MKD',
      }),
    ).toMatchObject({
      type: 'budget',
      payload: { previous: 10100, amount: 10000, currency: 'EUR' },
    })
  })

  test('context sanitizer keeps compact factual fields and drops contact/URL/extra specs', () => {
    expect(
      sanitizeAlertContext({
        city: '<b>Skopje</b>',
        category: 'Cars &amp; SUVs',
        specs: [
          'Phone: +389 70 123 456',
          'Year: 2020',
          'https://evil.test/listing',
          'seller@example.com',
          '<i>Fuel</i>: Diesel',
          'Mileage: 120.000 km',
          'Fourth spec',
          'year: 2020',
        ],
      }),
    ).toEqual({
      city: 'Skopje',
      category: 'Cars & SUVs',
      specs: ['Year: 2020', 'Fuel: Diesel', 'Mileage: 120.000 km'],
    })
    expect(sanitizeAlertContext({ city: null, category: '   ', specs: [] })).toEqual({})
  })

  test('dedupe key is deterministic and transition-specific', () => {
    const base = {
      subscriptionId: 'sub-1',
      adId: 10,
      type: 'drop' as const,
      previous: 100,
      amount: 90,
      currency: 'eur',
      previousSeenAt: 2_000,
    }
    expect(buildAlertDedupeKey(base)).toBe(buildAlertDedupeKey({ ...base, currency: 'EUR' }))
    expect(buildAlertDedupeKey(base)).not.toBe(
      buildAlertDedupeKey({ ...base, previousSeenAt: 3_000 }),
    )
    expect(buildAlertDedupeKey(base)).not.toBe(buildAlertDedupeKey({ ...base, amount: 80 }))
  })
})
