import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { clearMemoryCache } from '#/server/cache.server'
import {
  getSellerProfile,
  loadSellerProfileAdsPage,
  loadSellerProfilePageData,
} from '#/server/services/sellers.server'

const originalFetch = globalThis.fetch

interface UpstreamCalls {
  urls: URL[]
}

let calls: UpstreamCalls
let profileValues: Array<Record<string, unknown>>
let profileTotalAds: number | null
let adSellerId: number
let includeAdDetail: boolean

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function sellerAdRow(id: number): Record<string, unknown> {
  return {
    adId: id,
    date: 'Вчера',
    time: '09:18',
    mainImage: 'https://reklama5.mk/photos/medium/ad.jpg',
    images: ['https://reklama5.mk/photos/medium/ad.jpg'],
    multipleImages: false,
    adTitle: `Оглас ${id}`,
    price: '3.000 МКД',
    isCompany: false,
    city: 'Велес',
    category: 'Гуми',
  }
}

function installFetchStub(): void {
  calls = { urls: [] }
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const rawUrl =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const url = new URL(rawUrl)
      calls.urls.push(url)

      if (url.pathname.endsWith('/GetPremiumUserInfo')) {
        const sellerId = url.searchParams.get('id')
        if (sellerId === '890384') {
          return jsonResponse({
            status: true,
            errorCode: 200,
            id: 890384,
            name: 'Auto Shop',
            address: '',
            city: 'Велес',
            description: '<p>Профил на продавач</p>',
            facebookPage: 'https://www.facebook.com/shop',
            phone: '078287278',
            website: '',
            email: '',
            coverPicture: '',
            profilePicture: '//reklama5.mk/img/User/Profile/pic.jpg',
            categories: [
              { id: 63, parentId: 60, title: 'Гуми', rank: 1, hasChilds: false, level: 4 },
            ],
            totalAds: profileTotalAds ?? profileValues.length,
            values: profileValues,
          })
        }
        return jsonResponse({
          status: true,
          errorCode: 200,
          id: 787009,
          name: 'Goran',
          city: 'Кавадарци',
          totalAds: 0,
          values: [],
        })
      }
      if (url.pathname.endsWith('/GetCategories')) {
        return jsonResponse({ status: true, values: [] })
      }
      if (url.pathname.endsWith('/GetCities')) {
        return jsonResponse({ status: true, values: [] })
      }
      if (url.pathname.includes('/GetAdById/101')) {
        if (!includeAdDetail) {
          return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
        }
        return jsonResponse({
          status: true,
          values: [
            {
              adId: 101,
              title: 'Оглас 101',
              price: '3000',
              currencyType: 'МКД',
              fullCityText: 'Велес',
              fullCategoryName: 'Гуми',
              description: 'Опис',
              mainImage: 'https://reklama5.mk/photos/medium/ad.jpg',
              largeImageList: [],
              smallImageList: [],
              adProperties: [],
            },
          ],
          userDetails: [
            {
              userId: adSellerId,
              userName: 'Auto Shop',
              city: 'Велес',
              opstina: 'Велес',
              phone: '078287278',
              isVerified: true,
              isPremium: true,
              isCompany: false,
              slogan: 'Слоган',
              description: 'Био',
              facebook: 'https://www.facebook.com/from-ad',
              youtube: 'https://www.youtube.com/@shop',
              OnViber: true,
              OnWhatsup: true,
              userLogo: '',
              premiumAdsCount: 26,
              latestAds: [],
            },
          ],
        })
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
    },
    { preconnect: originalFetch.preconnect },
  )
}

beforeEach(() => {
  profileValues = Array.from({ length: 26 }, (_, index) => sellerAdRow(101 + index))
  profileTotalAds = null
  adSellerId = 890384
  includeAdDetail = true
  installFetchStub()
  clearMemoryCache()
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
})

describe('seller profile service', () => {
  test('loads premium profile pages, merges identity from an ad and pages cached ads', async () => {
    const page = await loadSellerProfilePageData(890384)
    expect(page).not.toBeNull()
    expect(page?.ads).toHaveLength(24)
    expect(page?.ads[0]?.id).toBe(101)
    expect(page?.ads[0]?.price).toEqual({
      kind: 'fixed',
      amount: 3000,
      currency: 'MKD',
      previousAmount: null,
    })
    expect(page?.totalAds).toBe(26)
    expect(page?.nextOffset).toBe(24)
    expect(page?.profile.name).toBe('Auto Shop')
    expect(page?.profile.description).toBe('Профил на продавач')
    expect(page?.profile.isVerified).toBe(true)
    expect(page?.profile.isPremium).toBe(true)
    expect(page?.profile.slogan).toBe('Слоган')
    expect(page?.profile.youtube).toBe('https://www.youtube.com/@shop')
    expect(page?.profile.onWhatsapp).toBe(true)
    expect(page?.profile.address).toBeNull()
    expect('ads' in (page?.profile ?? {})).toBe(false)

    const next = await loadSellerProfileAdsPage(890384, 24)
    expect(next.ads.map((ad) => ad.id)).toEqual([125, 126])
    expect(next.nextOffset).toBeNull()

    expect(calls.urls.filter((url) => url.pathname.endsWith('/GetPremiumUserInfo'))).toHaveLength(1)
    expect(calls.urls.filter((url) => url.pathname.includes('/GetAdById/'))).toHaveLength(1)
  })

  test('returns null page data for non-premium sellers and invalid ids', async () => {
    expect(await loadSellerProfilePageData(787009)).toBeNull()
    const profile = await getSellerProfile(787009)
    expect(profile?.ads).toEqual([])
    expect(profile?.isPremium).toBe(false)

    const before = calls.urls.length
    expect(await loadSellerProfilePageData(0)).toBeNull()
    expect(await loadSellerProfilePageData(-5)).toBeNull()
    expect(calls.urls.length).toBe(before)
  })

  test('still returns a premium profile when the identity ad lookup is unavailable', async () => {
    includeAdDetail = false
    const page = await loadSellerProfilePageData(890384)
    expect(page).not.toBeNull()
    expect(page?.profile.name).toBe('Auto Shop')
    expect(page?.profile.isVerified).toBe(false)
    expect(page?.profile.isPremium).toBe(true)
    expect(page?.ads).toHaveLength(24)
  })

  test('keeps the source totalAds count and never merges a different ad seller identity', async () => {
    profileValues = profileValues.slice(0, 2)
    profileTotalAds = 9
    adSellerId = 999
    const page = await loadSellerProfilePageData(890384)
    expect(page?.totalAds).toBe(9)
    expect(page?.profile.totalAds).toBe(9)
    expect(page?.ads).toHaveLength(2)
    expect(page?.nextOffset).toBeNull()
    expect(page?.profile.isVerified).toBe(false)
    expect(page?.profile.slogan).toBeNull()
    expect(page?.profile.onWhatsapp).toBe(false)
  })
})
