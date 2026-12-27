import { describe, expect, test } from 'bun:test'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { JsonLd } from '#/components/JsonLd'
import type { AdDetail, AdSummary, Seller } from '#/lib/domain'
import {
  SITE_URL,
  absoluteUrl,
  adBreadcrumbJsonLd,
  adJsonLd,
  breadcrumbJsonLd,
  canonicalLinks,
  categoryLandingPath,
  dedupeAdsById,
  isIndexableSearchLanding,
  isIndexableSearchState,
  localizedAlternateUrls,
  ogLocale,
  searchAlternateUrls,
  searchItemListJsonLd,
  searchPageUrl,
  serializeJsonLd,
  splitVisibleSearchAds,
  visibleSearchAds,
  websiteJsonLd,
} from '#/lib/seo'

const seller: Seller = {
  id: 7,
  name: 'Auto Dealer',
  city: 'Skopje',
  municipality: null,
  address: null,
  description: null,
  slogan: null,
  phone: null,
  email: null,
  website: null,
  facebook: null,
  youtube: null,
  instagram: null,
  tiktok: null,
  isVerified: true,
  isPremium: false,
  isCompany: true,
  logoUrl: null,
  onViber: false,
  onWhatsapp: false,
  activeAdsCount: 0,
  latestAds: [],
}

function makeSummary(id: number, title = `Ad ${id}`): AdSummary {
  return {
    id,
    title,
    price: { kind: 'fixed', amount: 1000 + id, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Skopje',
    categoryId: 24,
    categoryName: 'Cars',
    publishedAt: null,
    dateLabel: null,
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
  }
}

function makeAd(overrides: Partial<AdDetail> = {}): AdDetail {
  return {
    id: 42,
    title: 'BMW 320d',
    price: { kind: 'fixed', amount: 4500, currency: 'EUR', previousAmount: null },
    imageUrl: 'https://cdn.example/1.jpg',
    imageCount: 1,
    cityId: 1,
    cityName: 'Skopje',
    categoryId: 24,
    categoryName: 'Cars',
    publishedAt: '2026-01-01T00:00:00.000Z',
    dateLabel: 'Today',
    badges: { promoted: false, highlighted: false, company: true, isNew: false, urgent: false },
    description: '<p>Clean <b>diesel</b> car</p>',
    specs: [],
    images: [
      {
        small: 'https://cdn.example/small-1.jpg',
        big: 'https://cdn.example/1.jpg',
      },
    ],
    latitude: null,
    longitude: null,
    locationText: 'Skopje',
    categoryText: 'Vehicles › Cars',
    seller,
    originalUrl: 'https://reklama5.mk/AdDetails/?ad=42',
    videoUrl: null,
    adType: null,
    ...overrides,
  }
}

describe('serializeJsonLd', () => {
  test('escapes script-breaking characters while staying valid JSON', () => {
    const untrusted = {
      title: '</script><script>alert("x")</script>',
      note: 'a & b \u2028 c \u2029 d',
    }
    const serialized = serializeJsonLd(untrusted)
    expect(serialized).not.toContain('<')
    expect(serialized).not.toContain('>')
    expect(serialized).not.toContain('&')
    expect(serialized).not.toContain('\u2028')
    expect(serialized).not.toContain('\u2029')
    expect(serialized).toContain('\\u003c/script\\u003e')
    expect(serialized).toContain('\\u0026')
    expect(serialized).toContain('\\u2028')
    expect(serialized).toContain('\\u2029')
    expect(JSON.parse(serialized)).toEqual(untrusted)
  })

  test('returns an empty object for undefined', () => {
    expect(serializeJsonLd(undefined)).toBe('{}')
  })
})

describe('URL helpers', () => {
  test('SITE_URL has no trailing slash and absoluteUrl normalizes paths', () => {
    expect(SITE_URL.startsWith('https://')).toBe(true)
    expect(SITE_URL.endsWith('/')).toBe(false)
    expect(absoluteUrl('/mk')).toBe(`${SITE_URL}/mk`)
    expect(absoluteUrl('mk/search?cat=24')).toBe(`${SITE_URL}/mk/search?cat=24`)
    expect(absoluteUrl('https://cdn.example/a.jpg')).toBe('https://cdn.example/a.jpg')
    expect(absoluteUrl('/')).toBe(SITE_URL)
  })

  test('ogLocale maps both locales', () => {
    expect(ogLocale('mk')).toBe('mk_MK')
    expect(ogLocale('en')).toBe('en_GB')
  })

  test('canonical and alternate links include x-default', () => {
    const links = canonicalLinks(`${SITE_URL}/en/ad/42`, localizedAlternateUrls('/ad/42'))
    expect(links).toEqual([
      { rel: 'canonical', href: `${SITE_URL}/en/ad/42` },
      { rel: 'alternate', hrefLang: 'mk', href: `${SITE_URL}/mk/ad/42` },
      { rel: 'alternate', hrefLang: 'en', href: `${SITE_URL}/en/ad/42` },
      { rel: 'alternate', hrefLang: 'x-default', href: `${SITE_URL}/mk/ad/42` },
    ])
  })
})

describe('search URLs', () => {
  test('canonical strips view and sort, preserves filters/query/category', () => {
    const url = searchPageUrl('mk', {
      q: 'bmw',
      cat: 24,
      city: 1,
      priceFrom: 5000,
      priceTo: 10000,
      sort: 'price_asc',
      view: 'grid',
      f12: '3',
      f13_from: '2015',
    })
    expect(url).toBe(
      `${SITE_URL}/mk/search?q=bmw&cat=24&city=1&priceFrom=5000&priceTo=10000&f12=3&f13_from=2015`,
    )
    expect(searchPageUrl('en', { sort: 'price_asc' })).toBe(`${SITE_URL}/en/search`)
  })

  test('drops view and invalid filters', () => {
    expect(searchPageUrl('en', { q: 'bmw', view: 'grid' })).toBe(`${SITE_URL}/en/search?q=bmw`)
    expect(searchPageUrl('en', { f12: '<script>' })).toBe(`${SITE_URL}/en/search`)
    expect(searchPageUrl('mk')).toBe(`${SITE_URL}/mk/search`)
  })

  test('alternates share the same canonical query per locale', () => {
    const alternates = searchAlternateUrls({ q: 'bmw', cat: 24, view: 'grid' })
    expect(alternates.mk).toBe(`${SITE_URL}/mk/search?q=bmw&cat=24`)
    expect(alternates.en).toBe(`${SITE_URL}/en/search?q=bmw&cat=24`)
    expect(alternates.mk).not.toBe(alternates.en)
  })

  test('indexability allows clean discovery landings only', () => {
    expect(isIndexableSearchState()).toBe(true)
    expect(isIndexableSearchState({ view: 'grid' })).toBe(true)
    expect(isIndexableSearchState({ cat: 24 })).toBe(true)
    expect(isIndexableSearchState({ city: 1, view: 'grid' })).toBe(true)
    expect(isIndexableSearchState({ sort: 'newest' })).toBe(true)

    expect(isIndexableSearchState({ q: 'bmw' })).toBe(false)
    expect(isIndexableSearchState({ priceFrom: 100 })).toBe(false)
    expect(isIndexableSearchState({ priceTo: 500 })).toBe(false)
    expect(isIndexableSearchState({ f31: '84' })).toBe(false)
    expect(isIndexableSearchState({ sort: 'price_asc' })).toBe(false)
    expect(isIndexableSearchState({ cat: 24, city: 1 })).toBe(false)
    expect(isIndexableSearchState({ cat: 24, view: 'grid' })).toBe(true)

    expect(isIndexableSearchLanding({ cat: 24 }, 12)).toBe(true)
    expect(isIndexableSearchLanding({ cat: 24 }, 0)).toBe(false)
    expect(isIndexableSearchLanding({ cat: 24 }, null)).toBe(false)
    expect(isIndexableSearchLanding({ q: 'bmw' }, 12)).toBe(false)
  })

  test('category landing paths prefer curated hubs only for top-level categories', () => {
    expect(categoryLandingPath('mk', 1)).toBe('/mk/c/vozila')
    expect(categoryLandingPath('en', 157)).toBe('/en/c/nedviznini')
    expect(categoryLandingPath('mk', 24)).toBe('/mk/browse/avtomobili')
  })
})

describe('structured data builders', () => {
  test('websiteJsonLd exposes WebSite, Organization and SearchAction', () => {
    const mk = websiteJsonLd('mk')
    expect(mk).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      url: `${SITE_URL}/mk`,
      name: 'reklama55',
      inLanguage: 'mk-MK',
      publisher: {
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: 'reklama55',
        url: SITE_URL,
        logo: `${SITE_URL}/icons/icon-512.png`,
      },
    })
    expect(mk.potentialAction).toMatchObject({
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${SITE_URL}/mk/search?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    })
    expect(websiteJsonLd('en')).toMatchObject({
      url: `${SITE_URL}/en`,
      inLanguage: 'en-GB',
      potentialAction: {
        target: { urlTemplate: `${SITE_URL}/en/search?q={search_term_string}` },
      },
    })
  })

  test('breadcrumbJsonLd uses absolute URLs and 1-based positions', () => {
    const ld = breadcrumbJsonLd([
      { name: 'Home', path: '/mk' },
      { name: 'Cars', path: '/mk/search?cat=24' },
      { name: 'BMW', path: '/mk/ad/42' },
    ])
    expect(ld).toEqual({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/mk` },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Cars',
          item: `${SITE_URL}/mk/search?cat=24`,
        },
        { '@type': 'ListItem', position: 3, name: 'BMW', item: `${SITE_URL}/mk/ad/42` },
      ],
    })
  })

  test('searchItemListJsonLd handles empty results and caps list length', () => {
    const empty = searchItemListJsonLd('mk', { items: [] })
    expect(empty).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      numberOfItems: 0,
      itemListElement: [],
    })

    const items = Array.from({ length: 12 }, (_, index) =>
      makeSummary(index + 1, `Car ${index + 1}`),
    )
    const list = searchItemListJsonLd('mk', { items })
    expect(list).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      numberOfItems: 10,
    })
    expect(list.itemListElement).toEqual(
      Array.from({ length: 10 }, (_, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${SITE_URL}/mk/ad/${index + 1}`,
        name: `Car ${index + 1}`,
      })),
    )
    expect(searchItemListJsonLd('en', { items }, { limit: 2 })).toMatchObject({
      numberOfItems: 2,
      itemListElement: [
        { position: 1, url: `${SITE_URL}/en/ad/1` },
        { position: 2, url: `${SITE_URL}/en/ad/2` },
      ],
    })
    expect(searchItemListJsonLd('mk', { items }, { limit: 0 })).toMatchObject({
      numberOfItems: 0,
      itemListElement: [],
    })
  })

  test('visible listing helpers dedupe promoted/organic duplicates without reordering', () => {
    const promoted = {
      ...makeSummary(2, 'Promoted 2'),
      badges: { ...makeSummary(2).badges, promoted: true },
    }
    const result = {
      promoted: [promoted, { ...promoted, title: 'Promoted 2 duplicate' }],
      organic: [
        makeSummary(2, 'Organic duplicate 2'),
        makeSummary(3, 'Organic 3'),
        makeSummary(3, 'Organic 3 duplicate'),
      ],
      items: [makeSummary(3), promoted, makeSummary(2)],
    }
    expect(
      dedupeAdsById([makeSummary(1), makeSummary(1), makeSummary(2)]).map((ad) => ad.id),
    ).toEqual([1, 2])
    const visible = visibleSearchAds(result)
    expect(visible.map((ad) => ad.id)).toEqual([2, 3])
    expect(visible[0]?.title).toBe('Promoted 2')
    expect(visibleSearchAds(result, 1).map((ad) => ad.id)).toEqual([2])
    expect(visibleSearchAds(result, 0)).toEqual([])

    const split = splitVisibleSearchAds(result)
    expect(split.promoted.map((ad) => ad.id)).toEqual([2])
    expect(split.organic.map((ad) => ad.id)).toEqual([3])
    expect(
      visibleSearchAds({ items: [makeSummary(4), makeSummary(4), makeSummary(5)] }).map(
        (ad) => ad.id,
      ),
    ).toEqual([4, 5])
  })

  test('searchItemListJsonLd dedupes visible items before capping and keeps positions truthful', () => {
    const promoted = {
      ...makeSummary(100, 'Promoted first'),
      badges: { ...makeSummary(100).badges, promoted: true },
    }
    const organic = Array.from({ length: 12 }, (_, index) =>
      makeSummary(index + 1, `Car ${index + 1}`),
    )
    const list = searchItemListJsonLd('en', {
      promoted: [promoted, { ...promoted, title: 'Promoted duplicate' }],
      organic: [
        makeSummary(100, 'Promoted repeated in organic'),
        ...organic,
        makeSummary(1, 'Car 1 duplicate'),
      ],
      items: [makeSummary(1, 'Raw duplicate'), promoted, ...organic],
    })
    expect(list.numberOfItems).toBe(10)
    const elements = list.itemListElement as Array<Record<string, unknown>>
    expect(elements).toHaveLength(10)
    expect(elements.map((item) => item.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(elements.map((item) => item.url)).toEqual(
      [100, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => `${SITE_URL}/en/ad/${id}`),
    )
    expect(new Set(elements.map((item) => item.url)).size).toBe(10)

    // Deduping happens before applying the limit, so duplicates do not consume slots.
    const capped = searchItemListJsonLd(
      'mk',
      { items: [makeSummary(1), makeSummary(1), makeSummary(2), makeSummary(3)] },
      { limit: 2 },
    )
    const cappedElements = capped.itemListElement as Array<Record<string, unknown>>
    expect(capped.numberOfItems).toBe(2)
    expect(cappedElements.map((item) => item.url)).toEqual([
      `${SITE_URL}/mk/ad/1`,
      `${SITE_URL}/mk/ad/2`,
    ])
    expect(cappedElements.map((item) => item.position)).toEqual([1, 2])
  })

  test('adJsonLd emits fixed-price Offer with seller and excerpts description', () => {
    const longAd = makeAd({
      description: `<p>${'Long text '.repeat(60)}</p>`,
      specs: [{ propertyId: 31, label: 'Марка:', value: ' BMW ' }],
    })
    const ld = adJsonLd('mk', longAd, 1)
    expect(ld).toMatchObject({
      '@context': 'https://schema.org',
      '@type': ['Product', 'Car'],
      '@id': `${SITE_URL}/mk/ad/42#product`,
      name: 'BMW 320d',
      brand: { '@type': 'Brand', name: 'BMW' },
      url: `${SITE_URL}/mk/ad/42`,
      image: ['https://cdn.example/1.jpg'],
      offers: {
        '@type': 'Offer',
        '@id': `${SITE_URL}/mk/ad/42#offer`,
        price: 4500,
        priceCurrency: 'EUR',
        availability: 'https://schema.org/InStock',
        url: `${SITE_URL}/mk/ad/42`,
        seller: { '@type': 'Organization', name: 'Auto Dealer' },
      },
    })
    expect(ld).not.toHaveProperty('category')
    expect(ld).not.toHaveProperty('sku')
    expect(ld.offers).not.toHaveProperty('shippingDetails')
    expect(ld.offers).not.toHaveProperty('hasMerchantReturnPolicy')
    const description = String(ld.description)
    expect(description).not.toContain('<')
    expect(description.length).toBeLessThanOrEqual(301)
    expect(description.endsWith('…')).toBe(true)
    expect(
      adJsonLd('mk', makeAd({ seller: { ...seller, isCompany: false, name: 'Ana' } }), 1),
    ).toMatchObject({ offers: { seller: { '@type': 'Person', name: 'Ana' } } })
  })

  test('adJsonLd uses the taxonomy root and never infers brands from titles or placeholders', () => {
    const phone = makeAd({
      categoryId: 559,
      title: 'Apple iPhone',
      specs: [{ propertyId: null, label: 'Brand', value: 'Other' }],
    })
    const product = adJsonLd('en', phone, 558)
    expect(product['@type']).toBe('Product')
    expect(product.brand).toBeUndefined()
    expect(adJsonLd('en', { ...phone, adType: 'buy' }, 558)['@type']).toBe('WebPage')
    for (const [root, leaf, type] of [
      [157, 159, 'RealEstateListing'],
      [1255, 1303, 'Service'],
      [1256, 1301, 'WebPage'],
      [undefined, null, 'WebPage'],
    ] as const) {
      const listing = adJsonLd('mk', makeAd({ categoryId: leaf }), root)
      expect(listing['@type']).toBe(type)
      expect(listing.offers).toBeUndefined()
    }
  })

  test('adJsonLd omits offers for negotiable or unknown-currency prices and caps images', () => {
    const negotiable = adJsonLd(
      'mk',
      makeAd({
        price: { kind: 'negotiable', amount: null, currency: 'EUR', previousAmount: null },
        images: [],
        imageUrl: null,
      }),
      1,
    )
    expect(negotiable['@type']).toBe('WebPage')
    expect(negotiable.offers).toBeUndefined()
    expect(negotiable.image).toBeUndefined()

    const unknownCurrency = adJsonLd(
      'en',
      makeAd({
        price: { kind: 'fixed', amount: 100, currency: 'UNKNOWN', previousAmount: null },
        images: Array.from({ length: 8 }, (_, index) => ({
          small: `https://cdn.example/small-${index}.jpg`,
          big: `https://cdn.example/${index}.jpg`,
        })),
      }),
      1,
    )
    expect(unknownCurrency['@type']).toBe('WebPage')
    expect(unknownCurrency.offers).toBeUndefined()
    expect(unknownCurrency.image).toEqual(
      Array.from({ length: 6 }, (_, index) => `https://cdn.example/${index}.jpg`),
    )
    expect(unknownCurrency.url).toBe(`${SITE_URL}/en/ad/42`)
  })

  test('adJsonLd never emits a Product without an image', () => {
    const noPhoto = adJsonLd('mk', makeAd({ images: [], imageUrl: null }), 1)
    expect(noPhoto['@type']).toBe('WebPage')
    expect(noPhoto.image).toBeUndefined()
    expect(noPhoto.offers).toBeUndefined()
  })

  test('adJsonLd only emits Product nodes with offers', () => {
    const variants: Array<[AdDetail, number | undefined]> = [
      [makeAd(), 1],
      [makeAd({ categoryId: 559 }), 558],
      [makeAd({ images: [], imageUrl: null }), 1],
      [
        makeAd({
          price: { kind: 'negotiable', amount: null, currency: 'EUR', previousAmount: null },
        }),
        1,
      ],
      [
        makeAd({
          price: { kind: 'fixed', amount: 0, currency: 'EUR', previousAmount: null },
        }),
        1,
      ],
      [
        makeAd({
          price: { kind: 'fixed', amount: 100, currency: 'UNKNOWN', previousAmount: null },
        }),
        1,
      ],
      [makeAd({ adType: 'buy' }), 1],
    ]
    for (const [ad, rootId] of variants) {
      const node = adJsonLd('en', ad, rootId)
      const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']]
      expect(types.includes('Product')).toBe(Boolean(node.offers))
    }
  })

  test('adJsonLd enriches Car with reliable spec-backed vehicle fields', () => {
    const car = makeAd({
      specs: [
        { propertyId: 31, label: 'Марка', value: 'BMW' },
        { propertyId: 32, label: 'Модел', value: '320' },
        { propertyId: 33, label: 'Година', value: '2018' },
        { propertyId: 36, label: 'Километри', value: '120.000 km' },
        { propertyId: 35, label: 'Гориво', value: 'Дизел' },
        { propertyId: 37, label: 'Менувач', value: 'Автоматски' },
        { propertyId: 38, label: 'Каросерија', value: 'Седан' },
        { propertyId: 34, label: 'Боја', value: 'Црна' },
        { propertyId: 31, label: 'Погон', value: 'Заден погон' },
        { propertyId: 32, label: 'Врати', value: '4' },
        { propertyId: 33, label: 'Седишта', value: '5' },
        { propertyId: 34, label: 'Емисија', value: 'Еуро 6' },
        { propertyId: 35, label: 'Волумен на мотор', value: '1995 cm3' },
        { propertyId: 36, label: 'Моќност', value: '140 kW' },
        { propertyId: 37, label: 'Тежина', value: '1500 kg' },
      ],
    })
    const ld = adJsonLd('en', car, 1)
    expect(ld).toMatchObject({
      '@type': ['Product', 'Car'],
      brand: { '@type': 'Brand', name: 'BMW' },
      model: '320',
      vehicleModelDate: '2018',
      mileageFromOdometer: { '@type': 'QuantitativeValue', value: 120000, unitCode: 'KMT' },
      bodyType: 'Седан',
      fuelType: 'Дизел',
      vehicleTransmission: 'Автоматски',
      driveWheelConfiguration: 'RearWheelDriveConfiguration',
      numberOfDoors: 4,
      seatingCapacity: 5,
      meetsEmissionStandard: 'Еуро 6',
      color: 'Црна',
      weight: { '@type': 'QuantitativeValue', value: 1500, unitCode: 'KGM' },
      vehicleEngine: {
        '@type': 'EngineSpecification',
        engineDisplacement: { '@type': 'QuantitativeValue', value: 1995, unitCode: 'CMQ' },
        enginePower: { '@type': 'QuantitativeValue', value: 140, unitCode: 'KWT' },
      },
      offers: { price: 4500, priceCurrency: 'EUR' },
    })
    expect(ld.material).toBeUndefined()
    expect(ld.additionalProperty).toBeUndefined()
  })

  test('adJsonLd enriches products from reliable specs and maps extra properties', () => {
    const phone = makeAd({
      categoryId: 559,
      title: 'Samsung Galaxy S23',
      specs: [
        { propertyId: 39, label: 'Производител', value: 'Samsung' },
        { propertyId: 40, label: 'Модел', value: 'Galaxy S23' },
        { propertyId: 41, label: 'Боја', value: 'Црна' },
        { propertyId: 42, label: 'Материјал', value: 'Стакло' },
        { propertyId: 43, label: 'Меморија', value: '256 GB' },
        { propertyId: 44, label: 'Состојба', value: 'Користен' },
      ],
    })
    const ld = adJsonLd('en', phone, 558)
    expect(ld).toMatchObject({
      '@type': 'Product',
      brand: { '@type': 'Brand', name: 'Samsung' },
      model: 'Galaxy S23',
      color: 'Црна',
      material: 'Стакло',
      additionalProperty: [
        { '@type': 'PropertyValue', name: 'Меморија', value: '256 GB' },
        { '@type': 'PropertyValue', name: 'Состојба', value: 'Користен' },
      ],
      offers: { price: 4500, priceCurrency: 'EUR' },
    })
    expect(ld.vehicleEngine).toBeUndefined()
  })

  test('adJsonLd enriches RealEstateListing with truthful accommodation details and no Offer', () => {
    const apartment = makeAd({
      categoryId: 159,
      price: { kind: 'negotiable', amount: null, currency: 'EUR', previousAmount: null },
      images: [],
      imageUrl: null,
      specs: [
        { propertyId: 10029, label: 'Тип на стан', value: 'Стан' },
        { propertyId: 42, label: 'Површина', value: '78 m²' },
        { propertyId: 10017, label: 'Соби', value: '3 соби' },
        { propertyId: 43, label: 'Бањи', value: '2' },
        { propertyId: 44, label: 'Спрат', value: '4' },
        { propertyId: 33, label: 'Година', value: '2012' },
      ],
    })
    const ld = adJsonLd('mk', apartment, 157)
    expect(ld['@type']).toBe('RealEstateListing')
    expect(ld['@id']).toBe(`${SITE_URL}/mk/ad/42#listing`)
    expect(ld.datePosted).toBe('2026-01-01T00:00:00.000Z')
    expect(ld.about).toEqual({
      '@type': 'Apartment',
      floorSize: { '@type': 'QuantitativeValue', value: 78, unitCode: 'MTK' },
      numberOfRooms: 3,
      numberOfBathroomsTotal: 2,
      floorLevel: '4',
      yearBuilt: 2012,
      address: { '@type': 'PostalAddress', addressLocality: 'Skopje' },
    })
    expect(ld.offers).toBeUndefined()
    expect(JSON.stringify(ld)).not.toContain('"price"')

    const house = adJsonLd(
      'mk',
      makeAd({
        categoryId: 158,
        specs: [{ propertyId: 42, label: 'Квадратура', value: '120 m²' }],
      }),
      157,
    )
    expect(house.about).toMatchObject({
      '@type': 'House',
      floorSize: { '@type': 'QuantitativeValue', value: 120, unitCode: 'MTK' },
    })

    const overridden = adJsonLd(
      'mk',
      makeAd({
        categoryId: 159,
        specs: [{ propertyId: 10029, label: 'Тип на стан', value: 'Куќа' }],
      }),
      157,
    )
    expect(overridden.about).toMatchObject({ '@type': 'House' })

    const land = adJsonLd(
      'mk',
      makeAd({ categoryId: 173, specs: [{ propertyId: 42, label: 'Површина', value: '500 m²' }] }),
      157,
    )
    expect(land['@type']).toBe('RealEstateListing')
    expect(land.about).toBeUndefined()
    expect(land.datePosted).toBe('2026-01-01T00:00:00.000Z')
  })

  test('adJsonLd ignores placeholder or ambiguous specs instead of inventing values', () => {
    const ad = makeAd({
      specs: [
        { propertyId: 31, label: 'Марка', value: 'Other' },
        { propertyId: 32, label: 'Модел', value: 'Друг модел' },
        { propertyId: 33, label: 'Моќност', value: '150' },
        { propertyId: 34, label: 'Волумен на мотор', value: 'многу' },
        { propertyId: 35, label: 'Тежина', value: 'heavy' },
        { propertyId: 36, label: 'Погон', value: '4x4' },
      ],
    })
    const ld = adJsonLd('en', ad, 1)
    expect(ld.brand).toBeUndefined()
    expect(ld.model).toBeUndefined()
    expect(ld.driveWheelConfiguration).toBe('FourWheelDriveConfiguration')
    expect(ld).not.toHaveProperty('vehicleEngine')
    expect(ld).not.toHaveProperty('weight')
    expect(ld).not.toHaveProperty('additionalProperty')

    const noPhoto = adJsonLd(
      'en',
      makeAd({
        images: [],
        imageUrl: null,
        specs: [{ propertyId: 33, label: 'Година', value: '2018' }],
      }),
      1,
    )
    expect(noPhoto['@type']).toBe('WebPage')
    expect(noPhoto).not.toHaveProperty('vehicleModelDate')
  })

  test('adBreadcrumbJsonLd links home, listings, category and ad', () => {
    const ld = adBreadcrumbJsonLd('en', makeAd())
    expect(ld.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/en` },
      { '@type': 'ListItem', position: 2, name: 'Listings', item: `${SITE_URL}/en/search` },
      {
        '@type': 'ListItem',
        position: 3,
        name: 'Cars',
        item: `${SITE_URL}/en/browse/avtomobili`,
      },
      { '@type': 'ListItem', position: 4, name: 'BMW 320d', item: `${SITE_URL}/en/ad/42` },
    ])
    const noCategory = adBreadcrumbJsonLd(
      'mk',
      makeAd({ categoryName: null, categoryText: null, categoryId: null }),
    )
    expect(noCategory.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Дома', item: `${SITE_URL}/mk` },
      { '@type': 'ListItem', position: 2, name: 'Огласи', item: `${SITE_URL}/mk/search` },
      { '@type': 'ListItem', position: 3, name: 'BMW 320d', item: `${SITE_URL}/mk/ad/42` },
    ])
    const curated = adBreadcrumbJsonLd('en', makeAd({ categoryId: 1 }))
    expect(curated.itemListElement).toContainEqual({
      '@type': 'ListItem',
      position: 3,
      name: 'Cars',
      item: `${SITE_URL}/en/c/vozila`,
    })
  })
})

describe('JsonLd component', () => {
  test('renders one escaped script per node', () => {
    const html = renderToStaticMarkup(
      createElement(JsonLd, {
        data: [
          { '@type': 'Thing', name: '</script><script>alert(1)</script>' },
          { '@type': 'Other' },
        ],
      }),
    )
    expect(html.match(/application\/ld\+json/g)).toHaveLength(2)
    expect(html).not.toContain('<script>alert(1)')
    expect(html).toContain('\\u003c/script\\u003e')
    expect(renderToStaticMarkup(createElement(JsonLd, { data: [] }))).toBe('')
  })
})
