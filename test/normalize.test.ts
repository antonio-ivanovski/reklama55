import { describe, expect, test } from 'bun:test'

import { formatPrice } from '#/lib/format'
import { splitSpecs, stripHtml } from '#/lib/text'
import {
  mergeSellerProfileIdentity,
  normalizeAdDetail,
  normalizeAdRow,
  normalizeSellerProfile,
  parseAdDate,
  parseAmount,
  parsePrice,
  sanitizeImageUrl,
  sanitizeSocialUrl,
  sanitizeVideoUrl,
  sanitizeWebsiteUrl,
} from '#/server/upstream/normalize'
import {
  adDetailRowSchema,
  adRowSchema,
  sellerProfileResponseSchema,
  sellerRowSchema,
} from '#/server/upstream/raw'

describe('parseAmount', () => {
  test('handles thousands separators and decimals', () => {
    expect(parseAmount('33.500')).toBe(33500)
    expect(parseAmount('1.500')).toBe(1500)
    expect(parseAmount('1.499,50')).toBe(1499.5)
    expect(parseAmount('1,499.50')).toBe(1499.5)
    expect(parseAmount('12.5')).toBe(12.5)
    expect(parseAmount('40')).toBe(40)
    expect(parseAmount('По договор')).toBeNull()
    expect(parseAmount(null)).toBeNull()
  })
})

describe('parsePrice', () => {
  test('parses fixed, negotiable and unknown prices', () => {
    expect(parsePrice('33.500', '€')).toEqual({
      kind: 'fixed',
      amount: 33500,
      currency: 'EUR',
      previousAmount: null,
    })
    expect(parsePrice('По договор', '€')).toEqual({
      kind: 'negotiable',
      amount: null,
      currency: 'EUR',
      previousAmount: null,
    })
    expect(parsePrice(null, '€').kind).toBe('unknown')
    expect(parsePrice('1.500', 'ден').currency).toBe('MKD')
    expect(parsePrice('27.000', 'МКД').currency).toBe('MKD')
  })

  test('only keeps a discount when previous price is higher', () => {
    expect(parsePrice('1.500', '€', '1.700').previousAmount).toBe(1700)
    expect(parsePrice('1.500', '€', '1.490').previousAmount).toBeNull()
  })
})

describe('parseAdDate', () => {
  test('treats offset-less timestamps as Europe/Skopje time', () => {
    expect(parseAdDate('2026-12-15T18:04:48.303')).toBe('2026-12-15T17:04:48.303Z')
    expect(parseAdDate('2026-07-15T18:04:48')).toBe('2026-07-15T16:04:48.000Z')
    expect(parseAdDate('15.12.2026, 13:00')).toBe('2026-12-15T12:00:00.000Z')
    expect(parseAdDate('')).toBeNull()
  })
})

describe('text and image sanitizing', () => {
  test('strips markup and decodes entities', () => {
    expect(stripHtml('2020 <b>•</b> 200,000 km &amp; more')).toBe('2020 • 200,000 km & more')
    expect(splitSpecs('2020 <b>•</b> 200,000 km <b>•</b> 190 kW')).toEqual([
      '2020',
      '200,000 km',
      '190 kW',
    ])
  })

  test('allows only Reklama5 image hosts and upgrades protocol-relative URLs', () => {
    expect(sanitizeImageUrl('//reklama5.mk/photos/big/abc.jpg', 'medium')).toBe(
      'https://reklama5.mk/photos/medium/abc.jpg',
    )
    expect(sanitizeImageUrl('https://evil.example/x.jpg')).toBeNull()
    expect(sanitizeImageUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeImageUrl('/photos/small/a.jpg', 'big')).toBe(
      'https://reklama5.mk/photos/big/a.jpg',
    )
  })

  test('rejects photo folder URLs without a file name', () => {
    expect(sanitizeImageUrl('/photos/small/', 'big')).toBeNull()
    expect(sanitizeImageUrl('https://reklama5.mk/photos/big/', 'medium')).toBeNull()
    expect(sanitizeImageUrl('https://reklama5.mk/photos/small/abc.jpg')).toBe(
      'https://reklama5.mk/photos/small/abc.jpg',
    )
  })

  test('allows only allowlisted https video hosts and upgrades http', () => {
    expect(sanitizeVideoUrl('http://www.youtube.com/watch?v=abc')).toBe(
      'https://www.youtube.com/watch?v=abc',
    )
    expect(sanitizeVideoUrl('//youtu.be/xyz')).toBe('https://youtu.be/xyz')
    expect(sanitizeVideoUrl('https://youtube-nocookie.com/embed/x')).toBe(
      'https://youtube-nocookie.com/embed/x',
    )
    expect(sanitizeVideoUrl('https://vimeo.com/123')).toBe('https://vimeo.com/123')
    expect(sanitizeVideoUrl('https://reklama5.mk/video.mp4')).toBe('https://reklama5.mk/video.mp4')
    expect(sanitizeVideoUrl('https://youtube.com.evil.example/x')).toBeNull()
    expect(sanitizeVideoUrl('https://evil.example/v.mp4')).toBeNull()
    expect(sanitizeVideoUrl('https://user:pass@youtube.com/x')).toBeNull()
    expect(sanitizeVideoUrl('ftp://youtube.com/x')).toBeNull()
    expect(sanitizeVideoUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeVideoUrl('https://youtube.com/a b')).toBeNull()
    expect(sanitizeVideoUrl('')).toBeNull()
    expect(sanitizeVideoUrl(null)).toBeNull()
  })

  test('normalizes seller website URLs to https without credentials', () => {
    expect(sanitizeWebsiteUrl('http://example.com/shop')).toBe('https://example.com/shop')
    expect(sanitizeWebsiteUrl('https://example.com')).toBe('https://example.com/')
    expect(sanitizeWebsiteUrl('HTTPS://Example.com/path')).toBe('https://example.com/path')
    expect(sanitizeWebsiteUrl('ftp://example.com')).toBeNull()
    expect(sanitizeWebsiteUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeWebsiteUrl('//example.com')).toBeNull()
    expect(sanitizeWebsiteUrl('https://user:pass@example.com/x')).toBeNull()
    expect(sanitizeWebsiteUrl('https://exa mple.com')).toBeNull()
    expect(sanitizeWebsiteUrl(' https://example.com/a b ')).toBeNull()
    expect(sanitizeWebsiteUrl('')).toBeNull()
    expect(sanitizeWebsiteUrl(undefined)).toBeNull()
  })
})

describe('ad normalizers', () => {
  test('normalizes a search row', () => {
    const raw = adRowSchema.parse({
      id: 5907201,
      title: ' BMW 118D <b>M</b> ',
      price: '18.500',
      currency: '€',
      mainImage: '//reklama5.mk/photos/big/a.jpg',
      images: ['//reklama5.mk/photos/big/a.jpg', '//reklama5.mk/photos/big/b.jpg'],
      createdDate: '2026-12-14T15:39:03.177',
      categoryId: 24,
      cityId: 285,
      isTopAd: true,
      isHighLight: false,
      isCompany: true,
      isNew: false,
      isUrgent: false,
      subTitle: '2020 <b>•</b> 200,000 km',
    })
    const summary = normalizeAdRow(raw, {
      cityNameById: { '285': 'Битола' },
      categoryTitleById: { '24': 'Автомобили' },
    })
    expect(summary).not.toBeNull()
    expect(summary?.title).toBe('BMW 118D M')
    expect(summary?.price.amount).toBe(18500)
    expect(summary?.imageUrl).toBe('https://reklama5.mk/photos/medium/a.jpg')
    expect(summary?.imageCount).toBe(2)
    expect(summary?.specs).toEqual(['2020', '200,000 km'])
    expect(summary?.badges.promoted).toBe(true)
    expect(summary?.cityName).toBe('Битола')
    expect(summary?.publishedAt).toBe('2026-12-14T14:39:03.177Z')
    expect(summary?.images).toEqual([
      {
        small: 'https://reklama5.mk/photos/small/a.jpg',
        big: 'https://reklama5.mk/photos/big/a.jpg',
      },
      {
        small: 'https://reklama5.mk/photos/small/b.jpg',
        big: 'https://reklama5.mk/photos/big/b.jpg',
      },
    ])
  })

  test('builds image sets from big photos, caps at 12, rejects evil hosts and falls back to mainImage', () => {
    const photos = Array.from(
      { length: 14 },
      (_, index) => `//reklama5.mk/photos/big/photo-${index + 1}.jpg`,
    )
    const raw = adRowSchema.parse({
      id: 42,
      title: 'Gallery test',
      price: '100',
      currency: '€',
      mainImage: '//reklama5.mk/photos/big/main.jpg',
      images: ['https://evil.example/x.jpg', ...photos],
      multipleImages: true,
    })
    const summary = normalizeAdRow(raw)
    expect(summary?.images).toHaveLength(12)
    expect(summary?.images[0]).toEqual({
      small: 'https://reklama5.mk/photos/small/photo-1.jpg',
      big: 'https://reklama5.mk/photos/big/photo-1.jpg',
    })
    expect(summary?.images[10]?.big).toBe('https://reklama5.mk/photos/big/photo-11.jpg')
    expect(summary?.images[11]?.big).toBe('https://reklama5.mk/photos/big/photo-12.jpg')
    expect(
      summary?.images.every(
        (image) =>
          image.small.startsWith('https://reklama5.mk/photos/small/') &&
          image.big.startsWith('https://reklama5.mk/photos/big/'),
      ),
    ).toBe(true)
    expect(summary?.images.some((image) => image.big.includes('evil.example'))).toBe(false)
    expect(summary?.imageUrl).toBe('https://reklama5.mk/photos/medium/photo-1.jpg')

    const fallbackRaw = adRowSchema.parse({
      id: 43,
      title: 'Main image fallback',
      price: '100',
      currency: '€',
      mainImage: '//reklama5.mk/photos/big/main.jpg',
      images: [],
    })
    const fallback = normalizeAdRow(fallbackRaw)
    expect(fallback?.images).toEqual([
      {
        small: 'https://reklama5.mk/photos/small/main.jpg',
        big: 'https://reklama5.mk/photos/big/main.jpg',
      },
    ])
    expect(fallback?.imageUrl).toBe('https://reklama5.mk/photos/medium/main.jpg')
  })

  test('normalizes ad detail with seller and specs', () => {
    const raw = adDetailRowSchema.parse({
      adId: 5928074,
      createdDate: '15.12.2026, 13:00',
      title: '252 m2 Villa',
      price: '310.000',
      currencyType: '€',
      mainImage: '//reklama5.mk/photos/medium/a.jpg',
      largeImageList: ['//reklama5.mk/photos/big/a.jpg', 'https://evil.example/x.jpg'],
      fullCityText: 'Скопје > Зелениково',
      fullCategoryName: 'Недвижности / Куќи / Вили',
      description: 'Vila za prodažba\r\nPovršina 252 m²',
      adProperties: [{ propertyId: 42, title: 'Површина', value: '252', valueDesc: '252 m²' }],
    })
    const detail = normalizeAdDetail(
      raw,
      sellerRowSchema.parse({
        userId: 7,
        userName: 'Murat S',
        city: 'Скопје',
        opstina: 'Бутел',
        phone: '+389 70 000 000',
        email: '',
        isVerified: true,
        isPremium: false,
        userLogo: '~/Content/images/profilepic.jpg',
        isCompany: false,
      }),
    )
    expect(detail).not.toBeNull()
    expect(detail?.images).toEqual([
      {
        small: 'https://reklama5.mk/photos/small/a.jpg',
        big: 'https://reklama5.mk/photos/big/a.jpg',
      },
    ])
    expect(detail?.specs).toEqual([
      { propertyId: 42, label: 'Површина', value: '252 m²', valueId: '252' },
    ])
    expect(detail?.description).toBe('Vila za prodažba\nPovršina 252 m²')
    expect(detail?.locationText).toBe('Скопје › Зелениково')
    expect(detail?.seller?.name).toBe('Murat S')
    expect(detail?.seller?.logoUrl).toBeNull()
    expect(detail?.originalUrl).toBe('https://reklama5.mk/AdDetails?ad=5928074')
  })

  test('sanitizes detail video URLs and seller website', () => {
    const raw = adDetailRowSchema.parse({
      adId: 123,
      title: 'Video ad',
      price: '100',
      currencyType: '€',
      videoUrl: 'http://www.youtube.com/watch?v=abc',
      description: '',
    })
    const detail = normalizeAdDetail(
      raw,
      sellerRowSchema.parse({
        userId: 9,
        userName: 'Seller',
        website: 'http://example.com/shop',
        isVerified: false,
        isPremium: false,
        userLogo: '',
        isCompany: false,
      }),
    )
    expect(detail?.videoUrl).toBe('https://www.youtube.com/watch?v=abc')
    expect(detail?.seller?.website).toBe('https://example.com/shop')

    const badRaw = adDetailRowSchema.parse({
      adId: 124,
      title: 'Bad video ad',
      price: '100',
      currencyType: '€',
      videoUrl: 'https://evil.example/v.mp4',
      description: '',
    })
    const badDetail = normalizeAdDetail(
      badRaw,
      sellerRowSchema.parse({
        userId: 10,
        userName: 'Seller 2',
        website: 'javascript:alert(1)',
        isVerified: false,
        isPremium: false,
        userLogo: '',
        isCompany: false,
      }),
    )
    expect(badDetail?.videoUrl).toBeNull()
    expect(badDetail?.seller?.website).toBeNull()
  })

  test('normalizes richer seller details, social hosts and premium latest ads', () => {
    const raw = adDetailRowSchema.parse({
      adId: 42,
      title: 'Current ad',
      price: '100',
      currencyType: '€',
      description: '',
    })
    const detail = normalizeAdDetail(
      raw,
      sellerRowSchema.parse({
        userId: 890384,
        userName: 'Auto Shop',
        city: 'Скопје',
        opstina: 'Чаир',
        address: 'ул. Тест 1',
        phone: '076270206',
        email: 'shop@example.com',
        website: 'http://shop.example/catalog',
        facebook: 'https://www.facebook.com/shop',
        youtube: 'https://evil.example/video',
        instagram: 'instagram.com/shop',
        tikTok: 'javascript:alert(1)',
        slogan: 'Најдобри цени',
        description: '<p>Опис <b>продавач</b></p>',
        isVerified: true,
        isPremium: true,
        isCompany: true,
        userLogo: '//reklama5.mk/img/User/Profile/logo.jpg',
        OnViber: false,
        OnWhatsup: true,
        premiumAdsCount: 9,
        latestAds: [
          {
            adId: 42,
            date: 'Вчера',
            mainImage: '//reklama5.mk/photos/medium/current.jpg',
            adTitle: 'Current ad',
            price: '100 €',
            city: 'Скопје',
            category: 'Гуми',
          },
          {
            adId: 77,
            date: 'Вчера',
            time: '09:18',
            mainImage: '//reklama5.mk/photos/medium/a.jpg',
            images: ['https://evil.example/x.jpg'],
            adTitle: '<b>Gumi 205</b>',
            price: '3.000 МКД',
            city: 'Велес',
            category: 'Гуми',
          },
          {
            adId: 77,
            date: 'Вчера',
            mainImage: '//reklama5.mk/photos/medium/dup.jpg',
            adTitle: 'Duplicate',
            price: '1 €',
          },
          {
            adId: 78,
            date: '23 мај',
            mainImage: 'https://evil.example/x.jpg',
            adTitle: 'Po dogovor',
            price: 'По договор',
            city: 'Велес',
            category: 'Гуми',
          },
        ],
      }),
    )

    const seller = detail?.seller
    expect(seller?.name).toBe('Auto Shop')
    expect(seller?.address).toBe('ул. Тест 1')
    expect(seller?.description).toBe('Опис продавач')
    expect(seller?.slogan).toBe('Најдобри цени')
    expect(seller?.phone).toBe('076270206')
    expect(seller?.website).toBe('https://shop.example/catalog')
    expect(seller?.facebook).toBe('https://www.facebook.com/shop')
    expect(seller?.youtube).toBeNull()
    expect(seller?.instagram).toBe('https://instagram.com/shop')
    expect(seller?.tiktok).toBeNull()
    expect(seller?.logoUrl).toBe('https://reklama5.mk/img/User/Profile/logo.jpg')
    expect(seller?.onViber).toBe(false)
    expect(seller?.onWhatsapp).toBe(true)
    expect(seller?.activeAdsCount).toBe(9)
    expect(seller?.latestAds.map((ad) => ad.id)).toEqual([77, 78])
    const ad77 = seller?.latestAds[0]
    expect(ad77?.title).toBe('Gumi 205')
    expect(ad77?.price).toEqual({
      kind: 'fixed',
      amount: 3000,
      currency: 'MKD',
      previousAmount: null,
    })
    expect(ad77?.imageUrl).toBe('https://reklama5.mk/photos/medium/a.jpg')
    expect(ad77?.dateLabel).toBe('Вчера')
    const ad78 = seller?.latestAds[1]
    expect(ad78?.price.kind).toBe('negotiable')
    expect(ad78?.imageUrl).toBeNull()

    expect(sanitizeSocialUrl('https://facebook.com.evil.example/shop', 'facebook')).toBeNull()
    expect(sanitizeSocialUrl('https://evilfacebook.com/shop', 'facebook')).toBeNull()
  })

  test('normalizes the seller profile endpoint and merges identity from an ad', () => {
    const raw = sellerProfileResponseSchema.parse({
      status: true,
      id: 890384,
      name: 'Auto Shop',
      city: 'Велес',
      address: '',
      description: '<p>Профил на <b>продавач</b></p>',
      facebookPage: 'https://www.facebook.com/shop',
      phone: '078287278',
      website: '',
      email: '',
      coverPicture: '../../Content/images/profilepic.jpg',
      profilePicture: '//reklama5.mk/img/User/Profile/pic.jpg',
      categories: [
        { id: 1, parentId: null, title: 'Моторни Возила', rank: 1, hasChilds: false, level: 1 },
        { id: 63, parentId: 60, title: 'Гуми', rank: 1, hasChilds: false, level: 4 },
        { id: 63, parentId: 60, title: 'Гуми дупло', rank: 2, hasChilds: false, level: 4 },
      ],
      totalAds: 2,
      values: [
        {
          adId: 101,
          date: 'Вчера',
          time: '09:18',
          mainImage: '//reklama5.mk/photos/medium/101.jpg',
          adTitle: 'Gumi 195/50/15',
          price: '60 €',
          isCompany: true,
          city: 'Велес',
          category: 'Гуми',
        },
        {
          adId: 102,
          date: '23 мај',
          mainImage: 'https://evil.example/x.jpg',
          adTitle: 'Gumi 205/55/16',
          price: '3.000 МКД',
          isCompany: false,
          city: 'Велес',
          category: 'Гуми',
        },
      ],
    })
    const profile = normalizeSellerProfile(raw)
    expect(profile).not.toBeNull()
    expect(profile?.name).toBe('Auto Shop')
    expect(profile?.city).toBe('Велес')
    expect(profile?.description).toBe('Профил на продавач')
    expect(profile?.facebook).toBe('https://www.facebook.com/shop')
    expect(profile?.logoUrl).toBe('https://reklama5.mk/img/User/Profile/pic.jpg')
    expect(profile?.coverUrl).toBeNull()
    expect(profile?.categories).toEqual([
      { id: 1, title: 'Моторни Возила' },
      { id: 63, title: 'Гуми' },
    ])
    expect(profile?.ads.map((ad) => ad.id)).toEqual([101, 102])
    expect(profile?.totalAds).toBe(2)
    expect(profile?.isPremium).toBe(true)
    expect(profile?.isCompany).toBe(true)
    expect(profile?.isVerified).toBe(false)

    const merged = mergeSellerProfileIdentity(profile!, {
      id: 890384,
      name: 'Auto Shop',
      city: 'Велес',
      municipality: 'Велес',
      address: 'ул. Тест 1',
      description: null,
      slogan: 'Слоган',
      phone: '078287278',
      email: 'shop@example.com',
      website: 'https://shop.example/catalog',
      facebook: null,
      youtube: 'https://www.youtube.com/@shop',
      instagram: 'https://www.instagram.com/shop',
      tiktok: null,
      isVerified: true,
      isPremium: true,
      isCompany: true,
      logoUrl: null,
      onViber: true,
      onWhatsapp: true,
      activeAdsCount: 2,
      latestAds: [],
    })
    expect(merged.isVerified).toBe(true)
    expect(merged.slogan).toBe('Слоган')
    expect(merged.municipality).toBe('Велес')
    expect(merged.website).toBe('https://shop.example/catalog')
    expect(merged.facebook).toBe('https://www.facebook.com/shop')
    expect(merged.youtube).toBe('https://www.youtube.com/@shop')
    expect(merged.onViber).toBe(true)
    expect(merged.onWhatsapp).toBe(true)

    const empty = normalizeSellerProfile(
      sellerProfileResponseSchema.parse({
        status: true,
        id: 787009,
        name: 'Goran',
        city: 'Кавадарци',
        totalAds: 0,
        values: [],
      }),
    )
    expect(empty?.ads).toEqual([])
    expect(empty?.isPremium).toBe(false)
  })
})

describe('formatPrice', () => {
  test('formats EUR, negotiable and unknown prices', () => {
    expect(
      formatPrice({ kind: 'fixed', amount: 33500, currency: 'EUR', previousAmount: null }, 'mk'),
    ).toBe('33.500 €')
    expect(
      formatPrice({ kind: 'fixed', amount: 33500, currency: 'EUR', previousAmount: null }, 'en'),
    ).toBe('€33,500')
    expect(
      formatPrice(
        { kind: 'negotiable', amount: null, currency: 'EUR', previousAmount: null },
        'mk',
      ),
    ).toBe('По договор')
    expect(
      formatPrice(
        { kind: 'unknown', amount: null, currency: 'UNKNOWN', previousAmount: null },
        'en',
      ),
    ).toBe('Price on request')
  })
})
